import { describe, it, expect } from 'vitest'
import { resolveTerminalRun, resolveTerminalShell } from '../resolveTermRequest'

describe('resolveTerminalShell', () => {
  it('auto on win32 → powershell', () => {
    expect(resolveTerminalShell('auto', 'win32')).toBe('powershell')
  })

  it('auto on linux → cmd fallback', () => {
    expect(resolveTerminalShell('auto', 'linux')).toBe('cmd')
  })

  it('respects explicit shell', () => {
    expect(resolveTerminalShell('pwsh', 'win32')).toBe('pwsh')
  })
})

describe('resolveTerminalRun', () => {
  it('elevated only on Windows when enabled', () => {
    expect(
      resolveTerminalRun({ shell: 'auto', elevated: true }, 'win32', 'pentest').elevated,
    ).toBe(true)
    expect(
      resolveTerminalRun({ shell: 'auto', elevated: true }, 'darwin', 'pentest').elevated,
    ).toBe(false)
  })

  it('pentest uses powershell when auto', () => {
    const r = resolveTerminalRun({ shell: 'auto', elevated: false }, 'win32', 'pentest')
    expect(r.shell).toBe('powershell')
  })
})
