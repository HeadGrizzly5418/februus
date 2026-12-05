// Feature: februus-v0-9-memory-skills, Property 4: matchSkills invariants
//
// Validates: Requirements 8.6, 9.2, 9.3, 9.4, 9.5
// Properties: P4
//
// Property-тесты для `src/lib/skills/skillMatcher.ts`. Проверяют три
// под-инварианта `matchSkills(userMessage, index)`:
//
//   P4.a Positivity:  каждый элемент результата имеет `score > 0`
//                     (REQ 9.3 — skill включается iff score > 0).
//   P4.b Ordering:    для соседних `r[i], r[i+1]` выполняется
//                     лексикографический порядок
//                     `(score desc, matchedTags desc, name asc)`
//                     (REQ 9.4).
//   P4.c Determinism: `matchSkills(msg, index)` deep-equal
//                     `matchSkills(msg, index)` (вызвано дважды; REQ 9.5).
//
// Генераторы:
//
//   * `arbSkill` — `Skill` с произвольными `name` (non-empty printable
//     ASCII), `tags` / `when` (массивы строк через тот же arbitrary,
//     что P3: без `[`, `]`, `\n`, `\r`). `category`, `description`,
//     `body` фиксируем константами — matcher их не использует.
//   * `arbSkillIndex` — массив 0..6 skills, прогнанный через
//     `buildSkillIndex` (REQ 8.6). Размер ограничен сверху, чтобы
//     `numRuns: 100` оставался быстрым.
//   * `arbUserMessage` — произвольная строка из расширенного пула
//     (printable ASCII + whitespace), длина 0..40.
//
// Без моков: используется реальный `buildSkillIndex` / `matchSkills`.

import fc from 'fast-check'
import { describe, it, expect } from 'vitest'
import {
  buildSkillIndex,
  matchSkills,
  type SkillIndex,
} from '../skillMatcher'
import type { Skill } from '../skillFrontmatterCodec'

// ---------------------------------------------------------------------------
// Inline arbitraries
// ---------------------------------------------------------------------------

/**
 * Пул печатных ASCII-символов (0x20–0x7E) — безопасный базовый алфавит
 * для имён, сообщений и tag/when items. Включает все YAML-чувствительные
 * символы и пунктуацию, что даёт matcher-у нетривиальные tokenize-кейсы.
 */
const ASCII_PRINTABLE: string[] = (() => {
  const out: string[] = []
  for (let c = 0x20; c <= 0x7e; c++) out.push(String.fromCharCode(c))
  return out
})()

/** Char arbitrary для skill name / scalar полей. */
const arbScalarChar = fc.constantFrom(...ASCII_PRINTABLE)

/** Non-empty skill name (1..16 chars). */
const arbName: fc.Arbitrary<string> = fc
  .array(arbScalarChar, { minLength: 1, maxLength: 16 })
  .map((chars) => chars.join(''))

/**
 * Элемент массива `tags` / `when`. Тот же контракт, что у P3
 * (skillFrontmatterCodec.prop.test.ts): НЕ может содержать `[`, `]`,
 * `\n`, `\r`. Длина 0..12. Здесь это ограничение не критично для
 * matcher-а (он не сериализует skill через codec), но мы держим тот
 * же arbitrary для единообразия с design.md § P4.
 */
const ARRAY_ITEM_CHARS: string[] = ASCII_PRINTABLE.filter(
  (c) => c !== '[' && c !== ']',
)
const arbArrayItemChar = fc.constantFrom(...ARRAY_ITEM_CHARS)
const arbArrayItem: fc.Arbitrary<string> = fc
  .array(arbArrayItemChar, { minLength: 0, maxLength: 12 })
  .map((chars) => chars.join(''))

/** Массив `tags` / `when` длиной 0..4. */
const arbStringArray: fc.Arbitrary<string[]> = fc.array(arbArrayItem, {
  minLength: 0,
  maxLength: 4,
})

/**
 * Произвольный `Skill`. `category` / `description` / `body` — постоянные
 * константы: matcher их не читает (REQ 9.2–9.4 опираются только на
 * `meta.name`, `meta.tags`, `meta.when`).
 */
const arbSkill: fc.Arbitrary<Skill> = fc
  .record({
    name: arbName,
    tags: arbStringArray,
    when: arbStringArray,
  })
  .map(({ name, tags, when }) => ({
    meta: {
      name,
      category: 'cat',
      tags,
      description: 'desc',
      when,
    },
    body: '',
  }))

/**
 * Произвольный `SkillIndex`. Размер 0..6 — достаточно для покрытия
 * tie-break-ов сортировки и пустого индекса, без раздувания времени
 * выполнения.
 */
const arbSkillIndex: fc.Arbitrary<SkillIndex> = fc
  .array(arbSkill, { minLength: 0, maxLength: 6 })
  .map((skills) => buildSkillIndex(skills))

/**
 * userMessage — произвольная строка. Расширенный пул включает
 * whitespace и табуляцию, чтобы покрыть tokenizer (split `/\s+/`).
 * Длина 0..40.
 */
const MESSAGE_CHARS: string[] = [...ASCII_PRINTABLE, ' ', ' ', '\t', '\n']
const arbMessageChar = fc.constantFrom(...MESSAGE_CHARS)
const arbUserMessage: fc.Arbitrary<string> = fc
  .array(arbMessageChar, { minLength: 0, maxLength: 40 })
  .map((chars) => chars.join(''))

// ---------------------------------------------------------------------------
// P4 — matchSkills invariants
// ---------------------------------------------------------------------------

describe('Skill_Matcher — Property 4', () => {
  // Property 4.a: каждый элемент результата имеет score > 0 (REQ 9.3).
  it('P4.a Positivity: every scored result has score > 0', () => {
    fc.assert(
      fc.property(arbUserMessage, arbSkillIndex, (msg, index) => {
        const result = matchSkills(msg, index)
        for (const r of result) {
          expect(r.score).toBeGreaterThan(0)
        }
      }),
      { numRuns: 100 },
    )
  })

  // Property 4.b: для соседних r[i], r[i+1] выполняется лексикографический
  // порядок (score desc, matchedTags desc, name asc) (REQ 9.4).
  it('P4.b Ordering: adjacent results respect (score desc, matchedTags desc, name asc)', () => {
    fc.assert(
      fc.property(arbUserMessage, arbSkillIndex, (msg, index) => {
        const result = matchSkills(msg, index)
        for (let i = 0; i + 1 < result.length; i++) {
          const a = result[i]
          const b = result[i + 1]
          if (a.score !== b.score) {
            expect(a.score).toBeGreaterThan(b.score)
          } else if (a.matchedTags !== b.matchedTags) {
            expect(a.matchedTags).toBeGreaterThan(b.matchedTags)
          } else {
            expect(a.skill.meta.name <= b.skill.meta.name).toBe(true)
          }
        }
      }),
      { numRuns: 100 },
    )
  })

  // Property 4.c: matchSkills детерминирован — два вызова с теми же
  // аргументами возвращают deep-equal массивы (REQ 9.5).
  it('P4.c Determinism: two invocations return deep-equal results', () => {
    fc.assert(
      fc.property(arbUserMessage, arbSkillIndex, (msg, index) => {
        const r1 = matchSkills(msg, index)
        const r2 = matchSkills(msg, index)
        expect(r1).toEqual(r2)
      }),
      { numRuns: 100 },
    )
  })
})
