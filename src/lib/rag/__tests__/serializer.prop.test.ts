/**
 * Property 12: Index_Serializer round-trip
 *
 * Validates: Requirements 3.10, 3.11
 *
 * Проверяем:
 *  P12-a  indexFromJson(indexToJson(s)) ≡ normalizeSnapshot(s)
 *  P12-b  indexToJson детерминирован.
 *  P12-c  normalizeSnapshot идемпотентен.
 *  P12-d  Невалидный JSON → SyntaxError.
 *  P12-e  Невалидная структура → Error.
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { indexToJson, indexFromJson, normalizeSnapshot } from '../serializer'
import { arbIndexSnapshot } from '../../../test/arbitraries/index'
import type { IndexSnapshot } from '../types'

describe('Index_Serializer — Property 12', () => {
  it('P12-a: round-trip indexFromJson(indexToJson(s)) ≡ normalizeSnapshot(s)', () => {
    fc.assert(
      fc.property(arbIndexSnapshot(), (s: IndexSnapshot) => {
        const json = indexToJson(s)
        const decoded = indexFromJson(json)
        const normalized = normalizeSnapshot(s)
        expect(decoded).toEqual(normalized)
      }),
    )
  })

  it('P12-b: indexToJson is deterministic', () => {
    fc.assert(
      fc.property(arbIndexSnapshot(), (s: IndexSnapshot) => {
        const first = indexToJson(s)
        const second = indexToJson(s)
        expect(first).toBe(second)
      }),
    )
  })

  it('P12-c: normalizeSnapshot is idempotent', () => {
    fc.assert(
      fc.property(arbIndexSnapshot(), (s: IndexSnapshot) => {
        const once = normalizeSnapshot(s)
        const twice = normalizeSnapshot(once)
        expect(twice).toEqual(once)
      }),
    )
  })

  it('P12-d: files are sorted by path ASC after normalization', () => {
    fc.assert(
      fc.property(arbIndexSnapshot(), (s: IndexSnapshot) => {
        const normalized = normalizeSnapshot(s)
        for (let i = 1; i < normalized.files.length; i++) {
          expect(normalized.files[i].path >= normalized.files[i - 1].path).toBe(true)
        }
      }),
    )
  })

  it('P12-e: chunks are sorted by idx ASC after normalization', () => {
    fc.assert(
      fc.property(arbIndexSnapshot(), (s: IndexSnapshot) => {
        const normalized = normalizeSnapshot(s)
        for (const file of normalized.files) {
          for (let i = 1; i < file.chunks.length; i++) {
            expect(file.chunks[i].idx).toBeGreaterThan(file.chunks[i - 1].idx)
          }
        }
      }),
    )
  })

  it('P12-f: invalid JSON throws SyntaxError', () => {
    expect(() => indexFromJson('not json')).toThrow(SyntaxError)
    expect(() => indexFromJson('{invalid}')).toThrow()
  })

  it('P12-g: invalid structure throws Error', () => {
    expect(() => indexFromJson('{"version":2,"files":[]}')).toThrow()
    expect(() => indexFromJson('{"version":1}')).toThrow()
    expect(() => indexFromJson('null')).toThrow()
    expect(() => indexFromJson('"string"')).toThrow()
  })
})
