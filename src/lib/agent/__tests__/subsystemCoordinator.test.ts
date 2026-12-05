import { describe, expect, it } from 'vitest'
import {
  resolveAgentSendPath,
  resolveInjectionPolicy,
} from '../subsystemCoordinator'
import { DEFAULT_ORCHESTRATOR_SETTINGS, DEFAULT_SUBSYSTEM_FLAGS } from '../../../types/settings'

describe('subsystemCoordinator', () => {
  it('build mode always uses agent_loop even with orchestrator on', () => {
    expect(
      resolveAgentSendPath({
        agentMode: 'build',
        flags: { ...DEFAULT_SUBSYSTEM_FLAGS, orchestrator: true },
        orchestrator: { ...DEFAULT_ORCHESTRATOR_SETTINGS, singleModel: false },
        providerCount: 3,
      }),
    ).toBe('agent_loop')
  })

  it('plan mode uses agent loop unless orchestrator multi-model', () => {
    expect(
      resolveAgentSendPath({
        agentMode: 'plan',
        flags: { ...DEFAULT_SUBSYSTEM_FLAGS, orchestrator: false },
        orchestrator: DEFAULT_ORCHESTRATOR_SETTINGS,
        providerCount: 2,
      }),
    ).toBe('agent_loop')

    expect(
      resolveAgentSendPath({
        agentMode: 'plan',
        flags: { ...DEFAULT_SUBSYSTEM_FLAGS, orchestrator: true },
        orchestrator: { ...DEFAULT_ORCHESTRATOR_SETTINGS, singleModel: true },
        providerCount: 2,
      }),
    ).toBe('agent_loop')

    expect(
      resolveAgentSendPath({
        agentMode: 'plan',
        flags: { ...DEFAULT_SUBSYSTEM_FLAGS, orchestrator: true },
        orchestrator: { ...DEFAULT_ORCHESTRATOR_SETTINGS, singleModel: false },
        providerCount: 2,
      }),
    ).toBe('orchestrator')
  })

  it('injection policy gates ECC command on commands flag', () => {
    const cmd = { name: 'plan', template: 'Do planning' }
    expect(
      resolveInjectionPolicy(
        { ...DEFAULT_SUBSYSTEM_FLAGS, commands: false },
        cmd,
      ).hasActiveCommand,
    ).toBe(false)
    expect(
      resolveInjectionPolicy(
        { ...DEFAULT_SUBSYSTEM_FLAGS, commands: true },
        cmd,
      ).hasActiveCommand,
    ).toBe(true)
  })

  it('skillsSemantic requires skills flag', () => {
    const p = resolveInjectionPolicy(
      { ...DEFAULT_SUBSYSTEM_FLAGS, skills: false, skillsSemantic: true },
      null,
    )
    expect(p.skills).toBe(false)
    expect(p.skillsSemantic).toBe(false)
  })
})
