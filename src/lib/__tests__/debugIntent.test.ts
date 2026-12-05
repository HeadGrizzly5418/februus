import { describe, it, expect } from 'vitest'
import { looksLikeDebugRequest } from '../debugIntent'

describe('looksLikeDebugRequest', () => {
  it('detects Russian error reports', () => {
    expect(looksLikeDebugRequest('там ошибка какая-то')).toBe(true)
    expect(looksLikeDebugRequest('Не работает кнопка отправить')).toBe(true)
    expect(looksLikeDebugRequest('исправь баг с формой')).toBe(true)
    expect(looksLikeDebugRequest('страница падает при загрузке')).toBe(true)
    expect(looksLikeDebugRequest('почини плиз')).toBe(true)
    expect(looksLikeDebugRequest('сломалось всё')).toBe(true)
    expect(looksLikeDebugRequest('крашится при клике')).toBe(true)
  })

  it('detects English error reports', () => {
    expect(looksLikeDebugRequest('there is an error in main.ts')).toBe(true)
    expect(looksLikeDebugRequest('the form is broken')).toBe(true)
    expect(looksLikeDebugRequest('not working anymore')).toBe(true)
    expect(looksLikeDebugRequest("it doesn't work")).toBe(true)
    expect(looksLikeDebugRequest('please fix this')).toBe(true)
    expect(looksLikeDebugRequest('TypeError: Cannot read property foo')).toBe(true)
  })

  it('detects raw stack traces', () => {
    const trace = `TypeError: Cannot read properties of undefined
    at Object.foo (file.js:12:5)
    at run (script.js:7:2)`
    expect(looksLikeDebugRequest(trace)).toBe(true)
  })

  it('detects Python tracebacks', () => {
    const tb = `Traceback (most recent call last):
  File "main.py", line 42, in <module>
    raise ValueError("bad")
ValueError: bad`
    expect(looksLikeDebugRequest(tb)).toBe(true)
  })

  it('detects HTTP 5xx hints', () => {
    expect(looksLikeDebugRequest('сервер вернул status 503')).toBe(true)
    expect(looksLikeDebugRequest('got status: 500 from API')).toBe(true)
  })

  it('does not flag normal requests', () => {
    expect(looksLikeDebugRequest('сделай лендинг')).toBe(false)
    expect(looksLikeDebugRequest('добавь кнопку Telegram в hero')).toBe(false)
    expect(looksLikeDebugRequest('build a landing page for a coffee shop')).toBe(false)
    expect(looksLikeDebugRequest('explain how promises work')).toBe(false)
    expect(looksLikeDebugRequest('напиши тесты')).toBe(false)
  })

  it('does not flag empty input', () => {
    expect(looksLikeDebugRequest('')).toBe(false)
    expect(looksLikeDebugRequest('   ')).toBe(false)
  })
})
