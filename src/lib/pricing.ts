/**
 * Pricing lookup for chat model usage.
 *
 * For OpenRouter models we lazily fetch the public /models endpoint and cache
 * a `model id → { promptUsdPerMTok, completionUsdPerMTok }` map. Local models
 * (Ollama / openai-compatible to localhost) cost 0.
 *
 * Built-in cents-per-1M-tokens table for direct OpenAI / Anthropic providers,
 * gathered from public pricing pages. Numbers are USD per 1 000 000 tokens.
 *
 * If a model isn't in the cache and isn't on a known provider, we return 0
 * cost — better to under-report than to fabricate prices.
 */

import { listOpenRouterModels } from '../providers'
import type { ProviderConfig } from '../types'
import { isLocalProvider } from '../types'

export interface ModelPrice {
  /** USD per 1M input tokens. */
  promptPerMTok: number
  /** USD per 1M output tokens. */
  completionPerMTok: number
}

const STATIC_PRICES: Record<string, ModelPrice> = {
  // OpenAI (Dec 2024 pricing)
  'gpt-4o':            { promptPerMTok: 2.5,  completionPerMTok: 10.0 },
  'gpt-4o-mini':       { promptPerMTok: 0.15, completionPerMTok: 0.60 },
  'gpt-4.1':           { promptPerMTok: 2.0,  completionPerMTok: 8.0 },
  'gpt-4.1-mini':      { promptPerMTok: 0.40, completionPerMTok: 1.60 },
  'o3-mini':           { promptPerMTok: 1.10, completionPerMTok: 4.40 },
  // Anthropic
  'claude-opus-4-5':       { promptPerMTok: 15.0, completionPerMTok: 75.0 },
  'claude-sonnet-4-5':     { promptPerMTok: 3.0,  completionPerMTok: 15.0 },
  'claude-3-5-sonnet-latest': { promptPerMTok: 3.0,  completionPerMTok: 15.0 },
  'claude-3-5-haiku-latest':  { promptPerMTok: 0.80, completionPerMTok: 4.0 },
}

let openRouterCache: Map<string, ModelPrice> | null = null
let openRouterFetching: Promise<void> | null = null

async function ensureOpenRouterPrices(): Promise<void> {
  if (openRouterCache) return
  if (openRouterFetching) return openRouterFetching
  openRouterFetching = (async () => {
    try {
      const models = await listOpenRouterModels()
      const map = new Map<string, ModelPrice>()
      for (const m of models) {
        map.set(m.id, {
          promptPerMTok: m.promptPrice,
          completionPerMTok: m.completionPrice,
        })
      }
      openRouterCache = map
    } catch {
      openRouterCache = new Map()
    } finally {
      openRouterFetching = null
    }
  })()
  return openRouterFetching
}

/**
 * Returns the price for `provider.model`, fetching OpenRouter prices on demand.
 * Returns null when the price is unknown (treated as 0 cost by callers).
 */
export async function getModelPrice(provider: ProviderConfig): Promise<ModelPrice | null> {
  if (isLocalProvider(provider)) return { promptPerMTok: 0, completionPerMTok: 0 }
  if (provider.providerId === 'openrouter') {
    await ensureOpenRouterPrices()
    return openRouterCache?.get(provider.model) ?? null
  }
  if (provider.providerId === 'openai' || provider.providerId === 'anthropic') {
    return STATIC_PRICES[provider.model] ?? null
  }
  return null
}

/**
 * Cost in USD for a single chat call, given the price and token counts.
 */
export function computeCost(price: ModelPrice | null, promptTokens: number, completionTokens: number): number {
  if (!price) return 0
  return (
    (promptTokens * price.promptPerMTok) / 1_000_000 +
    (completionTokens * price.completionPerMTok) / 1_000_000
  )
}

/**
 * Crude token estimator (chars / 3.5) for providers that don't report usage
 * back. Good enough for budget tracking, ±20%.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0
  return Math.ceil(text.length / 3.5)
}
