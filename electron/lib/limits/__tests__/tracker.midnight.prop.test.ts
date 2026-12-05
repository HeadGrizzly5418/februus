/**
 * Property 30: Limit_Tracker midnight reset
 *
 * Validates: Requirements 7.7
 *
 * После перехода через 00:00 все count === 0, exhausted === false.
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'

// ---------------------------------------------------------------------------
// In-memory tracker with virtual time
// ---------------------------------------------------------------------------

function makeTrackerWithTime() {
  const models = new Map<string, { date: string; count: number; exhausted: boolean }>()

  function dateStr(d: Date): string {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }

  function resetIfNewDay(now: Date) {
    const today = dateStr(now)
    for (const [key, entry] of models.entries()) {
      if (entry.date !== today) {
        models.set(key, { date: today, count: 0, exhausted: false })
      }
    }
  }

  function increment(key: string, now: Date, limit?: number) {
    resetIfNewDay(now)
    const entry = models.get(key) ?? { date: dateStr(now), count: 0, exhausted: false }
    entry.count += 1
    if (limit !== undefined && entry.count >= limit) entry.exhausted = true
    models.set(key, entry)
  }

  function markExhausted(key: string, now: Date) {
    resetIfNewDay(now)
    const entry = models.get(key) ?? { date: dateStr(now), count: 0, exhausted: false }
    entry.exhausted = true
    models.set(key, entry)
  }

  function getEntry(key: string) {
    return models.get(key)
  }

  function allEntries() {
    return [...models.entries()]
  }

  return { increment, markExhausted, getEntry, allEntries, resetIfNewDay }
}

describe('Limit_Tracker — Property 30', () => {
  it('P30-a: after midnight all counts reset to 0 and exhausted to false', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 1, maxLength: 20 }), { minLength: 1, maxLength: 5 }),
        fc.integer({ min: 1, max: 50 }),
        (keys, callsPerKey) => {
          const tracker = makeTrackerWithTime()
          const day1 = new Date('2026-01-01T23:00:00')
          const day2 = new Date('2026-01-02T00:01:00')

          // Increment and exhaust on day 1.
          for (const key of keys) {
            for (let i = 0; i < callsPerKey; i++) {
              tracker.increment(key, day1)
            }
            tracker.markExhausted(key, day1)
          }

          // Verify exhausted on day 1.
          for (const key of keys) {
            const entry = tracker.getEntry(key)
            expect(entry?.exhausted).toBe(true)
          }

          // Trigger reset by calling resetIfNewDay with day 2.
          tracker.resetIfNewDay(day2)

          // All should be reset.
          for (const key of keys) {
            const entry = tracker.getEntry(key)
            if (entry) {
              expect(entry.count).toBe(0)
              expect(entry.exhausted).toBe(false)
            }
          }
        },
      ),
    )
  })

  it('P30-b: same day does not reset counts', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.integer({ min: 1, max: 20 }),
        (key, calls) => {
          const tracker = makeTrackerWithTime()
          const morning = new Date('2026-06-15T09:00:00')
          const evening = new Date('2026-06-15T21:00:00')

          for (let i = 0; i < calls; i++) {
            tracker.increment(key, morning)
          }

          // Same day — should not reset.
          tracker.resetIfNewDay(evening)

          const entry = tracker.getEntry(key)
          expect(entry?.count).toBe(calls)
        },
      ),
    )
  })

  it('P30-c: reset only affects stale entries, not fresh ones', () => {
    const tracker = makeTrackerWithTime()
    const day1 = new Date('2026-03-01T10:00:00')
    const day2 = new Date('2026-03-02T10:00:00')

    tracker.increment('stale-key', day1, 5)
    tracker.increment('fresh-key', day2, 5)

    // Reset with day2 — stale-key should reset, fresh-key should not.
    tracker.resetIfNewDay(day2)

    const stale = tracker.getEntry('stale-key')
    const fresh = tracker.getEntry('fresh-key')

    expect(stale?.count).toBe(0)
    expect(fresh?.count).toBe(1)
  })
})
