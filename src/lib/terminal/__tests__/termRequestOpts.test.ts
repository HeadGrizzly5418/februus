import { describe, expect, it } from 'vitest'
import { looksLikeCmdBatchSyntax, prepareShellRun } from '../termRequestOpts'

describe('termRequestOpts', () => {
  it('detects cmd batch syntax', () => {
    expect(looksLikeCmdBatchSyntax('if exist start.bat echo OK')).toBe(true)
    expect(looksLikeCmdBatchSyntax('if (Test-Path start.bat) { echo OK }')).toBe(false)
  })

  it('detects cmd-isms that break PowerShell 5.1', () => {
    expect(looksLikeCmdBatchSyntax('cd /d C:\\proj && pip install flask')).toBe(true)
    expect(looksLikeCmdBatchSyntax('pip show flask 2>nul || pip install flask')).toBe(true)
    expect(looksLikeCmdBatchSyntax('python app.py >nul 2>&1')).toBe(true)
    // Clean PowerShell stays on PowerShell.
    expect(looksLikeCmdBatchSyntax('python --version')).toBe(false)
    expect(looksLikeCmdBatchSyntax('Get-ChildItem; Write-Host done')).toBe(false)
    expect(looksLikeCmdBatchSyntax('pip install flask 2>$null')).toBe(false)
  })

  it('routes batch commands to cmd shell', () => {
    const r = prepareShellRun('if exist start.bat echo OK', 'powershell')
    expect(r.shell).toBe('cmd')
  })
})
