import { describe, it, expect, beforeEach } from 'vitest'
import {
  acceptLegalConsent,
  clearLegalConsent,
  hasLegalConsent,
  LEGAL_CONSENT_VERSION,
  readLegalConsentRecord,
} from '../legalConsent'

describe('legalConsent', () => {
  beforeEach(() => {
    clearLegalConsent()
  })

  it('starts without consent', () => {
    expect(hasLegalConsent()).toBe(false)
    expect(readLegalConsentRecord()).toBeNull()
  })

  it('records acceptance with version', () => {
    acceptLegalConsent()
    expect(hasLegalConsent()).toBe(true)
    const record = readLegalConsentRecord()
    expect(record?.version).toBe(LEGAL_CONSENT_VERSION)
    expect(record?.acceptedAt).toBeTruthy()
  })

  it('clear removes consent', () => {
    acceptLegalConsent()
    clearLegalConsent()
    expect(hasLegalConsent()).toBe(false)
  })
})
