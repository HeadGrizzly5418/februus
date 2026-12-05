import { describe, expect, it } from 'vitest'
import type { ProviderConfig } from '../../../types'
import {
  capSystemPrompt,
  isLocalProvider,
  localLeanInjectionFlags,
  migrateLocalProviderContext,
  resolveEffectiveContextSize,
  resolveForceTools,
  shouldUseLocalLean,
} from '../localLean'

function provider(partial: Partial<ProviderConfig> & Pick<ProviderConfig, 'providerId'>): ProviderConfig {
  return {
    id: 'test',
    name: 'test',
    model: 'qwen2.5-coder:7b',
    enabled: true,
    ...partial,
  }
}

describe('localLean', () => {
  it('detects ollama and localhost openai-compatible as local', () => {
    expect(isLocalProvider(provider({ providerId: 'ollama' }))).toBe(true)
    expect(
      isLocalProvider({
        ...provider({ providerId: 'openai-compatible' }),
        baseUrl: 'http://127.0.0.1:1234/v1',
      }),
    ).toBe(true)
    expect(
      isLocalProvider({
        ...provider({ providerId: 'openai-compatible' }),
        baseUrl: 'https://api.example.com/v1',
      }),
    ).toBe(false)
  })

  it('caps gemma4 context at 8192', () => {
    const p = provider({ providerId: 'ollama', model: 'gemma4:12b-it-qat', contextSize: 32768 })
    expect(resolveEffectiveContextSize(p)).toBe(8192)
    expect(resolveEffectiveContextSize({ ...p, contextSize: 8192 })).toBe(8192)
  })

  it('bumps tiny local context to default', () => {
    const p = provider({ providerId: 'ollama', contextSize: 2048 })
    expect(resolveEffectiveContextSize(p)).toBe(32768)
    expect(resolveEffectiveContextSize({ ...p, contextSize: 16384 })).toBe(16384)
  })

  it('does not bump cloud context', () => {
    const p = provider({ providerId: 'openai', contextSize: 2048 })
    expect(resolveEffectiveContextSize(p)).toBe(2048)
  })

  it('migrates ollama providers with legacy context', () => {
    const out = migrateLocalProviderContext([
      provider({ providerId: 'ollama', contextSize: 4096 }),
      provider({ providerId: 'openai', contextSize: 4096 }),
    ])
    expect(out[0].contextSize).toBe(32768)
    expect(out[1].contextSize).toBe(4096)
  })

  it('enables lean profile only for agentic local sessions', () => {
    const p = provider({ providerId: 'ollama' })
    expect(
      shouldUseLocalLean({ provider: p, agenticLoop: true, casualChat: false, applyGodMode: false }),
    ).toBe(true)
    expect(
      shouldUseLocalLean({ provider: p, agenticLoop: true, casualChat: true, applyGodMode: false }),
    ).toBe(false)
    expect(
      shouldUseLocalLean({
        provider: provider({ providerId: 'openai' }),
        agenticLoop: true,
        casualChat: false,
        applyGodMode: false,
      }),
    ).toBe(false)
  })

  it('drops heavy injectors under lean', () => {
    const base = { rules: true, skills: true, skillsSemantic: true, memory: true }
    expect(localLeanInjectionFlags(base, true)).toEqual({
      rules: false,
      skills: false,
      skillsSemantic: false,
      memory: false,
    })
    expect(localLeanInjectionFlags(base, false)).toEqual(base)
  })

  it('never forceTools on local providers', () => {
    expect(
      resolveForceTools({
        casualChat: false,
        provider: provider({ providerId: 'ollama' }),
        userText: 'создай todo app',
        runtimeFixTask: false,
        pentestLabRun: false,
      }),
    ).toBe(false)
  })

  it('caps oversized system prompt', () => {
    const long = 'x'.repeat(20_000)
    const capped = capSystemPrompt(long, 1000)
    expect(capped.length).toBeLessThanOrEqual(1000)
    expect(capped).toContain('усечён')
  })
})
