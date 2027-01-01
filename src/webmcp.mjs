import { docsTools, maxInputLength } from './docs-tools.mjs'

async function request (path, parameter, value) {
  if (typeof value !== 'string' || !value.trim() || value.length > maxInputLength) {
    throw new TypeError(`Invalid ${parameter}`)
  }
  const response = await fetch(`${path}?${new URLSearchParams({ [parameter]: value })}`)
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

// Isolate each experimental API call so a duplicate registration or a rejected
// promise cannot prevent the next tool or the site itself from loading.
async function register (callback) {
  try {
    await callback()
  } catch (error) {
    console.warn(error)
  }
}

export function registerDocsTools () {
  // Keep the complete tool definitions visible to static WebMCP readers.
  if (document.modelContext?.registerTool) {
    register(() => document.modelContext.registerTool({
      name: 'search_pnpm_docs',
      description: 'Search current English pnpm documentation by phrase, command or setting. Returns up to 10 page IDs, titles and URLs.',
      inputSchema: {
        type: 'object',
        properties: { q: { type: 'string', description: 'Case-insensitive phrase such as frozen-lockfile.', minLength: 1, maxLength: 128 } },
        required: ['q'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute ({ q }) { return request('/api/v1/docs', 'q', q) },
    }))
    register(() => document.modelContext.registerTool({
      name: 'get_pnpm_doc',
      description: 'Read a current English pnpm documentation page as Markdown using an ID from search, such as cli/install.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string', description: 'Page ID from search_pnpm_docs, such as cli/install.', minLength: 1, maxLength: 128 } },
        required: ['id'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute ({ id }) { return request('/api/v1/doc', 'id', id) },
    }))
    return
  }

  const context = window.toolManager?.registerTool ? window.toolManager : navigator.modelContext
  if (!context?.registerTool) return
  for (const { name, description, path, parameter, parameterDescription } of docsTools) {
    const inputSchema = {
      type: 'object',
      properties: { [parameter]: { type: 'string', description: parameterDescription, minLength: 1, maxLength: maxInputLength } },
      required: [parameter],
      additionalProperties: false,
    }
    register(() => context.registerTool({
      name, description, inputSchema,
      naturalLanguageProperties: { description, inputSchema },
      annotations: { readOnlyHint: true },
      execute: args => request(path, parameter, args[parameter]),
    }))
  }
}
