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

export function Developers () {
  return (
    <div className="developers">
      <nav aria-label="Developer portal">
        <a href="/"><img src="/img/logos/pnpm-standard-no-text.svg" alt="" width="32" height="32" />pnpm</a>
        <a href="/installation">Docs</a>
        <a href="/openapi.json">OpenAPI JSON</a>
      </nav>
      <main>
        <header>
          <strong>Developer portal</strong>
          <h1>pnpm documentation API</h1>
          <p>Search the current English docs and read pages as Markdown. All requests are read-only and require no API key.</p>
        </header>
        <div className="developer-columns">
          <div>
            <h2>REST quickstart</h2>
            <p>Find a command or setting. The API returns up to 10 matches with page IDs, titles, URLs and versions. Omit <code>q</code> to <a href="/api/docs">list every page</a>.</p>
            <pre>curl 'https://pnpm.io/api/docs?q=frozen-lockfile'</pre>
            <p>Pass a result’s <code>id</code> to get the full page in the <code>markdown</code> field.</p>
            <pre>curl 'https://pnpm.io/api/doc?id=cli/install'</pre>
            <p>Each parameter accepts up to {maxInputLength} characters. Invalid input returns HTTP 400. An unknown page ID returns HTTP 404.</p>
            <h2>Connect an agent</h2>
            <p>Add <code>https://pnpm.io/mcp</code> as a remote MCP server with Streamable HTTP transport. The <a href="/.well-known/mcp.json">server manifest</a> describes the connection.</p>
            <ul>
              {docsTools.map(({ name, parameter, example }) => (
                <li key={name}><code>{name}</code> with <code>{JSON.stringify({ [parameter]: example })}</code></li>
              ))}
            </ul>
            <p>Browsers with WebMCP support can use the same tools directly on pnpm.io.</p>
          </div>
          <Sandbox />
        </div>
      </main>
    </div>
  )
}
