// Feature: februus-v0-9-memory-skills, regression: orphan closing tags in chat
//
// User-reported bug: после `<list/>` слабая модель (gpt-5.4-nano) пишет
// в чат `</read></read>` или `</read>` и пользователь видит этот мусор.
// `stripOrphanCloseTags` должен очищать видимое сообщение от любых
// закрывающих тегов известных тулов, при этом не трогать обычный текст
// и парные теги внутри.

import fc from 'fast-check'
import { describe, it, expect } from 'vitest'
import { stripOrphanCloseTags } from '../../agent'

const TOOL_NAMES = [
  'search',
  'read',
  'list',
  'edit',
  'create',
  'delete',
  'note',
  'finish',
  'memory_save',
  'memory_recall',
  'skill_save',
  'skill_update',
  'skill_list',
] as const

describe('stripOrphanCloseTags — removes orphan closing tool tags', () => {
  it('removes any orphan closing tag (no surrounding open) for any known tool', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TOOL_NAMES),
        fc.string({ maxLength: 50 }),
        fc.string({ maxLength: 50 }),
        (tag, before, after) => {
          // text "<before>" + "</tag>" + "<after>"
          const input = `${before}</${tag}>${after}`
          const out = stripOrphanCloseTags(input)
          // У выхода уже не должно быть orphan </tag>.
          expect(out.includes(`</${tag}>`)).toBe(false)
          // before / after сохранены как подстроки (с поправкой что в них
          // могут быть свои orphan-tags). Минимум — отсутствие падения.
          expect(typeof out).toBe('string')
        },
      ),
      { numRuns: 100 },
    )
  })

  it('removes multiple orphan tags in a row (e.g. </read></read>)', () => {
    expect(stripOrphanCloseTags('hello </read></read>')).toBe('hello ')
    expect(stripOrphanCloseTags('</read>\n\n</read>')).toBe('\n\n')
    expect(stripOrphanCloseTags('a</list>b</search>c')).toBe('abc')
  })

  it('does not touch plain text without closing tool tags', () => {
    fc.assert(
      fc.property(
        fc
          .string({ maxLength: 200 })
          // Исключаем строки, где случайно появилась последовательность `</word>`
          // с одним из known tags — иначе тест говорил бы про false positives.
          .filter((s) => !/<\/(?:search|read|list|edit|create|delete|note|finish|memory_save|memory_recall|skill_save|skill_update|skill_list)\s*>/i.test(s)),
        (s) => {
          expect(stripOrphanCloseTags(s)).toBe(s)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('does not strip tags that look similar but are not in the tool set', () => {
    expect(stripOrphanCloseTags('</div></span></p>')).toBe('</div></span></p>')
    expect(stripOrphanCloseTags('</readonly></listener>')).toBe('</readonly></listener>')
  })
})
