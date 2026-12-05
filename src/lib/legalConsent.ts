/**
 * Согласие с политикой и отказом от ответственности — обязательно при первом запуске.
 * При смене версии документа пользователь должен принять условия заново.
 */

export const LEGAL_CONSENT_VERSION = '1.0'

const LS_KEY = 'februus-legal-consent-v1'

export interface LegalConsentRecord {
  version: string
  acceptedAt: string
}

export function hasLegalConsent(): boolean {
  if (typeof localStorage === 'undefined') return false
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return false
    const record = JSON.parse(raw) as LegalConsentRecord
    return record.version === LEGAL_CONSENT_VERSION && Boolean(record.acceptedAt)
  } catch {
    return false
  }
}

export function acceptLegalConsent(): void {
  if (typeof localStorage === 'undefined') return
  const record: LegalConsentRecord = {
    version: LEGAL_CONSENT_VERSION,
    acceptedAt: new Date().toISOString(),
  }
  localStorage.setItem(LS_KEY, JSON.stringify(record))
}

export function readLegalConsentRecord(): LegalConsentRecord | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return null
    return JSON.parse(raw) as LegalConsentRecord
  } catch {
    return null
  }
}

/** Сброс для тестов / отладки. */
export function clearLegalConsent(): void {
  if (typeof localStorage === 'undefined') return
  localStorage.removeItem(LS_KEY)
}
