import { describe, expect, it } from 'vitest'
import {
  LOCAL_CREATE_TOOL_NAMES,
  buildLocalAgentProtocol,
  localToolAllowlist,
  resolveLocalSession,
  resolveLocalToolProfile,
} from '../localAgentProtocol'

describe('localAgentProtocol', () => {
  it('create profile has 5 tools without list/find', () => {
    expect(resolveLocalToolProfile(true)).toBe('create')
    const set = localToolAllowlist('create')
    expect(set.size).toBe(5)
    expect(set.has('write_file')).toBe(true)
    expect(set.has('list_files')).toBe(false)
    expect(set.has('memory_save')).toBe(false)
  })

  it('protocol forbids list on empty project', () => {
    const p = buildLocalAgentProtocol({
      profile: 'create',
      taskSummary: 'Создай лендинг Februus',
      projectRoot: 'C:\\work\\landing',
      mode: 'build',
    })
    expect(p).toContain('НЕ создавай файл')
    expect(p).toContain('write_file')
    expect(p).toContain('лендинг')
    for (const name of LOCAL_CREATE_TOOL_NAMES) {
      expect(p).toContain(name)
    }
  })

  it('resolveLocalSession for gemma4 on ollama uses native tools protocol', () => {
    const s = resolveLocalSession({
      provider: {
        id: 'x',
        providerId: 'ollama',
        name: 'Ollama',
        model: 'gemma4:12b-it-qat',
        enabled: true,
      },
      agenticLoop: true,
      casualChat: false,
      applyGodMode: false,
      emptyProjectCreate: true,
      taskSummary: 'лендинг',
      projectRoot: 'C:\\p',
      mode: 'build',
    })
    expect(s?.textToolProtocol).toBe(false)
    expect(s?.gemma4NativeTools).toBe(true)
    expect(s?.allowlist.size).toBe(4)
    expect(s?.protocol).toContain('ФОРМАТ TOOL CALL')
    expect(s?.protocol).toContain('write_file(path')
    expect(s?.protocol).not.toContain('<|tool_call>call:write_file')
  })

  it('resolveLocalSession for ollama qwen uses standard protocol', () => {
    const s = resolveLocalSession({
      provider: {
        id: 'x',
        providerId: 'ollama',
        name: 'Ollama',
        model: 'qwen2.5-coder:7b',
        enabled: true,
      },
      agenticLoop: true,
      casualChat: false,
      applyGodMode: false,
      emptyProjectCreate: true,
      taskSummary: 'лендинг',
      projectRoot: 'C:\\p',
      mode: 'build',
    })
    expect(s?.textToolProtocol).toBe(false)
    expect(s?.allowlist.size).toBe(5)
    expect(s?.protocol).toContain('АГЕНТ (Build)')
  })
})
