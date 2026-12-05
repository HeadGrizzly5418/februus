import type { ChatMessage, ProviderConfig } from './types'
import { getProviderApiKey } from './types'
import { fetchCloudText } from './lib/ipcFetch'
import { activeAuthToken, activeDeviceId } from './lib/auth/authTokenStore'
import { supportsVisionInput } from './utils'

export interface ProviderTemplate {
  id: ProviderConfig['providerId']
  label: string
  description: string
  defaultBaseUrl?: string
  defaultModel: string
  needsApiKey: boolean
  modelSuggestions: string[]
}

// ─────────────────────────────────────────────────────────────────────
// OpenCode Zen — бесплатные модели (как в opencode-dev) — определены ДО шаблонов
// ─────────────────────────────────────────────────────────────────────
export interface ZenModel {
  id: string
  name: string
  isFree: boolean
  contextLength: number
  description?: string
}

export const ZEN_MODELS: ZenModel[] = [
  { id: 'mimo-v2.5-free', name: 'MiMo V2.5 Free', isFree: true, contextLength: 128000, description: 'MiMo reasoning модель от Xiaomi' },
  { id: 'deepseek-v4-flash-free', name: 'DeepSeek V4 Flash Free', isFree: true, contextLength: 128000, description: 'Быстрая модель от DeepSeek' },
  { id: 'nemotron-3-super-free', name: 'Nemotron 3 Super Free', isFree: true, contextLength: 128000, description: 'Модель от NVIDIA' },
  { id: 'big-pickle', name: 'Big Pickle', isFree: true, contextLength: 128000, description: 'Бесплатная модель OpenCode' },
  { id: 'minimax-m2.7', name: 'MiniMax M2.7', isFree: false, contextLength: 128000, description: 'Модель от MiniMax' },
  { id: 'minimax-m2.5', name: 'MiniMax M2.5', isFree: false, contextLength: 128000, description: 'Модель от MiniMax' },
  { id: 'glm-5.1', name: 'GLM-5.1', isFree: false, contextLength: 128000, description: 'Модель от Zhipu AI' },
  { id: 'glm-5', name: 'GLM-5', isFree: false, contextLength: 128000, description: 'Модель от Zhipu AI' },
  { id: 'kimi-k2.5', name: 'Kimi K2.5', isFree: false, contextLength: 128000, description: 'Модель от Moonshot AI' },
  { id: 'kimi-k2.6', name: 'Kimi K2.6', isFree: false, contextLength: 128000, description: 'Модель от Moonshot AI' },
  { id: 'grok-build-0.1', name: 'Grok Build 0.1', isFree: false, contextLength: 128000, description: 'Модель от xAI' },
]

/**
 * Zen model fallback chain — when the primary model fails with a non-retryable
 * error (model_not_found, auth, etc.) or rate-limit is exhausted, the agent loop
 * can automatically switch to the next model in the chain.
 *
 * Inspired by opencode-dev's multi-provider failover in handler.ts.
 */
export const ZEN_FALLBACK_CHAIN: string[] = [
  'mimo-v2.5-free',
  'deepseek-v4-flash-free',
  'nemotron-3-super-free',
  'big-pickle',
]

/**
 * Расширенный статический каталог популярных моделей (аналог opencode-dev screenshot).
 * Используется в новом searchable picker.
 */
export interface CatalogModel {
  id: string
  name: string
  free?: boolean
  description?: string
}

export const MODEL_CATALOG: Array<{
  providerId: 'anthropic' | 'openai' | 'google' | 'groq' | 'openrouter' | 'zen' | 'cerebras' | 'together' | 'go' | 'februus'
  providerLabel: string
  models: CatalogModel[]
}> = [
  {
    providerId: 'zen',
    providerLabel: 'OpenCode Zen',
    models: ZEN_MODELS.map(m => ({ id: m.id, name: m.name, free: m.isFree })),
  },
  {
    providerId: 'go',
    providerLabel: 'OpenCode Go',
    models: [
      { id: 'glm-5.1', name: 'GLM-5.1' },
      { id: 'glm-5', name: 'GLM-5' },
      { id: 'kimi-k2.5', name: 'Kimi K2.5' },
      { id: 'kimi-k2.6', name: 'Kimi K2.6' },
      { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
      { id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
      { id: 'mimo-v2.5', name: 'MiMo-V2.5' },
      { id: 'mimo-v2.5-pro', name: 'MiMo-V2.5-Pro' },
      { id: 'minimax-m3', name: 'MiniMax M3' },
      { id: 'minimax-m2.7', name: 'MiniMax M2.7' },
      { id: 'minimax-m2.5', name: 'MiniMax M2.5' },
      { id: 'qwen3.7-max', name: 'Qwen3.7 Max' },
      { id: 'qwen3.6-plus', name: 'Qwen3.6 Plus' },
    ],
  },
  {
    providerId: 'anthropic',
    providerLabel: 'Anthropic',
    models: [
      { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' },
      { id: 'claude-opus-4-5', name: 'Claude Opus 4.5' },
      { id: 'claude-3-5-sonnet-latest', name: 'Claude 3.5 Sonnet' },
      { id: 'claude-3-5-haiku-latest', name: 'Claude 3.5 Haiku' },
    ],
  },
  {
    providerId: 'openai',
    providerLabel: 'OpenAI',
    models: [
      { id: 'gpt-4o', name: 'GPT-4o' },
      { id: 'gpt-4o-mini', name: 'GPT-4o mini' },
      { id: 'gpt-4.1', name: 'GPT-4.1' },
      { id: 'o4-mini', name: 'o4-mini' },
      { id: 'o3-mini', name: 'o3-mini' },
    ],
  },
  {
    providerId: 'google',
    providerLabel: 'Google Gemini',
    models: [
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
    ],
  },
  {
    providerId: 'groq',
    providerLabel: 'Groq',
    models: [
      { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B' },
      { id: 'llama-3.1-70b-versatile', name: 'Llama 3.1 70B' },
    ],
  },
  {
    providerId: 'cerebras',
    providerLabel: 'Cerebras',
    models: [
      { id: 'llama3.1-70b', name: 'Llama 3.1 70B (Cerebras)' },
    ],
  },
  {
    providerId: 'together',
    providerLabel: 'Together AI',
    models: [
      { id: 'meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo', name: 'Llama 3.1 70B Turbo' },
      { id: 'Qwen/Qwen2.5-Coder-32B-Instruct', name: 'Qwen2.5 Coder 32B' },
    ],
  },
  {
    providerId: 'openrouter',
    providerLabel: 'OpenRouter',
    // Список подгружается live из /models — статические slug'и быстро устаревают.
    models: [],
  },
  {
    providerId: 'februus',
    providerLabel: 'Februus',
    models: [
      { id: 'februus-pro', name: 'Februus Pro', description: 'Мощная ИИ-модель для сложных задач, глубокого анализа и кодинга' },
      { id: 'februus-fast', name: 'Februus Fast', description: 'Быстрая ИИ-модель для простых задач, чата и быстрых ответов' },
    ],
  },
]

export const PROVIDER_TEMPLATES: ProviderTemplate[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    description: 'GPT-4o, GPT-4.1, o-series',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    needsApiKey: true,
    modelSuggestions: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'o3-mini', 'o4-mini'],
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    description: 'Claude Sonnet / Opus / Haiku',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    needsApiKey: true,
    modelSuggestions: [
      'claude-opus-4-5',
      'claude-sonnet-4-5',
      'claude-3-5-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    description: '300+ моделей по одному API ключу (openrouter.ai)',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    needsApiKey: true,
    modelSuggestions: [
      'meta-llama/llama-3.3-70b-instruct:free',
      'qwen/qwen3-coder:free',
      'moonshotai/kimi-k2.6:free',
      'anthropic/claude-sonnet-4.6',
      'openai/gpt-4o-mini',
      'deepseek/deepseek-v4-pro',
    ],
  },
  {
    id: 'capy',
    label: 'Capy',
    description: 'Capy AI: автономные задачи с Claude/GPT/Gemini/Grok (capy.ai)',
    defaultBaseUrl: 'https://capy.ai/api/v1',
    defaultModel: 'claude-sonnet-4-6',
    needsApiKey: true,
    modelSuggestions: [
      'claude-opus-4-7',
      'claude-sonnet-4-6',
      'claude-haiku-4-5',
      'gpt-5.5',
      'gpt-5.4-mini',
      'gemini-3.1-pro-preview',
      'gemini-3-flash-preview',
      'grok-4-1-fast',
      'qwen3-coder',
      'deepseek-v4-pro',
    ],
  },
  {
    id: 'ollama',
    label: 'Ollama',
    description: 'Локальные модели (по умолчанию http://localhost:11434)',
    defaultBaseUrl: 'http://localhost:11434',
    defaultModel: 'llama3.2',
    needsApiKey: false,
    modelSuggestions: ['llama3.2', 'llama3.1', 'qwen2.5-coder', 'deepseek-coder', 'mistral', 'phi3'],
  },
  {
    id: 'openai-compatible',
    label: 'OpenAI-совместимый',
    description: 'LM Studio, vLLM, Together, Groq и т.д.',
    defaultBaseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    needsApiKey: false,
    modelSuggestions: [],
  },
  {
    id: 'februus',
    label: 'Februus',
    description: 'Модели через сервер Februus — просто выбери Pro или Fast',
    defaultBaseUrl: 'https://februus.ai/api/proxy/v1',
    defaultModel: 'februus-pro',
    needsApiKey: false,
    modelSuggestions: ['februus-pro', 'februus-fast'],
  },
  {
    id: 'zen',
    label: 'OpenCode Zen',
    description: 'Курированные бесплатные и платные модели для кодинг-агентов',
    defaultBaseUrl: 'https://opencode.ai/zen/v1',
    defaultModel: 'mimo-v2.5-free',
    needsApiKey: true,
    modelSuggestions: ZEN_MODELS.map((m) => m.id),
  },
  {
    id: 'go',
    label: 'OpenCode Go',
    description: 'Подписка OpenCode Go — открытые модели для программирования',
    defaultBaseUrl: 'https://opencode.ai/zen/go/v1',
    defaultModel: 'deepseek-v4-pro',
    needsApiKey: true,
    modelSuggestions: [
      'deepseek-v4-pro',
      'kimi-k2.6',
      'kimi-k2.5',
      'glm-5.1',
      'glm-5',
      'mimo-v2.5-pro',
      'mimo-v2.5',
      'deepseek-v4-flash',
      'qwen3.7-max',
      'qwen3.6-plus',
      'minimax-m3',
      'minimax-m2.7',
      'minimax-m2.5',
    ],
  },
]


/** Починить baseUrl (Zen/Go migration, пустой URL после старых picker'ов). */
export function normalizeProviderConfig(p: ProviderConfig): ProviderConfig {
  const tpl = PROVIDER_TEMPLATES.find((t) => t.id === p.providerId)
  let baseUrl = p.baseUrl?.trim() || tpl?.defaultBaseUrl || ''
  if (p.providerId === 'zen' && baseUrl) {
    const url = baseUrl.toLowerCase()
    if (url.includes('api.opencode.ai') || (url.includes('opencode.ai') && !url.includes('/zen/'))) {
      baseUrl = 'https://opencode.ai/zen/v1'
    }
  }
  if (p.providerId === 'go' && baseUrl) {
    const url = baseUrl.toLowerCase()
    if (url.includes('opencode.ai') && !url.includes('/go/')) {
      baseUrl = 'https://opencode.ai/zen/go/v1'
    }
  }
  if (!baseUrl) return p
  if (baseUrl === p.baseUrl?.trim()) return p
  return { ...p, baseUrl }
}


export interface StreamCallbacks {
  onDelta: (text: string) => void
  onDone: () => void
  onError: (err: Error) => void
  signal?: AbortSignal
  /** Optional context that some providers need (e.g. Capy thread reuse). */
  ctx?: {
    capyThreadId?: string
    onCapyThreadCreated?: (threadId: string) => void
  }
}

export interface OllamaModelInfo {
  name: string
  size?: number
  parameterSize?: string
  family?: string
  quantization?: string
  modifiedAt?: string
}

export async function listOllamaModels(
  baseUrl: string,
  signal?: AbortSignal,
): Promise<OllamaModelInfo[]> {
  const url = (baseUrl || 'http://localhost:11434').replace(/\/+$/, '') + '/api/tags'
  // Route through main-process fetch to avoid Chrome console noise on
  // ERR_CONNECTION_REFUSED when Ollama isn't running.
  const proxy = (window as any).februus?.net?.fetch
  if (proxy) {
    const res = await proxy(url)
    if (!res.ok) throw new Error(`Ollama: ${res.error}`)
    if (res.status >= 400) throw new Error(`Ollama ${res.status}: ${res.statusText}`)
    const json = JSON.parse(res.body) as { models?: any[] }
    const models = (json.models ?? []).map((m: any) => ({
      name: m.name as string,
      size: m.size as number | undefined,
      parameterSize: m.details?.parameter_size,
      family: m.details?.family,
      quantization: m.details?.quantization_level,
      modifiedAt: m.modified_at,
    }))
    models.sort((a, b) => a.name.localeCompare(b.name))
    return models
  }
  // Fallback to direct fetch
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${res.statusText}`)
  const json = (await res.json()) as { models?: any[] }
  const models = (json.models ?? []).map((m) => ({
    name: m.name as string,
    size: m.size as number | undefined,
    parameterSize: m.details?.parameter_size,
    family: m.details?.family,
    quantization: m.details?.quantization_level,
    modifiedAt: m.modified_at,
  }))
  models.sort((a, b) => a.name.localeCompare(b.name))
  return models
}

export async function listOpenAIModels(
  baseUrl: string,
  apiKey: string | undefined,
  signal?: AbortSignal,
): Promise<string[]> {
  const url = (baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '') + '/models'
  const headers: Record<string, string> = {}
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  const res = await fetch(url, { headers, signal })
  if (!res.ok) throw new Error(`${res.status}: ${res.statusText}`)
  const json = (await res.json()) as { data?: { id: string }[] }
  return (json.data ?? []).map((m) => m.id).sort()
}

// ---------------------------------------------------------------------------
// OpenRouter — список моделей с пометкой бесплатные/платные
// ---------------------------------------------------------------------------

export interface OpenRouterModel {
  id: string
  /** Человекочитаемое имя — например "DeepSeek V3 0324". */
  name: string
  /** Короткое описание для UI tooltip. */
  description?: string
  /** True если модель бесплатная (содержит ":free" в id или цены = 0). */
  isFree: boolean
  /** Цена за 1M входных токенов в USD. */
  promptPrice: number
  /** Цена за 1M выходных токенов в USD. */
  completionPrice: number
  /** Размер контекста. */
  contextLength?: number
  /** True если модель принимает chat-запросы (есть pricing, context, text output). */
  available: boolean
}

/** Сырой объект модели из GET /models OpenRouter. */
export interface OpenRouterApiModel {
  id: string
  name?: string
  description?: string
  pricing?: { prompt?: string; completion?: string }
  context_length?: number
  expiration_date?: string | null
  architecture?: {
    output_modalities?: string[]
    modality?: string
  }
  top_provider?: { context_length?: number; is_moderated?: boolean }
}

function cleanOpenRouterDescription(raw?: string): string | undefined {
  const clean = (raw ?? '')
    .replace(/\[(.+?)\]\(.+?\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240)
  return clean || undefined
}

/** Эвристика «живой» chat-модели по полям каталога OpenRouter. */
export function isOpenRouterModelAvailable(m: OpenRouterApiModel): boolean {
  const promptRaw = parseFloat(m.pricing?.prompt ?? 'NaN')
  const completionRaw = parseFloat(m.pricing?.completion ?? 'NaN')
  const hasPricing = Number.isFinite(promptRaw) && Number.isFinite(completionRaw)

  const ctx = m.context_length ?? m.top_provider?.context_length ?? 0
  const hasContext = typeof ctx === 'number' && ctx > 0

  const out = m.architecture?.output_modalities
  const hasTextOutput =
    !out || out.length === 0 || out.includes('text')

  const exp = m.expiration_date ? Date.parse(m.expiration_date) : NaN
  const notExpired = !Number.isFinite(exp) || exp > Date.now()

  return hasPricing && hasContext && hasTextOutput && notExpired
}

/** Парсит одну запись каталога OpenRouter в тип для UI. */
export function parseOpenRouterModelEntry(m: OpenRouterApiModel): OpenRouterModel {
  const promptPerToken = parseFloat(m.pricing?.prompt ?? '0')
  const completionPerToken = parseFloat(m.pricing?.completion ?? '0')
  const promptPrice = promptPerToken * 1_000_000
  const completionPrice = completionPerToken * 1_000_000
  const isFree =
    m.id.endsWith(':free') ||
    (promptPrice === 0 && completionPrice === 0)

  return {
    id: m.id,
    name: m.name ?? m.id,
    description: cleanOpenRouterDescription(m.description),
    isFree,
    promptPrice,
    completionPrice,
    contextLength: m.context_length ?? m.top_provider?.context_length,
    available: isOpenRouterModelAvailable(m),
  }
}

/** Доступные OpenRouter-модели как строки каталога для picker'ов. */
export function openRouterModelsToCatalog(models: OpenRouterModel[]): CatalogModel[] {
  return models
    .filter((m) => m.available)
    .map((m) => ({ id: m.id, name: m.name, free: m.isFree }))
}

/**
 * Получает список моделей OpenRouter с метаданными о цене и доступности.
 * Не требует API ключа — endpoint публичный.
 */
export async function listOpenRouterModels(
  baseUrl = 'https://openrouter.ai/api/v1',
  signal?: AbortSignal,
): Promise<OpenRouterModel[]> {
  const url = baseUrl.replace(/\/+$/, '') + '/models'
  const body = await fetchCloudText(url, signal)

  const json = JSON.parse(body) as { data?: OpenRouterApiModel[] }

  const models: OpenRouterModel[] = (json.data ?? []).map(parseOpenRouterModelEntry)

  // Сортировка для удобного выбора:
  //  1. сначала доступные, потом мёртвые (last)
  //  2. среди доступных: бесплатные раньше платных
  //  3. внутри уровня — по цене prompt asc (более дешёвая выше)
  //  4. при равенстве цены — по id asc
  models.sort((a, b) => {
    if (a.available !== b.available) return a.available ? -1 : 1
    if (a.isFree !== b.isFree) return a.isFree ? -1 : 1
    if (a.promptPrice !== b.promptPrice) return a.promptPrice - b.promptPrice
    return a.id.localeCompare(b.id)
  })

  return models
}


/**
 * Optional per-call overrides пробрасываемые в provider request body.
 *
 * v0.9 (REQ 16): когда стриминг открывается с тегом `<skill_save>` или
 * `<skill_update>` в начале буфера, helper `kwargsForTagPrefix` возвращает
 * `{ temperature: 0.2 }` — эта структура пробрасывается сюда.
 *
 * Сигнатура `streamChat` расширена аддитивно (4-й опциональный параметр),
 * чтобы все существующие call sites продолжали работать без изменений
 * (REQ 21.2).
 */
export interface StreamKwargs {
  /** Override temperature for this call. */
  temperature?: number
  /** JSON Schema tool definitions for native tool calling. */
  tools?: unknown[]
  /** Reserved for future per-call overrides; ignored if unknown to a provider. */
  [key: string]: unknown
}

export async function streamChat(
  provider: ProviderConfig,
  messages: ChatMessage[],
  cb: StreamCallbacks,
  kwargs?: StreamKwargs,
) {
  // Wrap onDelta + onDone to estimate usage and post it to the store.
  // Token counts are estimated from text length (chars/3.5 ≈ tokens), good
  // enough for budget tracking when the API doesn't return usage back.
  let collected = ''
  const wrappedOnDelta = (t: string) => {
    collected += t
    cb.onDelta(t)
  }
  const wrappedOnDone = () => {
    // Пропускаем учёт стоимости если стрим был оборван без output.
    if (collected.length > 0) {
      // Если провайдер вернул точные токены через include_usage —
      // используем их вместо оценки chars/3.5. Это убирает 2× расхождение
      // между нашей метрикой и реальным OpenRouter usage на длинных
      // system-промптах.
      const realUsage = (cb as unknown as {
        __realUsage?: { promptTokens: number; completionTokens: number }
      }).__realUsage
      void recordUsage(provider, messages, collected, realUsage)
    }
    cb.onDone()
  }
  const wrappedCb: StreamCallbacks = {
    ...cb,
    onDelta: wrappedOnDelta,
    onDone: wrappedOnDone,
  }
  try {
    switch (provider.providerId) {
      case 'openai':
      case 'openai-compatible':
      case 'openrouter':
      case 'zen':
      case 'go':
      case 'februus':
        return await streamOpenAI(provider, messages, wrappedCb, kwargs)
      case 'anthropic':
        return await streamAnthropic(provider, messages, wrappedCb, kwargs)
      case 'ollama':
        return await streamOllama(provider, messages, wrappedCb, kwargs)
      case 'capy':
        return await streamCapy(provider, messages, wrappedCb)
    }
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      cb.onDone()
      return
    }
    cb.onError(e instanceof Error ? e : new Error(String(e)))
  }
}

async function recordUsage(
  provider: ProviderConfig,
  messages: ChatMessage[],
  output: string,
  realUsage?: { promptTokens: number; completionTokens: number },
): Promise<void> {
  try {
    // Lazy imports to avoid circular dep with store.
    const [{ getModelPrice, computeCost, estimateTokens }, { useStore }] = await Promise.all([
      import('./lib/pricing'),
      import('./store'),
    ])

    let promptTokens: number
    let completionTokens: number
    if (realUsage) {
      // Точные токены от провайдера.
      promptTokens = realUsage.promptTokens
      completionTokens = realUsage.completionTokens
    } else {
      let promptChars = 0
      for (const m of messages) {
        const c = m.content
        if (typeof c === 'string') promptChars += c.length + 1
      }
      promptTokens = Math.ceil(promptChars / 3.5)
      completionTokens = estimateTokens(output)
    }
    const price = await getModelPrice(provider)
    const costUsd = computeCost(price, promptTokens, completionTokens)
    useStore.getState().addUsage({
      id: crypto.randomUUID(),
      ts: Date.now(),
      providerId: provider.id,
      providerKind: provider.providerId,
      model: provider.model,
      promptTokens,
      completionTokens,
      costUsd,
    })
  } catch {
    /* tracking is best-effort — never break a chat call because of it */
  }
}

function toOAIMessages(messages: ChatMessage[], provider?: { providerId: string, model: string }) {
  // OpenAI-compatible APIs accept role: system|user|assistant|tool.
  // When using native tool calling, tool results are sent as `tool` role
  // with the tool_call_id. For legacy XML mode, we prefix with [tool result].
  return messages.map((m) => {
    if (m.role === 'tool') {
      // Native tool calling: pass through with tool_call_id if available.
      const toolCallId = (m as any).toolCallId
      if (toolCallId) {
        return { role: 'tool' as const, tool_call_id: toolCallId, content: m.content }
      }
      // Legacy XML mode: prefix so weak models understand the context.
      return { role: 'user' as const, content: `[tool result]\n${m.content}` }
    }

    // Assistant message that issued native tool calls: the OpenAI API requires
    // the assistant turn to carry a `tool_calls` array (snake_case) so the
    // following `tool` messages with matching tool_call_id are valid. Without
    // this, the API rejects the request / the model loses tool-call context.
    if (m.role === 'assistant' && (m as any).toolCalls?.length) {
      const toolCalls = (m as any).toolCalls as {
        id: string
        name: string
        args: Record<string, unknown>
      }[]
      return {
        role: 'assistant' as const,
        // content may be empty when the turn was purely a tool call.
        content: m.content || null,
        tool_calls: toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.args ?? {}),
          },
        })),
      }
    }

    // Vision support: when the user message has uploaded images, build multimodal content array.
    // BUT: skip images if the model doesn't support vision (DeepSeek, etc.)
    if (m.role === 'user' && m.images?.length) {
      const hasVision = !provider || supportsVisionInput(provider.providerId, provider.model)
      if (!hasVision) {
        // Model doesn't support images — strip them and add a text note
        const imageNames = m.images.map((img) => img.name || 'image').join(', ')
        const note = `[${imageNames} прикреплены, но модель не поддерживает изображения]`
        return { role: 'user' as const, content: (m.content || '') + '\n\n' + note }
      }
      const parts: any[] = []
      if (m.content?.trim()) {
        parts.push({ type: 'text', text: m.content })
      }
      m.images.forEach((img) => {
        parts.push({
          type: 'image_url',
          image_url: { url: img.dataUrl }
        })
      })
      return { role: 'user' as const, content: parts }
    }

    return { role: m.role, content: m.content }
  })
}

/**
 * Build a uniform provider error object carrying status, body, and an optional
 * retry-after hint. Used by all four stream* functions to satisfy REQ 2.1–2.4
 * (consumers like classifyError() read err.status and err.body).
 *
 * Contract:
 *  - message: `${providerName} ${status}: ${body || statusText}` (statusText
 *    fallback when body is empty).
 *  - status:  always set to res.status.
 *  - body:    always a string (empty string when read failed).
 *  - retryAfterSec: ONLY set when status === 429. Priority:
 *      1) `Retry-After` header (case-insensitive, seconds).
 *      2) OpenRouter-specific JSON metadata in body:
 *         error.metadata.retry_after_seconds | retry_after_seconds_raw |
 *         headers["Retry-After"].
 *    Result is `Math.ceil(parsed)` — only when `parsed > 0` (NaN/≤0 → unset).
 *
 * AbortError is NOT routed through this helper (REQ 2.5).
 */
function enrichError(
  providerName: string,
  res: Response,
  body: string,
): Error & { status?: number; body?: string; retryAfterSec?: number } {
  const status = res.status
  const statusText = res.statusText
  const safeBody = body ?? ''
  const message = `${providerName} ${status}: ${safeBody || statusText}`
  const err = new Error(message) as Error & {
    status?: number
    body?: string
    retryAfterSec?: number
  }
  err.status = status
  err.body = safeBody
  if (status === 429) {
    let retryAfter: number | undefined
    // 1) Header.
    const headerVal = res.headers.get('Retry-After') ?? res.headers.get('retry-after')
    const headerSec = Number(headerVal)
    if (Number.isFinite(headerSec) && headerSec > 0) retryAfter = Math.ceil(headerSec)
    // 2) OpenRouter-specific body metadata as a fallback.
    if (retryAfter === undefined && safeBody) {
      try {
        const parsed = JSON.parse(safeBody)
        const meta = parsed?.error?.metadata
        const sec =
          Number(meta?.retry_after_seconds) ||
          Number(meta?.retry_after_seconds_raw) ||
          Number(meta?.headers?.['Retry-After'])
        if (Number.isFinite(sec) && sec > 0) retryAfter = Math.ceil(sec)
      } catch {
        /* ignore JSON parse errors — body may be plain text */
      }
    }
    if (retryAfter !== undefined) err.retryAfterSec = retryAfter
  }
  return err
}

/**
 * Adapt the IPC proxy fetch result (from window.februus.net.fetch) into a
 * native Response so it can be passed to enrichError. Used by streamCapy and
 * other proxy-based call sites.
 */
function proxyToResponse(p: {
  status: number
  statusText: string
  headers: Record<string, string>
  body: string
}): Response {
  return new Response(p.body, {
    status: p.status,
    statusText: p.statusText,
    headers: p.headers,
  })
}

/**
 * Zen-specific error classes (inspired by opencode-dev packages/console/app/src/routes/zen/util/error.ts).
 */
export class ZenAuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ZenAuthError'
  }
}

export class ZenRateLimitError extends Error {
  retryAfterSec?: number
  constructor(message: string, retryAfterSec?: number) {
    super(message)
    this.name = 'ZenRateLimitError'
    this.retryAfterSec = retryAfterSec
  }
}

export class ZenModelError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ZenModelError'
  }
}

/**
 * Stream OpenAI-compatible response via IPC proxy (bypasses CORS).
 * Used for providers like OpenCode Zen whose API doesn't send CORS headers.
 *
 * Parses SSE stream from IPC proxy — may contain prefix lines like
 * "OPENROUTER PROCESSING" before actual SSE data lines starting with "data:".
 */
async function streamOpenAIViaIPC(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  cb: StreamCallbacks,
) {
  const streamBody = { ...body, stream: true }
  let hasData = false

  await new Promise<void>((resolve) => {
    const finish = () => resolve()

    window.februus.net.fetchSSE!(
      url,
      { method: 'POST', headers, body: JSON.stringify(streamBody) },
      // onChunk — each raw SSE line from the stream
      (line: string) => {
        const trimmed = line.trim()
        if (!trimmed || !trimmed.startsWith('data:')) return
        const data = trimmed.slice(5).trim()
        if (data === '[DONE]') {
          if (!hasData) {
            cb.onError(new Error('Zen API: пустой ответ от сервера'))
          } else {
            cb.onDone()
          }
          finish()
          return
        }
        hasData = true
        try {
          const json = JSON.parse(data)
          if (json.error) {
            const errorMsg = json.error.message || json.error.type || 'Unknown error'
            const errorType = json.error.type || ''
            if (errorType === 'AuthError') { cb.onError(new ZenAuthError(`Zen: ${errorMsg}`)); finish(); return }
            if (errorType === 'RateLimitError' || errorType === 'FreeUsageLimitError') {
              cb.onError(new ZenRateLimitError(`Zen: ${errorMsg}`, json.error.metadata?.retry_after_seconds)); finish(); return
            }
            if (errorType === 'ModelError') { cb.onError(new ZenModelError(`Zen: ${errorMsg}`)); finish(); return }
            cb.onError(new Error(`Zen API: ${errorMsg}`)); finish(); return
          }
          const delta = json.choices?.[0]?.delta?.content
          if (typeof delta === 'string' && delta.length) cb.onDelta(delta)
          const u = json.usage
          if (u && typeof u.prompt_tokens === 'number' && typeof u.completion_tokens === 'number') {
            ;(cb as any).__realUsage = {
              promptTokens: u.prompt_tokens,
              completionTokens: u.completion_tokens,
            }
          }
        } catch {
          // ignore parse errors in individual SSE chunks
        }
      },
      // onDone — stream finished normally
      () => {
        if (!hasData) {
          cb.onError(new Error('Zen API: пустой ответ от сервера'))
        } else {
          cb.onDone()
        }
        finish()
      },
      // onError — IPC or network error
      (err: string) => {
        if (/401|403|unauthorized|auth/i.test(err)) {
          cb.onError(new ZenAuthError(`Zen: ${err}`))
        } else if (/429|rate.?limit/i.test(err)) {
          cb.onError(new ZenRateLimitError(`Zen: ${err}`))
        } else if (/404|model/i.test(err)) {
          cb.onError(new ZenModelError(`Zen: ${err}`))
        } else {
          cb.onError(new Error(`Zen API: ${err}`))
        }
        finish()
      },
    )

    if (cb.signal) {
      cb.signal.addEventListener('abort', () => finish(), { once: true })
    }
  })
}

/**
 * Parse Zen API error from parsed JSON body (opencode-dev format).
 */
async function throwZenErrorIfBody(json: any, status?: number) {
  if (!json?.error) return

  const errorMsg = json.error.message || json.error.type || 'Unknown error'
  const errorType = json.error.type || ''

  if (status === 401 || status === 403 || errorType === 'AuthError') {
    throw new ZenAuthError(`Zen: ${errorMsg}`)
  }
  if (status === 429 || errorType === 'RateLimitError' || errorType === 'FreeUsageLimitError') {
    let retryAfter: number | undefined
    if (json.error.metadata?.retry_after_seconds) {
      retryAfter = Math.ceil(json.error.metadata.retry_after_seconds)
    } else if (json.error.retryAfter) {
      retryAfter = Math.ceil(json.error.retryAfter)
    }
    throw new ZenRateLimitError(`Zen: ${errorMsg}`, retryAfter)
  }
  if (status === 400 || status === 404 || errorType === 'ModelError') {
    throw new ZenModelError(`Zen: ${errorMsg}`)
  }
}

async function streamOpenAI(
  provider: ProviderConfig,
  messages: ChatMessage[],
  cb: StreamCallbacks,
  kwargs?: StreamKwargs,
) {
  const baseUrl = (provider.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')
  const url = `${baseUrl}/chat/completions`
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  const apiKey = getProviderApiKey(provider)
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  // Februus: JWT-авторизация на прокси (кроме API-ключа, если есть).
  if (provider.providerId === 'februus') {
    if (activeAuthToken) headers.Authorization = `Bearer ${activeAuthToken}`
    if (activeDeviceId) headers['X-Device-Id'] = activeDeviceId
  }
  // OpenRouter recommends these for usage attribution.
  if (provider.providerId === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/februus/februus'
    headers['X-Title'] = 'Februus'
  }

  // REQ 16.1: per-call temperature override через kwargs. Если в kwargs
  // отсутствует — НЕ передаём поле, провайдер использует свой дефолт.
  const body: Record<string, unknown> = {
    model: provider.model,
    messages: toOAIMessages(messages, { providerId: provider.providerId, model: provider.model }),
    stream: true,
    // include_usage: получим точные prompt/completion tokens в последнем
    // SSE-chunk'е. Без этого мы оцениваем токены как chars/3.5, что для
    // длинных system-промптов даёт расхождение в 2x с реальным
    // OpenRouter usage.
    stream_options: { include_usage: true },
  }
  const tempOverride = kwargs?.temperature
  if (typeof tempOverride === 'number') body.temperature = tempOverride
  else if (typeof provider.temperature === 'number') body.temperature = provider.temperature

  // Native tool calling: pass JSON Schema tools when provided.
  if (kwargs?.tools && Array.isArray(kwargs.tools) && kwargs.tools.length > 0) {
    body.tools = kwargs.tools
  }

  // OpenCode Zen/Go: route through IPC proxy to bypass CORS (opencode.ai
  // doesn't send Access-Control-Allow-Origin for Electron origins).
  if (provider.providerId === 'zen' || provider.providerId === 'go') {
    return await streamOpenAIViaIPC(url, headers, body, cb)
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: cb.signal,
  })

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '')
    throw enrichError('OpenAI', res, text)
  }

  // Реальные токены из API (если провайдер вернул).
  let realPromptTokens: number | undefined
  let realCompletionTokens: number | undefined

  await readSSE(res.body, (data) => {
    if (data === '[DONE]') return
    try {
      const json = JSON.parse(data)
      const choice = json.choices?.[0]
      if (choice) {
        const delta = choice.delta
        // Text content delta.
        const textDelta = delta?.content
        if (typeof textDelta === 'string' && textDelta.length) cb.onDelta(textDelta)
        // Tool call deltas: accumulate partial arguments.
        const toolCalls = delta?.tool_calls
        if (Array.isArray(toolCalls)) {
          for (const tc of toolCalls) {
            if (tc.id) {
              // New tool call start.
              const onToolCallStart = (cb as any).__onToolCallStart
              if (onToolCallStart) onToolCallStart({ id: tc.id, name: tc.function?.name ?? '', args: '' })
            }
            if (tc.function?.arguments) {
              const onToolCallArgs = (cb as any).__onToolCallArgs
              if (onToolCallArgs) onToolCallArgs(tc.id, tc.function.arguments)
            }
          }
        }
      }
      // OpenRouter / OpenAI присылают usage в финальном chunk'е (когда
      // choices пустой). Сохраняем точные значения.
      const u = json.usage
      if (u && typeof u.prompt_tokens === 'number' && typeof u.completion_tokens === 'number') {
        realPromptTokens = u.prompt_tokens
        realCompletionTokens = u.completion_tokens
      }
    } catch {
      // ignore parse errors
    }
  }, 60_000, cb.signal)
  // Передаём реальные токены через cb (см. wrappedOnDone в streamChat).
  if (realPromptTokens !== undefined && realCompletionTokens !== undefined) {
    ;(cb as any).__realUsage = {
      promptTokens: realPromptTokens,
      completionTokens: realCompletionTokens,
    }
  }
  cb.onDone()
}

async function streamAnthropic(
  provider: ProviderConfig,
  messages: ChatMessage[],
  cb: StreamCallbacks,
  kwargs?: StreamKwargs,
) {
  const baseUrl = (provider.baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '')
  const url = `${baseUrl}/messages`
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
  const others = messages.filter((m) => m.role !== 'system')

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  }
  const anthropicKey = getProviderApiKey(provider)
  if (anthropicKey) headers['x-api-key'] = anthropicKey

  // REQ 16.1: per-call temperature override.
  const body: Record<string, unknown> = {
    model: provider.model,
    max_tokens: 4096,
    system: system || undefined,
    messages: others.map((m) => {
      // Anthropic messages API: handle tool results for native tool calling.
      if (m.role === 'tool') {
        const toolCallId = (m as any).toolCallId
        if (toolCallId) {
          // Native tool calling: proper tool_result block.
          return {
            role: 'user',
            content: [{
              type: 'tool_result',
              tool_use_id: toolCallId,
              content: m.content,
            }],
          }
        }
        // Legacy XML mode.
        return { role: 'user', content: `[tool result]\n${m.content}` }
      }
      // Vision support for Anthropic
      if (m.role === 'user' && m.images?.length) {
        const parts: any[] = []
        if (m.content?.trim()) parts.push({ type: 'text', text: m.content })
        m.images.forEach((img) => {
          // Anthropic requires base64 without data: prefix + media type
          const match = img.dataUrl.match(/^data:(image\/[a-z]+);base64,(.+)$/)
          if (match) {
            parts.push({
              type: 'image',
              source: {
                type: 'base64',
                media_type: match[1],
                data: match[2],
              },
            })
          }
        })
        return { role: 'user', content: parts }
      }
      // Anthropic assistant messages with native tool calls: serialize
      // tool_calls as `content` blocks of type `tool_use` (Anthropic format).
      if (m.role === 'assistant' && (m as any).toolCalls?.length) {
        const toolCalls = (m as any).toolCalls as {
          id: string
          name: string
          args: Record<string, unknown>
        }[]
        const content: any[] = []
        if (m.content?.trim()) {
          content.push({ type: 'text', text: m.content })
        }
        for (const tc of toolCalls) {
          content.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.name,
            input: tc.args ?? {},
          })
        }
        return { role: 'assistant', content }
      }
      return { role: m.role, content: m.content }
    }),
    stream: true,
  }
  const tempOverride = kwargs?.temperature
  if (typeof tempOverride === 'number') body.temperature = tempOverride
  else if (typeof provider.temperature === 'number') body.temperature = provider.temperature

  // Native tool calling for Anthropic.
  if (kwargs?.tools && Array.isArray(kwargs.tools) && kwargs.tools.length > 0) {
    body.tools = kwargs.tools
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: cb.signal,
  })

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '')
    throw enrichError('Anthropic', res, text)
  }

  await readSSE(res.body, (data) => {
    try {
      const json = JSON.parse(data)
      if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') {
        cb.onDelta(json.delta.text)
      }
      // Anthropic tool_use: content_block_start with type=tool_use
      if (json.type === 'content_block_start' && json.content_block?.type === 'tool_use') {
        const onToolCallStart = (cb as any).__onToolCallStart
        if (onToolCallStart) {
          onToolCallStart({
            id: json.content_block.id,
            name: json.content_block.name,
            args: '',
          })
        }
      }
      // Anthropic tool_use: partial JSON arguments
      if (json.type === 'content_block_delta' && json.delta?.type === 'input_json_delta') {
        const onToolCallArgs = (cb as any).__onToolCallArgs
        if (onToolCallArgs) {
          // Anthropic doesn't send tool_use_id in deltas, so we need to track
          // the current tool call from content_block_start.
          const toolUseId = (cb as any).__currentAnthropicToolId
          if (toolUseId) onToolCallArgs(toolUseId, json.delta.partial_json)
        }
      }
      // Track current tool_use_id for Anthropic
      if (json.type === 'content_block_start' && json.content_block?.type === 'tool_use') {
        (cb as any).__currentAnthropicToolId = json.content_block.id
      }
    } catch {
      // ignore
    }
  }, 60_000, cb.signal)
  cb.onDone()
}

async function streamOllama(
  provider: ProviderConfig,
  messages: ChatMessage[],
  cb: StreamCallbacks,
  kwargs?: StreamKwargs,
) {
  const baseUrl = (provider.baseUrl || 'http://localhost:11434').replace(/\/+$/, '')
  const url = `${baseUrl}/api/chat`

  // REQ 16.1/16.2: kwargs.temperature имеет приоритет над provider.temperature.
  const tempOverride = kwargs?.temperature
  const temperature = typeof tempOverride === 'number'
    ? tempOverride
    : provider.temperature ?? 0.6

  const options: Record<string, unknown> = {
    // Sensible defaults that reduce repetition for small/quantized models.
    temperature,
    repeat_penalty: 1.15,
    repeat_last_n: 256,
    top_p: 0.9,
  }
  if (provider.contextSize && provider.contextSize > 0) options.num_ctx = provider.contextSize

  const body: Record<string, unknown> = {
    model: provider.model,
    messages: toOAIMessages(messages, { providerId: provider.providerId, model: provider.model }),
    stream: true,
    ...(Object.keys(options).length ? { options } : {}),
  }

  // Native tool calling for Ollama.
  if (kwargs?.tools && Array.isArray(kwargs.tools) && kwargs.tools.length > 0) {
    body.tools = kwargs.tools
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: cb.signal,
  })

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '')
    throw enrichError('Ollama', res, text)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let idx
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim()
      buf = buf.slice(idx + 1)
      if (!line) continue
      try {
        const json = JSON.parse(line)
        const piece = json.message?.content
        if (typeof piece === 'string' && piece.length) cb.onDelta(piece)
        // Ollama tool calls.
        const toolCalls = json.message?.tool_calls
        if (Array.isArray(toolCalls)) {
          for (const tc of toolCalls) {
            const fn = tc.function
            if (fn) {
              const onToolCallStart = (cb as any).__onToolCallStart
              if (onToolCallStart) {
                onToolCallStart({
                  id: `ollama_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                  name: fn.name ?? '',
                  args: typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments ?? {}),
                })
              }
            }
          }
        }
        if (json.done) {
          cb.onDone()
          return
        }
      } catch {
        // ignore
      }
    }
  }
  cb.onDone()
}

/**
 * SSE Read Timeout Error — thrown when stream hangs.
 * Inspired by opencode-dev's ProviderError.HeaderTimeoutError.
 */
export class SSETimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`SSE read timed out after ${timeoutMs}ms`)
    this.name = 'SSETimeoutError'
  }
}

/**
 * Read SSE stream with timeout protection.
 * If no data arrives within `timeoutMs`, throws SSETimeoutError.
 * This prevents the UI from hanging when a provider stops responding.
 *
 * Inspired by opencode-dev's wrapSSE + timeoutController pattern.
 */
async function readSSE(
  body: ReadableStream<Uint8Array>,
  onData: (data: string) => void,
  timeoutMs = 60_000,
  signal?: AbortSignal,
) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''

  // Timeout per read: if no data arrives within timeoutMs, abort
  const readWithTimeout = (): Promise<{ value: Uint8Array | undefined; done: boolean }> => {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reader.cancel(new SSETimeoutError(timeoutMs))
        reject(new SSETimeoutError(timeoutMs))
      }, timeoutMs)

      reader.read().then(
        (part) => {
          clearTimeout(timer)
          resolve(part)
        },
        (err) => {
          clearTimeout(timer)
          reject(err)
        },
      )
    })
  }

  while (true) {
    // Check abort signal
    if (signal?.aborted) {
      await reader.cancel(signal.reason)
      return
    }

    const { value, done } = await readWithTimeout()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let idx
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const chunk = buf.slice(0, idx)
      buf = buf.slice(idx + 2)
      for (const rawLine of chunk.split('\n')) {
        const line = rawLine.trim()
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (data) onData(data)
      }
    }
  }
}


// ====================================================================
//                          Capy AI provider
// ====================================================================
// Capy is thread/task based, not chat-completions. We adapt by:
//  - flattening the user-visible chat into a single prompt (system + history),
//  - creating a thread (POST /v1/threads),
//  - polling messages (GET /v1/threads/{id}/messages) and emitting deltas,
//  - stopping when runState becomes 'ready' or 'archived'.

interface CapyThreadResponse {
  id: string
  runState?: string
  status?: string
}

interface CapyMessage {
  id: string
  /** Capy uses "source" instead of "role". May be 'user' | 'assistant'. */
  source?: 'user' | 'assistant' | string
  /** Some endpoints might still surface 'role'. */
  role?: string
  content?: string
  text?: string
  parts?: { type: string; text?: string }[]
  createdAt?: string
}

export async function listCapyProjects(
  baseUrl: string,
  apiKey: string,
): Promise<{ id: string; name?: string }[]> {
  const url = (baseUrl || 'https://capy.ai/api/v1').replace(/\/+$/, '') + '/projects'
  const res = await window.februus.net.fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
  })
  if (!res.ok) throw new Error(`Capy: ${res.error}`)
  if (res.status >= 400) throw new Error(`Capy ${res.status}: ${res.body || res.statusText}`)
  let json: any
  try {
    json = JSON.parse(res.body)
  } catch {
    return []
  }
  const items: any[] = Array.isArray(json)
    ? json
    : Array.isArray(json.items)
    ? json.items
    : Array.isArray(json.data)
    ? json.data
    : []
  return items
    .filter((p) => p && (p.id ?? p.uuid))
    .map((p) => ({ id: p.id ?? p.uuid, name: p.name ?? p.title ?? p.slug ?? p.id }))
}

export async function listCapyModels(
  baseUrl: string,
  apiKey: string,
): Promise<string[]> {
  const url = (baseUrl || 'https://capy.ai/api/v1').replace(/\/+$/, '') + '/models'
  const res = await window.februus.net.fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
  })
  if (!res.ok) throw new Error(`Capy: ${res.error}`)
  if (res.status >= 400) throw new Error(`Capy ${res.status}: ${res.body || res.statusText}`)
  let json: any
  try {
    json = JSON.parse(res.body)
  } catch {
    return []
  }
  // Capy may return either { items: [...] } or { data: [...] } or a bare array.
  const items: any[] = Array.isArray(json)
    ? json
    : Array.isArray(json.items)
    ? json.items
    : Array.isArray(json.data)
    ? json.data
    : []
  return items
    .map((m) => (typeof m === 'string' ? m : m?.id ?? m?.name ?? m?.model))
    .filter(Boolean) as string[]
}

function flattenForCapy(messages: ChatMessage[]): string {
  // Capy is itself an autonomous agent with its own thread state and memory.
  // Sending the entire chat history (including OUR system prompts from
  // ask/code/plan/agent modes) confuses it: every turn it sees a fresh "agent
  // run" with conflicting instructions and restarts planning from scratch.
  //
  // Strategy: send ONLY the latest user message. Anything earlier is already
  // remembered by Capy in the thread it returned the first time.
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role === 'user') return m.content
  }
  // Fallback: nothing useful — emit empty string and let Capy ask back.
  return ''
}

function extractCapyText(m: CapyMessage): string {
  if (typeof m.content === 'string' && m.content) return m.content
  if (typeof m.text === 'string' && m.text) return m.text
  if (Array.isArray(m.parts)) {
    return m.parts
      .map((p) => (p.type === 'text' && typeof p.text === 'string' ? p.text : ''))
      .join('')
  }
  return ''
}

async function streamCapy(
  provider: ProviderConfig,
  messages: ChatMessage[],
  cb: StreamCallbacks,
) {
  const apiKey = getProviderApiKey(provider)
  if (!apiKey) throw new Error('Capy: укажите API ключ (capy_xxx)')
  if (!provider.projectId) throw new Error('Capy: укажите projectId в настройках провайдера')
  const baseUrl = (provider.baseUrl || 'https://capy.ai/api/v1').replace(/\/+$/, '')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  }

  const userPrompt = flattenForCapy(messages)

  // 1) Reuse existing thread if present, otherwise create a new one
  let threadId = cb.ctx?.capyThreadId
  if (threadId) {
    // Append message to existing thread; Capy preserves its own context.
    const sendRes = await window.februus.net.fetch(`${baseUrl}/threads/${threadId}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ content: userPrompt }),
    })
    if (!sendRes.ok) throw new Error(`Capy: ${sendRes.error}`)
    if (sendRes.status >= 400) {
      // If thread is gone, fall back to creating a new one
      if (sendRes.status === 404 || sendRes.status === 410) {
        threadId = undefined
      } else {
        throw enrichError('Capy', proxyToResponse(sendRes), sendRes.body)
      }
    }
  }

  if (!threadId) {
    const body: Record<string, unknown> = {
      projectId: provider.projectId,
      prompt: userPrompt,
      model: provider.model,
    }
    body.reasoning = { mode: provider.reasoningMode ?? 'off' }
    const createRes = await window.februus.net.fetch(`${baseUrl}/threads`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    })
    if (!createRes.ok) throw new Error(`Capy: ${createRes.error}`)
    if (createRes.status >= 400) {
      throw enrichError('Capy', proxyToResponse(createRes), createRes.body)
    }
    const thread = JSON.parse(createRes.body) as CapyThreadResponse
    threadId = thread.id
    cb.ctx?.onCapyThreadCreated?.(threadId)
  }

  // 2) Poll messages until runState is terminal
  // Track which assistant message IDs we've already shown so reusing a thread
  // doesn't replay history.
  const baselineAssistantIds = new Set<string>()
  if (cb.ctx?.capyThreadId) {
    // Pre-load existing assistant ids to ignore
    const initialRes = await window.februus.net.fetch(
      `${baseUrl}/threads/${threadId}/messages?limit=100`,
      { headers },
    )
    if (initialRes.ok && initialRes.status < 400) {
      try {
        const j = JSON.parse(initialRes.body) as { items?: CapyMessage[] }
        for (const m of j.items ?? []) {
          if ((m.source ?? m.role) === 'assistant') baselineAssistantIds.add(m.id)
        }
      } catch {
        // ignore
      }
    }
  }

  let lastEmitted = ''
  let lastStatusEmitted = ''
  let firstAssistantSeen = false
  const startedAt = Date.now()
  const TIMEOUT = 20 * 60 * 1000

  cb.onDelta(`💬 Capy thread: ${threadId}\n\nЖду ответа...\n\n`)

  while (true) {
    if (cb.signal?.aborted) return
    const elapsed = Math.round((Date.now() - startedAt) / 1000)
    if (Date.now() - startedAt > TIMEOUT) {
      throw new Error(`Capy: таймаут ${Math.round(TIMEOUT / 60000)} мин`)
    }

    const stateRes = await window.februus.net.fetch(`${baseUrl}/threads/${threadId}`, {
      headers,
    })
    let runState: string | undefined
    let waitingOn: string[] = []
    let blockedOn: string[] = []
    if (stateRes.ok && stateRes.status < 400) {
      try {
        const j = JSON.parse(stateRes.body) as CapyThreadResponse & {
          waitingOn?: string[]
          blockedOn?: string[]
        }
        runState = j.runState ?? j.status
        waitingOn = Array.isArray(j.waitingOn) ? j.waitingOn : []
        blockedOn = Array.isArray(j.blockedOn) ? j.blockedOn : []
      } catch {
        // ignore
      }
    }

    if (!firstAssistantSeen && runState) {
      const statusLine = formatCapyStatus(runState, waitingOn, blockedOn, elapsed)
      if (statusLine !== lastStatusEmitted) {
        cb.onDelta(`\n${statusLine}`)
        lastStatusEmitted = statusLine
      }
    }

    const msgRes = await window.februus.net.fetch(
      `${baseUrl}/threads/${threadId}/messages?limit=100`,
      { headers },
    )
    if (msgRes.ok && msgRes.status < 400) {
      try {
        const j = JSON.parse(msgRes.body) as { items?: CapyMessage[] }
        const items = j.items ?? []
        const assistant = items
          .filter(
            (m) => (m.source ?? m.role) === 'assistant' && !baselineAssistantIds.has(m.id),
          )
          .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
          .pop()
        if (assistant) {
          const text = extractCapyText(assistant)
          if (text && !firstAssistantSeen) {
            firstAssistantSeen = true
            cb.onDelta('\n\n---\n\n')
            cb.onDelta(text)
            lastEmitted = text
          } else if (text.startsWith(lastEmitted)) {
            const delta = text.slice(lastEmitted.length)
            if (delta) cb.onDelta(delta)
            lastEmitted = text
          } else if (text && text !== lastEmitted) {
            cb.onDelta(text.slice(lastEmitted.length))
            lastEmitted = text
          }
        }
      } catch {
        // ignore
      }
    }

    if (runState === 'ready' || runState === 'archived' || runState === 'idle') {
      cb.onDone()
      return
    }

    await new Promise((r) => setTimeout(r, 2500))
  }
}

function formatCapyStatus(
  runState: string,
  waitingOn: string[],
  blockedOn: string[],
  elapsedSec: number,
): string {
  const t = elapsedSec < 60 ? `${elapsedSec}с` : `${Math.floor(elapsedSec / 60)}м ${elapsedSec % 60}с`
  let icon = '⏳'
  let label = runState
  switch (runState) {
    case 'queued':
      icon = '⏸'
      label = 'в очереди'
      break
    case 'running':
      icon = '⚙️'
      label = 'выполняется в VM'
      break
    case 'waiting':
      icon = '⌛'
      label = `ожидает (${waitingOn.join(', ') || 'workers'})`
      break
    case 'blocked':
      icon = '🔒'
      label = `заблокировано (${blockedOn.join(', ') || 'auth'})`
      break
    case 'ready':
      icon = '✓'
      label = 'готово'
      break
  }
  return `${icon} ${label} · ${t}`
}
