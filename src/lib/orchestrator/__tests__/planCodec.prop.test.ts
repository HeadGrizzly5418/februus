/**
 * Property 21: Plan_Codec round-trip + детерминизм
 *
 * Validates: Requirements 5.13, 5.14
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { encodePlan, decodePlan, normalizePlan } from '../planCodec'
import { arbPlan } from '../../../test/arbitraries/orchestrator'
import type { Plan } from '../../../types/orchestrator'

describe('Plan_Codec — Property 21', () => {
  it('P21-a: round-trip decodePlan(encodePlan(normalizePlan(p))) ≡ normalizePlan(p)', () => {
    fc.assert(
      fc.property(arbPlan(), (p: Plan) => {
        const normalized = normalizePlan(p)
        const encoded = encodePlan(normalized)
        const decoded = decodePlan(encoded)
        expect(decoded).toEqual(normalized)
      }),
    )
  })

  it('P21-b: encodePlan is deterministic', () => {
    fc.assert(
      fc.property(arbPlan(), (p: Plan) => {
        const first = encodePlan(p)
        const second = encodePlan(p)
        expect(first).toBe(second)
      }),
    )
  })

  it('P21-c: normalizePlan is idempotent', () => {
    fc.assert(
      fc.property(arbPlan(), (p: Plan) => {
        const once = normalizePlan(p)
        const twice = normalizePlan(once)
        expect(twice).toEqual(once)
      }),
    )
  })

  it('P21-d: subtasks are sorted by id ASC after normalization', () => {
    fc.assert(
      fc.property(arbPlan(), (p: Plan) => {
        const normalized = normalizePlan(p)
        for (let i = 1; i < normalized.subtasks.length; i++) {
          expect(normalized.subtasks[i].id >= normalized.subtasks[i - 1].id).toBe(true)
        }
      }),
    )
  })

  it('P21-e: files and dependsOn are sorted ASC after normalization', () => {
    fc.assert(
      fc.property(arbPlan(), (p: Plan) => {
        const normalized = normalizePlan(p)
        for (const s of normalized.subtasks) {
          for (let i = 1; i < s.files.length; i++) {
            expect(s.files[i] >= s.files[i - 1]).toBe(true)
          }
          for (let i = 1; i < s.dependsOn.length; i++) {
            expect(s.dependsOn[i] >= s.dependsOn[i - 1]).toBe(true)
          }
        }
      }),
    )
  })

  it('P21-f: invalid JSON throws SyntaxError', () => {
    expect(() => decodePlan('not json')).toThrow(SyntaxError)
  })

  it('P21-g: invalid structure throws Error', () => {
    expect(() => decodePlan('null')).toThrow()
    expect(() => decodePlan('"string"')).toThrow()
    expect(() => decodePlan('{"id":"x","goal":"y"}')).toThrow() // missing subtasks
  })
})
