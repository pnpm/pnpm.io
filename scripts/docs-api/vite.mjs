import { pathToFileURL } from 'node:url'

// Use the source handler for development and the exact Vercel bundle in preview.
function middleware (load) {
  return async (req, res, next) => {
    const path = req.url.split('?')[0]
    if (path === '/.well-known/api-catalog') {
      res.setHeader('Content-Type', 'application/linkset+json')
      res.setHeader('Access-Control-Allow-Origin', '*')
    }
    if (path !== '/api' && !path.startsWith('/api/') && path !== '/mcp') return next()
    try {
      const { default: handler } = await load()
      await handler(req, res)
    } catch (error) {
      next(error)
    }
  }
}

export function docsApiPlugin () {
  return {
    name: 'pnpm-docs-api',
    configureServer (server) {
      server.middlewares.use(middleware(() => import('./index.mjs')))
    },
    configurePreviewServer (server) {
      // Vite otherwise serves the homepage shell for the extensionless URL.
      server.middlewares.use((req, res, next) => {
        const path = req.url.split('?')[0]
        if (path === '/developers' || path === '/developers/mcp') req.url = `${path}/index.html`
        next()
      })
      server.middlewares.use(middleware(() => import(pathToFileURL('api/index.mjs').href)))
    },
  }
}
