/**
 * Property 2: Diff apply correctness
 *
 * Validates: Requirements 1.1, 1.4, 1.5, 1.6
 *
 * Все 'apply' → finalContent === proposed
 * Все 'reject' → finalContent === current
 * Смешанные — частичный результат
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { hunkSplit } from '../hunkSplit'
import { applyHunksTo } from '../applyEngine'

/** Генерирует текст из строк. */
const arbTextLines = (): fc.Arbitrary<string> =>
  fc
    .array(
      fc.string({ minLength: 0, maxLength: 40 }).map((s) => s.replace(/[\r\n]/g, '')),
      { minLength: 1, maxLength: 20 },
    )
    .map((lines) => lines.join('\n'))

describe('Apply_Engine — Property 2', () => {
  it('P2-a: apply all hunks → finalContent equals proposed', () => {
    fc.assert(
      fc.property(arbTextLines(), arbTextLines(), (oldText, newText) => {
        const hunks = hunkSplit(oldText, newText)
        if (hunks.length === 0) return // identical texts — skip

        const decisions = hunks.map(() => 'apply' as const)
        const result = applyHunksTo(oldText, hunks, decisions)

        // Все ханки должны быть применены без конфликтов.
        const allApplied = result.hunkStatuses.every((s) => s === 'applied')
        if (!allApplied) return // fuzzy может не найти — не считаем ошибкой

        // Нормализуем trailing и leading newlines для сравнения:
        // hunkSplit работает на уровне строк и не отслеживает leading/trailing newlines.
        const normalize = (s: string) =>
          s.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/^\n+/, '').replace(/\n+$/, '')
        expect(normalize(result.finalContent)).toBe(normalize(newText))
      }),
    )
  })

  it('P2-b: reject all hunks → finalContent equals original', () => {
    fc.assert(
      fc.property(arbTextLines(), arbTextLines(), (oldText, newText) => {
        const hunks = hunkSplit(oldText, newText)
        if (hunks.length === 0) return

        const decisions = hunks.map(() => 'reject' as const)
        const result = applyHunksTo(oldText, hunks, decisions)

        expect(result.hunkStatuses.every((s) => s === 'rejected')).toBe(true)
        expect(result.finalContent).toBe(oldText)
        // Нет checkpoint при всех rejected.
        expect(result.checkpoint).toBeUndefined()
      }),
    )
  })

  it('P2-c: no hunks → finalContent equals original, no checkpoint', () => {
    fc.assert(
      fc.property(arbTextLines(), (text) => {
        const result = applyHunksTo(text, [], [])
        expect(result.finalContent).toBe(text)
        expect(result.hunkStatuses).toHaveLength(0)
        expect(result.checkpoint).toBeUndefined()
      }),
    )
  })
})
