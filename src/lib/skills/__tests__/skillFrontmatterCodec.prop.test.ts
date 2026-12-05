// Feature: februus-v0-9-memory-skills, Property 3: Skill codec roundtrip
//
// Validates: Requirements 7.1, 7.2, 7.3, 7.4
// Properties: P3
//
// Property-тест для `src/lib/skills/skillFrontmatterCodec.ts`. Проверяет
// roundtrip-инвариант кодека:
//
//   parseSkill(serializeSkill(meta, body)) deep-equal { meta, body }
//
// для произвольного валидного `SkillFrontmatter` (`name`, `category` —
// non-empty строки; `tags`, `when` — массивы строк; `description` — строка)
// и любого `body: string`.
//
// Контракт codec-а (зафиксирован в design.md § P3 и в JSDoc файла codec-а):
// элементы массивов `tags` и `when` НЕ должны содержать `[`, `]` или
// переводов строк (`\n`/`\r`) — иначе inline-YAML ломается. Поэтому
// генератор `arbArrayItem` ниже исключает эти символы. Скаляры (`name`,
// `category`, `description`) и `body` codec-а обрабатывает через
// JSON-stringify-фолбэк, поэтому здесь генератор шире.
//
// Без моков: используется реальный `js-yaml` через codec.

import fc from 'fast-check'
import { describe, it, expect } from 'vitest'
import {
  serializeSkill,
  parseSkill,
  type SkillFrontmatter,
} from '../skillFrontmatterCodec'

// ---------------------------------------------------------------------------
// Inline arbitraries
// ---------------------------------------------------------------------------

/**
 * Пул печатных ASCII-символов (0x20–0x7E) — безопасный базовый алфавит,
 * не вносящий зависимостей от behaviour парсера на нестандартных
 * управляющих символах. Достаточно богат, чтобы покрывать все
 * YAML-чувствительные символы (`#`, `:`, `&`, `*`, `!`, `|`, `>`, `'`,
 * `"`, `%`, `@`, `` ` ``, `-`, `[`, `]`, `{`, `}`, `,`).
 */
const ASCII_PRINTABLE: string[] = (() => {
  const out: string[] = []
  for (let c = 0x20; c <= 0x7e; c++) out.push(String.fromCharCode(c))
  return out
})()

/** Skill-scalar: любой printable-ASCII текст. */
const arbScalarChar = fc.constantFrom(...ASCII_PRINTABLE)

/** Non-empty scalar (для `name`, `category`). */
const arbNonEmptyScalar: fc.Arbitrary<string> = fc
  .array(arbScalarChar, { minLength: 1, maxLength: 24 })
  .map((chars) => chars.join(''))

/** Произвольный scalar (для `description`); может быть пустым. */
const arbScalar: fc.Arbitrary<string> = fc
  .array(arbScalarChar, { minLength: 0, maxLength: 32 })
  .map((chars) => chars.join(''))

/**
 * Элемент массива `tags`/`when`. Контракт codec-а: НЕ может содержать
 * `[`, `]`, `\n`, `\r` (см. design.md § P3 и JSDoc codec-а).
 *
 * Примечание: codec умеет JSON-quoting-фолбэк для большинства других
 * "сложных" символов в array-items (запятые, кавычки, ведущий дефис и
 * т.п.); ограничение на `[`/`]`/newline зафиксировано как явный контракт.
 */
const ARRAY_ITEM_CHARS: string[] = ASCII_PRINTABLE.filter(
  (c) => c !== '[' && c !== ']',
)
const arbArrayItemChar = fc.constantFrom(...ARRAY_ITEM_CHARS)
const arbArrayItem: fc.Arbitrary<string> = fc
  .array(arbArrayItemChar, { minLength: 0, maxLength: 16 })
  .map((chars) => chars.join(''))

/** Массив `tags`/`when` длиной 0–5. */
const arbStringArray: fc.Arbitrary<string[]> = fc.array(arbArrayItem, {
  minLength: 0,
  maxLength: 5,
})

/** Произвольный валидный `SkillFrontmatter`. */
const arbSkillFrontmatter: fc.Arbitrary<SkillFrontmatter> = fc.record({
  name: arbNonEmptyScalar,
  category: arbNonEmptyScalar,
  tags: arbStringArray,
  description: arbScalar,
  when: arbStringArray,
})

/**
 * Body — любая строка. Используем расширенный пул, включающий
 * переводы строк, табуляции и `---` в составе текста, чтобы покрыть
 * краевые случаи парсера (повторные `---` после frontmatter).
 */
const BODY_CHARS: string[] = [
  ...ASCII_PRINTABLE,
  '\n',
  '\n',
  '\n', // weight up `\n`
  '\t',
  '\r',
]
const arbBodyChar = fc.constantFrom(...BODY_CHARS)
const arbBody: fc.Arbitrary<string> = fc
  .array(arbBodyChar, { minLength: 0, maxLength: 80 })
  .map((chars) => chars.join(''))

// ---------------------------------------------------------------------------
// P3 — Roundtrip
// ---------------------------------------------------------------------------

describe('Skill_Frontmatter_Codec — Property 3', () => {
  // Property 3: parseSkill(serializeSkill(meta, body)) deep-equals { meta, body }
  it('P3: roundtrip for valid SkillFrontmatter and arbitrary body', () => {
    fc.assert(
      fc.property(arbSkillFrontmatter, arbBody, (meta, body) => {
        const serialized = serializeSkill(meta, body)
        const parsed = parseSkill(serialized)
        expect(parsed.meta).toEqual(meta)
        expect(parsed.body).toBe(body)
      }),
      { numRuns: 100 },
    )
  })
})
