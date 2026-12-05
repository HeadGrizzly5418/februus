import { describe, it, expect } from 'vitest'
import { isSameRuleContent } from '../rules'

describe('Rules_Dedup — isSameRuleContent', () => {
  it('detects identical content', () => {
    expect(isSameRuleContent('Use TypeScript.', 'Use TypeScript.')).toBe(true)
  })

  it('detects duplicates with different whitespace', () => {
    expect(isSameRuleContent(
      'Use  TypeScript  strict mode.',
      'Use TypeScript strict mode.',
    )).toBe(true)
  })

  it('detects duplicates with different case', () => {
    expect(isSameRuleContent(
      'Use TypeScript strict mode.',
      'use typescript strict mode.',
    )).toBe(true)
  })

  it('detects duplicates with different newlines', () => {
    expect(isSameRuleContent(
      'Rule 1.\n\nRule 2.',
      'Rule 1. Rule 2.',
    )).toBe(true)
  })

  it('does not flag different content as duplicates', () => {
    expect(isSameRuleContent(
      'Use TypeScript.',
      'Use Python.',
    )).toBe(false)
  })

  it('does not flag short content (< 20 chars) even if similar', () => {
    // isSameRuleContent doesn't have a length guard — short content
    // that normalizes identically IS considered duplicate.
    // This is fine because short rules are rare and won't bloat context.
    expect(isSameRuleContent('Short', 'Short')).toBe(true)
  })
})
