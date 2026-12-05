// Feature: februus-v0-9-memory-skills, Smoke test for bundled skills
//
// Validates: Requirements 11.4, 11.5
//
// Smoke-тест для bundled skill-файлов в `src/templates/skills/`. Это НЕ
// property test — фиксированный набор файлов с фиксированным набором
// инвариантов. Цель: проверить, что весь pre-shipped skill-набор парсится
// через `parseSkill` и удовлетворяет минимальным soundness-требованиям.
//
// Что проверяем:
//   1. Минимум 10 файлов под `src/templates/skills/<category>/<name>.md`
//      (REQ 11.4 — bundled skills присутствуют).
//   2. Каждый файл парсится через `parseSkill` без ошибок (REQ 11.5).
//   3. `meta.category` совпадает с именем родительской директории.
//   4. `meta.name` non-empty и не содержит расширения.

import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { parseSkill } from '../skillFrontmatterCodec'

// ---------------------------------------------------------------------------
// Resolve bundled skills root относительно файла теста.
// ---------------------------------------------------------------------------

const SKILLS_ROOT = path.resolve(__dirname, '..', '..', '..', 'templates', 'skills')

// ---------------------------------------------------------------------------
// Recursive walker — собирает все `.md` файлы под skills-root.
// ---------------------------------------------------------------------------

function walkMd(root: string, rel: string = ''): string[] {
  const acc: string[] = []
  const here = path.join(root, rel)
  const entries = fs.readdirSync(here, { withFileTypes: true })
  for (const entry of entries) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      acc.push(...walkMd(root, childRel))
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      acc.push(childRel)
    }
  }
  return acc
}

describe('bundled skills smoke test', () => {
  const found = walkMd(SKILLS_ROOT).sort()

  it('contains at least 10 markdown files (REQ 11.4)', () => {
    expect(found.length).toBeGreaterThanOrEqual(10)
  })

  it('has category directories', () => {
    const categories = new Set(found.map((f) => f.split('/')[0]))
    expect(categories.size).toBeGreaterThanOrEqual(3)
  })

  it.each(found)(
    'parses %s without throwing (REQ 11.5)',
    (relPath) => {
      const abs = path.join(SKILLS_ROOT, relPath)
      const content = fs.readFileSync(abs, 'utf8')
      expect(() => parseSkill(content)).not.toThrow()
    },
  )

  it.each(found)(
    'metadata is consistent with file location for %s',
    (relPath) => {
      const abs = path.join(SKILLS_ROOT, relPath)
      const content = fs.readFileSync(abs, 'utf8')
      const { meta } = parseSkill(content)

      const expectedCategory = relPath.split('/')[0]
      expect(meta.category).toBe(expectedCategory)

      expect(meta.name.length).toBeGreaterThan(0)
      expect(meta.name).not.toMatch(/\.md$/i)
    },
  )
})
