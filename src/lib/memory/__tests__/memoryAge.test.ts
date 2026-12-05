/**
 * Юнит-тесты Memory_Age helpers.
 *
 * Покрывают:
 *  - граничные значения (сегодня / вчера / 2 дня / 47 дней),
 *  - русское склонение «день/дня/дней» с покрытием 11-14,
 *  - clock skew (mtime > now → 0 дней),
 *  - format invariant (note() = '' для свежих записей).
 */

import { describe, it, expect } from 'vitest'
import {
  memoryAge,
  memoryAgeDays,
  memoryFreshnessNote,
  memoryFreshnessText,
} from '../memoryAge'

const NOW = Date.UTC(2026, 4, 26, 12, 0, 0) // 2026-05-26T12:00:00Z
const DAY = 86_400_000

describe('memoryAgeDays', () => {
  it('возвращает 0 для now', () => {
    expect(memoryAgeDays(NOW, NOW)).toBe(0)
  })
  it('возвращает 1 для now - 1 day', () => {
    expect(memoryAgeDays(NOW - DAY, NOW)).toBe(1)
  })
  it('возвращает 47 для now - 47 days', () => {
    expect(memoryAgeDays(NOW - 47 * DAY, NOW)).toBe(47)
  })
  it('clamps clock skew (future mtime) к 0', () => {
    expect(memoryAgeDays(NOW + DAY, NOW)).toBe(0)
  })
})

describe('memoryAge — русское склонение', () => {
  it('сегодня / вчера', () => {
    expect(memoryAge(NOW, NOW)).toBe('сегодня')
    expect(memoryAge(NOW - DAY, NOW)).toBe('вчера')
  })
  it('2-4 дня', () => {
    expect(memoryAge(NOW - 2 * DAY, NOW)).toBe('2 дня назад')
    expect(memoryAge(NOW - 3 * DAY, NOW)).toBe('3 дня назад')
    expect(memoryAge(NOW - 4 * DAY, NOW)).toBe('4 дня назад')
  })
  it('5-20 дней', () => {
    expect(memoryAge(NOW - 5 * DAY, NOW)).toBe('5 дней назад')
    expect(memoryAge(NOW - 11 * DAY, NOW)).toBe('11 дней назад')
    expect(memoryAge(NOW - 14 * DAY, NOW)).toBe('14 дней назад')
    expect(memoryAge(NOW - 20 * DAY, NOW)).toBe('20 дней назад')
  })
  it('21+ — корректное склонение по последней цифре', () => {
    expect(memoryAge(NOW - 21 * DAY, NOW)).toBe('21 день назад')
    expect(memoryAge(NOW - 22 * DAY, NOW)).toBe('22 дня назад')
    expect(memoryAge(NOW - 25 * DAY, NOW)).toBe('25 дней назад')
    expect(memoryAge(NOW - 47 * DAY, NOW)).toBe('47 дней назад')
    expect(memoryAge(NOW - 101 * DAY, NOW)).toBe('101 день назад')
    expect(memoryAge(NOW - 111 * DAY, NOW)).toBe('111 дней назад')
  })
})

describe('memoryFreshnessText / memoryFreshnessNote', () => {
  it("пустая строка для свежих записей (today + yesterday)", () => {
    expect(memoryFreshnessText(NOW, NOW)).toBe('')
    expect(memoryFreshnessText(NOW - DAY, NOW)).toBe('')
    expect(memoryFreshnessNote(NOW - DAY, NOW)).toBe('')
  })
  it('содержит число и слово день/дней для старше 1 дня', () => {
    const t = memoryFreshnessText(NOW - 5 * DAY, NOW)
    expect(t).toContain('5 дней')
    expect(t).toMatch(/Перечитай/)
  })
  it('note оборачивает в <system-reminder>', () => {
    const n = memoryFreshnessNote(NOW - 5 * DAY, NOW)
    expect(n).toMatch(/^<system-reminder>/)
    expect(n).toMatch(/<\/system-reminder>\n$/)
  })
})
