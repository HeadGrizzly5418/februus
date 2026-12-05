import type { AgentMode, AgentStep } from '../types'
import { useStore } from '../store'

/** Append assistant tool_call + tool result as an adjacent pair for provider history. */
export function appendToolTurn(
  conversationId: string,
  mode: AgentMode,
  toolCallId: string,
  toolName: string,
  args: Record<string, unknown>,
  observation: string,
  step?: AgentStep,
): string {
  const toolMsgId = crypto.randomUUID()

  useStore.getState().appendMessage(conversationId, {
    id: crypto.randomUUID(),
    role: 'assistant',
    content: '',
    toolCalls: [{ id: toolCallId, name: toolName, args }],
    createdAt: Date.now(),
    mode,
    hidden: true,
  })

  useStore.getState().appendMessage(conversationId, {
    id: toolMsgId,
    role: 'tool',
    content: observation,
    createdAt: Date.now(),
    mode,
    step,
    toolCallId,
    toolName,
  })

  return toolMsgId
}

/**
 * Plain chat history for models without OpenAI tool API (Gemma 4 on Ollama).
 * Ollama ignores role=tool when tools=[] — results must be user messages.
 */
export function appendPlainToolTurn(
  conversationId: string,
  mode: AgentMode,
  toolName: string,
  observation: string,
  step?: AgentStep,
): string {
  const toolMsgId = crypto.randomUUID()
  useStore.getState().appendMessage(conversationId, {
    id: toolMsgId,
    role: 'user',
    content: `[${toolName} result]\n${observation}`,
    createdAt: Date.now(),
    mode,
    hidden: true,
    step,
    toolName,
  })
  return toolMsgId
}
