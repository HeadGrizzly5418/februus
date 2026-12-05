import type { AgentMode } from '../types'
import { looksLikeBrokenToolXml } from '../lib/xmlToolFallback'

export const MAX_EMPTY_AGENT_ROUNDS = 5

/** Тулзы, которые считаются "исследованием" — list/read/find/search. */
const EXPLORE_TOOLS = new Set([
  'list_files',
  'list',
  'read_file',
  'read',
  'find_files',
  'search_workspace',
  'search',
  'find_symbol',
  'graph_query',
])

/** Тулзы, которые считаются прогрессом — пишут/меняют/запускают. */
const MUTATE_TOOLS = new Set([
  'write_file',
  'create',
  'str_replace',
  'edit',
  'delete_path',
  'delete',
  'run_command',
  'shell',
  'open_url',
  'finish_task',
  'finish',
])

/**
 * Если подряд идёт `MAX_CONSECUTIVE_EXPLORE` раундов чистого exploration
 * (list/read/find/search) без единой мутации — это doom loop.
 * Жёстко обрываем, чтобы модель не тратила бюджет на одно и то же.
 * ВАЖНО: не считаем finish_task за explore (даже если другие классификаторы спорят).
 */
export const MAX_CONSECUTIVE_EXPLORE = 6

export interface ContinueGateParams {
  mode: AgentMode
  casualChat: boolean
  /** Один текстовый ответ без tool loop (вопросы, болтовня). */
  textOnlyTurn?: boolean
  toolFinished: boolean
  round: number
  maxRounds: number
  text: string
  toolCallsInRound: number
  emptyRounds: number
  /**
   * Имена тулов из последнего раунда (или аргументы если есть).
   * Используется для жёсткого обрыва doom-loop'а из N explore-тулов подряд.
   */
  toolNamesInRound?: string[]
}

export interface ContinueGateResult {
  shouldContinue: boolean
  emptyRounds: number
  consecutiveExplore: number
  /** Move visible assistant prose to a hidden message before the continue nudge. */
  shouldArchiveProse: boolean
}

/**
 * Decide whether the outer agent loop runs another round after finishReason=stop.
 *
 * `steps` from the AI SDK is always ≥1 after a successful call — use toolCallsInRound
 * and text instead (see casual-chat wipe bug: steps>0 was treated as "had work").
 */
export function evaluateContinueAfterStop(params: ContinueGateParams): ContinueGateResult {
  const base = {
    emptyRounds: params.emptyRounds,
    consecutiveExplore: 0,
    shouldArchiveProse: false,
  }

  if (params.toolFinished) return { ...base, shouldContinue: false }
  if (params.mode === 'plan') return { ...base, shouldContinue: false }
  if (params.round >= params.maxRounds) return { ...base, shouldContinue: false }
  if (params.casualChat || params.textOnlyTurn) return { ...base, shouldContinue: false }

  const hadToolWork = params.toolCallsInRound > 0
  const hasText = params.text.trim().length > 0
  const brokenToolMarkup = hasText && looksLikeBrokenToolXml(params.text)

  let emptyRounds = params.emptyRounds
  // Любой раунд без tool call в build-режиме считается пустым.
  // Текст без инструментов для build бесполезен (модель пишет прозу вместо finish_task).
  if (!hadToolWork || brokenToolMarkup) {
    emptyRounds++
    if (emptyRounds >= MAX_EMPTY_AGENT_ROUNDS) {
      return { shouldContinue: false, emptyRounds, consecutiveExplore: 0, shouldArchiveProse: false }
    }
  } else {
    emptyRounds = 0
  }

  // Doom-loop guard: если в этом раунде были ТОЛЬКО explore-тулы (read/list/find/search)
  // и ни одной мутации — инкрементим счётчик. Достигли порога → стоп.
  let consecutiveExplore = 0
  const names = params.toolNamesInRound ?? []
  if (names.length > 0) {
    const onlyExplore = names.every((n) => EXPLORE_TOOLS.has(n))
    const hasMutate = names.some((n) => MUTATE_TOOLS.has(n))
    if (onlyExplore && !hasMutate) {
      // Передаём через неявный канал — потребитель инкрементит сам.
      consecutiveExplore = 1
    }
  }

  return {
    shouldContinue: true,
    emptyRounds,
    consecutiveExplore,
    shouldArchiveProse: hasText && !brokenToolMarkup,
  }
}

/**
 * Doom-loop guard: проверяет, не превышен ли порог последовательных explore-раундов.
 * Возвращает true, если нужно принудительно остановить loop.
 *
 * @param consecutiveExplore текущий счётчик (начинается с 0)
 * @param toolNamesInRound имена тулов в текущем раунде
 */
export function shouldStopConsecutiveExplore(
  consecutiveExplore: number,
  toolNamesInRound: string[],
): { stop: boolean; next: number } {
  if (toolNamesInRound.length === 0) {
    return { stop: false, next: 0 }
  }
  const onlyExplore = toolNamesInRound.every((n) => EXPLORE_TOOLS.has(n))
  const hasMutate = toolNamesInRound.some((n) => MUTATE_TOOLS.has(n))
  const hasFinish = toolNamesInRound.some(
    (n) => n === 'finish_task' || n === 'finish',
  )
  if (hasFinish) return { stop: false, next: 0 }
  if (onlyExplore && !hasMutate) {
    const next = consecutiveExplore + 1
    if (next >= MAX_CONSECUTIVE_EXPLORE) {
      return { stop: true, next }
    }
    return { stop: false, next }
  }
  return { stop: false, next: 0 }
}
