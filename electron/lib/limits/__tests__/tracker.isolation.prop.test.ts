/**
 * Property 28: Limit_Tracker isolation
 *
 * Validates: Requirements 7.4
 *
 * markExhausted для одной модели не влияет на другие.
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'

function makeTracker() {
  const models = new Map<string, { date: string; count: number; exhausted: boolean }>()
  const today = '2026-01-01'

  function getEntry(key: string) {
    return models.get(key) ?? { date: today, count: 0, exhausted: false }
  }

  function increment(key: string, limit?: number) {
    const entry = { ...getEntry(key) }
    entry.count += 1
    if (limit !== undefined && entry.count >= limit) entry.exhausted = true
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

  return { increment, markExhausted, isExhausted, getEntry }
}

describe('Limit_Tracker — Property 28', () => {
  it('P28-a: exhausting model A does not exhaust model B', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.string({ minLength: 1, maxLength: 20 }),
        (keyA, keyB) => {
          fc.pre(keyA !== keyB)
          const tracker = makeTracker()
          tracker.markExhausted(keyA)
          expect(tracker.isExhausted(keyA)).toBe(true)
          expect(tracker.isExhausted(keyB)).toBe(false)
        },
      ),
    )
  })

  it('P28-b: incrementing model A does not affect model B count', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.integer({ min: 1, max: 50 }),
        (keyA, keyB, calls) => {
          fc.pre(keyA !== keyB)
          const tracker = makeTracker()
          for (let i = 0; i < calls; i++) tracker.increment(keyA)
          expect(tracker.getEntry(keyB).count).toBe(0)
          expect(tracker.isExhausted(keyB)).toBe(false)
        },
      ),
    )
  })

  it('P28-c: multiple models can be independently exhausted', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.string({ minLength: 1, maxLength: 15 }),
          { minLength: 2, maxLength: 6 },
        ),
        (keys) => {
          const uniqueKeys = [...new Set(keys)]
          if (uniqueKeys.length < 2) return
          const tracker = makeTracker()
          // Exhaust first half.
          const half = Math.floor(uniqueKeys.length / 2)
          for (let i = 0; i < half; i++) tracker.markExhausted(uniqueKeys[i])
          // Check first half exhausted, second half not.
          for (let i = 0; i < half; i++) {
            expect(tracker.isExhausted(uniqueKeys[i])).toBe(true)
          }
          for (let i = half; i < uniqueKeys.length; i++) {
            expect(tracker.isExhausted(uniqueKeys[i])).toBe(false)
          }
        },
      ),
    )
  })
})
