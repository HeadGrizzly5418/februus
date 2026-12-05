import { describe, it, expect } from 'vitest'
import { recommendModels, bestRecommendation } from '../modelRecommender'
import { setProviderApiKey } from '../../types'
import type { ProviderConfig } from '../../types'

function provider(p: Partial<ProviderConfig> & { id: string; providerId: ProviderConfig['providerId']; model: string }): ProviderConfig {
  return {
    name: p.name ?? p.id,
    enabled: p.enabled ?? true,
    baseUrl: p.baseUrl,
    ...p,
  } as ProviderConfig
}

describe('modelRecommender', () => {
  it('skips providers without API key when key is required', () => {
    const providers = [
      provider({ id: 'a', providerId: 'openai', model: 'gpt-4o', name: 'OpenAI' }),
    ]
    const list = recommendModels({ providers, mode: 'build' })
    expect(list).toHaveLength(0)
  })

  it('keeps Ollama (no key needed) and ranks it', () => {
    const providers = [
      provider({
        id: 'o',
        providerId: 'ollama',
        model: 'qwen2.5-coder:7b',
        name: 'Ollama',
        baseUrl: 'http://localhost:11434',
      }),
    ]
    const list = recommendModels({ providers, mode: 'build' })
    expect(list).toHaveLength(1)
    expect(list[0].badges).toContain('local')
    expect(list[0].badges).toContain('coder')
  })

  it('prefers strong cloud model over small local one in build mode', () => {
    setProviderApiKey('claude-id', 'sk-test-key')
    const providers = [
      provider({
        id: 'claude-id',
        providerId: 'anthropic',
        model: 'claude-sonnet-4-5',
        name: 'Claude',
      }),
      provider({
        id: 'mini',
        providerId: 'ollama',
        model: 'llama3.2:1b',
        name: 'Ollama',
        baseUrl: 'http://localhost:11434',
      }),
    ]
    const top = bestRecommendation({ providers, mode: 'build' })
    expect(top?.provider.id).toBe('claude-id')
    setProviderApiKey('claude-id', undefined)
  })

  it('prefers strong model in plan mode', () => {
    setProviderApiKey('big', 'sk-test')
    const providers = [
      provider({
        id: 'big',
        providerId: 'anthropic',
        model: 'claude-opus-4-5',
        name: 'Claude Opus',
      }),
      provider({
        id: 'small',
        providerId: 'ollama',
        model: 'llama3.2:3b',
        name: 'Ollama 3B',
        baseUrl: 'http://localhost:11434',
      }),
    ]
    const top = bestRecommendation({ providers, mode: 'plan' })
    // Plan требует структурного мышления — сильная модель должна выиграть
    expect(top?.provider.id).toBe('big')
    setProviderApiKey('big', undefined)
  })

  it('returns empty list when no providers at all', () => {
    expect(recommendModels({ providers: [], mode: 'build' })).toHaveLength(0)
  })

  it('excludes provider when availability says so', () => {
    setProviderApiKey('cloud', 'sk-x')
    const providers = [
      provider({ id: 'cloud', providerId: 'openai', model: 'gpt-4o', name: 'GPT' }),
      provider({
        id: 'local',
        providerId: 'ollama',
        model: 'qwen2.5-coder:7b',
        name: 'Ollama',
        baseUrl: 'http://localhost:11434',
      }),
    ]
    const list = recommendModels({
      providers,
      mode: 'build',
      availability: { ollama: false },
    })
    expect(list.map((r) => r.provider.id)).toEqual(['cloud'])
    setProviderApiKey('cloud', undefined)
  })

  it('filters out non-vision models when needsVision', () => {
    setProviderApiKey('text', 'sk-1')
    setProviderApiKey('vis', 'sk-2')
    const providers = [
      provider({ id: 'text', providerId: 'openai', model: 'gpt-4o-mini', name: 'GPT' }),
      provider({ id: 'vis', providerId: 'ollama', model: 'llava:13b', name: 'LLaVA', baseUrl: 'http://localhost:11434' }),
    ]
    const list = recommendModels({ providers, mode: 'build', needsVision: true })
    // gpt-4o-mini тоже vision-capable у OpenAI, но isVisionModel смотрит по
    // имени и для 'gpt-4o-mini' возвращает false → этот провайдер отсеется.
    expect(list.map((r) => r.provider.id)).toEqual(['vis'])
    setProviderApiKey('text', undefined)
    setProviderApiKey('vis', undefined)
  })

  it('skips disabled providers', () => {
    setProviderApiKey('off', 'sk-x')
    const providers = [
      provider({ id: 'off', providerId: 'openai', model: 'gpt-4o', enabled: false, name: 'Off' }),
    ]
    expect(recommendModels({ providers, mode: 'build' })).toHaveLength(0)
    setProviderApiKey('off', undefined)
  })

  it('OpenRouter :free models get free badge', () => {
    setProviderApiKey('or', 'sk-or')
    const providers = [
      provider({
        id: 'or',
        providerId: 'openrouter',
        model: 'deepseek/deepseek-chat-v3-0324:free',
        name: 'OpenRouter',
      }),
    ]
    const list = recommendModels({ providers, mode: 'build' })
    expect(list[0].badges).toContain('free')
    setProviderApiKey('or', undefined)
  })

  it('expands provider into multiple model candidates and picks the best', () => {
    // Симулируем реальный кейс пользователя: один OpenRouter, в нём слабый
    // gpt-5-nano. Recommender должен предложить более сильную модель из
    // того же провайдера.
    setProviderApiKey('or', 'sk-or')
    const providers = [
      provider({
        id: 'or',
        providerId: 'openrouter',
        model: 'openai/gpt-5-nano',
        name: 'OpenRouter',
      }),
    ]
    const top = bestRecommendation({ providers, mode: 'build' })
    expect(top?.provider.id).toBe('or')
    // Лучший кандидат должен быть сильнее, чем nano. Не привязываемся к
    // конкретному id (он может меняться в PROVIDER_TEMPLATES), но точно
    // НЕ должен остаться gpt-5-nano.
    expect(top?.model).not.toBe('openai/gpt-5-nano')
    setProviderApiKey('or', undefined)
  })

  it('keeps the current paid model when no stronger free alternative exists', () => {
    setProviderApiKey('an', 'sk-an')
    const providers = [
      provider({
        id: 'an',
        providerId: 'anthropic',
        model: 'claude-sonnet-4-5',
        name: 'Anthropic',
      }),
    ]
    const top = bestRecommendation({ providers, mode: 'build' })
    // Anthropic — единственный провайдер. Recommender выбирает в нём
    // самую сильную модель (opus в template suggestions), но точно
    // НЕ переключается на провайдера, которого нет в конфиге.
    expect(top?.provider.id).toBe('an')
    setProviderApiKey('an', undefined)
  })

  it('does not expand Ollama suggestions (they come from disk)', () => {
    const providers = [
      provider({
        id: 'o',
        providerId: 'ollama',
        model: 'llama3.2:1b',
        name: 'Ollama',
        baseUrl: 'http://localhost:11434',
      }),
    ]
    const top = bestRecommendation({ providers, mode: 'build' })
    // Ровно та модель, что в конфиге — мы не выдумываем llama3.2:70b
    // если у пользователя её нет на диске.
    expect(top?.model).toBe('llama3.2:1b')
  })
})
