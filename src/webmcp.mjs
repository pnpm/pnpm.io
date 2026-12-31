import { docsTools, maxInputLength } from './docs-tools.mjs'

async function registerTool (tool) {
  if (document.modelContext?.registerTool) return document.modelContext.registerTool(tool)
  if (window.toolManager?.registerTool) return window.toolManager.registerTool(tool)
  return navigator.modelContext?.registerTool?.(tool)
}

export function registerDocsTools () {
  for (const { name, description, path, parameter, parameterDescription } of docsTools) {
    const inputSchema = {
      type: 'object',
      properties: { [parameter]: { type: 'string', description: parameterDescription, minLength: 1, maxLength: maxInputLength } },
      required: [parameter],
      additionalProperties: false,
    }
    const tool = {
      name,
      description,
      inputSchema,
      naturalLanguageProperties: { description, inputSchema },
      annotations: { readOnlyHint: true },
      async execute (args) {
        const value = args[parameter]
        if (typeof value !== 'string' || !value.trim() || value.length > maxInputLength) {
          throw new TypeError(`Invalid ${parameter}`)
        }
        const response = await fetch(`${path}?${new URLSearchParams({ [parameter]: value })}`)
        const result = await response.json()
        if (!response.ok) throw new Error(result.error)
        return result
      },
    }
    // An experimental browser API or duplicate registration during hot
    // reload must never prevent the site from starting.
    registerTool(tool).catch(console.warn)
  }
}
