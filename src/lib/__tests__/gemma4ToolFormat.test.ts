import { describe, expect, it } from 'vitest'
import {
  buildGemma4AgentProtocol,
  extractGemma4CallLine,
  extractHtmlBootstrap,
  gemma4OllamaProviderOptions,
  isGemma4Model,
  looksLikeProseCodeDump,
  parseGemma4ToolCalls,
  stripGemma4Markup,
  usesGemma4NativeOllamaTools,
  usesGemma4TextToolProtocol,
} from '../gemma4ToolFormat'

describe('gemma4ToolFormat', () => {
  it('detects gemma4 not gemma3', () => {
    expect(isGemma4Model('gemma4:12b-it-qat')).toBe(true)
    expect(isGemma4Model('unsloth/gemma-4-12b-it-GGUF')).toBe(true)
    expect(isGemma4Model('gemma3:12b')).toBe(false)
    expect(usesGemma4NativeOllamaTools('gemma4:12b', 'ollama')).toBe(true)
    expect(usesGemma4TextToolProtocol('gemma4:12b', 'ollama')).toBe(false)
    expect(usesGemma4TextToolProtocol('gemma4:12b', 'openai-compatible')).toBe(true)
  })

  it('extracts html bootstrap from prose', () => {
    const html = '<!DOCTYPE html><html><body>Hi</body></html>'
    const boot = extractHtmlBootstrap(`Вот код:\n${html}`)
    expect(boot?.path).toBe('index.html')
    expect(boot?.content).toContain('<!DOCTYPE html>')
  })

  it('detects prose code dump', () => {
    expect(looksLikeProseCodeDump('<!DOCTYPE html><html>...</html>')).toBe(true)
    expect(looksLikeProseCodeDump('ok')).toBe(false)
  })

  it('extracts full call line', () => {
    const line =
      '<|tool_call>call:write_file{path:<|"|>a.html<|"|>,content:<|"|>x<|"|>}<|tool_call|>'
    expect(extractGemma4CallLine(`ok\n${line}`)).toBe(line)
  })

  it('parses write_file control token call', () => {
    const text =
      'Создаю лендинг\n' +
      '<|tool_call>call:write_file{path:<|"|>landing/index.html<|"|>,content:<|"|><!DOCTYPE html><html><body>Hi</body></html><|"|>}<|tool_call|>'
    const calls = parseGemma4ToolCalls(text)
    expect(calls).toHaveLength(1)
    expect(calls[0].name).toBe('write_file')
    expect(calls[0].args.path).toBe('landing/index.html')
    expect(calls[0].args.content).toContain('<!DOCTYPE html>')
  })

  it('parses run_command with bash alias', () => {
    const text =
      '<|tool_call>call:run_command{bash:<|"|>npm run build<|"|>}<tool_call|>'
    const calls = parseGemma4ToolCalls(text)
    expect(calls[0]?.args.command).toBe('npm run build')
  })

  it('strips tool and think markup', () => {
    const raw =
      '<|think|>plan<turn|>\nГотово\n' +
      '<|tool_call>call:finish_task{status:<|"|>ok<|"|>}<|tool_call|>'
    expect(stripGemma4Markup(raw)).toBe('Готово')
  })

  it('parses finish_task truncated by Ollama stop before closing tag', () => {
    const text =
      '<|tool_call>call:finish_task{status:<|"|>success<|"|>,summary:<|"|>Done<|"|>}'
    const calls = parseGemma4ToolCalls(text)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.name).toBe('finish_task')
    expect(calls[0]?.args.summary).toBe('Done')
  })

  it('ollama provider options include stop sequences for text protocol', () => {
    const opts = gemma4OllamaProviderOptions({ nativeTools: false })
    expect((opts.ollama as any)?.options?.stop).toEqual(['<|tool_call|>', '<tool_call|>'])
    expect((opts.ollama as any)?.options?.num_predict).toBe(2048)
  })

  it('ollama native tools options disable stop and set reasoning_effort', () => {
    const opts = gemma4OllamaProviderOptions({ nativeTools: true })
    expect((opts.ollama as any)?.options?.stop).toBeUndefined()
    expect((opts.ollama as any)?.options?.num_predict).toBe(4096)
    expect(opts.openai?.reasoning_effort).toBe('none')
  })

  it('protocol includes mandatory format', () => {
    const p = buildGemma4AgentProtocol({
      profile: 'create',
      taskSummary: 'лендинг Februus',
      projectRoot: 'C:\\landing',
    })
    expect(p).toContain('<|tool_call>call:write_file')
    expect(p).toContain('<|think|>')
    expect(p).toContain('JSON')
    expect(p).toContain('лендинг Februus')
  })
})
