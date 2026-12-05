/**
 * Classifier роль — определяет сложность задачи.
 *
 * Requirements 5.1, 5.2
 *
 * Возвращает `simple` (одна модель, один шаг) или `complex` (нужен Planner).
 */

export type ClassifierResult = 'simple' | 'complex'

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

export const CLASSIFIER_SYSTEM_PROMPT = `You are a task complexity classifier for a code assistant.
Analyze the user's request and respond with EXACTLY one word:
- "simple" — if the task can be done in a single code change (one file, straightforward edit)
- "complex" — if the task requires multiple files, architectural decisions, or multiple steps

Respond with only "simple" or "complex". No explanation.`

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/**
 * Parses the model's response into a ClassifierResult.
 * Defaults to 'complex' if the response is ambiguous.
 */
export function parseClassifierResponse(response: string): ClassifierResult {
  const normalized = response.trim().toLowerCase()
  if (normalized.startsWith('simple')) return 'simple'
  if (normalized.startsWith('complex')) return 'complex'
  // Default to complex to be safe.
  return 'complex'
}
