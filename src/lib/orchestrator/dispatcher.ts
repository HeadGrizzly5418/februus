/**
 * Dispatcher — параллельное выполнение subtask с учётом зависимостей.
 *
 * Requirements 5.5, 5.6
 *
 * Алгоритм:
 *  1. Послойный обход графа `dependsOn`: на каждом слое — subtasks, чьи
 *     зависимости уже выполнены.
 *  2. В пределах слоя запускаем до `parallelism` задач одновременно через
 *     полу-семафор.
 *  3. Каждая задача обрабатывается через переданный `executeSubtask`.
 *  4. При ошибке зависимый subtask помечается `failed`, далее не идём.
 */

import type { Plan, Subtask } from '../../types/orchestrator'

export type SubtaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

export interface SubtaskResult<R> {
  subtaskId: string
  status: SubtaskStatus
  result?: R
  error?: string
}

export interface DispatcherEvents<R> {
  onSubtaskStart?: (s: Subtask) => void
  onSubtaskDone?: (s: Subtask, result: R) => void
  onSubtaskFailed?: (s: Subtask, error: string) => void
  onSubtaskSkipped?: (s: Subtask, reason: string) => void
}

/**
 * Run all subtasks of a plan in topological order with bounded parallelism.
 */
export async function dispatch<R>(
  plan: Plan,
  parallelism: number,
  executeSubtask: (s: Subtask) => Promise<R>,
  events: DispatcherEvents<R> = {},
  signal?: AbortSignal,
): Promise<SubtaskResult<R>[]> {
  validateDependencies(plan)

  const results = new Map<string, SubtaskResult<R>>()
  for (const s of plan.subtasks) {
    results.set(s.id, { subtaskId: s.id, status: 'pending' })
  }

  const subtaskMap = new Map(plan.subtasks.map((s) => [s.id, s]))
  const remaining = new Set(plan.subtasks.map((s) => s.id))

  // Run waves until all done or stuck.
  while (remaining.size > 0) {
    if (signal?.aborted) break

    // Find subtasks whose dependencies are satisfied.
    const ready: Subtask[] = []
    for (const id of remaining) {
      const s = subtaskMap.get(id)!
      const depsOk = s.dependsOn.every((dep) => {
        const r = results.get(dep)
        return r?.status === 'done'
      })
      const depsFailed = s.dependsOn.some((dep) => {
        const r = results.get(dep)
        return r?.status === 'failed' || r?.status === 'skipped'
      })

      if (depsFailed) {
        results.set(id, { subtaskId: id, status: 'skipped', error: 'dependency failed' })
        events.onSubtaskSkipped?.(s, 'dependency failed')
        remaining.delete(id)
        continue
      }
      if (depsOk) ready.push(s)
    }

    if (ready.length === 0) break // stuck — circular or unsatisfiable

    // Run this wave with bounded parallelism.
    await runWithLimit(ready, parallelism, async (s) => {
      if (signal?.aborted) return
      results.set(s.id, { subtaskId: s.id, status: 'running' })
      events.onSubtaskStart?.(s)
      try {
        const result = await executeSubtask(s)
        results.set(s.id, { subtaskId: s.id, status: 'done', result })
        events.onSubtaskDone?.(s, result)
      } catch (e: any) {
        const err = e?.message ?? String(e)
        results.set(s.id, { subtaskId: s.id, status: 'failed', error: err })
        events.onSubtaskFailed?.(s, err)
      } finally {
        remaining.delete(s.id)
      }
    })
  }

  return Array.from(results.values())
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Throws if dependsOn references unknown subtask ids.
 * Cycles are caught at run-time (we'd just stall).
 */
function validateDependencies(plan: Plan): void {
  const ids = new Set(plan.subtasks.map((s) => s.id))
  for (const s of plan.subtasks) {
    for (const d of s.dependsOn) {
      if (!ids.has(d)) {
        throw new Error(`Subtask ${s.id} depends on unknown subtask ${d}`)
      }
    }
  }
}

/**
 * Runs `tasks` with at most `limit` concurrent executions.
 */
async function runWithLimit<T>(
  tasks: T[],
  limit: number,
  worker: (t: T) => Promise<void>,
): Promise<void> {
  const cap = Math.max(1, Math.min(limit, tasks.length))
  let cursor = 0
  const inflight: Promise<void>[] = []

  const runOne = async () => {
    while (cursor < tasks.length) {
      const idx = cursor++
      await worker(tasks[idx])
    }
  }

  for (let i = 0; i < cap; i++) inflight.push(runOne())
  await Promise.all(inflight)
}
