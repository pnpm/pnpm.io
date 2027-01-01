// Server-side rendering of the pages the docs plugin doesn't pre-render: the
// homepage, standalone pages and /benchmarks. scripts/postbuild.mjs bundles it and puts
// the markup into their HTML files, for search engines and a first paint; the
// app then renders over it in the browser.
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import { PnpmTheme } from '@pnpm/design.pnpm-theme'
import { Homepage } from '@pnpm/website.pages.homepage'
import { BenchmarksPage } from '@pnpm/website.pages.benchmarks-page'
import { SitePage } from '../../src/site-page'
import type { sitePages } from '../../src/site-pages.mjs'

type PageProps =
  | { page: 'site', path: keyof typeof sitePages }
  | { page: 'home', basePath: string, messages?: Record<string, string> }
  | { page: 'benchmarks', data?: unknown }

export function render (location: string, props: PageProps): string {
  return renderToString(
    <StaticRouter location={location}>
      <PnpmTheme>
        {props.page === 'home' && <Homepage basePath={props.basePath} messages={props.messages} />}
        {props.page === 'benchmarks' && <BenchmarksPage data={props.data as never} />}
        {props.page === 'site' && <SitePage path={props.path} />}
      </PnpmTheme>
    </StaticRouter>
  )
}
