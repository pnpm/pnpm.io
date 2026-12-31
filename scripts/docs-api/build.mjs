import path from 'node:path'
import { build, normalizePath } from 'vite'
import { readPages } from './pages.mjs'

// Ship one self-contained Node function alongside the static site. The
// deploy job doesn't need node_modules or access to the Markdown sources.
const pages = readPages()
await build({
  configFile: false,
  publicDir: false,
  ssr: { noExternal: true },
  plugins: [{
    name: 'pnpm-docs-snapshot',
    load (id) {
      if (id === normalizePath(path.resolve('scripts/docs-api/pages.mjs'))) {
        return `export const readPages = () => ${JSON.stringify(pages)}`
      }
    },
  }],
  build: {
    ssr: path.resolve('scripts/docs-api/index.mjs'),
    outDir: 'api',
    emptyOutDir: false,
    minify: true,
    rolldownOptions: { output: { entryFileNames: 'index.mjs', codeSplitting: false } },
  },
})
