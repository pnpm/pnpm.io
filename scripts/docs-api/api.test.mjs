import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import openapi from '../../static/openapi.json' with { type: 'json' }
import manifest from '../../static/.well-known/mcp.json' with { type: 'json' }
import { registerDocsTools } from '../../src/webmcp.mjs'
import { buildDocsApi } from './build.mjs'
import sourceHandler from './index.mjs'

describe('source API', () => testApi(() => sourceHandler))
describe('standalone API bundle', () => testApi(loadBundle))

async function loadBundle () {
  // Only the generated function is deployed. Isolate both module resolution
  // and cwd so a dependency on node_modules or docs/ fails here.
  const cwd = process.cwd()
  const dir = mkdtempSync(path.join(tmpdir(), 'pnpm-docs-api-'))
  after(() => {
    process.chdir(cwd)
    rmSync(dir, { recursive: true, force: true })
  })
  await buildDocsApi(dir)
  assert.deepEqual(readdirSync(dir), ['index.mjs'])
  process.chdir(dir)
  return (await import(pathToFileURL('index.mjs').href)).default
}

function testApi (loadHandler) {
  let server
  let base
  before(async () => {
    server = createServer(await loadHandler())
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(() => server?.close())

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
      const expected = await fetch(`${base}/api/${route}?${query}`)
      const rewritten = await fetch(`${base}/api/index?route=${route}&${query}`)
      assert.equal(rewritten.status, 200)
      assert.deepEqual(await rewritten.json(), await expected.json())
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
      const response = await fetch(base + path + '?' + new URLSearchParams(args))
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
    t.mock.method(globalThis, 'fetch', path => request(base + path))
    registerDocsTools()
    assert.equal(fallback.length, 0)
    assert.deepEqual(tools.map(tool => tool.name), ['search_pnpm_docs', 'get_pnpm_doc'])
    const { results } = await tools[0].execute({ q: 'pnpm install' })
    const page = await tools[1].execute({ id: results[0].id })
    assert.equal(page.id, 'cli/install')
    await assert.rejects(tools[1].execute({ id: 'cli/install&x=y' }), /Unknown page/)
    delete document.modelContext
    registerDocsTools()
    assert.equal(fallback.length, 2)
  })
}
