import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createOllama } from 'ollama-ai-provider'
import type { LanguageModel } from 'ai'
import type { ProviderConfig } from '../types'
import { getProviderApiKey } from '../types'
import { resolveProviderFetch } from '../lib/ipcFetch'
import { normalizeProviderConfig } from '../providers'
import { resolveEffectiveContextSize } from '../lib/agent/localLean'
import { GEMMA4_TEMPERATURE, isGemma4Model } from '../lib/gemma4ToolFormat'
import { activeAuthToken, activeDeviceId } from '../lib/auth/authTokenStore'

const FEBRUUS_VERSION = '0.12.5'

export interface ModelProviderOptions {
  sessionId?: string
}

/** Map Februus provider config → Vercel AI SDK LanguageModel (OpenCode-style). */
export function createFebruusLanguageModel(
  provider: ProviderConfig,
  opts?: ModelProviderOptions,
): LanguageModel {
  const p = normalizeProviderConfig(provider)
  const key = getProviderApiKey(p) ?? ''
  const fetch = resolveProviderFetch(p.providerId)
  const sessionId = opts?.sessionId

  const zenHeaders: Record<string, string> = {
    'User-Agent': `februus/${FEBRUUS_VERSION}`,
    'x-opencode-client': 'februus',
    ...(sessionId ? { 'x-opencode-session': sessionId, 'x-opencode-request': sessionId } : {}),
  }

  switch (p.providerId) {
    case 'anthropic': {
      const anthropic = createAnthropic({ apiKey: key, fetch })
      return anthropic(p.model)
    }
    case 'ollama': {
      const base = (p.baseUrl || 'http://localhost:11434').replace(/\/+$/, '')
      // Native /api/chat + tools (как Ollama app), не OpenAI-обёртка /v1.
      const client = createOllama({ baseURL: `${base}/api`, fetch })
      const numCtx = resolveEffectiveContextSize(p)
      const gemma4 = isGemma4Model(p.model)
      return client(p.model, {
        numCtx,
        repeatPenalty: 1.15,
        repeatLastN: 256,
        ...(gemma4
          ? {
              // Gemma 4: полный ответ с tool_calls надёжнее стрим-парсинга /v1.
              simulateStreaming: true,
              temperature: GEMMA4_TEMPERATURE,
            }
          : {}),
      })
    }
    case 'zen': {
      const base = (p.baseUrl || 'https://opencode.ai/zen/v1').replace(/\/+$/, '')
      const client = createOpenAICompatible({
        name: 'zen',
        baseURL: base,
        apiKey: key,
        fetch,
        headers: zenHeaders,
      })
      return client(p.model)
    }
    case 'go': {
      const base = (p.baseUrl || 'https://opencode.ai/zen/go/v1').replace(/\/+$/, '')
      const client = createOpenAICompatible({
        name: 'go',
        baseURL: base,
        apiKey: key,
        fetch,
        headers: {
          'x-opencode-client': 'februus',
        },
      })
      return client(p.model)
    }
    case 'openrouter': {
      const base = (p.baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '')
      const client = createOpenAICompatible({
        name: 'openrouter',
        baseURL: base,
        apiKey: key,
        fetch,
        headers: {
          'HTTP-Referer': 'https://februus.app',
          'X-Title': 'Februus',
        },
      })
      return client(p.model)
    }
    case 'februus': {
      const base = (p.baseUrl || 'https://februus.pro/api/proxy/v1').replace(/\/+$/, '')
      const authFetch: typeof fetch = async (input, init) => {
        const headers: Record<string, string> = { ...(init?.headers as Record<string, string> || {}) }
        if (activeAuthToken) headers['Authorization'] = `Bearer ${activeAuthToken}`
        else console.warn('[februus] activeAuthToken is null — proxy request will fail unless dev mode')
        if (activeDeviceId) headers['X-Device-Id'] = activeDeviceId
        return fetch(input, { ...init, headers })
      }
      const client = createOpenAICompatible({
        name: 'februus',
        baseURL: base,
        apiKey: key || 'local',
        fetch: authFetch,
      })
      return client(p.model)
    }
    case 'openai-compatible': {
      const client = createOpenAICompatible({
        name: 'openai-compatible',
        baseURL: p.baseUrl?.replace(/\/+$/, '') || 'http://localhost:8080/v1',
        apiKey: key || 'local',
        fetch,
      })
      return client(p.model)
    }
    case 'openai':
    default: {
      const openai = createOpenAI({
        apiKey: key,
        baseURL: p.baseUrl?.replace(/\/+$/, ''),
        fetch,
      })
      return openai(p.model)
    }
  }
}
