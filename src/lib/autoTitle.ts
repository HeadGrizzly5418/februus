/**
 * Auto-Title Generation — generates conversation titles from first user message.
 *
 * Inspired by opencode-dev's title agent which generates brief titles
 * to help users find conversations later.
 */

import type { ProviderConfig } from '../types'
import { streamChat } from '../providers'

/**
 * Generate a brief title from the first user message.
 * Uses the same LLM provider but with a simple prompt.
 *
 * Rules (from opencode-dev's title.txt):
 * - Single line, ≤50 characters
 * - Same language as user message
 * - No explanations, just the title
 * - Focus on main topic/question
 * - Keep technical terms, filenames
 */
export async function generateTitle(
  userMessage: string,
  provider: ProviderConfig,
  signal?: AbortSignal,
): Promise<string> {
  if (!userMessage || userMessage.trim().length === 0) {
    return 'Новый чат'
  }

  // For very short messages, use simple heuristics
  const short = userMessage.trim()
  if (short.length <= 10) {
    return short.charAt(0).toUpperCase() + short.slice(1)
  }

  const systemPrompt = `You are a title generator. Output ONLY a thread title. Nothing else.

Rules:
- Single line, ≤50 characters
- Same language as the user message
- No explanations, just the title
- Focus on main topic/question
- Keep technical terms, filenames
- Never include tool names
- Never respond to questions, just generate a title`

  let title = ''

  try {
    await streamChat(
      provider,
      [
        { id: 'sys', role: 'system', content: systemPrompt, createdAt: 0 },
        { id: 'user', role: 'user', content: short, createdAt: 0 },
      ],
      {
        onDelta: (t) => {
          title += t
        },
        onDone: () => {},
        onError: () => {
          // On error, fall back to heuristic
          title = ''
        },
        signal,
      },
      { temperature: 0.5 },
    )
  } catch {
    // On any error, fall back to heuristic
    title = ''
  }

  // Clean up the title
  const cleaned = title
    .replace(/["'`]/g, '')
    .replace(/\n/g, ' ')
    .trim()
    .slice(0, 50)

  if (cleaned.length > 3) {
    return cleaned
  }

  // Fallback: use first ~50 chars of user message
  return short.slice(0, 50)
}

/**
 * Quick heuristic title generation (no LLM call).
 * Used as fallback when LLM is unavailable.
 */
export function heuristicTitle(userMessage: string): string {
  if (!userMessage || userMessage.trim().length === 0) {
    return 'Новый чат'
  }

  const msg = userMessage.trim()

  // Extract first meaningful line
  const firstLine = msg.split('\n')[0].trim()

  // Truncate to 50 chars
  if (firstLine.length <= 50) {
    return firstLine
  }

  // Try to cut at word boundary
  const truncated = firstLine.slice(0, 47)
  const lastSpace = truncated.lastIndexOf(' ')
  if (lastSpace > 20) {
    return truncated.slice(0, lastSpace) + '...'
  }

  return truncated + '...'
}
