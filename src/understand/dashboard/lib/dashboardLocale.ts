import { getLanguage } from '../../../lib/i18n'
import { getLocale, resolveLocaleKey } from '../locales'

export function dashLocale() {
  return getLocale(resolveLocaleKey(getLanguage()))
}

export type GraphLoadErrorKey = 'invalidGraph' | 'invalidGraphUnknown' | 'loadFailed'

export function formatGraphLoadError(key: GraphLoadErrorKey, detail?: string): string {
  const e = dashLocale().errors
  if (key === 'invalidGraph') return e.invalidGraph.replace('{detail}', detail ?? '')
  if (key === 'invalidGraphUnknown') return e.invalidGraphUnknown
  return e.loadFailed.replace('{detail}', detail ?? '')
}

/** Русская плюрализация для счётчика результатов поиска. */
export function formatSearchResultCount(count: number, localeKey: string): string {
  if (localeKey === 'ru') {
    const mod10 = count % 10
    const mod100 = count % 100
    if (mod10 === 1 && mod100 !== 11) return `${count} результат`
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${count} результата`
    return `${count} результатов`
  }
  return `${count} ${count === 1 ? 'result' : 'results'}`
}
