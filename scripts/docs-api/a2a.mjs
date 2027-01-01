import { AgentCard, Message } from '@a2a-js/sdk'
import { AgentEvent, DefaultRequestHandler, InMemoryTaskStore, JsonRpcTransportHandler, ServerCallContext } from '@a2a-js/sdk/server'
import {
  ContentTypeNotSupportedError, PushNotificationNotSupportedError, RequestMalformedError,
  UnsupportedOperationError, VersionNotSupportedError,
} from '@a2a-js/sdk/errors'
import card from '../../static/.well-known/agent-card.json' with { type: 'json' }
import { maxInputLength } from '../../src/docs-tools.mjs'

const agent = AgentCard.fromJSON(card)
const [{ protocolVersion }] = agent.supportedInterfaces

function lookup (text, operations) {
  const request = text.trim()
  const read = /^read\s+(.+)$/is.exec(request)
  const value = read ? read[1] : request
  if (!value || value.length > maxInputLength) {
    return { error: `Send a search phrase or page ID of 1 to ${maxInputLength} characters.` }
  }
  if (!read) return operations.search_pnpm_docs(value)
  return operations.get_pnpm_doc(value) ?? { error: 'Unknown page ID. Search for a command or setting first.' }
}

export async function handleA2a (body, version, operations) {
  function failure (error) {
    return { jsonrpc: '2.0', id: body?.id ?? null, error: JsonRpcTransportHandler.mapToJSONRPCError(error) }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return failure(new RequestMalformedError('Expected a JSON-RPC request object.'))
  }
  if (version && version !== protocolVersion) return failure(new VersionNotSupportedError('Use A2A 1.0.'))
  if (body.method === 'SendStreamingMessage' || body.method === 'SubscribeToTask') {
    return failure(new UnsupportedOperationError('This agent returns a single message.'))
  }
  if (body.method === 'SendMessage') {
    const { message, configuration } = body.params ?? {}
    if (configuration?.taskPushNotificationConfig) return failure(new PushNotificationNotSupportedError())
    if (message?.role !== 'ROLE_USER' || !Array.isArray(message.parts) || message.parts.length !== 1) {
      return failure(new RequestMalformedError('Send a user message with one text part.'))
    }
    const [part] = message.parts
    if (typeof part?.text !== 'string' || 'data' in part || 'url' in part || 'raw' in part ||
        (part.mediaType && part.mediaType !== 'text/plain')) {
      return failure(new ContentTypeNotSupportedError('Only plain text is supported.'))
    }
  }

  // Each lookup completes in the request. No task or conversation state is shared.
  const handler = new DefaultRequestHandler(agent, new InMemoryTaskStore(), {
    async execute ({ userMessage, contextId }, bus) {
      const result = lookup(userMessage.parts[0].content.value, operations)
      bus.publish(AgentEvent.message(Message.fromJSON({
        role: 'ROLE_AGENT', messageId: crypto.randomUUID(), contextId,
        parts: [{ mediaType: 'application/json', data: result }],
      })))
      bus.finished()
    },
    async cancelTask () { throw new UnsupportedOperationError() },
  })
  const transport = new JsonRpcTransportHandler(handler)
  return transport.handle(body, new ServerCallContext({ requestedVersion: protocolVersion }))
}
