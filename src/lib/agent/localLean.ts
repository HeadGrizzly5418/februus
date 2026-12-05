/**
 * OpenCode-style lean context profile for local LLMs (Ollama, LM Studio, etc.).
 *
 * Local models share the same AI SDK transport as cloud APIs, but drown when
 * Februus injects 20–45K chars of rules/memory/skills into system prompt.
 *
 * Cloud lean (Zen DeepSeek V4) — те же проблемы на удалённых моделях:
 * большой ECC забивает контекст, модель теряет фокус и зацикливается.
 */
import type { ProviderConfig, ProviderId } from '../../types'
import { isGemma4Model, GEMMA4_NUM_CTX, gemma4OllamaProviderOptions, usesGemma4NativeOllamaTools } from '../gemma4ToolFormat'
import { isWeakModel, modelRejectsRequiredToolChoice } from '../../toolCalling'

/** Recommended Ollama num_ctx / Februus contextSize for tool calling. */
export const LOCAL_DEFAULT_CONTEXT = 32_768

/** Below this, tool loops often fail (truncated schemas / history). */
export const LOCAL_MIN_CONTEXT_FOR_TOOLS = 8192

/** Hard cap on assembled system string for local providers. */
export const LOCAL_SYSTEM_CAP = 12_000

const LOCAL_HOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?/i

export function isLocalProvider(provider: Pick<ProviderConfig, 'providerId' | 'baseUrl'>): boolean {
  if (provider.providerId === 'ollama') return true
  if (provider.providerId !== 'openai-compatible') return false
  const base = provider.baseUrl?.trim()
  if (!base) return true
  return LOCAL_HOST_RE.test(base)
}

/** DeepSeek V4 / Flash — тонет в большом ECC. */
export function isDeepSeekV4Model(model: string): boolean {
  const m = model.toLowerCase()
  return /deepseek.*v4|deepseek.*flash/i.test(m)
}

/**
 * Cloud-модели, которые не справляются с 20–45K ECC.
 * Отключаем rules/memory/skills — оставляем только mode prompt + task.
 */
export function shouldUseCloudLean(provider: ProviderConfig): boolean {
  if (provider.providerId !== 'zen') return false
  return isDeepSeekV4Model(provider.model)
}

/** Session-time context: bump legacy 2K/4K defaults without overwriting user overrides ≥8K. */
export function resolveEffectiveContextSize(
  provider: ProviderConfig,
): number {
  const raw = provider.contextSize
  if (!isLocalProvider(provider)) {
    return raw ?? 8192
  }
  if (isGemma4Model(provider.model)) {
    if (raw == null || raw > GEMMA4_NUM_CTX) return GEMMA4_NUM_CTX
    if (raw < LOCAL_MIN_CONTEXT_FOR_TOOLS) return GEMMA4_NUM_CTX
    return raw
  }
  if (raw == null || raw < LOCAL_MIN_CONTEXT_FOR_TOOLS) {
    return LOCAL_DEFAULT_CONTEXT
  }
  return raw
}

export function withEffectiveLocalContext(provider: ProviderConfig): ProviderConfig {
  const contextSize = resolveEffectiveContextSize(provider)
  if (contextSize === provider.contextSize) return provider
  return { ...provider, contextSize }
}

/** Migrate persisted Ollama rows that still use pre-v0.12 tiny defaults. */
export function migrateLocalProviderContext(providers: ProviderConfig[]): ProviderConfig[] {
  return providers.map((p) => {
    if (p.providerId !== 'ollama') return p
    const ctx = p.contextSize
    if (ctx != null && ctx >= LOCAL_MIN_CONTEXT_FOR_TOOLS) return p
    return { ...p, contextSize: LOCAL_DEFAULT_CONTEXT }
  })
}

export interface LocalLeanInput {
  provider: ProviderConfig
  agenticLoop: boolean
  casualChat: boolean
  applyGodMode: boolean
}

/** Lean profile: drop heavy ECC injectors for local agentic sessions. */
export function shouldUseLocalLean(input: LocalLeanInput): boolean {
  if (!isLocalProvider(input.provider)) return false
  if (input.casualChat || !input.agenticLoop) return false
  if (input.applyGodMode) return false
  return true
}

export interface LocalLeanInjectionFlags {
  rules: boolean
  skills: boolean
  skillsSemantic: boolean
  memory: boolean
}

export function localLeanInjectionFlags(
  base: LocalLeanInjectionFlags,
  lean: boolean,
): LocalLeanInjectionFlags {
  if (!lean) return base
  return {
    rules: false,
    skills: false,
    skillsSemantic: false,
    memory: false,
  }
}

/** Compact product identity — full FEBRUUS_SUMMARY is ~1.5K tokens. */
export function buildCompactIdentityPrompt(): string {
  return [
    '=== FEBRUUS ===',
    'Ты ассистент Februus (desktop AI-IDE). Режим Build/Plan: используй tools.',
    'Отвечай на языке пользователя. Не выдавай себя за ChatGPT/Claude.',
  ].join('\n')
}

export function buildLocalBuildToolHint(): string {
  return (
    '=== LOCAL BUILD ===\n' +
    'Пустая папка — норма: сразу write_file, не list_files/find_files.\n' +
    'НЕ выводи HTML/CSS/код в тексте — только tool calls.\n' +
    'Порядок: write_file → str_replace → run_command → finish_task.\n' +
    'Один tool за раунд. Текст ответа — максимум 2–3 строки.'
  )
}

/** Agentic Build/Plan on local models: cap completion tokens so prose cannot eat 4K. */
export const LOCAL_AGENT_MAX_TOKENS = 2048


export function capSystemPrompt(system: string, maxChars = LOCAL_SYSTEM_CAP): string {
  const s = system.trim()
  if (s.length <= maxChars) return s
  const marker =
    `\n\n[system усечён для локальной модели: ${s.length}→${maxChars} симв. — AGENTS.md и tasks.md в приоритете]`
  const budget = maxChars - marker.length
  if (budget < 500) return s.slice(0, maxChars)
  return s.slice(0, budget) + marker
}

export interface ForceToolsInput {
  casualChat: boolean
  provider: ProviderConfig
  userText: string
  runtimeFixTask: boolean
  pentestLabRun: boolean
}

/**
 * Local models: toolChoice auto (never required) — required breaks many 7B models.
 * Cloud: keep legacy heuristics (weak model + creation/plan nudges).
 */
export function resolveForceTools(input: ForceToolsInput): boolean {
  if (input.casualChat) return false
  if (modelRejectsRequiredToolChoice(input.provider.model)) return false

  if (isLocalProvider(input.provider)) {
    return false
  }

  return (
    isWeakModel(input.provider.model, input.provider.providerId) ||
    looksLikeCreationRequest(input.userText) ||
    looksLikePlanExecutionRequest(input.userText) ||
    input.runtimeFixTask ||
    input.pentestLabRun
  )
}

function looksLikeCreationRequest(text: string): boolean {
  return /(?:создай|сделай|напиши|build|create|implement|scaffold)/i.test(text)
}

function looksLikePlanExecutionRequest(text: string): boolean {
  return /(?:выполни план|plan run|tasks\.md|\[x\]|шаг \d)/i.test(text)
}

export function compactNudgeForLocal(nudge: string): string {
  const t = nudge.trim()
  if (t.length <= 280) return t
  return 'Продолжай текущую задачу: вызови нужный tool или finish_task когда готово.'
}

export function localContextPreflightWarning(
  provider: ProviderConfig,
  agenticLoop: boolean,
): string | undefined {
  if (!isLocalProvider(provider) || !agenticLoop) return undefined
  const ctx = provider.contextSize ?? 0
  if (ctx >= LOCAL_MIN_CONTEXT_FOR_TOOLS) return undefined
  return (
    `Контекст модели ${ctx || 'не задан'} токенов — мал для tool calling. ` +
    `Februus временно использует ${LOCAL_DEFAULT_CONTEXT} в этой сессии. ` +
    `Settings → Модели → Context size ≥ ${LOCAL_MIN_CONTEXT_FOR_TOOLS}, ` +
    `и в Ollama: num_ctx 16384–32768.`
  )
}

export function isLocalProviderId(id: ProviderId): boolean {
  return id === 'ollama' || id === 'openai-compatible'
}

/** Pass Ollama num_ctx through AI SDK providerOptions (OpenAI-compatible /v1 path). */
export function ollamaStreamProviderOptions(
  provider: ProviderConfig,
): Record<string, Record<string, unknown>> | undefined {
  if (provider.providerId !== 'ollama') return undefined
  if (isGemma4Model(provider.model)) {
    return gemma4OllamaProviderOptions({
      nativeTools: usesGemma4NativeOllamaTools(provider.model, provider.providerId),
    })
  }
  const num_ctx = resolveEffectiveContextSize(provider)
  if (!num_ctx) return undefined
  return {
    ollama: {
      options: { num_ctx },
    },
  }
}
