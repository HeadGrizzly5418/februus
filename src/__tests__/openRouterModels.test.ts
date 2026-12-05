import { describe, expect, it } from 'vitest'
import {
  isOpenRouterModelAvailable,
  parseOpenRouterModelEntry,
  type OpenRouterApiModel,
} from '../providers'

describe('OpenRouter model parsing', () => {
  it('marks live chat models as available', () => {
    const m: OpenRouterApiModel = {
      id: 'anthropic/claude-sonnet-4.6',
      name: 'Claude Sonnet 4.6',
      pricing: { prompt: '0.000003', completion: '0.000015' },
      context_length: 200000,
      architecture: { output_modalities: ['text'] },
    }
    const parsed = parseOpenRouterModelEntry(m)
    expect(parsed.available).toBe(true)
    expect(parsed.name).toBe('Claude Sonnet 4.6')
    expect(parsed.promptPrice).toBeCloseTo(3, 5)
  })

  it('marks models without pricing as unavailable', () => {
    const m: OpenRouterApiModel = {
      id: 'vendor/removed-model',
      context_length: 128000,
    }
    expect(isOpenRouterModelAvailable(m)).toBe(false)
    expect(parseOpenRouterModelEntry(m).available).toBe(false)
  })

  it('marks expired models as unavailable', () => {
    const m: OpenRouterApiModel = {
      id: 'vendor/old-model',
      pricing: { prompt: '0', completion: '0' },
      context_length: 8192,
      expiration_date: '2020-01-01T00:00:00.000Z',
    }
    expect(isOpenRouterModelAvailable(m)).toBe(false)
  })

  it('detects free models by :free suffix and zero pricing', () => {
    const bySuffix = parseOpenRouterModelEntry({
      id: 'meta-llama/llama-3.3-70b-instruct:free',
      pricing: { prompt: '0', completion: '0' },
      context_length: 131072,
    })
    expect(bySuffix.isFree).toBe(true)
    expect(bySuffix.available).toBe(true)

    const byPrice = parseOpenRouterModelEntry({
      id: 'moonshotai/kimi-k2.6:free',
      pricing: { prompt: '0', completion: '0' },
      context_length: 262144,
      architecture: { output_modalities: ['text'] },
      supported_parameters: ['tools'],
    } as OpenRouterApiModel)
    expect(byPrice.isFree).toBe(true)
    expect(byPrice.available).toBe(true)
  })

  it('rejects non-text output models', () => {
    const m: OpenRouterApiModel = {
      id: 'vendor/image-only',
      pricing: { prompt: '0.000001', completion: '0.000002' },
      context_length: 4096,
      architecture: { output_modalities: ['image'] },
    }
    expect(isOpenRouterModelAvailable(m)).toBe(false)
  })

  it('cleans markdown from descriptions', () => {
    const parsed = parseOpenRouterModelEntry({
      id: 'test/model',
      description: 'See [docs](https://example.com) for\nmore info',
      pricing: { prompt: '0', completion: '0' },
      context_length: 4096,
    })
    expect(parsed.description).toBe('See docs for more info')
  })
})
