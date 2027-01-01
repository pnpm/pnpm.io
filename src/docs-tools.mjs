// The same two operations are available over HTTP, MCP and in the browser.
export const docsTools = [
  {
    name: 'search_pnpm_docs',
    description: 'Search current English pnpm documentation by phrase, command or setting. Returns up to 10 page IDs, titles and URLs.',
    path: '/api/v1/docs',
    parameter: 'q',
    parameterDescription: 'Case-insensitive phrase such as frozen-lockfile.',
    example: 'frozen-lockfile',
  },
  {
    name: 'get_pnpm_doc',
    description: 'Read a current English pnpm documentation page as Markdown using an ID from search, such as cli/install.',
    path: '/api/v1/doc',
    parameter: 'id',
    parameterDescription: 'Page ID from search_pnpm_docs, such as cli/install.',
    example: 'cli/install',
  },
]

export const maxInputLength = 128
