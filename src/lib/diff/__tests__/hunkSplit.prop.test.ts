/**
 * Property 3: Hunk separation invariant
 *
 * Validates: Requirements 1.2
 *
 * Генерируем пары (current, proposed) через fc.string/fc.array(fc.string()),
 * проверяем расстояние между соседними ханками ≥ 3 строки контекста.
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { hunkSplit } from '../hunkSplit'

const CONTEXT_LINES = 3

/** Генерирует текст из строк. */
const arbTextLines = (): fc.Arbitrary<string> =>
  fc
    .array(fc.string({ minLength: 0, maxLength: 40 }), { minLength: 0, maxLength: 30 })
    .map((lines) => lines.join('\n'))

describe('hunkSplit — Property 3', () => {
  it('P3: adjacent hunks have ≥ 3 context lines between them (no overlap)', () => {
    fc.assert(
      fc.property(arbTextLines(), arbTextLines(), (oldText, newText) => {
        const hunks = hunkSplit(oldText, newText)

        // Проверяем что ханки не перекрываются и между ними ≥ 3 строки.
        for (let i = 1; i < hunks.length; i++) {
          const prev = hunks[i - 1]
          const curr = hunks[i]

          // Конец предыдущего ханка в старом файле (1-based, exclusive).
          const prevEnd = prev.oldStart + prev.oldLines
          // Начало текущего ханка в старом файле (1-based, inclusive).
          const currStart = curr.oldStart

          // Расстояние между ханками (строки между ними).
          const gap = currStart - prevEnd
          expect(gap).toBeGreaterThanOrEqual(CONTEXT_LINES)
        }
      }),
    )
  })

  it('P3-b: hunks are in strictly increasing oldStart order', () => {
    fc.assert(
      fc.property(arbTextLines(), arbTextLines(), (oldText, newText) => {
        const hunks = hunkSplit(oldText, newText)
        for (let i = 1; i < hunks.length; i++) {
          expect(hunks[i].oldStart).toBeGreaterThan(hunks[i - 1].oldStart)
        }
      }),
    )
  })

  it('P3-c: identical texts produce no hunks', () => {
    fc.assert(
      fc.property(arbTextLines(), (text) => {
        const hunks = hunkSplit(text, text)
        expect(hunks).toHaveLength(0)
      }),
    )
  })

  it('P3-d: oldLines/newLines match actual line counts in each hunk', () => {
    fc.assert(
      fc.property(arbTextLines(), arbTextLines(), (oldText, newText) => {
        const hunks = hunkSplit(oldText, newText)
        for (const hunk of hunks) {
          const actualOld = hunk.lines.filter((l) => l.kind !== '+').length
          const actualNew = hunk.lines.filter((l) => l.kind !== '-').length
          expect(hunk.oldLines).toBe(actualOld)
          expect(hunk.newLines).toBe(actualNew)
        }
      }),
    )
  })
})
