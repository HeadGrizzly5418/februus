// Feature: februus-v0-7-stability, Property tests P6-P7 for Error_Stats_Store slice (src/store.ts)
//
// Validates:
//   - P6: recordError(cls) корректно учитывает все вызовы (REQ 4.7).
//   - P7: clearErrorStats() обнуляет все счётчики и идемпотентен (REQ 4.4).
//
// Source of truth: design.md § Correctness Properties (Properties 6, 7),
//                  requirements.md § Requirement 4.

import fc from 'fast-check'
import { describe, it, expect, beforeEach } from 'vitest'
import { useStore } from '../store'
import type { ErrorClass } from '../lib/errors'

const ALL_CLASSES: ErrorClass[] = [
  'rate_limit',
  'quota_exceeded',
  'overloaded',
  'server',
  'network',
  'auth',
  'pool_exhausted',
  'unknown',
]

const arbErrorClass: fc.Arbitrary<ErrorClass> = fc.constantFrom(...ALL_CLASSES)
const arbClasses: fc.Arbitrary<ErrorClass[]> = fc.array(arbErrorClass, {
  minLength: 1,
  maxLength: 200,
})

function expectedCount(arr: ErrorClass[], cls: ErrorClass): number {
  let n = 0
  for (const c of arr) if (c === cls) n += 1
  return n
}

function snapshot(): Record<ErrorClass, number> {
  return { ...useStore.getState().errorStats }
}

beforeEach(() => {
  useStore.getState().clearErrorStats()
})

// ---------------------------------------------------------------------------
// Property 6: recordError correctness under concurrent calls
// ---------------------------------------------------------------------------

describe('Error_Stats_Store — Property 6: recordError correctness', () => {
  // P6: для произвольного массива классов после серии recordError(...)
  // итоговый errorStats[cls] === count(arr, c => c === cls), и сумма всех
  // счётчиков равна длине массива (REQ 4.7).
  it('P6: concurrent recordError увеличивает счётчики по числу вхождений', async () => {
    await fc.assert(
      fc.asyncProperty(arbClasses, async (arr) => {
        useStore.getState().clearErrorStats()
        const recordError = useStore.getState().recordError

        // Concurrent invocation through Promise.all + microtasks. Zustand's
        // functional set() is atomic per-call; the property ensures that
        // queue interleaving does not lose increments.
        await Promise.all(arr.map((c) => Promise.resolve().then(() => recordError(c))))

        const stats = useStore.getState().errorStats
        for (const cls of ALL_CLASSES) {
          expect(stats[cls]).toBe(expectedCount(arr, cls))
        }
        // Sanity: total === arr.length.
        const total = ALL_CLASSES.reduce((acc, cls) => acc + stats[cls], 0)
        expect(total).toBe(arr.length)
      }),
      { numRuns: 100 },
    )
  })
})

// ---------------------------------------------------------------------------
// Property 7: clearErrorStats resets and is idempotent
// ---------------------------------------------------------------------------

describe('Error_Stats_Store — Property 7: clearErrorStats', () => {
  // P7a: после произвольной серии recordError() вызов clearErrorStats()
  // обнуляет все счётчики (REQ 4.4).
  it('P7a: clearErrorStats обнуляет все счётчики', () => {
    fc.assert(
      fc.property(arbClasses, (arr) => {
        useStore.getState().clearErrorStats()
        const recordError = useStore.getState().recordError
        for (const c of arr) recordError(c)

        useStore.getState().clearErrorStats()

        const stats = useStore.getState().errorStats
        for (const cls of ALL_CLASSES) {
          expect(stats[cls]).toBe(0)
        }
      }),
      { numRuns: 100 },
    )
  })

  // P7b: повторный clearErrorStats() идемпотентен — состояние deep-equal
  // предыдущему (REQ 4.4).
  it('P7b: clearErrorStats идемпотентен при повторном вызове', () => {
    fc.assert(
      fc.property(arbClasses, (arr) => {
        useStore.getState().clearErrorStats()
        const recordError = useStore.getState().recordError
        for (const c of arr) recordError(c)

        useStore.getState().clearErrorStats()
        const after1 = snapshot()
        useStore.getState().clearErrorStats()
        const after2 = snapshot()

        expect(after2).toEqual(after1)
      }),
      { numRuns: 100 },
    )
  })
})
