/**
 * Юнит-тесты Memory_Consolidation_Gate (порт claude-code/services/autoDream/autoDream.ts).
 *
 * Цель — проверить, что три гейта (time, session, lock) проходят в нужном
 * порядке и что rollback вызывается на failure'е worker'а. Lock-API
 * мокается через подмену `window.februus.memory.{lockStat,lockAcquire,lockRollback}`
 * — мы не хотим зависеть ни от файловой системы, ни от Electron в этих
 * unit-тестах.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { runConsolidationGate } from '../consolidationGate'

const NOW = Date.UTC(2026, 4, 26, 12, 0, 0)
const HOUR = 3_600_000

type LockMock = {
  mtimeMs: number
  acquired: number
  rolledBack: Array<{ priorMtime: number }>
  /** Если true — следующий acquire вернёт busy. */
  busyOnce: boolean
}

let lockMock: LockMock

beforeEach(() => {
  lockMock = {
    mtimeMs: 0,
    acquired: 0,
    rolledBack: [],
    busyOnce: false,
  }
  // Подменяем window.februus.memory целиком — для теста хватит трёх методов.
  ;(globalThis as any).window = {
    februus: {
      memory: {
        lockStat: vi.fn(async () => ({
          ok: true as const,
          mtimeMs: lockMock.mtimeMs,
          holderPid: null,
        })),
        lockAcquire: vi.fn(async () => {
          if (lockMock.busyOnce) {
            lockMock.busyOnce = false
            return { ok: false as const, reason: 'busy' as const, priorMtime: lockMock.mtimeMs }
          }
          const prior = lockMock.mtimeMs
          lockMock.acquired += 1
          lockMock.mtimeMs = NOW
          return { ok: true as const, priorMtime: prior }
        }),
        lockRollback: vi.fn(async (_root: string, priorMtime: number) => {
          lockMock.rolledBack.push({ priorMtime })
          lockMock.mtimeMs = priorMtime
          return { ok: true as const }
        }),
      },
    },
  }
})

afterEach(() => {
  delete (globalThis as any).window
})

describe('runConsolidationGate', () => {
  it('возвращает disabled когда memoryEnabled=false', async () => {
    const r = await runConsolidationGate({
      projectRoot: '/proj',
      memoryEnabled: false,
      sessions: [],
      worker: vi.fn(),
      now: NOW,
    })
    expect(r).toEqual({ kind: 'disabled' })
  })

  it('возвращает disabled когда projectRoot=null', async () => {
    const r = await runConsolidationGate({
      projectRoot: null,
      memoryEnabled: true,
      sessions: [],
      worker: vi.fn(),
      now: NOW,
    })
    expect(r).toEqual({ kind: 'disabled' })
  })

  it('time-gate: блокирует запуск раньше minHours', async () => {
    lockMock.mtimeMs = NOW - 5 * HOUR // 5 часов назад
    const worker = vi.fn()
    const r = await runConsolidationGate({
      projectRoot: '/proj',
      memoryEnabled: true,
      sessions: Array.from({ length: 10 }, (_, i) => ({ updatedAt: NOW - i * HOUR })),
      worker,
      minHours: 24,
      now: NOW,
    })
    expect(r.kind).toBe('too-soon')
    expect(worker).not.toHaveBeenCalled()
    expect(lockMock.acquired).toBe(0)
  })

  it('session-gate: блокирует запуск без minSessions сессий после lastAt', async () => {
    const lastAt = NOW - 30 * HOUR // 30 часов назад
    lockMock.mtimeMs = lastAt
    // Только 2 свежие сессии — мало.
    const r = await runConsolidationGate({
      projectRoot: '/proj',
      memoryEnabled: true,
      sessions: [
        { updatedAt: lastAt + HOUR }, // ok
        { updatedAt: lastAt + 2 * HOUR }, // ok
        { updatedAt: lastAt - HOUR }, // нет — старее lastAt
      ],
      worker: vi.fn(),
      minHours: 24,
      minSessions: 5,
      now: NOW,
    })
    expect(r).toEqual({
      kind: 'not-enough-sessions',
      sessions: 2,
      minSessions: 5,
    })
  })

  it('lock-busy: возвращает lock-busy если acquire вернул busy', async () => {
    const lastAt = NOW - 30 * HOUR
    lockMock.mtimeMs = lastAt
    lockMock.busyOnce = true
    const r = await runConsolidationGate({
      projectRoot: '/proj',
      memoryEnabled: true,
      sessions: Array.from({ length: 10 }, () => ({ updatedAt: lastAt + HOUR })),
      worker: vi.fn(),
      now: NOW,
    })
    expect(r).toEqual({ kind: 'lock-busy' })
  })

  it('happy path: все три gate-а → worker вызван, результат completed', async () => {
    const lastAt = NOW - 30 * HOUR
    lockMock.mtimeMs = lastAt
    const worker = vi.fn(async () => undefined)
    const r = await runConsolidationGate({
      projectRoot: '/proj',
      memoryEnabled: true,
      sessions: Array.from({ length: 10 }, () => ({ updatedAt: lastAt + HOUR })),
      worker,
      now: NOW,
    })
    expect(r.kind).toBe('completed')
    if (r.kind === 'completed') {
      expect(r.sessionsTouched).toBe(10)
    }
    expect(worker).toHaveBeenCalledTimes(1)
    expect(lockMock.acquired).toBe(1)
    expect(lockMock.rolledBack).toEqual([])
  })

  it('worker бросает → rollback вызван, результат failed', async () => {
    const lastAt = NOW - 30 * HOUR
    lockMock.mtimeMs = lastAt
    const worker = vi.fn(async () => {
      throw new Error('boom')
    })
    const r = await runConsolidationGate({
      projectRoot: '/proj',
      memoryEnabled: true,
      sessions: Array.from({ length: 10 }, () => ({ updatedAt: lastAt + HOUR })),
      worker,
      now: NOW,
    })
    expect(r).toEqual({ kind: 'failed', error: 'boom' })
    expect(lockMock.rolledBack).toEqual([{ priorMtime: lastAt }])
  })

  it('первый запуск (lastAt=0) → time-gate всегда открыт', async () => {
    // mtimeMs = 0 → readLastConsolidatedAt вернёт 0 → hoursSince=Infinity
    const r = await runConsolidationGate({
      projectRoot: '/proj',
      memoryEnabled: true,
      sessions: Array.from({ length: 10 }, () => ({ updatedAt: NOW - HOUR })),
      worker: vi.fn(async () => undefined),
      now: NOW,
    })
    expect(r.kind).toBe('completed')
  })
})
