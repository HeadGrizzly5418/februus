/**
 * Property 5: Checkpoint creation iff applied
 *
 * Validates: Requirements 1.8
 *
 * checkpoint присутствует тогда и только тогда, когда хотя бы один ханк применён.
 * checkpoint.before === original content.
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { hunkSplit } from '../hunkSplit'
import { applyHunksTo } from '../applyEngine'
import type { HunkDecision } from '../../../types/diff'

/** Генерирует текст из строк. */
const arbTextLines = (): fc.Arbitrary<string> =>
  fc
    .array(
      fc.string({ minLength: 0, maxLength: 40 }).map((s) => s.replace(/[\r\n]/g, '')),
      { minLength: 1, maxLength: 20 },
    )
    .map((lines) => lines.join('\n'))

describe('Apply_Engine — Property 5', () => {
  it('P5: checkpoint present iff at least one hunk was applied', () => {
    fc.assert(
      fc.property(
        arbTextLines(),
        arbTextLines(),
        fc.array(fc.constantFrom<HunkDecision>('apply', 'reject'), {
          minLength: 0,
          maxLength: 10,
        }),
        (oldText, newText, decisionTemplate) => {
          const hunks = hunkSplit(oldText, newText)
          if (hunks.length === 0) return

          // Используем шаблон решений (циклически).
          const decisions: HunkDecision[] = hunks.map(
            (_, i) => decisionTemplate[i % Math.max(1, decisionTemplate.length)] ?? 'apply',
          )

          const result = applyHunksTo(oldText, hunks, decisions)

          const anyApplied = result.hunkStatuses.some((s) => s === 'applied')

          if (anyApplied) {
            expect(result.checkpoint).toBeDefined()
            expect(result.checkpoint!.before).toBe(oldText)
          } else {
            expect(result.checkpoint).toBeUndefined()
          }
        },
      ),
    )
  })

  it('P5-b: checkpoint.before equals original content exactly', () => {
    fc.assert(
      fc.property(arbTextLines(), arbTextLines(), (oldText, newText) => {
        const hunks = hunkSplit(oldText, newText)
        if (hunks.length === 0) return

        const result = applyHunksTo(oldText, hunks, hunks.map(() => 'apply'))

        if (result.checkpoint !== undefined) {
          expect(result.checkpoint.before).toBe(oldText)
        }
      }),
    )
  })

  it('P5-c: no checkpoint when all hunks rejected', () => {
    fc.assert(
      fc.property(arbTextLines(), arbTextLines(), (oldText, newText) => {
        const hunks = hunkSplit(oldText, newText)
        if (hunks.length === 0) return

        const result = applyHunksTo(oldText, hunks, hunks.map(() => 'reject'))

        expect(result.checkpoint).toBeUndefined()
      }),
    )
  })

  it('P5-d: no checkpoint when no hunks', () => {
    fc.assert(
      fc.property(arbTextLines(), (text) => {
        const result = applyHunksTo(text, [], [])
        expect(result.checkpoint).toBeUndefined()
      }),
    )
  })
})
