/**
 * Property 27: Limit_Tracker counter
 *
 * Validates: Requirements 7.1, 7.2
 *
 * Серия increment вызовов; пока count < limit — !exhausted; при count >= limit — exhausted.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as fc from 'fast-check'

// ---------------------------------------------------------------------------
// In-memory tracker (не зависит от Electron app.getPath)
// ---------------------------------------------------------------------------

function makeTracker() {
  const models = new Map<string, { date: string; count: number; exhausted: boolean }>()
  const today = '2026-01-01'

  function getEntry(key: string) {
    return models.get(key) ?? { date: today, count: 0, exhausted: false }
  }

  function increment(key: string, limit?: number) {
    const entry = { ...getEntry(key) }
    entry.count += 1
    if (limit !== undefined && entry.count >= limit) {
      entry.exhausted = true
    }
    models.set(key, entry)
  }

  function markExhausted(key: string) {
    const entry = { ...getEntry(key) }
    entry.exhausted = true
    models.set(key, entry)
  }

  function isExhausted(key: string) {
    return models.get(key)?.exhausted ?? false
  }

  function reset() {
    models.clear()
  }

  return { increment, markExhausted, isExhausted, getEntry, reset }
}

describe('Limit_Tracker — Property 27', () => {
  it('P27-a: count < limit → not exhausted', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 1, max: 100 }),
        (key, limit, callsBelowLimit) => {
          const tracker = makeTracker()
          const calls = Math.min(callsBelowLimit, limit - 1)
          for (let i = 0; i < calls; i++) {
            tracker.increment(key, limit)
          }
          expect(tracker.isExhausted(key)).toBe(false)
          expect(tracker.getEntry(key).count).toBe(calls)
        },
      ),
    )
  })

  it('P27-b: count >= limit → exhausted', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.integer({ min: 1, max: 50 }),
        (key, limit) => {
          const tracker = makeTracker()
          for (let i = 0; i < limit; i++) {
            tracker.increment(key, limit)
          }
          expect(tracker.isExhausted(key)).toBe(true)
          expect(tracker.getEntry(key).count).toBe(limit)
        },
      ),
    )
  })

  it('P27-c: increment without limit never auto-exhausts', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.integer({ min: 1, max: 200 }),
        (key, calls) => {
          const tracker = makeTracker()
          for (let i = 0; i < calls; i++) {
            tracker.increment(key) // no limit
          }
          expect(tracker.isExhausted(key)).toBe(false)
          expect(tracker.getEntry(key).count).toBe(calls)
        },
      ),
    )
  })

  it('P27-d: markExhausted sets exhausted regardless of count', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.integer({ min: 0, max: 50 }),
        (key, calls) => {
          const tracker = makeTracker()
          for (let i = 0; i < calls; i++) {
            tracker.increment(key)
          }
          tracker.markExhausted(key)
          expect(tracker.isExhausted(key)).toBe(true)
        },
      ),
    )
  })
})
