/**
 * Property test for Dispatcher — Property 19.
 *
 * Validates Requirements 5.5, 5.6:
 *  - All subtasks are executed in topological order (a subtask runs only
 *    after all its dependencies are done).
 *  - At any time, no more than `parallelism` subtasks are in-flight.
 *  - When a dependency fails, downstream subtasks are skipped.
 */

import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { dispatch } from '../dispatcher'
import type { Plan, Subtask } from '../../../types/orchestrator'

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const arbSubtaskId = (i: number) => `t-${i}`

/**
 * Generate a topologically valid plan with N subtasks. Each subtask may depend
 * on any subset of earlier ids (by index).
 */
function arbValidPlan(maxSubtasks = 8) {
  return fc
    .integer({ min: 1, max: maxSubtasks })
    .chain((n) =>
      fc.tuple(
        fc.constant(n),
        fc.array(fc.array(fc.nat({ max: maxSubtasks - 1 }), { maxLength: 4 }), {
          minLength: n,
          maxLength: n,
        }),
      ),
    )
    .map(([n, depsArr]) => {
      const subtasks: Subtask[] = Array.from({ length: n }, (_, i) => {
        const validDeps = (depsArr[i] ?? [])
          .filter((d) => d < i) // only earlier ids
          .map(arbSubtaskId)
        return {
          id: arbSubtaskId(i),
          title: `Subtask ${i}`,
          description: '',
          language: 'ts',
          files: [],
          dependsOn: [...new Set(validDeps)],
        }
      })
      return {
        id: 'plan-1',
        goal: 'test',
        subtasks,
      } as Plan
    })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Dispatcher (Property 19)', () => {
  it(
    'runs subtasks in topological order',
    async () => {
      await fc.assert(
        fc.asyncProperty(arbValidPlan(), fc.integer({ min: 1, max: 5 }), async (plan, parallelism) => {
        const completedAt = new Map<string, number>()
        let counter = 0

        await dispatch(
          plan,
          parallelism,
          async (s) => {
            // Tiny async delay to encourage interleaving.
            await new Promise((r) => setTimeout(r, 1))
            completedAt.set(s.id, counter++)
            return s.id
          },
        )

        // For every subtask, all its dependencies must have completed earlier.
        for (const s of plan.subtasks) {
          const t = completedAt.get(s.id)
          if (t === undefined) continue
          for (const dep of s.dependsOn) {
            const td = completedAt.get(dep)
            expect(td).toBeDefined()
            expect(td!).toBeLessThan(t)
          }
        }
      }),
    )
  }, 15_000)

  it(
    'honors parallelism limit',
    async () => {
      await fc.assert(
        fc.asyncProperty(arbValidPlan(), fc.integer({ min: 1, max: 5 }), async (plan, parallelism) => {
        let inflight = 0
        let peak = 0

        await dispatch(
          plan,
          parallelism,
          async () => {
            inflight++
            peak = Math.max(peak, inflight)
            await new Promise((r) => setTimeout(r, 1))
            inflight--
            return null
          },
        )

        expect(peak).toBeLessThanOrEqual(parallelism)
      }),
    )
  }, 15_000)

  it('skips downstream subtasks when a dependency fails', async () => {
    const plan: Plan = {
      id: 'p',
      goal: 'g',
      subtasks: [
        { id: 'a', title: 'A', description: '', language: 'ts', files: [], dependsOn: [] },
        { id: 'b', title: 'B', description: '', language: 'ts', files: [], dependsOn: ['a'] },
        { id: 'c', title: 'C', description: '', language: 'ts', files: [], dependsOn: ['b'] },
      ],
    }

    const results = await dispatch(plan, 2, async (s) => {
      if (s.id === 'a') throw new Error('boom')
      return s.id
    })

    const byId = new Map(results.map((r) => [r.subtaskId, r]))
    expect(byId.get('a')?.status).toBe('failed')
    expect(byId.get('b')?.status).toBe('skipped')
    expect(byId.get('c')?.status).toBe('skipped')
  })
})
