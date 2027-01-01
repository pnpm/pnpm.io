import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { after, before, beforeEach, describe, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import openapi from '../../static/openapi.json' with { type: 'json' }
import manifest from '../../static/.well-known/mcp.json' with { type: 'json' }
import { registerDocsTools } from '../../src/webmcp.mjs'
import { buildDocsApi } from './build.mjs'
import sourceHandler from './index.mjs'

const catalog = JSON.parse(readFileSync(new URL('../../static/.well-known/api-catalog', import.meta.url), 'utf8'))
const api = new URL(openapi.servers[0].url)

describe('source API', () => testApi(() => sourceHandler))
describe('standalone API bundle', () => {
  // Keep the isolated directory active for imports and request handling.
  const cwd = process.cwd()
  let dir
  testApi(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'pnpm-docs-api-'))
    await buildDocsApi(dir)
    process.chdir(dir)
    return (await import(pathToFileURL('index.mjs').href)).default
  })
  beforeEach(() => assert.deepEqual(readdirSync('.'), ['index.mjs']))
  after(() => {
    process.chdir(cwd)
    if (dir) rmSync(dir, { recursive: true, force: true })
  })
})

function testApi (loadHandler) {
  let handler
  let server
  let base
  before(async () => {
    handler = await loadHandler()
    server = createServer(handler)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(() => server?.close())

  test('the API catalog and OpenAPI server lead to a public JSON index', async () => {
    const [service] = catalog.linkset
    assert.equal(service.anchor, api.href)
    assert.equal(service['service-desc'][0].href, api.origin + '/openapi.json')
    assert.equal(service['service-doc'][0].href, openapi.externalDocs.url)
    assert.deepEqual(openapi.security, [])
    const response = await fetch(base + api.pathname)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /application\/json/)
    assert.match(response.headers.get('link'), /<\/openapi.json>; rel="service-desc"/)
    const index = await response.json()
    assert.ok(index.results.length > 0)
    const item = new URL(service.item[0].href)
    assert.equal(item.href, api.href + '/docs')
    assert.deepEqual(await (await fetch(base + item.pathname)).json(), index)
  })

  test('search prioritizes exact commands and returns IDs usable by the page endpoint', async () => {
    const { results } = await (await fetch(base + '/api/docs?q=PNPM+INSTALL')).json()
    assert.equal(results[0].id, 'cli/install')
    assert.ok(results.length <= 10)
    assert.ok(!('markdown' in results[0]))
    const response = await fetch(base + '/api/doc?id=' + encodeURIComponent(results[0].id))
    assert.equal(response.headers.get('access-control-allow-origin'), '*')
    const { markdown, ...page } = await response.json()
    assert.deepEqual(page, results[0])
    assert.match(markdown, /--frozen-lockfile/)
    const all = await (await fetch(base + '/api')).json()
    assert.ok(all.results.length > results.length)
    assert.ok(!all.results.some(({ id }) => id.includes('/_')))
    assert.deepEqual(await (await fetch(base + '/api/docs?q=no-such-pnpm-phrase')).json(), { results: [] })
  })

  test('Vercel rewrite destinations serve the same endpoints as the public paths', async () => {
    for (const [route, query] of [['docs', 'q=install'], ['doc', 'id=cli/install']]) {
      const expected = await (await fetch(`${base}/api/${route}?${query}`)).json()
      const versioned = await fetch(`${base}${api.pathname}/${route}?${query}`)
      assert.deepEqual(await versioned.json(), expected)
      const rewritten = await fetch(`${base}/api/index?route=${route}&${query}`)
      assert.equal(rewritten.status, 200)
      assert.deepEqual(await rewritten.json(), expected)
    }
    const mcp = await fetch(base + '/api/index?route=mcp')
    assert.equal(mcp.status, 405)
    assert.equal(mcp.headers.get('allow'), 'POST')
  })

  test('invalid input, unknown IDs and unsupported methods return JSON errors', async () => {
    for (const [path, status] of [
      ['/api/docs?q=+', 400], ['/api/docs?q=' + 'x'.repeat(129), 400],
      ['/api/doc', 400], ['/api/doc?id=a&id=b', 400],
      ['/api/doc?id=../package.json', 404], ['/mcp', 405],
    ]) {
      const response = await fetch(base + path)
      assert.equal(response.status, status)
      assert.ok((await response.json()).error)
    }
    assert.equal((await fetch(base + '/api/docs', { method: 'POST' })).status, 405)
    assert.equal((await fetch(base + '/mcp', { method: 'POST', headers: { Origin: 'https://example.org' } })).status, 403)
  })

  test('MCP enforces the same byte limit for streamed and pre-parsed bodies', async (t) => {
    // Vercel buffers the incoming stream, exposes a lazy JSON getter and
    // replays the original bytes via read() after the stream has ended.
    let reads = 0
    const buffered = createServer(async (req, res) => {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const raw = Buffer.concat(chunks)
      req.read = () => raw
      Object.defineProperty(req, 'body', {
        get () {
          reads++
          return JSON.parse(raw.toString())
        },
      })
      await handler(req, res)
    })
    t.after(() => buffered.close())
    buffered.listen(0, '127.0.0.1')
    await once(buffered, 'listening')
    const bufferedBase = `http://127.0.0.1:${buffered.address().port}`

    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
    const ping = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })
    // Compact numeric literals expand past the byte limit when re-serialized.
    const compact = `{"jsonrpc":"2.0","id":1,"method":"ping","params":{"_meta":{"numbers":[${Array(3200).fill('1e20').join(',')}]}}}`
    const limit = 64 * 1024
    for (const [body, status, code, chunked] of [
      ['{', 400, -32700],
      [ping.padEnd(limit + 1), 413, -32000],
      [JSON.stringify({ text: 'é'.repeat(limit / 2) }), 413, -32000, true],
      [ping.padEnd(limit), 200],
      [ping.padEnd(limit + 1), 413, -32000, true],
      [compact, 200],
      [compact, 200, undefined, true],
    ]) {
      for (const origin of [base, bufferedBase]) {
        reads = 0
        // A chunked request has no Content-Length. Count UTF-8 bytes in that case.
        const response = await fetch(origin + '/mcp', {
          method: 'POST', headers, signal: AbortSignal.timeout(5000),
          body: chunked ? Readable.from([body]) : body, duplex: 'half',
        })
        assert.equal(response.status, status)
        const result = await response.json()
        assert.equal(result.jsonrpc, '2.0')
        assert.equal(result.id, code ? null : 1)
        assert.equal(result.error?.code, code)
        if (origin === bufferedBase) assert.equal(reads, 1)
      }
    }
  })

  test('the advertised Streamable HTTP server exposes the OpenAPI operations', async (t) => {
    const client = new Client({ name: 'test', version: '1' })
    t.after(() => client.close())
    const remote = manifest.remotes[0]
    assert.equal(remote.type, 'streamable-http')
    await client.connect(new StreamableHTTPClientTransport(new URL(base + new URL(remote.url).pathname)))
    const { tools } = await client.listTools()
    assert.equal(tools.length, 2)
    for (const [path, { get }] of Object.entries(openapi.paths)) {
      const tool = tools.find(tool => tool.name === get.operationId)
      assert.equal(tool.annotations.readOnlyHint, true)
      const [{ name, example }] = get.parameters
      assert.deepEqual(tool.inputSchema.required, [name])
      const args = { [name]: example }
      const result = await client.callTool({ name: tool.name, arguments: args })
      const response = await fetch(base + api.pathname + path + '?' + new URLSearchParams(args))
      assert.equal(response.status, 200)
      assert.deepEqual(JSON.parse(result.content[0].text), await response.json())
    }
    const missing = await client.callTool({ name: 'get_pnpm_doc', arguments: { id: 'missing' } })
    assert.equal(missing.isError, true)
  })

  test('WebMCP prefers document, falls back to navigator and calls the REST API', async (t) => {
    const tools = []
    const fallback = []
    globalThis.document = { modelContext: { registerTool: tool => tools.push(tool) } }
    globalThis.window = {}
    navigator.modelContext = { registerTool: tool => fallback.push(tool) }
    t.after(() => {
      delete globalThis.document
      delete globalThis.window
      delete navigator.modelContext
    })
    const request = fetch
    const calls = t.mock.method(globalThis, 'fetch', path => request(base + path))
    registerDocsTools()
    assert.equal(fallback.length, 0)
    assert.deepEqual(tools.map(tool => tool.name), ['search_pnpm_docs', 'get_pnpm_doc'])
    const { results } = await tools[0].execute({ q: 'pnpm install' })
    const page = await tools[1].execute({ id: results[0].id })
    assert.equal(page.id, 'cli/install')
    assert.deepEqual(calls.mock.calls.map(call => call.arguments[0].split('?')[0]),
      Object.keys(openapi.paths).map(path => api.pathname + path))
    await assert.rejects(tools[1].execute({ id: 'cli/install&x=y' }), /Unknown page/)
    delete document.modelContext
    const manager = []
    window.toolManager = { registerTool: tool => manager.push(tool) }
    registerDocsTools()
    assert.equal(fallback.length, 0)
    delete window.toolManager
    registerDocsTools()
    const metadata = ({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })
    assert.deepEqual(manager.map(metadata), tools.map(metadata))
    assert.deepEqual(fallback.map(metadata), tools.map(metadata))
  })
}
