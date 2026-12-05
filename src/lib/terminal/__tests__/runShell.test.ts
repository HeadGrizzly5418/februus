import { describe, it, expect, beforeEach } from 'vitest'
import { shouldAutoRunShell } from '../runShell'
import { useStore } from '../../../store'
import type { TerminalDecision } from '../classifier'

const mutating: TerminalDecision = {
  risk: 'mutating',
  autoApprovable: false,
  warnings: [],
  label: null,
  blockedReason: null,
}

const destructive: TerminalDecision = {
  risk: 'destructive',
  autoApprovable: false,
  warnings: ['test'],
  label: null,
  blockedReason: null,
}

describe('shouldAutoRunShell — pentest mode', () => {
  beforeEach(() => {
    useStore.setState({
      autoConfirm: { run: false, write: false, read: false },
      agentMode: 'pentest',
      shellAutoApproved: false,
    })
  })

  it('auto-runs non-destructive commands in pentest without autopilot flag', () => {
    expect(shouldAutoRunShell(mutating)).toBe(true)
  })

  it('blocks destructive commands even in pentest', () => {
    expect(shouldAutoRunShell(destructive)).toBe(false)
  })

  it('respects global autopilot when enabled', () => {
    useStore.setState({ autoConfirm: { run: true, write: false, read: false } })
    expect(shouldAutoRunShell(mutating)).toBe(true)
  })
})
