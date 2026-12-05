import { describe, it, expect, beforeEach } from 'vitest'
import { getLanguage, setLanguage, t, tLang, SUPPORTED_LANGUAGES } from '../i18n'

describe('i18n', () => {
  beforeEach(() => {
    // Reset to default for each test.
    setLanguage('ru')
  })

  it('defaults to Russian', () => {
    expect(getLanguage()).toBe('ru')
  })

  it('can switch to English', () => {
    setLanguage('en')
    expect(getLanguage()).toBe('en')
    expect(t('settings.title')).toBe('Settings')
  })

  it('returns Russian by default', () => {
    expect(t('settings.title')).toBe('Настройки')
    expect(t('chat.providerPicker.placeholder')).toBe('Выбрать модель')
  })

  it('can read by explicit language', () => {
    expect(tLang('en', 'common.save')).toBe('Save')
    expect(tLang('ru', 'common.save')).toBe('Сохранить')
  })

  it('exposes the supported languages', () => {
    const ids = SUPPORTED_LANGUAGES.map((l) => l.id).sort()
    expect(ids).toEqual(['en', 'ru'])
    expect(SUPPORTED_LANGUAGES.find((l) => l.id === 'ru')?.nativeLabel).toBe('Русский')
    expect(SUPPORTED_LANGUAGES.find((l) => l.id === 'en')?.nativeLabel).toBe('English')
  })

  it('mode and badge translations exist in both languages', () => {
    for (const m of ['plan', 'build'] as const) {
      expect(tLang('ru', `mode.${m}.label`)).toBeTruthy()
      expect(tLang('en', `mode.${m}.label`)).toBeTruthy()
      expect(tLang('ru', `mode.${m}.hint`)).toBeTruthy()
      expect(tLang('en', `mode.${m}.hint`)).toBeTruthy()
    }
    for (const b of ['local', 'free', 'cheap', 'vision', 'coder', 'fast', 'frontier'] as const) {
      expect(tLang('ru', `recommend.badge.${b}`)).toBeTruthy()
      expect(tLang('en', `recommend.badge.${b}`)).toBeTruthy()
    }
  })
})
