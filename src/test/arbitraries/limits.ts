/**
 * Arbitraries for `Limit_Tracker` property tests (Requirements 7.5, 7.6).
 *
 * Mirrors `design.md § Data Models / src/types/limits.ts`:
 *
 *   interface ModelLimitEntry {
 *     date: string                   // YYYY-MM-DD local
 *     count: number                  // ≥ 0
 *     exhausted: boolean
 *   }
 *   interface LimitsSnapshot {
 *     version: 1
 *     models: Record<string, ModelLimitEntry>
 *   }
 *
 * Snapshots produced here are valid (non-corrupt): `date` is a real
 * ISO YYYY-MM-DD string, `count` is a finite non-negative integer, and
 * model keys follow the `${provider}::${model}` convention from
 * design § 7.1. Corruption-recovery tests should mutate values *outside*
 * this arbitrary so that the corruption surface is explicit.
 */

import * as fc from 'fast-check'

// ---------------------------------------------------------------------------
// Local type mirrors (will move to src/types/limits.ts in task 8.6)
// ---------------------------------------------------------------------------

export interface ModelLimitEntry {
  date: string
  count: number
  exhausted: boolean
}

export interface LimitsSnapshot {
  version: 1
  models: Record<string, ModelLimitEntry>
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const pad2 = (n: number): string => (n < 10 ? `0${n}` : `${n}`)

/**
 * Generate a local-time YYYY-MM-DD string. We restrict the range so that
 * `Date` boundaries are well-behaved on every host: years 2000..2099, months
 * 1..12, day 1..28 (no need to model month-end edge cases for round-trip).
 */
const arbLocalDate = (): fc.Arbitrary<string> =>
  fc
    .record({
      y: fc.integer({ min: 2000, max: 2099 }),
      m: fc.integer({ min: 1, max: 12 }),
      d: fc.integer({ min: 1, max: 28 }),
    })
    .map(({ y, m, d }) => `${y}-${pad2(m)}-${pad2(d)}`)

const PROVIDER_KEYS = [
  'openai',
  'anthropic',
  'ollama',
  'openai-compatible',
  'openrouter',
  'capy',
] as const

const MODEL_KEY_CHARS =
  'abcdefghijklmnopqrstuvwxyz0123456789.:/-_'.split('')

const arbModelKey = (): fc.Arbitrary<string> =>
  fc
    .record({
      provider: fc.constantFrom(...PROVIDER_KEYS),
      model: fc.string({
        unit: fc.constantFrom(...MODEL_KEY_CHARS),
        minLength: 1,
        maxLength: 24,
      }),
    })
    .map(({ provider, model }) => `${provider}::${model}`)

const arbModelLimitEntry = (): fc.Arbitrary<ModelLimitEntry> =>
  fc.record({
    date: arbLocalDate(),
    count: fc.integer({ min: 0, max: 1_000_000 }),
    exhausted: fc.boolean(),
  })

// ---------------------------------------------------------------------------
// arbLimitsSnapshot
// ---------------------------------------------------------------------------

export const arbLimitsSnapshot = (): fc.Arbitrary<LimitsSnapshot> =>
  fc
    .array(
      fc.tuple(arbModelKey(), arbModelLimitEntry()),
      { minLength: 0, maxLength: 6 },
    )
    .map((pairs) => {
      const models: Record<string, ModelLimitEntry> = {}
      for (const [k, v] of pairs) models[k] = v
      return { version: 1 as const, models }
    })
