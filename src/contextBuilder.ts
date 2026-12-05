import type { ChatMessage, Conversation, ProviderConfig } from './types'
import { defaultContextFor, estimateTokens, getInputBudget } from './utils'
import { streamChat } from './providers'

/**
 * How much of the input budget we are willing to fill before
 * we start dropping/summarizing older context.
 */
const HARD_CAP_RATIO = 0.95

/**
 * Maximum tokens of tool output to preserve in context.
 * When tool outputs exceed this, older tool outputs are truncated.
 * This mirrors opencode-dev's tool output pruning (40K token threshold).
 */
const TOOL_OUTPUT_PRUNE_THRESHOLD = 40000

/**
 * When pruning tool outputs, truncate each old tool output to this many tokens.
 * Keeps a brief stub so the model knows a tool was called.
 */
const TOOL_OUTPUT_PRUNE_STUB = 200

/** Build the actual message list to send, fitting the provider's input budget. */
export function buildContextWindow(
  systemPrompt: string,
  conversation: Conversation,
  newUserMessage: ChatMessage,
  provider: ProviderConfig,
): {
  messages: ChatMessage[]
  used: number
  budget: number
  truncated: boolean
  shouldSummarize: { older: ChatMessage[]; remaining: ChatMessage[] } | null
} {
  const budget = getInputBudget(provider.contextSize, provider.providerId)

  // System + summary first
  const sysParts: string[] = [systemPrompt]
  if (conversation.summary) {
    sysParts.push(
      `\n\n[Краткая память прошлых сообщений беседы]\n${conversation.summary}\n[Конец памяти]`,
    )
  }
  const sys: ChatMessage = {
    id: 'sys',
    role: 'system',
    content: sysParts.join(''),
    createdAt: Date.now(),
  }

  // Skip messages already absorbed in summary
  const start = conversation.summarizedUpTo ?? 0
  const recent = conversation.messages.slice(start)

  // Build from newest to oldest, stopping when budget is reached
  const reversed = [...recent].reverse()
  const kept: ChatMessage[] = []
  let used = estimateTokens(sys.content) + estimateTokens(newUserMessage.content)
  let truncated = false

  for (const m of reversed) {
    const cost = estimateTokens(m.content) + 4 // small role/format overhead
    if (used + cost > budget * HARD_CAP_RATIO) {
      truncated = true
      break
    }
    used += cost
    kept.push(m)
  }
  kept.reverse()

  // Tool output pruning: if tool outputs exceed threshold, truncate older ones.
  // This mirrors opencode-dev's behavior where old tool outputs are erased
  // to make room for recent conversation while preserving the model's awareness
  // that tools were called.
  let toolOutputTokens = 0
  for (let i = 0; i < kept.length; i++) {
    const m = kept[i]
    if (m.role === 'tool' && m.step) {
      const cost = estimateTokens(m.content)
      toolOutputTokens += cost
      if (toolOutputTokens > TOOL_OUTPUT_PRUNE_THRESHOLD) {
        // Truncate this tool output to a brief stub
        const step = m.step
        const kind = step.kind
        let stub = `[tool output pruned — ${kind}`
        if (kind === 'read' && 'path' in step) stub += ` ${step.path}`
        if (kind === 'search' && 'query' in step) stub += ` "${step.query}"`
        if (kind === 'edit' && 'path' in step) stub += ` ${step.path}`
        if (kind === 'create' && 'path' in step) stub += ` ${step.path}`
        stub += ']'
        const savedTokens = cost - TOOL_OUTPUT_PRUNE_STUB
        if (savedTokens > 0) {
          kept[i] = { ...m, content: stub }
          used -= savedTokens
        }
      }
    }
  }

  // If we had to truncate AND have enough older messages, request summarization
  let shouldSummarize: { older: ChatMessage[]; remaining: ChatMessage[] } | null = null
  if (truncated) {
    const droppedCount = recent.length - kept.length
    if (droppedCount >= 4) {
      const older = recent.slice(0, droppedCount)
      shouldSummarize = { older, remaining: kept }
    }
  }

  const messages: ChatMessage[] = [sys, ...kept, newUserMessage]
  return { messages, used, budget, truncated, shouldSummarize }
}

/**
 * Ask the provider to compress old messages into a short memory note.
 * Returns the text or null on failure.
 */
export async function summarizeMessages(
  provider: ProviderConfig,
  previousSummary: string | undefined,
  older: ChatMessage[],
  signal?: AbortSignal,
): Promise<string | null> {
  const sys: ChatMessage = {
    id: 'sum-sys',
    role: 'system',
    content:
      'Ты собираешь компактную память чата. Сохрани имена, цели пользователя, важные факты, принятые решения, упомянутые файлы/функции, нерешённые задачи. Пиши на русском, до 350 слов, маркированным списком, без воды и без кода.',
    createdAt: Date.now(),
  }
  const user: ChatMessage = {
    id: 'sum-usr',
    role: 'user',
    content:
      (previousSummary
        ? `Предыдущая память:\n${previousSummary}\n\n---\n\n`
        : '') +
      `Новые сообщения для добавления в память:\n\n` +
      older
        .map(
          (m) =>
            `[${m.role}${m.mode ? ` · ${m.mode}` : ''}]\n${m.content.slice(0, 4000)}`,
        )
        .join('\n\n'),
    createdAt: Date.now(),
  }

  let acc = ''
  return await new Promise<string | null>((resolve) => {
    let done = false
    streamChat(provider, [sys, user], {
      onDelta: (t) => {
        acc += t
      },
      onDone: () => {
        if (done) return
        done = true
        resolve(acc.trim() || null)
      },
      onError: () => {
        if (done) return
        done = true
        resolve(null)
      },
      signal,
    })
  })
}

/** Casual chat («привет», Q&A): keep recent user/assistant turns only — no tool noise. */
export function trimMessagesForCasualChat(messages: ChatMessage[]): ChatMessage[] {
  return messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.hidden)
    .slice(-6)
}

/** If trim cut off hidden assistant before tool results, prepend the missing pair head. */
function extendTrimmedToolPairs(all: ChatMessage[], trimmed: ChatMessage[]): ChatMessage[] {
  if (trimmed.length === 0) return trimmed
  let idx = all.indexOf(trimmed[0])
  if (idx < 0) return trimmed.slice(-24)
  let out = trimmed
  while (out[0]?.role === 'tool' && idx > 0) {
    const prev = all[idx - 1]
    if (prev.role === 'assistant' && prev.toolCalls?.length) {
      out = [prev, ...out]
      idx--
    } else {
      break
    }
  }
  return out.slice(-24)
}

/** Узкая задача (start.bat, фикс ошибок): последний user-turn + недавние шаги.
 *  Hidden assistant+tool пары сохраняем — иначе API 400 (orphan tool messages). */
export function trimMessagesForFocusedTask(messages: ChatMessage[]): ChatMessage[] {
  let lastUser = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') {
      lastUser = i
      break
    }
  }
  if (lastUser < 0) return messages.slice(-12)
  const start = Math.max(0, lastUser - 1)
  return extendTrimmedToolPairs(messages, messages.slice(start))
}

export function totalConversationTokens(conv: Conversation): number {
  let t = 0
  if (conv.summary) t += estimateTokens(conv.summary)
  for (const m of conv.messages) t += estimateTokens(m.content) + 4
  return t
}

export function effectiveBudget(provider: ProviderConfig | undefined): number {
  if (!provider) return 0
  return getInputBudget(provider.contextSize, provider.providerId)
}

export function effectiveTotalContext(provider: ProviderConfig | undefined): number {
  if (!provider) return 0
  return provider.contextSize ?? defaultContextFor(provider.providerId)
}
