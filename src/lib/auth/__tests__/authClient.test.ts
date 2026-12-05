import { describe, expect, it } from 'vitest'
import { normalizeCodeInput } from '../authClient'

describe('normalizeCodeInput', () => {
  it('uppercases and strips spaces', () => {
    expect(normalizeCodeInput(' abcd-efgh ')).toBe('ABCD-EFGH')
  })

  it('removes internal whitespace', () => {
    expect(normalizeCodeInput('ABCD EFGH')).toBe('ABCDEFGH')
  })
})
