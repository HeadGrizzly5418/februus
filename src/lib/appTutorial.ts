/**
 * Состояние обучения Februus — первый запуск после политики.
 * Пользователь может пройти интерактивный тур или пропустить;
 * вкладка «Обучение» остаётся доступной в любой момент.
 */

import { TUTORIAL_STEPS, getActiveSteps } from './tutorialSteps'

export const TUTORIAL_VERSION = '1.0'

const LS_KEY = 'februus-tutorial-v1'
const HUB_OPENED_KEY = 'februus-tutorial-hub-opened-v1'

export type TutorialDecision = 'pending' | 'started' | 'skipped' | 'completed'

export interface TutorialRecord {
  version: string
  decision: TutorialDecision
  /** Последний пройденный шаг интерактивного тура (0-based). */
  lastStep?: number
  decidedAt?: string
  completedAt?: string
}

export function readTutorialRecord(): TutorialRecord | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return null
    return JSON.parse(raw) as TutorialRecord
  } catch {
    return null
  }
}

function writeTutorialRecord(record: TutorialRecord): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(LS_KEY, JSON.stringify(record))
}

/** Нужно ли показать модалку «Пройти обучение / Пропустить» после политики. */
export function shouldShowTutorialConsent(): boolean {
  const record = readTutorialRecord()
  if (!record) return true
  if (record.version !== TUTORIAL_VERSION) return true
  return record.decision === 'pending'
}

export function markTutorialSkipped(): void {
  writeTutorialRecord({
    version: TUTORIAL_VERSION,
    decision: 'skipped',
    decidedAt: new Date().toISOString(),
  })
}

export function markTutorialStarted(fromStep = 0): void {
  const prev = readTutorialRecord()
  writeTutorialRecord({
    version: TUTORIAL_VERSION,
    decision: 'started',
    lastStep: fromStep,
    decidedAt: prev?.decidedAt ?? new Date().toISOString(),
  })
}

export function saveTutorialProgress(step: number): void {
  const prev = readTutorialRecord()
  writeTutorialRecord({
    version: TUTORIAL_VERSION,
    decision: prev?.decision === 'completed' ? 'completed' : 'started',
    lastStep: step,
    decidedAt: prev?.decidedAt,
    completedAt: prev?.completedAt,
  })
}

export function markTutorialCompleted(): void {
  const prev = readTutorialRecord()
  writeTutorialRecord({
    version: TUTORIAL_VERSION,
    decision: 'completed',
    lastStep: undefined,
    decidedAt: prev?.decidedAt,
    completedAt: new Date().toISOString(),
  })
  // Progression: квест «Пройди вводный тур»
  void import('./progression/progressionStore').then(({ checkQuestCompletion }) => {
    checkQuestCompletion({ kind: 'tutorial-completed' })
  })
}

export function getTutorialResumeStep(): number {
  return readTutorialRecord()?.lastStep ?? 0
}

/** Точка «новое» на кнопке 🎓 — после пропуска/старта, пока хаб не открывали. */
export function shouldShowTutorialBadge(): boolean {
  const record = readTutorialRecord()
  if (!record || hubWasOpened()) return false
  if (record.decision === 'completed') return false
  return record.decision === 'skipped' || record.decision === 'started'
}

export function markTutorialHubOpened(): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(HUB_OPENED_KEY, '1')
}

function hubWasOpened(): boolean {
  if (typeof localStorage === 'undefined') return false
  return localStorage.getItem(HUB_OPENED_KEY) === '1'
}

export interface TutorialProgress {
  done: number
  total: number
  isCompleted: boolean
}

/** Прогресс полного тура (без moduleOnly) для отображения в хабе. */
export function getTutorialProgress(hasProject: boolean): TutorialProgress {
  const steps = getActiveSteps(hasProject)
  const total = steps.length
  const record = readTutorialRecord()
  if (!record) return { done: 0, total, isCompleted: false }
  if (record.decision === 'completed') {
    return { done: total, total, isCompleted: true }
  }
  if (typeof record.lastStep === 'number' && record.lastStep >= 0) {
    const lastId = TUTORIAL_STEPS[record.lastStep]?.id
    if (lastId) {
      const idx = steps.findIndex((s) => s.id === lastId)
      if (idx >= 0) return { done: idx + 1, total, isCompleted: false }
    }
  }
  return { done: 0, total, isCompleted: false }
}

/** Запрос на запуск модуля тура из окна справки (IPC → основное окно). */
export async function requestTutorialModule(moduleId: string): Promise<void> {
  await window.februus?.tutorial?.requestModule?.(moduleId)
}

export function clearTutorialRecord(): void {
  if (typeof localStorage === 'undefined') return
  localStorage.removeItem(LS_KEY)
  localStorage.removeItem(HUB_OPENED_KEY)
}
