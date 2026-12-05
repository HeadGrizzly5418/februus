// Feature: februus-v0-9-memory-skills, Property 5: kwargsForTagPrefix biconditional
//
// Validates: Requirements 16.1, 16.2
// Properties: P5
//
// Property-тест для `kwargsForTagPrefix` из `src/agent.ts`. Проверяет
// биусловие:
//
//   kwargsForTagPrefix(buf) !== undefined
//     ↔
//   buf.trimStart() startsWith `<skill_save` ИЛИ `<skill_update`
//
// и что когда возвращается определённое значение — `temperature === 0.2`.
//
// Генератор:
//
//  - **Positive cases:** произвольный `whitespace` (включая пробелы,
//    табы, переводы строк, U+00A0 и т.д.) + один из `<skill_save`,
//    `<skill_save ...`, `<skill_update`, `<skill_update ...` + любой
//    suffix.
//
//  - **Negative cases:** произвольная строка, у которой `trimStart()` НЕ
//    начинается с `<skill_save` или `<skill_update`. Чтобы покрыть
//    «соседние» теги (memory_save, memory_recall, skill_list,
//    edit, finish и т.д.), и в том числе обычные строки без `<` —
//    генератор смешивает три источника.
//
// Минимум 100 итераций каждый sub-property через `numRuns: 100`.

import fc from 'fast-check'
import { describe, it, expect } from 'vitest'
import { kwargsForTagPrefix } from '../../agent'

// ---------------------------------------------------------------------------
// Inline arbitraries
// ---------------------------------------------------------------------------

/**
 * Whitespace перед тегом — то, что съедает `String.prototype.trimStart`.
 * Включаем явно: ASCII-пробел, табы, перевод строк, CR и пустую строку.
 * `trimStart` обрабатывает все Unicode whitespace одинаково; этого
 * подмножества достаточно, чтобы убедиться, что префикс не зависит от
 * вида ведущих пробелов.
 */
const arbLeadingWhitespace = fc.stringMatching(/^[ \t\n\r\v\f]*$/)

/**
 * Хвост после тега — любая строка. Полезные corner-cases: пусто,
 * атрибуты с пробелом, перенос строки, сразу `>`. Длину ограничиваем
 * 200 символами для скорости.
 */
const arbTagSuffix = fc.string({ maxLength: 200 })

/**
 * Положительный тег: ровно `<skill_save` или `<skill_update`. Дальше
 * может идти что угодно (атрибуты, пробел, конец строки) — для
 * биусловия достаточно префикса.
 */
const arbPositiveTag = fc.constantFrom('<skill_save', '<skill_update')

/**
 * Положительный buf: leading-whitespace + тег + произвольный хвост.
 */
const arbPositiveBuf = fc
  .tuple(arbLeadingWhitespace, arbPositiveTag, arbTagSuffix)
  .map(([ws, tag, suffix]) => ws + tag + suffix)

/**
 * Префиксы тегов, которые НЕ должны срабатывать. Эти кандидаты — самые
 * близкие соседи по namespace (`<skill_*`, `<memory_*`) плюс существующие
 * v0.8 теги.
 */
const NEGATIVE_TAG_PREFIXES = [
  '<skill_list',
  '<skill_delete', // не существует, но префикс начинается на skill_
  '<skill_save_', // ловушка: '<skill_save_' — префикс длинее
  '<memory_save',
  '<memory_recall',
  '<edit',
  '<read',
  '<list',
  '<create',
  '<delete',
  '<finish',
  '<note',
  '<search',
  '<random_tag',
] as const

/**
 * Чистая строка без `<` — гарантированно не префикс никакого тега.
 * Используется как «несгенерированные» negative cases, чтобы покрыть
 * случай, когда `trimStart()` начинается со скаляра или текста.
 */
const arbPlainNonTag = fc.string({ maxLength: 200 }).filter((s) => {
  // Чтобы не мешать с positive-генератором, фильтруем строки, у которых
  // trimStart начинается с `<skill_save` или `<skill_update`. Также
  // отбрасываем пустую строку — это пограничный, отдельно проверяемый
  // negative case.
  const t = s.trimStart()
  if (t === '') return true // пустая строка валидна для negative
  return !t.startsWith('<skill_save') && !t.startsWith('<skill_update')
})

/**
 * Negative buf: один из вариантов
 *  - leading-whitespace + один из NEGATIVE_TAG_PREFIXES + хвост;
 *  - произвольная plain-строка без skill_save/skill_update в начале.
 *
 * Внимание к ловушке `<skill_save_`: `String.prototype.startsWith` для
 * `'<skill_save'` вернёт `true` для `'<skill_save_'`, поэтому такой
 * вариант ОЖИДАЕМО даёт positive-исход и обрабатывается отдельно.
 * В genericом negative-генераторе мы исключаем этот трюк через
 * фильтр ниже.
 */
const arbNegativeBuf = fc.oneof(
  fc
    .tuple(
      arbLeadingWhitespace,
      fc.constantFrom(...NEGATIVE_TAG_PREFIXES),
      arbTagSuffix,
    )
    .map(([ws, tag, suffix]) => ws + tag + suffix)
    .filter((buf) => {
      // Контроль качества генератора: убедимся, что итоговый buf после
      // trimStart всё ещё НЕ начинается с positive-префиксов. Случай
      // <skill_save_ — startsWith('<skill_save') = true, поэтому
      // отбрасываем.
      const t = buf.trimStart()
      return !t.startsWith('<skill_save') && !t.startsWith('<skill_update')
    }),
  arbPlainNonTag,
)

/**
 * Произвольный buf — союз positive и negative. Используется для
 * биусловного property-теста.
 */
const arbAnyBuf = fc.oneof(arbPositiveBuf, arbNegativeBuf)

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

describe('kwargsForTagPrefix — Property 5: biconditional (REQ 16.1, 16.2)', () => {
  it('positive case → returns { temperature: 0.2 }', () => {
    fc.assert(
      fc.property(arbPositiveBuf, (buf) => {
        const result = kwargsForTagPrefix(buf)
        expect(result).toBeDefined()
        // REQ 16.1 — единственное возвращаемое значение `temperature: 0.2`.
        expect(result).toEqual({ temperature: 0.2 })
      }),
      { numRuns: 100 },
    )
  })

  it('negative case → returns undefined (REQ 16.2)', () => {
    fc.assert(
      fc.property(arbNegativeBuf, (buf) => {
        const result = kwargsForTagPrefix(buf)
        expect(result).toBeUndefined()
      }),
      { numRuns: 100 },
    )
  })

  it('biconditional: defined ↔ trimStart starts with positive prefix', () => {
    fc.assert(
      fc.property(arbAnyBuf, (buf) => {
        const trimmed = buf.trimStart()
        const startsWithPositive =
          trimmed.startsWith('<skill_save') ||
          trimmed.startsWith('<skill_update')
        const result = kwargsForTagPrefix(buf)
        if (startsWithPositive) {
          expect(result).toEqual({ temperature: 0.2 })
        } else {
          expect(result).toBeUndefined()
        }
      }),
      { numRuns: 100 },
    )
  })
})
