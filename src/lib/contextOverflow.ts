/**
 * Context Overflow Detection — prevents wasted API calls when context is full.
 *
 * Inspired by opencode-dev's overflow.ts which checks token counts against
 * model limits before sending requests.
 */

import type { ProviderConfig, ChatMessage, Conversation } from '../types'
import { estimateTokens, getInputBudget } from '../utils'

/**
 * Thresholds for context overflow warnings:
 * - WARNING: 70% of budget used — show subtle indicator
 * - CRITICAL: 85% of budget used — show prominent warning
 * - OVERFLOW: 95% of budget used — block request, suggest summarization
 */
const WARNING_RATIO = 0.70
const CRITICAL_RATIO = 0.85
const OVERFLOW_RATIO = 0.95

export type OverflowLevel = 'ok' | 'warning' | 'critical' | 'overflow'

export interface OverflowCheck {
  level: OverflowLevel
  usedTokens: number
  budgetTokens: number
  percentage: number
  message: string
}

/**
 * Estimate total tokens in the conversation context.
 */
export function estimateContextTokens(
  systemPrompt: string,
  conversation: Conversation,
  newUserMessage: ChatMessage,
): number {
  let total = estimateTokens(systemPrompt)
  total += estimateTokens(newUserMessage.content)

  // Add conversation messages (skip summarized ones)
  const start = conversation.summarizedUpTo ?? 0
  const recent = conversation.messages.slice(start)
  for (const m of recent) {
    total += estimateTokens(m.content) + 4 // small role/format overhead
  }

  // Add summary if present
  if (conversation.summary) {
    total += estimateTokens(conversation.summary)
  }

  return total
}

/**
 * Check if context is approaching or exceeding the model's token limit.
 * Returns a detailed overflow check result.
 */
export function checkContextOverflow(
  systemPrompt: string,
  conversation: Conversation,
  newUserMessage: ChatMessage,
  provider: ProviderConfig,
): OverflowCheck {
  const budget = getInputBudget(provider.contextSize, provider.providerId)
  const used = estimateContextTokens(systemPrompt, conversation, newUserMessage)
  const percentage = Math.round((used / budget) * 100)

  let level: OverflowLevel = 'ok'
  let message = ''

  if (percentage >= OVERFLOW_RATIO * 100) {
    level = 'overflow'
    message = `⚠️ Контекст переполнен (${percentage}%). Модель не сможет обработать запрос. Рекомендация: начни новый чат или дождись автоматической компактификации.`
  } else if (percentage >= CRITICAL_RATIO * 100) {
    level = 'critical'
    message = `⚠️ Контекст почти полон (${percentage}%). Следующий запрос может вызвать ошибку.`
  } else if (percentage >= WARNING_RATIO * 100) {
    level = 'warning'
    message = `ℹ️ Контекст заполнен на ${percentage}%. Скоро потребуется компактификация.`
  }

  return {
    level,
    usedTokens: used,
    budgetTokens: budget,
    percentage,
    message,
  }
}

/**
 * Check if we should trigger auto-summarization.
 * Returns true when context exceeds the overflow threshold.
 */
export function shouldAutoSummarize(
  systemPrompt: string,
  conversation: Conversation,
  provider: ProviderConfig,
): boolean {
  const budget = getInputBudget(provider.contextSize, provider.providerId)
  const used = estimateContextTokens(systemPrompt, conversation, {
    id: '',
    role: 'user',
    content: '',
    createdAt: 0,
  })
  return used >= budget * OVERFLOW_RATIO
}

/**
 * Get a user-friendly status message for the current context usage.
 * Used in the UI to show a subtle indicator.
 */
export function getContextStatusText(
  systemPrompt: string,
  conversation: Conversation,
  provider: ProviderConfig,
): string | null {
  const budget = getInputBudget(provider.contextSize, provider.providerId)
  const used = estimateContextTokens(systemPrompt, conversation, {
    id: '',
    role: 'user',
    content: '',
    createdAt: 0,
  })
  const percentage = Math.round((used / budget) * 100)

  if (percentage >= 90) return `🔴 ${percentage}%`
  if (percentage >= 70) return `🟡 ${percentage}%`
  if (percentage >= 50) return `🟢 ${percentage}%`
  return null
}
