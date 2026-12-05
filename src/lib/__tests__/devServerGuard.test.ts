import { describe, expect, it } from 'vitest'
import { devServerBlockReason, devServerOpenUrlBlockReason, looksLikeDevServerCommand } from '../devServerGuard'

describe('devServerGuard', () => {
  it('detects vite and npm run dev', () => {
    expect(looksLikeDevServerCommand('npm run dev')).toBe(true)
    expect(looksLikeDevServerCommand('npx vite')).toBe(true)
    expect(looksLikeDevServerCommand('start http://127.0.0.1:51737/')).toBe(true)
  })

  it('blocks dev server on early landing step', () => {
    expect(
      devServerBlockReason('npm run dev', 'Выполни шаг #1 — структура лендинга'),
    ).toMatch(/write_file/)
  })

  it('allows dev server on browser check step', () => {
    expect(
      devServerBlockReason('npm run dev', 'Проверка в браузере open_url'),
    ).toBeNull()
  })

  it('blocks open_url localhost on early landing step', () => {
    expect(
      devServerOpenUrlBlockReason('http://127.0.0.1:51737/', 'шаг 1 — структура лендинга'),
    ).toMatch(/write_file/)
  })
})
