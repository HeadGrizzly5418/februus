import { describe, expect, it } from 'vitest'
import { createFebruusLanguageModel } from '../modelProvider'

describe('modelProvider', () => {
  it('ollama uses native /api/chat provider (not openai-compatible /v1)', () => {
    const model = createFebruusLanguageModel({
      id: 'ollama-local',
      providerId: 'ollama',
      name: 'Ollama',
      model: 'gemma4:12b-it-qat',
      enabled: true,
      baseUrl: 'http://localhost:11434',
    })
    expect(model.provider).toBe('ollama.chat')
  })

  it('openai-compatible stays on openai-compatible client', () => {
    const model = createFebruusLanguageModel({
      id: 'lm',
      providerId: 'openai-compatible',
      name: 'LM Studio',
      model: 'qwen2.5-coder:7b',
      enabled: true,
      baseUrl: 'http://127.0.0.1:1234/v1',
    })
    expect(String(model.provider)).toContain('openai-compatible')
  })
})
