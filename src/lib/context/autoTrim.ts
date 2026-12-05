/**
 * Context_AutoTrim — автоматический тримминг секций системного промпта
 * при переполнении контекста.
 *
 * Вместо жёсткой ошибки (как было раньше), урезает менее важные секции
 * по порядку приоритетов:
 *
 * 1. skills — самая низкая приоритет (релевантные, но не критичные)
 * 2. rules — medium приоритет (always-follow guidelines)
 * 3. instructions — medium приоритет (AGENTS.md/CLAUDE.md)
 * 4. memory — высокий приоритет (4-layer recall)
 * 5. systemPrompt — НИКОГДА не урезается (базовые инструкции агента)
 * 6. toolHint — НИКОГДА не урезается (формат tool-calling)
 *
 * Порядок урезания: сначала skills (с конца), потом rules, потом instructions.
 */

import { estimateTokens, getInputBudget } from '../../utils'

export interface AutoTrimInput {
  /** Секция memory (4-layer recall). */
  memorySection: string
  /** Секция skills (matched by relevance). */
  skillSection: string
  /** Секция rules (always-follow guidelines). */
  rulesSection: string
  /** Секция instructions (AGENTS.md/CLAUDE.md). */
  instructionsSection: string
  /** Базовый системный промпт (никогда не урезается). */
  baseSystemPrompt: string
  /** Tool hints (никогда не урезается). */
  toolHint: string
  /** Провайдер для расчёта бюджета. */
  providerId: string
  /** Размер контекстного окна. */
  contextSize: number
}

export interface AutoTrimResult {
  /** Итоговый системный промпт (все секции собраны). */
  finalSystemPrompt: string
  /** Что было обрезано (для UI feedback). */
  trimmed: {
    skills: number
    rules: number
    instructions: number
  }
  /** Общее количество удалённых токенов. */
  totalRemoved: number
}

/**
 * Проверяет, не переполнен ли контекст после сборки.
 * Если да — урезает секции по приоритетам.
 */
export function autoTrimContext(input: AutoTrimInput): AutoTrimResult {
  const budget = getInputBudget(input.contextSize, input.providerId)

  // Собираем полный системный промпт
  const fullPrompt = [
    input.memorySection,
    input.skillSection,
    input.instructionsSection,
    input.rulesSection,
    input.baseSystemPrompt,
    input.toolHint,
  ]
    .filter((s) => s && s.trim().length > 0)
    .join('\n\n')

  const usedTokens = estimateTokens(fullPrompt)

  // Если помещается — ничего не урезаем
  if (usedTokens <= budget) {
    return {
      finalSystemPrompt: fullPrompt,
      trimmed: { skills: 0, rules: 0, instructions: 0 },
      totalRemoved: 0,
    }
  }

  // Вычисляем сколько нужно убрать
  const excess = usedTokens - budget
  let remainingExcess = excess

  let skills = input.skillSection
  let rules = input.rulesSection
  let instructions = input.instructionsSection

  const trimmed = { skills: 0, rules: 0, instructions: 0 }

  // Шаг 1: Урезаем skills (с конца, по предложениям)
  if (remainingExcess > 0 && skills) {
    const { text, removed } = trimBySentences(skills, remainingExcess)
    skills = text
    trimmed.skills = removed
    remainingExcess -= removed
  }

  // Шаг 2: Урезаем rules (с конца, по блокам)
  if (remainingExcess > 0 && rules) {
    const { text, removed } = trimByBlocks(rules, remainingExcess)
    rules = text
    trimmed.rules = removed
    remainingExcess -= removed
  }

  // Шаг 3: Урезаем instructions (с конца, по абзацам)
  if (remainingExcess > 0 && instructions) {
    const { text, removed } = trimByParagraphs(instructions, remainingExcess)
    instructions = text
    trimmed.instructions = removed
    remainingExcess -= removed
  }

  const finalSystemPrompt = [
    input.memorySection,
    skills,
    instructions,
    rules,
    input.baseSystemPrompt,
    input.toolHint,
  ]
    .filter((s) => s && s.trim().length > 0)
    .join('\n\n')

  return {
    finalSystemPrompt,
    trimmed,
    totalRemoved: excess - Math.max(0, remainingExcess),
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Урезает текст по предложениям (с конца), убирая лишние токены.
 */
function trimBySentences(text: string, tokensToRemove: number): { text: string; removed: number } {
  const sentences = text.split(/(?<=[.!?])\s+/)
  let result = sentences
  let removedTokens = 0

  while (result.length > 1 && removedTokens < tokensToRemove) {
    const removed = result.pop()!
    removedTokens += estimateTokens(removed)
  }

  return { text: result.join(' '), removed: removedTokens }
}

/**
 * Урезает текст по блокам (разделённым пустыми строками, с конца).
 */
function trimByBlocks(text: string, tokensToRemove: number): { text: string; removed: number } {
  const blocks = text.split(/\n\s*\n/)
  let result = blocks
  let removedTokens = 0

  while (result.length > 1 && removedTokens < tokensToRemove) {
    const removed = result.pop()!
    removedTokens += estimateTokens(removed)
  }

  return { text: result.join('\n\n'), removed: removedTokens }
}

/**
 * Урезает текст по абзацам (с конца).
 */
function trimByParagraphs(text: string, tokensToRemove: number): { text: string; removed: number } {
  const paragraphs = text.split(/\n\n+/)
  let result = paragraphs
  let removedTokens = 0

  while (result.length > 1 && removedTokens < tokensToRemove) {
    const removed = result.pop()!
    removedTokens += estimateTokens(removed)
  }

  return { text: result.join('\n\n'), removed: removedTokens }
}
