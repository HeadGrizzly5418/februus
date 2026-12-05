/**
 * Arbitraries for `Plan_Codec` and `Orchestrator` property tests
 * (Requirements 5.5, 5.6, 5.13, 5.14).
 *
 * Mirrors `design.md § Data Models / src/types/orchestrator.ts`:
 *
 *   type Role = 'classifier' | 'planner' | 'coder' | 'reviewer'
 *   interface Subtask { id, title, description, language, files, dependsOn }
 *   interface Plan    { id, goal, subtasks: Subtask[] }
 *
 * `arbPlan` always returns a **canonical, topologically valid** plan:
 *   - `subtasks` are in topological order (each `dependsOn` points at an
 *     earlier subtask).
 *   - `files` and `dependsOn` arrays are sorted ASC.
 *   - Subtask ids are unique within a plan.
 *
 * This shape is the precondition of Plan_Codec round-trip (Property 21) and
 * Dispatcher routing (Property 19).
 */

import * as fc from 'fast-check'

// ---------------------------------------------------------------------------
// Local type mirrors (will move to src/types/orchestrator.ts in task 10.1)
// ---------------------------------------------------------------------------

export type Role = 'classifier' | 'planner' | 'coder' | 'reviewer'

export interface Subtask {
  id: string
  title: string
  description: string
  language: string
  files: string[]
  dependsOn: string[]
}

export interface Plan {
  id: string
  goal: string
  subtasks: Subtask[]
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ID_CHARS =
  'abcdefghijklmnopqrstuvwxyz0123456789-_'.split('')

const arbId = (): fc.Arbitrary<string> =>
  fc.string({ unit: fc.constantFrom(...ID_CHARS), minLength: 4, maxLength: 12 })

const arbLanguage = (): fc.Arbitrary<string> =>
  fc.constantFrom('ts', 'js', 'tsx', 'py', 'go', 'rs', 'java', 'rb')

const arbRelFile = (): fc.Arbitrary<string> =>
  fc
    .array(
      fc.string({ minLength: 1, maxLength: 6 }).map((s) =>
        s.replace(/[\s/\\]/g, '_'),
      ),
      { minLength: 1, maxLength: 3 },
    )
    .map((parts) => parts.filter((p) => p.length > 0 && p !== '.' && p !== '..').join('/'))
    .filter((s) => s.length > 0)

const sortedUniqueAsc = (xs: string[]): string[] =>
  Array.from(new Set(xs)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

// ---------------------------------------------------------------------------
// arbSubtask (no dependencies — `dependsOn` is left empty by default; the
// chain is wired up inside `arbPlan`).
// ---------------------------------------------------------------------------

export const arbSubtask = (): fc.Arbitrary<Subtask> =>
  fc
    .record({
      id: arbId(),
      title: fc.string({ minLength: 0, maxLength: 40 }),
      description: fc.string({ minLength: 0, maxLength: 80 }),
      language: arbLanguage(),
      files: fc.array(arbRelFile(), { minLength: 0, maxLength: 4 }),
      dependsOn: fc.constant<string[]>([]),
    })
    .map((s) => ({ ...s, files: sortedUniqueAsc(s.files) }))

// ---------------------------------------------------------------------------
// arbPlan — topologically valid `dependsOn`
// ---------------------------------------------------------------------------

/**
 * Generate up to 6 subtasks with unique ids, then for each subtask `s_i`
 * sample a subset of `{s_0, …, s_{i-1}}.id` as its `dependsOn`. This makes
 * the resulting array trivially topologically sorted: index implies order.
 */
export const arbPlan = (): fc.Arbitrary<Plan> =>
  fc
    .record({
      id: arbId(),
      goal: fc.string({ minLength: 0, maxLength: 80 }),
      bareSubtasks: fc.array(arbSubtask(), { minLength: 0, maxLength: 6 }),
      // For each potential subtask index, a subset of earlier indices to
      // depend on. The actual `dependsOn` array is materialized below once
      // we know the unique-id list.
      depMasks: fc.array(
        fc.array(fc.boolean(), { minLength: 0, maxLength: 6 }),
        { minLength: 0, maxLength: 6 },
      ),
    })
    .map(({ id, goal, bareSubtasks, depMasks }) => {
      // Deduplicate ids while preserving order so topological ordering by
      // array index stays meaningful.
      const seen = new Set<string>()
      const unique: Subtask[] = []
      for (const s of bareSubtasks) {
        if (!seen.has(s.id)) {
          seen.add(s.id)
          unique.push(s)
        }
      }

      const subtasks: Subtask[] = unique.map((s, i) => {
        const mask = depMasks[i] ?? []
        const deps: string[] = []
        for (let j = 0; j < i; j++) {
          if (mask[j]) deps.push(unique[j].id)
        }
        return { ...s, dependsOn: sortedUniqueAsc(deps) }
      })

      return { id, goal, subtasks }
    })
