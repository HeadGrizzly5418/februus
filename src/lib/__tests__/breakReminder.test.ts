import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { breakEngine, DEFAULT_BREAK_SETTINGS, saveBreakSettings } from '../breakReminder'

describe('breakEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    saveBreakSettings({ ...DEFAULT_BREAK_SETTINGS, workIntervalMin: 1, idleThresholdSec: 120 })
    breakEngine.refreshSettings()
    breakEngine.stop()
  })

  afterEach(() => {
    breakEngine.stop()
    vi.useRealTimers()
  })

  it('fires break after work interval of active ticks', () => {
    const fired: number[] = []
    breakEngine.onBreak(() => fired.push(Date.now()))
    breakEngine.start()
    // 1 min work interval = 12 × 5s active slices
    for (let i = 0; i < 13; i++) {
      window.dispatchEvent(new MouseEvent('mousemove'))
      vi.advanceTimersByTime(5000)
    }
    expect(fired.length).toBeGreaterThanOrEqual(1)
  })

  it('snooze delays break then fires when snooze ends', () => {
    const fired: number[] = []
    breakEngine.onBreak(() => fired.push(1))
    breakEngine.start()
    breakEngine.snooze(1)
    fired.length = 0
    vi.advanceTimersByTime(60_000)
    expect(fired.length).toBe(1)
  })
})
