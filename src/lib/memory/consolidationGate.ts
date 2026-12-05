/**
 * Memory_Consolidation_Gate — 3-gate trigger для фоновой консолидации.
 *
 * Порт `claude-code/services/autoDream/autoDream.ts` под нашу
 * архитектуру. Ключевые отличия:
 *
 *  - Никакого `forkedAgent` / KAIROS. Здесь только трёх-gate-логика,
 *    которая решает «можно ли сейчас консолидировать». Сама работа
 *    (вызов LLM, написание новых memory-файлов) — забота `worker`,
 *    инжектируемого извне.
 *  - Sessions считаем как количество `Conversation` в нашем store
 *    с `updatedAt > lastConsolidatedAt`. Без транскриптов на диске
 *    — у нас всё в zustand-state.
 *  - Никаких analytics-эвентов / GrowthBook.
 *
 * ## Трёхуровневая защита (порядок важен — самый дешёвый проверяется первым)
 *
 *  1. **Time gate**: прошло >= `minHours` с момента `lastConsolidatedAt`.
 *     Один stat в `readLastConsolidatedAt`.
 *  2. **Session gate**: число сессий с активностью после lastAt
 *     >= `minSessions`. Снимок store, без IPC.
 *  3. **Lock gate**: успешное `tryAcquireConsolidationLock` —
 *     гарантирует, что только один процесс делает работу одновременно.
 *
 * ## Контракт worker'а
 *
 * `worker(ctx)` — асинхронная функция, которая делает «то, что нужно
 * сделать». Может бросать; если бросила — мы делаем `rollbackConsolidationLock`,
 * чтобы time-gate открылся снова.
 *
 * Чистый вход/выход (никакого побочного store-state) — для тестируемости.
 */

import {
  readLastConsolidatedAt,
  rollbackConsolidationLock,
  tryAcquireConsolidationLock,
} from './consolidationLock'

/** Параметры одного запуска gate'а. */
export interface ConsolidationGateInput {
  /** Корень проекта. `null` → подсистема выключена. */
  projectRoot: string | null
  /** Включена ли подсистема memory вообще (`flags.memory`). */
  memoryEnabled: boolean
  /**
   * Снимок сессий из store. Каждая запись — `updatedAt`-timestamp одной
   * Conversation. Используется для session-gate'а: фильтруем по
   * `updatedAt > lastAt`, считаем размер.
   */
  sessions: { updatedAt: number }[]
  /** Минимум часов с последней консолидации. По умолчанию 24. */
  minHours?: number
  /** Минимум сессий с активностью с момента lastAt. По умолчанию 5. */
  minSessions?: number
  /** Текущее время. Инжектируется для тестов. */
  now?: number
  /**
   * Реальная работа консолидации. Получает уже-захваченный lock-context
   * и должна сама вызвать compactMemorySection / переписать файлы.
   * Если бросит — gate сделает rollback и пометит run = 'failed'.
   */
  worker: (ctx: ConsolidationContext) => Promise<void>
}

/** Контекст, передаваемый в worker. */
export interface ConsolidationContext {
  projectRoot: string
  /** mtime до acquire — нужен для возможного rollback внутри worker'а. */
  priorMtime: number
  /** Сессий учтено в session-gate (для логов / UI). */
  sessionsTouched: number
  /** Когда был последний успешный stamp. */
  lastConsolidatedAt: number
  /** Текущее время, переданное в gate. */
  now: number
}

/** Результат одного `runConsolidationGate`. */
export type ConsolidationGateResult =
  | { kind: 'disabled' }
  | { kind: 'too-soon'; hoursSince: number; minHours: number }
  | { kind: 'not-enough-sessions'; sessions: number; minSessions: number }
  | { kind: 'lock-busy' }
  | { kind: 'completed'; sessionsTouched: number }
  | { kind: 'failed'; error: string }

const DEFAULT_MIN_HOURS = 24
const DEFAULT_MIN_SESSIONS = 5

/**
 * Прогнать все три gate'а; при успехе вызвать `worker(ctx)`. Возвращает
 * структурированный результат для UI/логов.
 *
 * Чистая функция в смысле «никаких неявных зависимостей»: всё что нужно —
 * приходит через `input` (включая worker и now). Это даёт тестируемость
 * без моков на process.hrtime / Date.now.
 */
export async function runConsolidationGate(
  input: ConsolidationGateInput,
): Promise<ConsolidationGateResult> {
  const {
    projectRoot,
    memoryEnabled,
    sessions,
    worker,
    minHours = DEFAULT_MIN_HOURS,
    minSessions = DEFAULT_MIN_SESSIONS,
    now = Date.now(),
  } = input

  // Gate 0 — подсистема выключена / нет проекта.
  if (!memoryEnabled || !projectRoot) {
    return { kind: 'disabled' }
  }

  // Gate 1 — время.
  const lastAt = await readLastConsolidatedAt(projectRoot)
  const hoursSince = lastAt === 0 ? Number.POSITIVE_INFINITY : (now - lastAt) / 3_600_000
  if (hoursSince < minHours) {
    return { kind: 'too-soon', hoursSince, minHours }
  }

  // Gate 2 — сессии. Если lastAt === 0, считаем все сессии «после lastAt».
  const sessionsTouched = sessions.filter(
    (s) => s.updatedAt > lastAt,
  ).length
  if (sessionsTouched < minSessions) {
    return { kind: 'not-enough-sessions', sessions: sessionsTouched, minSessions }
  }

  // Gate 3 — лок.
  const priorMtime = await tryAcquireConsolidationLock(projectRoot)
  if (priorMtime === null) {
    return { kind: 'lock-busy' }
  }

  // All gates open → запускаем worker.
  try {
    await worker({
      projectRoot,
      priorMtime,
      sessionsTouched,
      lastConsolidatedAt: lastAt,
      now,
    })
    return { kind: 'completed', sessionsTouched }
  } catch (err) {
    // Откатываем mtime, чтобы time-gate открылся снова без 24h-простоя.
    await rollbackConsolidationLock(projectRoot, priorMtime)
    return {
      kind: 'failed',
      error: err instanceof Error ? err.message : String(err),
    }
  }
}
