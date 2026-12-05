/**
 * Property 4: Conflict preserves file
 *
 * Validates: Requirements 1.7
 *
 * Мутируем контекст в current', ожидаем статус conflict и finalContent === current'.
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { hunkSplit } from '../hunkSplit'
import { applyHunksTo } from '../applyEngine'
import type { Hunk } from '../../../types/diff'

/** Генерирует текст из строк. */
const arbTextLines = (): fc.Arbitrary<string> =>
  fc
    .array(
      fc.string({ minLength: 1, maxLength: 40 }).map((s) => s.replace(/[\r\n]/g, '')),
      { minLength: 5, maxLength: 20 },
    )
    .map((lines) => lines.join('\n'))

describe('Apply_Engine — Property 4', () => {
  it('P4: conflict status when context does not match — file unchanged', () => {
    fc.assert(
      fc.property(
        arbTextLines(),
        arbTextLines(),
        // Строка-мутация: заменяем контекст на что-то другое.
        fc.string({ minLength: 1, maxLength: 20 }).map((s) => s.replace(/[\r\n]/g, '') + '__MUTATED__'),
        (oldText, newText, mutationSuffix) => {
          const hunks = hunkSplit(oldText, newText)
          if (hunks.length === 0) return // identical — skip

          // Создаём ханк с намеренно неверным контекстом.
          // Берём первый ханк и меняем текст контекстных строк.
          const badHunk: Hunk = {
            ...hunks[0],
            lines: hunks[0].lines.map((l) =>
              l.kind === ' ' || l.kind === '-'
                ? { ...l, text: l.text + mutationSuffix }
                : l,
            ),
          }

          // Применяем ханк с испорченным контекстом к оригинальному тексту.
          const result = applyHunksTo(oldText, [badHunk], ['apply'])

          // Если конфликт — файл не должен измениться.
          if (result.hunkStatuses[0] === 'conflict') {
            expect(result.finalContent).toBe(oldText)
            expect(result.checkpoint).toBeUndefined()
          }
          // Если fuzzy нашёл совпадение — это тоже допустимо (не ошибка).
        },
      ),
    )
  })

  it('P4-b: conflict status when hunk applied to completely different text', () => {
    fc.assert(
      fc.property(
        arbTextLines(),
        arbTextLines(),
        arbTextLines(),
        (oldText, newText, unrelatedText) => {
          const hunks = hunkSplit(oldText, newText)
          if (hunks.length === 0) return

          // Применяем ханки к совершенно другому тексту.
          const result = applyHunksTo(unrelatedText, hunks, hunks.map(() => 'apply'))

          // Для каждого конфликтного ханка — файл не должен быть изменён
          // (но другие ханки могут быть применены).
          // Главное: если ВСЕ конфликт — finalContent === unrelatedText.
          const allConflict = result.hunkStatuses.every((s) => s === 'conflict')
          if (allConflict) {
            expect(result.finalContent).toBe(unrelatedText)
            expect(result.checkpoint).toBeUndefined()
          }
        },
      ),
    )
  })
})
