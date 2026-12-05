// Feature: februus-v0-9-memory-skills, Property 1: Memory_Section_Codec roundtrip / skip-invalid / last-wins-on-dup
//
// Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.6
// Properties: P1
//
// Чистые leaf-property-тесты для `src/lib/memory/memorySectionCodec.ts`.
// Без моков и внешних арбитрари — генераторы инлайн.

import fc from 'fast-check'
import { describe, it, expect } from 'vitest'
import {
  serializeMemory,
  parseMemory,
  asMemoryKey,
  MEMORY_KEY_REGEX,
  type MemoryEntries,
  type MemoryKey,
} from '../memorySectionCodec'

// ---------------------------------------------------------------------------
// Arbitraries — инлайн
// ---------------------------------------------------------------------------

/**
 * Один компонент Memory_Key: матчит `^[a-z][a-z0-9_]*$`, длина 1–8.
 *
 * Композиция через `fc.tuple` без `fc.stringMatching` — чтобы не зависеть
 * от наличия regex-генератора в текущей версии fast-check.
 */
const ALPHA_LOWER = 'abcdefghijklmnopqrstuvwxyz'.split('')
const ALPHA_LOWER_DIGITS_UNDERSCORE =
  'abcdefghijklmnopqrstuvwxyz0123456789_'.split('')

const arbFirstChar = fc.constantFrom(...ALPHA_LOWER)
const arbTailChar = fc.constantFrom(...ALPHA_LOWER_DIGITS_UNDERSCORE)

const arbKeyComponent: fc.Arbitrary<string> = fc
  .tuple(arbFirstChar, fc.array(arbTailChar, { maxLength: 7 }))
  .map(([head, tail]) => head + tail.join(''))

/**
 * Полный валидный Memory_Key: 1–4 компоненты, разделённые `.`.
 * Гарантированно матчит {@link MEMORY_KEY_REGEX}.
 */
const arbValidKey: fc.Arbitrary<string> = fc
  .array(arbKeyComponent, { minLength: 1, maxLength: 4 })
  .map((parts) => parts.join('.'))

/**
 * Контент секции с ограничением: не должен содержать делимитер `## `
 * в начале документа или после `\n` (это сломало бы roundtrip, потому
 * что парсер увидел бы новый heading). Внутри-строчные `## ` в content
 * безопасны, но для надёжности тестового пространства мы их исключаем —
 * это строже, чем требует REQ 1.6, и явно покрывает контракт codec-а.
 *
 * Используем чар-сет с newline и `#`, чтобы покрыть multi-line кейсы
 * и hash-символы вне делимитера.
 */
const ARB_CONTENT_CHAR_POOL = [
  'a', 'b', 'c', 'x', 'y', 'z',
  '0', '1', '2',
  ' ', '\n',
  '_', '-', '.',
  '#',
]
const arbContent: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...ARB_CONTENT_CHAR_POOL), { maxLength: 30 })
  .map((chars) => chars.join(''))
  .filter((s) => !s.startsWith('## ') && !s.includes('\n## '))

/**
 * Header text, который ГАРАНТИРОВАННО НЕ матчит {@link MEMORY_KEY_REGEX}.
 *
 *  - Курируемые примеры из требований (REQ 1.4).
 *  - Плюс fc.string-фильтр, отвергающий случайно сгенерированные валидные
 *    ключи и любые строки с line-terminator-ом (header — single-line).
 */
const arbInvalidHeaderText: fc.Arbitrary<string> = fc.oneof(
  fc.constant('Foo Bar'),
  fc.constant('123abc'),
  fc.constant('User.X'),
  fc.constant('key with spaces'),
  fc.constant('Capital'),
  fc.constant('a..b'),
  fc.constant('-hyphen'),
  fc.constant('a.b.c.d.e'),
  fc
    .string({ minLength: 1, maxLength: 12 })
    .filter(
      (s) =>
        s.length > 0 &&
        !/[\r\n\u2028\u2029]/.test(s) &&
        !MEMORY_KEY_REGEX.test(s),
    ),
)

/**
 * Произвольное «мусорное» тело между невалидным заголовком и следующей
 * секцией. Не должно содержать `## ` в начале или после `\n`, иначе
 * парсер найдёт там валидный heading и нарушит инвариант.
 */
const arbGarbageBody: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...ARB_CONTENT_CHAR_POOL), { maxLength: 20 })
  .map((chars) => chars.join(''))
  .filter((s) => !s.startsWith('## ') && !s.includes('\n## '))

/** Полная мусорная секция вида `## <invalid>\n<garbage>\n\n`. */
const arbInvalidSection: fc.Arbitrary<string> = fc
  .tuple(arbInvalidHeaderText, arbGarbageBody)
  .map(([h, body]) => `## ${h}\n${body}\n\n`)

/**
 * Map<MemoryKey, string> с УНИКАЛЬНЫМИ валидными ключами. Если генератор
 * вернёт дубликаты, последняя пара выигрывает (Map.set), что нам и нужно
 * для P1.a / P1.b — там ожидаемое значение и так последнее.
 */
const arbValidEntries: fc.Arbitrary<MemoryEntries> = fc
  .array(fc.tuple(arbValidKey, arbContent), { minLength: 0, maxLength: 8 })
  .map((pairs) => {
    const m = new Map<MemoryKey, string>()
    for (const [k, v] of pairs) {
      m.set(asMemoryKey(k), v)
    }
    return m
  })

// ---------------------------------------------------------------------------
// P1.a — Roundtrip
// ---------------------------------------------------------------------------

describe('Memory_Section_Codec — Property 1', () => {
  // Property 1.a: Roundtrip — parseMemory(serializeMemory(m)) deep-equal m
  it('P1.a: parseMemory(serializeMemory(m)) deep-equals m for valid entries', () => {
    fc.assert(
      fc.property(arbValidEntries, (m) => {
        const serialized = serializeMemory(m)
        const parsed = parseMemory(serialized)
        expect(parsed).toEqual(m)
      }),
      { numRuns: 100 },
    )
  })

  // ---------------------------------------------------------------------------
  // P1.b — Skip-invalid
  // ---------------------------------------------------------------------------

  // Property 1.b: Skip-invalid — секции с заголовком, не матчащим
  // MEMORY_KEY_REGEX, парсер пропускает молча (REQ 1.4).
  it('P1.b: parseMemory ignores invalid-key sections interleaved with valid ones', () => {
    fc.assert(
      fc.property(
        arbValidEntries,
        fc.array(arbInvalidSection, { maxLength: 6 }),
        (m, garbage) => {
          // Build serialized output by interleaving garbage and valid sections.
          // Order: garbage[0], valid[0], garbage[1], valid[1], ..., remainder.
          const validSections: string[] = []
          for (const [key, content] of m) {
            validSections.push(`## ${key}\n\n${content}\n\n`)
          }

          let serialized = ''
          const len = Math.max(garbage.length, validSections.length)
          for (let i = 0; i < len; i++) {
            if (i < garbage.length) serialized += garbage[i]
            if (i < validSections.length) serialized += validSections[i]
          }

          const parsed = parseMemory(serialized)
          expect(parsed).toEqual(m)
        },
      ),
      { numRuns: 100 },
    )
  })

  // ---------------------------------------------------------------------------
  // P1.c — Last-wins-on-dup
  // ---------------------------------------------------------------------------

  // Property 1.c: при дубликатах ключей parseMemory оставляет ТОЛЬКО
  // последние вхождения каждого ключа (REQ 1.5). Сравниваем с reduced map,
  // полученным через последовательный Map.set в порядке появления пар.
  it('P1.c: parseMemory keeps only last occurrence on duplicate keys', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(arbValidKey, arbContent), {
          minLength: 1,
          maxLength: 10,
        }),
        (pairs) => {
          // Reduced expected map: last value per key wins (Map.set semantics).
          const expected = new Map<MemoryKey, string>()
          for (const [k, v] of pairs) {
            expected.set(asMemoryKey(k), v)
          }

          // Build serialized text from ALL pairs (including duplicates).
          let serialized = ''
          for (const [k, v] of pairs) {
            serialized += `## ${k}\n\n${v}\n\n`
          }

          const parsed = parseMemory(serialized)
          expect(parsed).toEqual(expected)
        },
      ),
      { numRuns: 100 },
    )
  })
})
