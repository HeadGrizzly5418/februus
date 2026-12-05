import { describe, it, expect } from 'vitest'
import { buildCommandSection, type ActiveCommand } from '../commandInjector'

describe('Command_Injector', () => {
  it('returns empty string for null command', () => {
    expect(buildCommandSection(null)).toBe('')
  })

  it('returns empty string for empty template', () => {
    expect(buildCommandSection({ name: 'plan', template: '' })).toBe('')
  })

  it('builds section with command name and template', () => {
    const cmd: ActiveCommand = {
      name: 'plan',
      template: 'Create a detailed implementation plan for a login feature.',
    }
    const result = buildCommandSection(cmd)
    expect(result).toContain('[ACTIVE COMMAND: /plan]')
    expect(result).toContain('Create a detailed implementation plan')
  })

  it('trims template whitespace', () => {
    const cmd: ActiveCommand = {
      name: 'code-review',
      template: '  Review the authentication module.  ',
    }
    const result = buildCommandSection(cmd)
    expect(result).toContain('Review the authentication module.')
    expect(result).not.toMatch(/  Review/)
  })

  it('handles multiline templates', () => {
    const cmd: ActiveCommand = {
      name: 'tdd',
      template: 'Write tests for:\n1. Login function\n2. Signup flow\n3. Password reset',
    }
    const result = buildCommandSection(cmd)
    expect(result).toContain('[ACTIVE COMMAND: /tdd]')
    expect(result).toContain('1. Login function')
    expect(result).toContain('3. Password reset')
  })
})
