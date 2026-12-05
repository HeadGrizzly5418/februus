// Feature: februus-v0-7-stability, Property tests P1-P5 for src/lib/errors.ts
//
// Validates Smart Error Classifier (`src/lib/errors.ts`) — leaf-модуль
// детерминированной классификации ошибок облачных провайдеров.
//
// Source of truth для требований: design.md § Correctness Properties,
// requirements.md § Requirement 1 / § Requirement 3.
//
// Каждый property test использует `fc.assert(fc.property(...), { numRuns: 100 })`.
// Arbitraries — инлайн (REQ: P-tests не должны зависеть от внешних generators).

import fc from 'fast-check'
import { describe, it, expect } from 'vitest'
import {
  classifyError,
  backoffDelay,
  BACKOFF,
  ERROR_CLASS_LABEL_RU,
  type ErrorClass,
} from '../errors'

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Все 8 значений ErrorClass из union'а в errors.ts. */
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

/** HTTP status — либо undefined, либо валидный код 100..599. */
const arbStatus: fc.Arbitrary<number | undefined> = fc.option(
  fc.integer({ min: 100, max: 599 }),
  { nil: undefined },
)

/** Произвольное message — обычная строка (включая пустую). */
const arbMessage: fc.Arbitrary<string> = fc.string()

/** Произвольный body — либо строка, либо undefined. */
const arbBody: fc.Arbitrary<string | undefined> = fc.option(fc.string(), {
  nil: undefined,
})

/** Полный input для classifyError. Поле message обязательное (Error.message). */
const arbErrorInput = fc.record({
  message: arbMessage,
  status: arbStatus,
  body: arbBody,
}) as fc.Arbitrary<{ message: string; status?: number; body?: string }>

/**
 * Превращает plain-input в `Error & { status?, body? }` без потери полей.
 * classifyError ожидает именно такую форму.
 */
function makeError(input: {
  message: string
  status?: number
  body?: string
}): Error & { status?: number; body?: string } {
  const err = new Error(input.message) as Error & {
    status?: number
    body?: string
  }
  if (input.status !== undefined) err.status = input.status
  if (input.body !== undefined) err.body = input.body
  return err
}

// ---------------------------------------------------------------------------
// Property 1: classifyError детерминизм
// ---------------------------------------------------------------------------

describe('errors — Property 1: classifyError детерминизм', () => {
  // Property 1: два последовательных вызова classifyError с одним и тем же
  // err возвращают одинаковый ErrorClass (Validates: Requirements 1.11).
  it('P1: classifyError(err) идентичен при двух подряд вызовах', () => {
    fc.assert(
      fc.property(arbErrorInput, (input) => {
        const err = makeError(input)
        const a = classifyError(err)
        const b = classifyError(err)
        expect(a).toBe(b)
      }),
      { numRuns: 100 },
    )
  })
})

// ---------------------------------------------------------------------------
// Property 2: classifyError чистота
// ---------------------------------------------------------------------------

describe('errors — Property 2: classifyError чистота', () => {
  // Property 2: после classifyError(err) поля message, status, body
  // равны исходным (Validates: Requirements 1.12).
  it('P2: classifyError не мутирует err.message / err.status / err.body', () => {
    fc.assert(
      fc.property(arbErrorInput, (input) => {
        const err = makeError(input)
        const originalMessage = err.message
        const originalStatus = err.status
        const originalBody = err.body

        classifyError(err)

        expect(err.message).toBe(originalMessage)
        expect(err.status).toBe(originalStatus)
        expect(err.body).toBe(originalBody)
      }),
      { numRuns: 100 },
    )
  })
})

// ---------------------------------------------------------------------------
// Property 3: Покрытие таблицы решений
// ---------------------------------------------------------------------------

describe('errors — Property 3: Покрытие таблицы решений classifyError', () => {
  // Property 3 (seed-based): для каждого достижимого класса существует input,
  // дающий classifyError(input) === expectedClass.
  // Источник истины — порядок веток в errors.ts::classifyError.
  // Validates: Requirements 1.4–1.10.

  type Seed = { input: { message: string; status?: number; body?: string }; cls: ErrorClass }

  const SEEDS: Seed[] = [
    // auth (status 401 / 403)
    { input: { message: 'unauthorized', status: 401 }, cls: 'auth' },
    { input: { message: 'forbidden', status: 403 }, cls: 'auth' },
    // quota_exceeded (429 + quota regex)
    { input: { message: 'insufficient_quota', status: 429 }, cls: 'quota_exceeded' },
    { input: { message: 'You exceeded your current quota', status: 429 }, cls: 'quota_exceeded' },
    // rate_limit (429 без quota-маркера)
    { input: { message: 'rate limit exceeded', status: 429 }, cls: 'rate_limit' },
    { input: { message: 'too many requests', status: 429 }, cls: 'rate_limit' },
    // overloaded (503 ИЛИ overload|capacity в message)
    { input: { message: 'service unavailable', status: 503 }, cls: 'overloaded' },
    { input: { message: 'overload' }, cls: 'overloaded' },
    { input: { message: 'capacity reached' }, cls: 'overloaded' },
    // server (любой 5xx, кроме 503 — он перехватывается ранее как overloaded)
    { input: { message: 'internal server error', status: 500 }, cls: 'server' },
    { input: { message: 'bad gateway', status: 502 }, cls: 'server' },
    // network (никакого status, message матчит NETWORK_RE)
    { input: { message: 'ECONNREFUSED 127.0.0.1:8080' }, cls: 'network' },
    { input: { message: 'fetch failed' }, cls: 'network' },
    // unknown (default)
    { input: { message: 'foo' }, cls: 'unknown' },
    { input: { message: '' }, cls: 'unknown' },
  ]

  // Property 3a: каждый seed классифицируется в ожидаемый класс.
  it('P3a: seed-inputs покрывают 7 достижимых классов (auth, quota_exceeded, rate_limit, overloaded, server, network, unknown)', () => {
    for (const { input, cls } of SEEDS) {
      const err = makeError(input)
      expect(classifyError(err)).toBe(cls)
    }

    // Проверяем, что наши seeds покрывают все 7 достижимых классов.
    const reachableSeen = new Set(SEEDS.map((s) => s.cls))
    const reachableExpected: ErrorClass[] = [
      'auth',
      'quota_exceeded',
      'rate_limit',
      'overloaded',
      'server',
      'network',
      'unknown',
    ]
    for (const cls of reachableExpected) {
      expect(reachableSeen.has(cls)).toBe(true)
    }
  })

  // Property 3b: pool_exhausted НЕ достижим через classifyError в v0.7.0.
  // Это design-документировано как TODO для v1.0 (Multi-key Mesh).
  // См. design.md § Точки расширения для v1.0.
  it('P3b: pool_exhausted не достижим через classifyError в v0.7.0 (TODO v1.0)', () => {
    fc.assert(
      fc.property(arbErrorInput, (input) => {
        const err = makeError(input)
        const cls = classifyError(err)
        expect(cls).not.toBe('pool_exhausted')
      }),
      { numRuns: 100 },
    )
  })

  // Property 3c: для произвольного input результат classifyError —
  // всегда один из 8 значений ErrorClass.
  it('P3c: classifyError всегда возвращает значение из ErrorClass union', () => {
    fc.assert(
      fc.property(arbErrorInput, (input) => {
        const err = makeError(input)
        const cls = classifyError(err)
        expect(ALL_CLASSES).toContain(cls)
      }),
      { numRuns: 100 },
    )
  })
})

// ---------------------------------------------------------------------------
// Property 4: BACKOFF инвариант
// ---------------------------------------------------------------------------

describe('errors — Property 4: BACKOFF инвариант', () => {
  // Property 4: для всех 8 классов выполняются базовые инварианты таблицы
  // backoff-кривых (Validates: Requirements 1.2).
  it('P4: BACKOFF[cls] удовлетворяет initialMs ≥ 0, multiplier ≥ 1, maxRetries ≥ 0; capMs ≥ initialMs если maxRetries > 0', () => {
    fc.assert(
      fc.property(arbErrorClass, (cls) => {
        const cfg = BACKOFF[cls]

        expect(cfg.initialMs).toBeGreaterThanOrEqual(0)
        expect(cfg.multiplier).toBeGreaterThanOrEqual(1)
        expect(cfg.maxRetries).toBeGreaterThanOrEqual(0)

        if (cfg.maxRetries > 0) {
          expect(cfg.capMs).toBeGreaterThanOrEqual(cfg.initialMs)
        }
      }),
      { numRuns: 100 },
    )
  })

  // Sanity-check: ERROR_CLASS_LABEL_RU и BACKOFF определены для всех 8 классов.
  it('P4-meta: BACKOFF и ERROR_CLASS_LABEL_RU полны (все 8 классов)', () => {
    for (const cls of ALL_CLASSES) {
      expect(BACKOFF[cls]).toBeDefined()
      expect(ERROR_CLASS_LABEL_RU[cls]).toBeDefined()
      expect(typeof ERROR_CLASS_LABEL_RU[cls]).toBe('string')
    }
  })
})

// ---------------------------------------------------------------------------
// Property 5: backoffDelay монотонность и границы
// ---------------------------------------------------------------------------

describe('errors — Property 5: backoffDelay монотонность и границы', () => {
  // attempt ограничиваем 100, чтобы избежать переполнений с multiplier^attempt.
  const arbAttempt = fc.nat({ max: 100 })

  // Property 5a: 0 ≤ backoffDelay(cls, attempt) ≤ capMs.
  it('P5a: 0 ≤ backoffDelay(cls, attempt) ≤ BACKOFF[cls].capMs', () => {
    fc.assert(
      fc.property(arbErrorClass, arbAttempt, (cls, attempt) => {
        const d = backoffDelay(cls, attempt)
        expect(d).toBeGreaterThanOrEqual(0)
        expect(d).toBeLessThanOrEqual(BACKOFF[cls].capMs)
      }),
      { numRuns: 100 },
    )
  })

  // Property 5b: backoffDelay монотонно неубывает по attempt.
  it('P5b: backoffDelay(cls, n) ≤ backoffDelay(cls, n + 1)', () => {
    fc.assert(
      fc.property(arbErrorClass, arbAttempt, (cls, attempt) => {
        const a = backoffDelay(cls, attempt)
        const b = backoffDelay(cls, attempt + 1)
        expect(a).toBeLessThanOrEqual(b)
      }),
      { numRuns: 100 },
    )
  })

  // Property 5c: backoffDelay(cls, 0) === min(initialMs, capMs).
  // Для multiplier^0 === 1, поэтому первая задержка — initialMs (или capMs,
  // если initialMs > capMs, что в практике не должно случаться, но формула это
  // покрывает).
  it('P5c: backoffDelay(cls, 0) === min(initialMs, capMs)', () => {
    fc.assert(
      fc.property(arbErrorClass, (cls) => {
        const cfg = BACKOFF[cls]
        const expected = Math.min(cfg.initialMs, cfg.capMs)
        expect(backoffDelay(cls, 0)).toBe(expected)
      }),
      { numRuns: 100 },
    )
  })
})
