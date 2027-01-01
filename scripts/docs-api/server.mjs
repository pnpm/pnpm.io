import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { docsTools, maxInputLength } from '../../src/docs-tools.mjs'

const MAX_MCP_BODY_BYTES = 64 * 1024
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
    if (pathname === '/mcp' || pathname === '/api/mcp') return handleMcp(req, res, operations)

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

async function handleMcp (req, res, operations) {
  const origin = req.headers.origin
  if (origin != null && origin !== 'https://pnpm.io') {
    return json(res, 403, { error: 'Forbidden origin.' })
  }
  // This stateless server has no unsolicited events or sessions to close.
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return json(res, 405, { error: 'Use Streamable HTTP POST.' })
  }
  // Vercel parses JSON lazily. The SDK only enforces its byte limit when
  // it reads the stream itself, so also check bodies supplied by the host.
  let body
  let tooLarge
  try {
    body = req.body
    tooLarge = body !== undefined && await exceedsBodyLimit(req)
  } catch {
    return json(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: Invalid JSON' } })
  }
  if (tooLarge) {
    return json(res, 413, {
      jsonrpc: '2.0', id: null,
      error: { code: -32000, message: `Payload Too Large: Request body must not exceed ${MAX_MCP_BODY_BYTES} bytes` },
    })
  }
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
    maxRequestBodySize: MAX_MCP_BODY_BYTES,
  })
  res.once('close', () => server.close())
  await server.connect(transport)
  await transport.handleRequest(req, res, body)
}

// JSON serialization changes the byte count of numbers, escapes and whitespace.
async function exceedsBodyLimit (req) {
  const length = Number(req.headers['content-length'])
  if (Number.isSafeInteger(length) && length >= 0) return length > MAX_MCP_BODY_BYTES
  // Vercel buffers the request before invoking the handler. Its read()
  // replays the original bytes even though the incoming stream has ended.
  if (req.readableEnded) {
    const raw = req.rawBody ?? req.read()
    if (raw == null) throw new Error('Request body unavailable')
    return Buffer.byteLength(raw) > MAX_MCP_BODY_BYTES
  }
  let bytes = 0
  for await (const chunk of req) {
    bytes += Buffer.byteLength(chunk)
    if (bytes > MAX_MCP_BODY_BYTES) return true
  }
  return false
}
