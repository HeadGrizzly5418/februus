import { describe, expect, it } from 'vitest'
import { FailureAnalyzer } from '../failureAnalyzer'

describe('FailureAnalyzer', () => {
  it('detects ImportError and suggests fix', () => {
    const a = new FailureAnalyzer()
    const out = a.analyze({
      iteration: 1,
      changedFiles: ['src/app.py'],
      errorOutput: "ModuleNotFoundError: No module named 'requests'",
      testFailures: 1,
      workspaceSummary: '',
    })
    expect(out.errorType).toBe('ModuleNotFoundError')
    expect(out.rootCause).toContain('requests')
    expect(out.suggestedFix.length).toBeGreaterThan(10)
  })

  it('detects validation failures from stabilize output', () => {
    const a = new FailureAnalyzer()
    const out = a.analyze({
      iteration: 2,
      changedFiles: ['src/a.ts'],
      errorOutput: '✗ tsc (120ms)\nsrc/a.ts(3,1): error TS2307: Cannot find module',
      testFailures: 1,
      workspaceSummary: 'Workspace: 10 files',
    })
    expect(out.errorType).toBe('TypeScriptError')
  })
})
