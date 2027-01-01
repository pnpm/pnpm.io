import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { handleA2a } from './a2a.mjs'
import { docsTools, maxInputLength } from '../../src/docs-tools.mjs'

const MAX_BODY_BYTES = 64 * 1024
const input = z.string().max(maxInputLength).trim().min(1)

export function createHandler (pages) {
  const index = pages.map(({ markdown, ...page }) => ({
    page,
    title: page.title.toLowerCase(),
    id: page.id.toLowerCase(),
    headings: markdown.match(/^#+ .*$/gm)?.join('\n').toLowerCase() ?? '',
    body: markdown.toLowerCase(),
  }))

  function search (q) {
    if (!q) return { results: index.map(({ page }) => page) }
    const query = q.toLowerCase()
    const matches = [[], [], [], []]
    for (const { page, id, title, headings, body } of index) {
      if (id === query || title === query) matches[0].push(page)
      else if (title.includes(query) || id.includes(query)) matches[1].push(page)
      else if (headings.includes(query)) matches[2].push(page)
      else if (body.includes(query)) matches[3].push(page)
    }
    return { results: matches.flat().slice(0, 10) }
  }

  const operations = {
    search_pnpm_docs: search,
    get_pnpm_doc: id => pages.find(page => page.id === id),
  }

  return async (req, res) => {
    const url = new URL(req.url, 'https://pnpm.io')
    const { searchParams } = url
    // Accept the original path and Vercel's internal rewrite destination.
    const pathname = url.pathname === '/api/index'
      ? `/api/${searchParams.get('route') || 'docs'}`
      : url.pathname
    if (pathname === '/mcp' || pathname === '/api/mcp' || pathname === '/api/a2a') {
      return handleAgentRequest(req, res, operations, pathname === '/api/a2a')
    }

    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Link', '</openapi.json>; rel="service-desc", </developers>; rel="service-doc", </.well-known/api-catalog>; rel="api-catalog"')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD')
      return json(res, 405, { error: 'Use GET.' })
    }
    // Keep the original /api endpoints working for existing clients.
    const path = pathname.replace(/^\/api(?:\/v1)?\/?$/, '/api/v1/docs')
      .replace(/^\/api\/(doc|docs)$/, '/api/v1/$1')
    const tool = docsTools.find(tool => tool.path === path)
    if (!tool) return json(res, 404, { error: 'Unknown endpoint.' })
    const values = searchParams.getAll(tool.parameter)
    if (!values.length && tool.parameter === 'q') return json(res, 200, search())
    const parsed = input.safeParse(values[0])
    if (values.length !== 1 || !parsed.success) {
      return json(res, 400, { error: `Supply one nonempty ${tool.parameter} of at most ${maxInputLength} characters.` })
    }
    const result = operations[tool.name](parsed.data)
    if (!result) return json(res, 404, { error: 'Unknown page ID. Search /api/docs for an ID.' })
    return json(res, 200, result)
  }
}

function json (res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

async function handleAgentRequest (req, res, operations, a2a) {
  const origin = req.headers.origin
  if (origin != null && origin !== 'https://pnpm.io') {
    return json(res, 403, { error: 'Forbidden origin.' })
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return json(res, 405, { error: 'Use POST.' })
  }
  if (a2a && req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return json(res, 415, { error: 'Use application/json.' })
  }
  let payload
  try {
    payload = await readAgentBody(req, a2a)
  } catch {
    return json(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: Invalid JSON' } })
  }
  if (payload === null) {
    return json(res, 413, {
      jsonrpc: '2.0', id: null,
      error: { code: -32000, message: `Payload Too Large: Request body must not exceed ${MAX_BODY_BYTES} bytes` },
    })
  }
  const { body } = payload
  if (a2a) return json(res, 200, await handleA2a(body, req.headers['a2a-version'], operations))
  return handleMcp(req, res, operations, body)
}

async function handleMcp (req, res, operations, body) {
  const server = new McpServer({
    name: 'pnpm-docs', version: '1.0.0', websiteUrl: 'https://pnpm.io/developers/mcp',
  }, {
    instructions: 'Search for a pnpm command or setting, then pass a result ID to get_pnpm_doc. Use the returned URL to cite the page.',
  })
  for (const { name, description, parameter, parameterDescription } of docsTools) {
    server.registerTool(name, {
      description,
      inputSchema: { [parameter]: input.describe(parameterDescription) },
      annotations: { readOnlyHint: true },
    }, args => {
      const result = operations[name](args[parameter])
      if (!result) return { isError: true, content: [{ type: 'text', text: 'Unknown page ID. Try search_pnpm_docs.' }] }
      return { content: [{ type: 'text', text: JSON.stringify(result) }] }
    })
  }
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: MAX_BODY_BYTES,
  })
  res.once('close', () => server.close())
  await server.connect(transport)
  await transport.handleRequest(req, res, body)
}

// Return null for oversized requests. Count the original bytes because JSON
// serialization changes the size of numbers, escapes and whitespace.
async function readAgentBody (req, a2a) {
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) return null

  // Vercel's req.body getter parses JSON. Check the original bytes before
  // touching it, even when the platform has already consumed the stream.
  let raw = req.rawBody
  if (raw == null && req.readableEnded) {
    raw = req.read()
    if (raw == null) throw new Error('Request body unavailable')
  }
  if (raw != null) {
    if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return null
  } else {
    // The MCP transport reads and limits its own unbuffered stream.
    if (!a2a && !('body' in req)) return { body: undefined }
    const chunks = []
    let bytes = 0
    // Returning early must leave the connection open for the 413 response.
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      bytes += Buffer.byteLength(chunk)
      if (bytes > MAX_BODY_BYTES) return null
      chunks.push(chunk)
    }
    raw = Buffer.concat(chunks)
  }
  const body = req.body
  return { body: body === undefined ? JSON.parse(raw.toString()) : body }
}
