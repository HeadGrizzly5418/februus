// Feature: februus-v0-9-memory-skills, Property 2: Memory_Compactor budget invariant
//
// Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.6
// Properties: P2
//
// Property-тест для `src/lib/memory/memoryCompactor.ts`. Проверяет
// строгий бюджетный инвариант: для любой комбинации трёх Memory_File
// и любого `budgetTokens ≥ 0`, итог компактации укладывается в бюджет
// согласно инжектируемой `estimate`-функции.
//
// `estimate` — тривиальный детерминированный mock `s => Math.ceil(s.length/4)`,
// чтобы не зависеть от `pricing.ts` и не подмешивать токенайзер в
// чистый property-тест.

import fc from 'fast-check'
import { describe, it, expect } from 'vitest'
import { compactMemorySection } from '../memoryCompactor'
import {
  serializeMemory,
  asMemoryKey,
  type MemoryEntries,
  type MemoryKey,
} from '../memorySectionCodec'
import type { MemoryFiles } from '../memorySection'

// ---------------------------------------------------------------------------
// Inline arbitraries
// ---------------------------------------------------------------------------

/**
 * Один компонент Memory_Key: матчит `^[a-z][a-z0-9_]*$`, длина 1–6.
 * Композируем через `fc.tuple` без `fc.stringMatching` — для совместимости.
 */
const ALPHA_LOWER = 'abcdefghijklmnopqrstuvwxyz'.split('')
const ALPHA_LOWER_DIGITS_UNDERSCORE =
  'abcdefghijklmnopqrstuvwxyz0123456789_'.split('')

const arbFirstChar = fc.constantFrom(...ALPHA_LOWER)
const arbTailChar = fc.constantFrom(...ALPHA_LOWER_DIGITS_UNDERSCORE)

const arbKeyComponent: fc.Arbitrary<string> = fc
  .tuple(arbFirstChar, fc.array(arbTailChar, { maxLength: 5 }))
  .map(([head, tail]) => head + tail.join(''))

/** Полный валидный Memory_Key: 1–3 компоненты через `.`. */
const arbValidKey: fc.Arbitrary<string> = fc
  .array(arbKeyComponent, { minLength: 1, maxLength: 3 })
  .map((parts) => parts.join('.'))

/**
 * Текст содержимого секции. Не должен содержать делимитер `## ` в начале
 * или после `\n` — иначе после roundtrip через parse/serialize парсер
 * увидит «лишний» heading и компактор будет работать с неожиданным
 * количеством секций. Это явный контракт codec-а (REQ 1.6 описывает
 * инвариант для значений без делимитера).
 */
const arbContent: fc.Arbitrary<string> = fc
  .string({ minLength: 0, maxLength: 50 })
  .filter((s) => !s.startsWith('## ') && !s.includes('\n## '))

/**
 * Произвольный markdown-текст одного Memory_File: набор `## key`-секций,
 * сериализованных через `serializeMemory`. Compactor режет именно секции
 * (REQ 4.1–4.3), поэтому генератор должен выдавать markdown с ≥ 0
 * валидными секциями — иначе бюджетная логика ничего не сможет урезать.
 */
const arbEntries: fc.Arbitrary<string> = fc
  .array(fc.tuple(arbValidKey, arbContent), { minLength: 0, maxLength: 5 })
  .map((pairs) => {
    const m: MemoryEntries = new Map<MemoryKey, string>()
    for (const [k, v] of pairs) {
      m.set(asMemoryKey(k), v)
    }
    return serializeMemory(m)
  })

/** Содержимое всех трёх Memory_File. Каждое поле — независимый markdown. */
const arbMemoryFiles: fc.Arbitrary<MemoryFiles> = fc.record({
  user: arbEntries,
  project: arbEntries,
  notes: arbEntries,
})

/** Бюджет в токенах: `fc.nat({ max: 5000 })` — включая 0 (REQ 4.4 fallback). */
const arbBudget: fc.Arbitrary<number> = fc.nat({ max: 5000 })

/** Тривиальный детерминированный estimate: 1 токен ≈ 4 символа. */
const estimate = (s: string): number => Math.ceil(s.length / 4)

// ---------------------------------------------------------------------------
// P2 — Budget invariant
// ---------------------------------------------------------------------------

describe('Memory_Compactor — Property 2', () => {
  // Property 2: estimate(compactMemorySection({ files, budgetTokens, estimate })) ≤ budgetTokens
  it('P2: estimate(compactMemorySection(...)) ≤ budgetTokens', () => {
    fc.assert(
      fc.property(arbMemoryFiles, arbBudget, (files, budget) => {
        const result = compactMemorySection({
          files,
          budgetTokens: budget,
          estimate,
        })
        expect(estimate(result)).toBeLessThanOrEqual(budget)
      }),
      { numRuns: 100 },
    )
  })

  // ---------------------------------------------------------------------------
  // Sanity tests (не property): проверяют очерёдность урезания (REQ 4.1).
  // ---------------------------------------------------------------------------

  it('compactor preserves user and project when notes overflows (REQ 4.1)', () => {
    const userMd = serializeMemory(
      new Map<MemoryKey, string>([[asMemoryKey('user.name'), 'Vasya']]),
    )
    const projectMd = serializeMemory(
      new Map<MemoryKey, string>([[asMemoryKey('project.stack'), 'TS+React']]),
    )
    const notesMd = serializeMemory(
      new Map<MemoryKey, string>([
        [asMemoryKey('notes.a'), 'A'.repeat(300)],
        [asMemoryKey('notes.b'), 'B'.repeat(300)],
        [asMemoryKey('notes.c'), 'C'.repeat(300)],
      ]),
    )

    const result = compactMemorySection({
      files: { user: userMd, project: projectMd, notes: notesMd },
      // Budget рассчитан так, чтобы user+project помещались, а notes — нет.
      budgetTokens: 50,
      estimate,
    })

    // user.md и project.md должны остаться нетронутыми (REQ 4.1 — режутся
    // только notes, пока бюджет не даст вместить остальное).
    expect(result).toContain('Vasya')
    expect(result).toContain('TS+React')
    expect(estimate(result)).toBeLessThanOrEqual(50)
  })

  it('compactor truncates notes but keeps user and project for tight budget (REQ 4.1)', () => {
    const userMd = serializeMemory(
      new Map<MemoryKey, string>([
        [asMemoryKey('user.alias'), 'Petya'],
      ]),
    )
    const projectMd = serializeMemory(
      new Map<MemoryKey, string>([
        [asMemoryKey('project.lang'), 'TypeScript'],
      ]),
    )
    const notesMd = serializeMemory(
      new Map<MemoryKey, string>([
        [asMemoryKey('notes.x'), 'X'.repeat(500)],
        [asMemoryKey('notes.y'), 'Y'.repeat(500)],
      ]),
    )

    const result = compactMemorySection({
      files: { user: userMd, project: projectMd, notes: notesMd },
      budgetTokens: 40,
      estimate,
    })

    expect(result).toContain('Petya')
    expect(result).toContain('TypeScript')
    expect(estimate(result)).toBeLessThanOrEqual(40)
    // notes должны быть отрезаны — хотя бы одна из X/Y-полос отсутствует.
    const truncatedAtLeastOneNote =
      !result.includes('X'.repeat(500)) || !result.includes('Y'.repeat(500))
    expect(truncatedAtLeastOneNote).toBe(true)
  })
})
