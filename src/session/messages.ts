import type { CoreMessage } from 'ai'
import type { ChatMessage } from '../types'

type ToolCallPart = {
  type: 'tool-call'
  toolCallId: string
  toolName: string
  args: Record<string, unknown>
}

type ToolResultPart = {
  type: 'tool-result'
  toolCallId: string
  toolName: string
  result: unknown
}

type TextPart = { type: 'text'; text: string }

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

function isToolCallPart(p: unknown): p is ToolCallPart {
  return isRecord(p) && p.type === 'tool-call' && typeof p.toolCallId === 'string'
}

function isToolResultPart(p: unknown): p is ToolResultPart {
  return isRecord(p) && p.type === 'tool-result' && typeof p.toolCallId === 'string'
}

function isTextPart(p: unknown): p is TextPart {
  return isRecord(p) && p.type === 'text' && typeof p.text === 'string'
}

function assistantToolCallParts(m: CoreMessage): ToolCallPart[] {
  if (m.role !== 'assistant' || !Array.isArray(m.content)) return []
  return m.content.filter(isToolCallPart)
}

function toolResultParts(m: CoreMessage): ToolResultPart[] {
  if (m.role !== 'tool' || !Array.isArray(m.content)) return []
  return m.content.filter(isToolResultPart)
}

function assistantHasToolCalls(m: CoreMessage | undefined): boolean {
  return !!m && m.role === 'assistant' && assistantToolCallParts(m).length > 0
}

function orphanToolToUser(out: CoreMessage[], m: CoreMessage): void {
  if (m.role !== 'tool') return
  const parts = toolResultParts(m)
  const text =
    parts.map((p) => String(p.result ?? '')).join('\n\n') ||
    (typeof m.content === 'string' ? m.content : '')
  if (text.trim()) {
    out.push({ role: 'user', content: `[tool result]\n${text.trim()}` })
  }
}

/** Tool results without a preceding assistant tool_calls turn break OpenAI/DeepSeek APIs. */
function stripOrphanToolMessages(messages: CoreMessage[]): CoreMessage[] {
  const out: CoreMessage[] = []
  let lastAssistantWithCalls: CoreMessage | undefined
  for (const m of messages) {
    if (m.role === 'assistant') {
      out.push(m)
      lastAssistantWithCalls = assistantHasToolCalls(m) ? m : undefined
      continue
    }
    if (m.role === 'tool') {
      if (lastAssistantWithCalls) out.push(m)
      else orphanToolToUser(out, m)
      continue
    }
    out.push(m)
    lastAssistantWithCalls = undefined
  }
  return out
}

/** Merge parallel tool-call assistant turns and ensure each call has a result. */
export function repairCoreMessages(messages: CoreMessage[]): CoreMessage[] {
  const out: CoreMessage[] = []
  let i = 0

  while (i < messages.length) {
    const calls = assistantToolCallParts(messages[i])
    if (calls.length === 0) {
      const m = messages[i]
      if (m.role === 'tool') orphanToolToUser(out, m)
      else out.push(m)
      i++
      continue
    }

    const textParts: TextPart[] = []
    const callParts: ToolCallPart[] = []
    let j = i
    while (j < messages.length) {
      const batchCalls = assistantToolCallParts(messages[j])
      if (batchCalls.length === 0) break
      if (Array.isArray(messages[j].content)) {
        for (const part of messages[j].content) {
          if (isTextPart(part)) textParts.push(part)
          if (isToolCallPart(part)) callParts.push(part)
        }
      }
      j++
    }

    out.push({
      role: 'assistant',
      content: [...textParts, ...callParts],
    })

    const pending = new Map(callParts.map((c) => [c.toolCallId, c]))
    while (pending.size > 0 && j < messages.length) {
      const results = toolResultParts(messages[j])
      const matched = results.filter((r) => pending.has(r.toolCallId))
      if (matched.length === 0) break

      const merged = new Map<string, ToolResultPart>()
      for (const r of matched) {
        const prev = merged.get(r.toolCallId)
        if (!prev) {
          merged.set(r.toolCallId, r)
          continue
        }
        const a = String(prev.result ?? '')
        const b = String(r.result ?? '')
        merged.set(r.toolCallId, {
          ...prev,
          result: a && b ? `${a}\n\n${b}` : a || b,
        })
      }

      for (const [id, result] of merged) {
        out.push({
          role: 'tool',
          content: [result],
        })
        pending.delete(id)
      }
      j++
    }

    for (const [id, call] of pending) {
      out.push({
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: id,
            toolName: call.toolName,
            result: '[Tool execution did not complete]',
          },
        ],
      })
    }

    i = j
  }

  return stripOrphanToolMessages(out)
}

/** Februus store messages → AI SDK CoreMessage[] (OpenCode MessageV2.toModelMessages). */
export function toCoreMessages(messages: ChatMessage[]): CoreMessage[] {
  const out: CoreMessage[] = []

  for (const m of messages) {
    // hidden = UI-only; model still needs nudges and tool-call pairs
    if (m.role === 'system') {
      if (m.content?.trim()) out.push({ role: 'system', content: m.content })
      continue
    }
    if (m.role === 'user') {
      if (m.content?.trim()) out.push({ role: 'user', content: m.content })
      continue
    }
    if (m.role === 'assistant') {
      if (m.toolCalls?.length) {
        out.push({
          role: 'assistant',
          content: [
            ...(m.content?.trim() ? [{ type: 'text' as const, text: m.content }] : []),
            ...m.toolCalls.map((tc) => ({
              type: 'tool-call' as const,
              toolCallId: tc.id,
              toolName: tc.name,
              args: tc.args,
            })),
          ],
        })
        continue
      }
      if (m.content?.trim()) out.push({ role: 'assistant', content: m.content })
      continue
    }
    if (m.role === 'tool') {
      if (!m.toolCallId) {
        if (m.content?.trim()) {
          out.push({ role: 'user', content: `[tool result]\n${m.content}` })
        }
        continue
      }

      const id = m.toolCallId
      const toolName = m.toolName ?? m.step?.kind ?? 'tool'

      out.push({
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: id,
            toolName,
            result: m.content,
          },
        ],
      })
    }
  }

  return repairCoreMessages(out)
}
