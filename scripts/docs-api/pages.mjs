import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { preprocessDocusaurusMarkdown, splitFrontMatter } from '@pnpm/website.docs.docs-builder'
import { currentDocsVersion } from '../docs-sources.mjs'

// Only published pages are indexed. Inline the same MDX partials as the site
// so e.g. shared CLI flags are available without reading any files at runtime.
export function readPages () {
  const root = path.resolve('docs')
  const pages = []
  for (const file of readdirSync(root, { recursive: true }).sort()) {
    if (!/\.mdx?$/.test(file) || path.basename(file).startsWith('_')) continue
    const { frontMatter, body } = splitFrontMatter(readFileSync(path.join(root, file), 'utf8'))
    const dir = path.dirname(file)
    const id = path.join(dir, frontMatter.id ?? path.parse(file).name).split(path.sep).join('/')
    const { markdown } = preprocessDocusaurusMarkdown(body, {
      loadPartial: (relative) => readFileSync(path.join(root, dir, relative), 'utf8'),
    })
    pages.push({ id, title: frontMatter.title ?? id, url: `https://pnpm.io/${id}`, version: currentDocsVersion, markdown: markdown.trim() })
  }
  return pages
}
