/**
 * Progression store — XP, level, завершённые квесты.
 * Локальное состояние, сохраняется в localStorage.
 *
 * XP начисляется автоматически за события в store (project open, file create, etc.).
 * В Settings → Progression отображается прогресс и активные квесты.
 */
import { QUESTS, type Quest, type QuestEvent, levelTitle, xpForLevel } from './quests'

const LS_KEY = 'februus-progression-v1'

export interface ProgressionState {
  version: string
  totalXp: number
  /** Карта questId → { completedAt, xpAwarded } */
  completed: Record<string, { completedAt: string; xpAwarded: number }>
  /** Квесты, отложенные/скрытые юзером. */
  dismissed: string[]
}

const CURRENT_VERSION = '1.0'

function defaultState(): ProgressionState {
  return {
    version: CURRENT_VERSION,
    totalXp: 0,
    completed: {},
    dismissed: [],
  }
}

function readState(): ProgressionState {
  if (typeof localStorage === 'undefined') return defaultState()
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return defaultState()
    const parsed = JSON.parse(raw) as ProgressionState
    if (parsed.version !== CURRENT_VERSION) return defaultState()
    return parsed
  } catch {
    return defaultState()
  }
}

function writeState(state: ProgressionState): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(state))
  } catch {
    /* quota exceeded — silent */
  }
}

export interface DerivedProgress {
  totalXp: number
  level: number
  levelTitle: string
  xpInLevel: number
  xpForNext: number
  pctToNext: number
  completedCount: number
  totalQuests: number
  totalAvailableXp: number
}

export function deriveProgress(state: ProgressionState): DerivedProgress {
  let level = 1
  let remaining = state.totalXp
  while (remaining >= xpForLevel(level)) {
    remaining -= xpForLevel(level)
    level++
    if (level > 100) break
  }
  const xpForNext = xpForLevel(level)
  return {
    totalXp: state.totalXp,
    level,
    levelTitle: levelTitle(level),
    xpInLevel: remaining,
    xpForNext,
    pctToNext: xpForNext > 0 ? (remaining / xpForNext) * 100 : 0,
    completedCount: Object.keys(state.completed).length,
    totalQuests: QUESTS.length,
    totalAvailableXp: QUESTS.reduce((s, q) => s + q.xpReward, 0),
  }
}

export interface QuestWithStatus extends Quest {
  status: 'pending' | 'completed' | 'dismissed'
  completedAt?: string
  xpAwarded?: number
}

export function getQuestsWithStatus(state: ProgressionState): QuestWithStatus[] {
  return QUESTS.map((q) => {
    if (state.completed[q.id]) {
      return { ...q, status: 'completed', ...state.completed[q.id] }
    }
    if (state.dismissed.includes(q.id)) {
      return { ...q, status: 'dismissed' }
    }
    return { ...q, status: 'pending' }
  })
}

/** Начислить XP за завершение квеста. Возвращает новый state + флаг "только что завершён". */
export function completeQuest(questId: string): { state: ProgressionState; newlyCompleted: boolean; xpGained: number } {
  const quest = QUESTS.find((q) => q.id === questId)
  if (!quest) return { state: readState(), newlyCompleted: false, xpGained: 0 }
  const state = readState()
  if (state.completed[questId]) {
    return { state, newlyCompleted: false, xpGained: 0 }
  }
  state.completed[questId] = {
    completedAt: new Date().toISOString(),
    xpAwarded: quest.xpReward,
  }
  state.totalXp += quest.xpReward
  state.dismissed = state.dismissed.filter((id) => id !== questId)
  writeState(state)
  return { state, newlyCompleted: true, xpGained: quest.xpReward }
}

/** Скрыть квест из активных. */
export function dismissQuest(questId: string): ProgressionState {
  const state = readState()
  if (!state.dismissed.includes(questId) && !state.completed[questId]) {
    state.dismissed.push(questId)
    writeState(state)
  }
  return state
}

/** Вернуть квест в активные. */
export function undismissQuest(questId: string): ProgressionState {
  const state = readState()
  state.dismissed = state.dismissed.filter((id) => id !== questId)
  writeState(state)
  return state
}

/** Сбросить весь прогресс (debug / settings). */
export function resetProgression(): ProgressionState {
  const fresh = defaultState()
  writeState(fresh)
  return fresh
}

/** Получить текущий state (read-only). */
export function getProgressionState(): ProgressionState {
  return readState()
}

/** Проверить квест на завершение по событию. Возвращает массив questId, которые засчитались. */
export function checkQuestCompletion(event: QuestEvent): string[] {
  const state = readState()
  const newlyCompleted: string[] = []
  for (const quest of QUESTS) {
    if (state.completed[quest.id]) continue
    if (!matchesEvent(quest.detect, event)) continue
    const result = completeQuest(quest.id)
    if (result.newlyCompleted) newlyCompleted.push(quest.id)
  }
  return newlyCompleted
}

function matchesEvent(detect: QuestEvent, event: QuestEvent): boolean {
  if (detect.kind !== event.kind) return false
  if (detect.kind === 'file-created' && event.kind === 'file-created') {
    if (!detect.pathMatch) return true
    if (!event.pathMatch) return false
    return detect.pathMatch.source === event.pathMatch.source
  }
  if (detect.kind === 'mode-used' && event.kind === 'mode-used') {
    return detect.mode === event.mode
  }
  return true
}
