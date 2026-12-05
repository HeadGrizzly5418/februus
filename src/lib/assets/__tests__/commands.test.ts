import { describe, it, expect } from 'vitest'
import {
  parseCommand,
  commandNameFromRel,
  substituteCommand,
} from '../commands'

describe('commandNameFromRel', () => {
  it('strips commands/ prefix and .md extension', () => {
    expect(commandNameFromRel('commands/plan.md')).toBe('plan')
    expect(commandNameFromRel('command/code-review.md')).toBe('code-review')
  })

  it('preserves nested paths as dash-joined', () => {
    expect(commandNameFromRel('commands/go/review.md')).toBe('go-review')
  })

  it('normalizes backslashes', () => {
    expect(commandNameFromRel('commands\\plan.md')).toBe('plan')
  })
})

describe('parseCommand', () => {
  it('parses frontmatter with description and argument-hint', () => {
    const content = `---
description: Create an implementation plan
argument-hint: "[feature description]"
---

# Plan Command

This command creates a plan.

## Steps
1. Analyze
2. Plan`
    const cmd = parseCommand('commands/plan.md', content)
    expect(cmd.name).toBe('plan')
    expect(cmd.description).toBe('Create an implementation plan')
    expect(cmd.argumentHint).toBe('[feature description]')
    expect(cmd.template).toContain('# Plan Command')
    expect(cmd.template).toContain('## Steps')
  })

  it('handles missing frontmatter (whole content as template)', () => {
    const content = `# Simple Command

Just a template.`
    const cmd = parseCommand('commands/simple.md', content)
    expect(cmd.name).toBe('simple')
    expect(cmd.description).toBe('')
    expect(cmd.argumentHint).toBe('')
    expect(cmd.template).toBe(content)
  })

  it('handles empty frontmatter', () => {
    const content = `---
---

Body content here.`
    const cmd = parseCommand('commands/test.md', content)
    expect(cmd.name).toBe('test')
    expect(cmd.template).toBe('Body content here.')
  })

  it('preserves description with special chars', () => {
    const content = `---
description: Fix build errors (tsc, eslint, vite)
---
Body`
    const cmd = parseCommand('commands/build-fix.md', content)
    expect(cmd.description).toBe('Fix build errors (tsc, eslint, vite)')
  })
})

describe('substituteCommand', () => {
  it('substitutes $ARGUMENTS', () => {
    const result = substituteCommand('Analyze $ARGUMENTS in detail', 'auth module')
    expect(result).toBe('Analyze auth module in detail')
  })

  it('substitutes positional $1, $2', () => {
    const result = substituteCommand('Copy $1 to $2', 'src dest')
    expect(result).toBe('Copy src to dest')
  })

  it('last positional absorbs remaining args', () => {
    const result = substituteCommand('Review $1 thoroughly', 'file.ts utils')
    expect(result).toBe('Review file.ts utils thoroughly')
  })

  it('appends args if no placeholders', () => {
    const result = substituteCommand('Review this code', 'specifically the auth')
    expect(result).toContain('Review this code')
    expect(result).toContain('specifically the auth')
  })

  it('returns template unchanged if no args', () => {
    const template = 'Review $ARGUMENTS please'
    const result = substituteCommand(template, '')
    expect(result).toBe('Review  please')
  })

  it('handles $ARGUMENTS with empty value', () => {
    const result = substituteCommand('Do $ARGUMENTS', '')
    expect(result).toBe('Do ')
  })
})
