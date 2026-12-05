/**
 * Property 34: Redact preserves no-secret invariant
 *
 * Validates: Requirements 9.2
 *
 * Проверяем три ключевых свойства `redactSecrets`:
 *
 *  P34-a  После редакта ни один из переданных ключей не встречается в выводе.
 *  P34-b  Если `knownKeys` пуст или все ключи пустые строки — вывод === вход.
 *  P34-c  Замена non-overlapping: маркер `[redacted]` не редактируется повторно
 *         (т.е. `[redacted]` не появляется в виде `[redacted][redacted]` там,
 *         где его не было в исходной строке, если только сам ключ не равен
 *         `[redacted]`).
 */

import { describe, it } from 'vitest'
import * as fc from 'fast-check'
import { redactSecrets } from '../redact'

// ---------------------------------------------------------------------------
// Вспомогательные arbitraries
// ---------------------------------------------------------------------------

/** Непустая строка-ключ (секрет). */
const arbKey = (): fc.Arbitrary<string> =>
  fc.string({ minLength: 1, maxLength: 40 })

/** Произвольная строка, которая может содержать ключи или нет. */
const arbText = (): fc.Arbitrary<string> =>
  fc.string({ minLength: 0, maxLength: 200 })

/** Список непустых ключей (1..6 штук). */
const arbKeys = (): fc.Arbitrary<string[]> =>
  fc.array(arbKey(), { minLength: 1, maxLength: 6 })

// ---------------------------------------------------------------------------
// P34-a: после редакта ни один ключ не встречается в выводе
// ---------------------------------------------------------------------------

describe('redactSecrets — Property 34', () => {
  it('P34-a: no secret key appears in the output (keys not substrings of [redacted])', () => {
    const MARKER = '[redacted]'
    // Генерируем ключи, которые НЕ являются подстроками маркера [redacted].
    // Это гарантирует, что если ключ встречается в результате — это баг.
    const arbSafeKey = (): fc.Arbitrary<string> =>
      fc.string({ minLength: 1, maxLength: 40 }).filter((k) => !MARKER.includes(k))

    const arbSafeKeys = (): fc.Arbitrary<string[]> =>
      fc.array(arbSafeKey(), { minLength: 1, maxLength: 6 })

    fc.assert(
      fc.property(
        // Строим строку, которая гарантированно содержит хотя бы один ключ.
        arbSafeKeys().chain((keys) =>
          fc
            .tuple(
              fc.array(arbText(), { minLength: 0, maxLength: keys.length + 1 }),
              fc.constant(keys),
            )
            .map(([parts, ks]) => {
              // Вставляем ключи между частями текста.
              let s = ''
              for (let i = 0; i < ks.length; i++) {
                s += (parts[i] ?? '') + ks[i]
              }
              s += parts[ks.length] ?? ''
              return { s, keys: ks }
            }),
        ),
        ({ s, keys }) => {
          const result = redactSecrets(s, keys)
          for (const key of keys) {
            if (key.length === 0) continue
            if (result.includes(key)) {
              throw new Error(
                `Key "${key}" still present in output "${result}" (input: "${s}")`,
              )
            }
          }
        },
      ),
    )
  })

  // ---------------------------------------------------------------------------
  // P34-b: пустые ключи → вывод === вход
  // ---------------------------------------------------------------------------

  it('P34-b: empty knownKeys returns input unchanged', () => {
    fc.assert(
      fc.property(arbText(), (s) => {
        const result = redactSecrets(s, [])
        if (result !== s) {
          throw new Error(`Expected unchanged output, got "${result}" for input "${s}"`)
        }
      }),
    )
  })

  it('P34-b: all-empty-string keys returns input unchanged', () => {
    fc.assert(
      fc.property(
        arbText(),
        fc.array(fc.constant(''), { minLength: 1, maxLength: 5 }),
        (s, emptyKeys) => {
          const result = redactSecrets(s, emptyKeys)
          if (result !== s) {
            throw new Error(
              `Expected unchanged output with empty keys, got "${result}" for input "${s}"`,
            )
          }
        },
      ),
    )
  })

  // ---------------------------------------------------------------------------
  // P34-c: идемпотентность — повторный редакт с теми же ключами не меняет вывод
  // ---------------------------------------------------------------------------

  it('P34-c: idempotent — second redact with same keys is a no-op', () => {
    fc.assert(
      fc.property(arbText(), arbKeys(), (s, keys) => {
        const once = redactSecrets(s, keys)
        const twice = redactSecrets(once, keys)
        // После первого прохода ни один ключ не должен остаться,
        // поэтому второй проход не должен ничего менять.
        if (once !== twice) {
          throw new Error(
            `Redact is not idempotent: first="${once}", second="${twice}" (input="${s}", keys=${JSON.stringify(keys)})`,
          )
        }
      }),
    )
  })

  // ---------------------------------------------------------------------------
  // P34-d: пустая входная строка → пустая выходная строка
  // ---------------------------------------------------------------------------

  it('P34-d: empty input string returns empty string', () => {
    fc.assert(
      fc.property(arbKeys(), (keys) => {
        const result = redactSecrets('', keys)
        if (result !== '') {
          throw new Error(`Expected empty string, got "${result}"`)
        }
      }),
    )
  })

  // ---------------------------------------------------------------------------
  // P34-e: строка без ключей не изменяется
  // ---------------------------------------------------------------------------

  it('P34-e: string without any key is returned unchanged', () => {
    fc.assert(
      fc.property(
        // Генерируем ключи и строку, которая гарантированно НЕ содержит ни одного ключа.
        arbKeys().chain((keys) =>
          // Строим строку из символов, которые не образуют ни один ключ.
          // Простой способ: берём строку из цифр — ключи из arbKey() содержат
          // произвольные символы, но мы фильтруем только те ключи, которые
          // не встречаются в строке из цифр.
          fc
            .stringOf(fc.constantFrom('0', '1', '2', '3', '4', '5', '6', '7', '8', '9'), {
              minLength: 0,
              maxLength: 50,
            })
            .map((s) => ({ s, keys: keys.filter((k) => !s.includes(k)) })),
        ),
        ({ s, keys }) => {
          if (keys.length === 0) return // ничего не проверяем — все ключи встречались
          const result = redactSecrets(s, keys)
          if (result !== s) {
            throw new Error(
              `String without keys was modified: input="${s}", output="${result}", keys=${JSON.stringify(keys)}`,
            )
          }
        },
      ),
    )
  })
})
