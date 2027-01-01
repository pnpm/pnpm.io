import { useState, type FormEvent } from 'react'
import { docsTools, maxInputLength } from './docs-tools.mjs'
import './developers.css'

function Sandbox () {
  const [tool, setTool] = useState(docsTools[0])
  const [value, setValue] = useState(tool.example)
  const [pending, setPending] = useState(false)
  const [output, setOutput] = useState('')
  const url = `${tool.path}?${new URLSearchParams({ [tool.parameter]: value })}`

  async function run (event: FormEvent) {
    event.preventDefault()
    setPending(true)
    try {
      const response = await fetch(url)
      const data = await response.json()
      setOutput(`${response.status} ${response.statusText}\n\n${JSON.stringify(data, null, 2)}`)
    } catch {
      setOutput('Could not reach the API. Try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="sandbox">
      <h2>API sandbox</h2>
      <form onSubmit={run}>
        <label>Endpoint
          <select disabled={pending} value={tool.path} onChange={event => {
            const next = docsTools.find(item => item.path === event.target.value)!
            setTool(next)
            setValue(next.example)
            setOutput('')
          }}>
            {docsTools.map(item => <option key={item.path} value={item.path}>GET {item.path}</option>)}
          </select>
        </label>
        <label>{tool.parameter === 'q' ? 'Search phrase' : 'Page ID'}
          <input required disabled={pending} maxLength={maxInputLength} value={value}
            onChange={event => {
              setValue(event.target.value)
              setOutput('')
            }} />
        </label>
        <button disabled={pending || !value.trim()}>{pending ? 'Sending…' : 'Send request'}</button>
      </form>
      <div className="console">
        <code>GET {url}</code>
        <pre tabIndex={0} aria-live="polite">{output || 'Send a request to see the JSON response.'}</pre>
      </div>
    </section>
  )
}

function DeveloperNav () {
  return (
    <nav aria-label="Developer portal">
      <a href="/"><img src="/img/logos/pnpm-standard-no-text.svg" alt="" width="32" height="32" />pnpm</a>
      <a href="/developers">API docs</a>
      <a href="/developers/mcp">MCP server</a>
      <a href="/openapi.json">OpenAPI</a>
    </nav>
  )
}

export function Developers () {
  return (
    <div className="developers">
      <DeveloperNav />
      <main>
        <header>
          <strong>Developer portal</strong>
          <h1>pnpm API documentation</h1>
          <p>Search the current English docs and read pages as Markdown. All requests are read-only and require no API key.</p>
        </header>
        <div className="developer-columns">
          <div>
            <h2>REST quickstart</h2>
            <p>Find a command or setting. The API returns up to 10 matches with page IDs, titles, URLs and versions. Omit <code>q</code> to <a href="/api/v1/docs">list every page</a>.</p>
            <pre>curl 'https://pnpm.io/api/v1/docs?q=frozen-lockfile'</pre>
            <p>Pass a result’s <code>id</code> to get the full page in the <code>markdown</code> field.</p>
            <pre>curl 'https://pnpm.io/api/v1/doc?id=cli/install'</pre>
            <p>Each parameter accepts up to {maxInputLength} characters. Invalid input returns HTTP 400. An unknown page ID returns HTTP 404.</p>
            <h2>Connect an agent</h2>
            <p>Use the <a href="/developers/mcp">pnpm MCP server setup guide</a> to connect a client.</p>
            <ul>
              {docsTools.map(({ name, parameter, example }) => (
                <li key={name}><code>{name}</code> with <code>{JSON.stringify({ [parameter]: example })}</code></li>
              ))}
            </ul>
            <p>Browsers with WebMCP support can use the same tools directly on pnpm.io.</p>
            <p>See the <a href="/.well-known/api-catalog">API catalog</a> and <a href="/auth.md">public access guide</a> for client setup.</p>
            <h2 id="a2a">A2A documentation lookup</h2>
            <p>Load the <a href="/.well-known/agent-card.json">agent card</a> in an A2A 1.0 client. Send a single text part with <code>SendMessage</code> over JSON-RPC to <code>https://pnpm.io/api/a2a</code>.</p>
            <p>Send <code>pnpm install</code> to search, then <code>read cli/install</code> to fetch a page. Each reply contains a JSON data part with the same fields as the REST response. Requests are independent and require no credentials.</p>
          </div>
          <Sandbox />
        </div>
      </main>
    </div>
  )
}

export function McpGuide () {
  return (
    <div className="developers">
      <DeveloperNav />
      <main>
        <header>
          <strong>Developer portal</strong>
          <h1>pnpm MCP server</h1>
          <p>Give an agent access to the current English pnpm documentation. The server can search and read pages. It never runs CLI commands or changes your project.</p>
        </header>
        <div className="developer-columns">
          <section>
            <h2>Connect a client</h2>
            <p>Add a remote Model Context Protocol server in your client. Choose Streamable HTTP, use the URL below and leave authentication off.</p>
            <pre>https://pnpm.io/mcp</pre>
            <p>Clients that accept an <code>mcpServers</code> configuration with a <code>url</code> field can use this entry.</p>
            <pre>{JSON.stringify({ mcpServers: { pnpm: { url: 'https://pnpm.io/mcp' } } }, null, 2)}</pre>
            <p><a href="/.well-known/mcp.json">Server manifest</a> · <a href="https://registry.modelcontextprotocol.io/v0.1/servers/io.pnpm%2Fdocs/versions/latest">Official MCP Registry</a></p>
          </section>
          <section>
            <h2>Try a documentation lookup</h2>
            <p>Ask your agent which flag prevents pnpm from updating the lockfile during installation. It can use these tools in sequence.</p>
            {docsTools.map(({ name, description, parameter, example }) => (
              <div key={name}>
                <h3><code>{name}</code></h3>
                <p>{description}</p>
                <pre>{JSON.stringify({ [parameter]: example })}</pre>
              </div>
            ))}
            <p>To inspect the JSON responses yourself, try the <a href="/developers">pnpm API sandbox</a>.</p>
          </section>
        </div>
      </main>
    </div>
  )
}
