import { describe, it, expect } from 'vitest'
import { deduplicateContextSections, type DedupInput } from '../dedup'

describe('Context_Dedup', () => {
  it('removes duplicate rules against memory', () => {
    const input: DedupInput = {
      memorySection: '[Память]\n\n## user.md\nUse TypeScript strict mode.',
      skillSection: '',
      rulesSection:
        'Rule from: common/typescript.md\nUse TypeScript strict mode.\n\n' +
        'Rule from: react/react.md\nUse functional components.',
      instructionsSection: '',
    }

    const result = deduplicateContextSections(input)
    // TypeScript rule should be removed (duplicate of memory)
    expect(result.rulesSection).not.toContain('Use TypeScript strict mode')
    // React rule should remain
    expect(result.rulesSection).toContain('Use functional components')
    expect(result.removedBlocks).toBeGreaterThanOrEqual(1)
  })

  it('removes duplicate skills against memory', () => {
    const input: DedupInput = {
      memorySection: '[Память]\n\n## project.md\nFollow ESLint rules.',
      skillSection:
        '## Skill: eslint-helper\nFollow ESLint rules.\n\nSome instructions here.',
      rulesSection: '',
      instructionsSection: '',
    }

    const result = deduplicateContextSections(input)
    expect(result.skillSection).not.toContain('## Skill: eslint-helper')
    expect(result.removedBlocks).toBeGreaterThanOrEqual(1)
  })

  it('keeps non-duplicate sections intact', () => {
    const input: DedupInput = {
      memorySection: '[Память]\n\n## user.md\nUse TypeScript.',
      skillSection: '## Skill: react-expert\nUse React hooks.',
      rulesSection: 'Rule from: common/security.md\nSanitize inputs.',
      instructionsSection: '',
    }

    const result = deduplicateContextSections(input)
    expect(result.memorySection).toContain('Use TypeScript')
    expect(result.skillSection).toContain('Use React hooks')
    expect(result.rulesSection).toContain('Sanitize inputs')
    expect(result.removedBlocks).toBe(0)
  })

  it('handles empty sections', () => {
    const input: DedupInput = {}
    const result = deduplicateContextSections(input)
    expect(result.memorySection).toBe('')
    expect(result.skillSection).toBe('')
    expect(result.rulesSection).toBe('')
    expect(result.instructionsSection).toBe('')
    expect(result.removedBlocks).toBe(0)
  })

  it('does not deduplicate short blocks (< 20 chars)', () => {
    const input: DedupInput = {
      memorySection: '[Память]\n\n## user.md\nShort.',
      skillSection: 'Short.',
      rulesSection: '',
      instructionsSection: '',
    }

    const result = deduplicateContextSections(input)
    // Short block should not be deduplicated
    expect(result.removedBlocks).toBe(0)
  })
})
