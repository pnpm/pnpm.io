import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { readPages } from './pages.mjs'

// Ship one self-contained Node function alongside the static site. The
// deploy job doesn't need node_modules or access to the Markdown sources.
export async function buildDocsApi (outDir) {
  await build({
    configFile: false,
    publicDir: false,
    ssr: { noExternal: true },
    define: { __PNPM_DOCS__: readPages() },
    build: {
      ssr: path.resolve('scripts/docs-api/bundle.mjs'),
      outDir,
      emptyOutDir: false,
      minify: true,
      rolldownOptions: { output: { entryFileNames: 'index.mjs', codeSplitting: false } },
    },
  })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildDocsApi('api')
}
