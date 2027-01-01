import { Developers, McpGuide } from './developers'
import { sitePages } from './site-pages.mjs'

const projectPages = {
  '/about': (
    <>
      <p>pnpm is a free, open-source package manager for JavaScript projects. You can use it to install dependencies, run project scripts and publish packages. It works for a single application or a repository with many packages.</p>
      <h2>How pnpm saves disk space</h2>
      <p>If two projects use the same dependency, pnpm can reuse files from a shared store on your machine. Each project still has its own <code>node_modules</code> directory. The <a href="/motivation">guide to the pnpm store</a> explains how files are shared and how pnpm decides which dependencies a project can import.</p>
      <h2>Working across packages</h2>
      <p>A <a href="/workspaces">workspace</a> lets you install dependencies for multiple projects together. For example, a website and a component library can share a lockfile. You can <a href="/filtering">filter commands</a> to run tests for the library and the projects that depend on it.</p>
      <h2>Get involved</h2>
      <p>Start with the <a href="/installation">installation guide</a>, explore the <a href="https://github.com/pnpm/pnpm">source code on GitHub</a> or <a href="/contact">ask the community</a> about a change you’d like to make.</p>
    </>
  ),
  '/contact': (
    <>
      <p>The pnpm project uses GitHub for community support, bug reports and contributions. Choose a channel based on what you need. Discussions and issues are public, so remove credentials and private project details from examples and logs.</p>
      <h2>Ask a question</h2>
      <p>Search <a href="https://github.com/pnpm/pnpm/discussions">GitHub Discussions</a> for help with installation, configuration or workspaces. When starting a discussion, include your operating system, the output of <code>pnpm --version</code> and the command you’re trying to run.</p>
      <h2>Report a problem</h2>
      <p>For a reproducible CLI bug, <a href="https://github.com/pnpm/pnpm/issues/new/choose">open a pnpm issue</a> with a small example and the expected and actual results. For a broken link or a problem with this site, <a href="https://github.com/pnpm/pnpm.io/issues">report a website issue</a> and include the page URL.</p>
      <h2>Report a security vulnerability</h2>
      <p>Follow the <a href="https://github.com/pnpm/pnpm/security/policy">security policy</a> to submit a private report. Keep vulnerability details out of public issues and discussions.</p>
    </>
  ),
  '/privacy': (
    <>
      <p>This page covers visits to pnpm.io and requests to its documentation tools. You can read the documentation and use the public API without signing in.</p>
      <h2>Browser storage</h2>
      <p>When you choose light or dark mode, the site saves that preference in your browser’s local storage. The search box can also save recent searches and favorites. You can clear this information by deleting site data for pnpm.io in your browser.</p>
      <h2>Hosting and analytics</h2>
      <p><a href="https://vercel.com/legal/privacy-notice">Vercel</a> hosts the site and receives web requests, including your IP address and the requested URL. The site uses <a href="https://policies.google.com/technologies/partner-sites">Google Analytics</a> to measure page visits. Google may set or read cookies. You can manage cookies in your browser settings.</p>
      <h2>Search and documentation tools</h2>
      <p>When you search the site, your browser sends the query to <a href="https://www.algolia.com/policies/privacy">Algolia DocSearch</a>. The homepage also requests repository statistics from <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">GitHub</a>.</p>
      <p>The <a href="/developers">documentation API</a> and MCP server receive the search phrase or page ID you submit. API queries can appear in URLs and browser history. Keep credentials, private code and personal information out of searches and tool inputs.</p>
    </>
  ),
}

export function SitePage ({ path }: { path: keyof typeof sitePages }) {
  if (path === '/developers') return <Developers />
  if (path === '/developers/mcp') return <McpGuide />
  return (
    <div className="developers project-page">
      <nav aria-label="Project">
        <a href="/"><img src="/img/logos/pnpm-standard-no-text.svg" alt="" width="32" height="32" />pnpm</a>
        <a href="/about">About</a>
        <a href="/contact">Contact</a>
        <a href="/privacy">Privacy</a>
      </nav>
      <main>
        <h1>{sitePages[path].title}</h1>
        {projectPages[path]}
      </main>
    </div>
  )
}
