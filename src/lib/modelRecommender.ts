/**
 * Model Recommender — выбирает лучшего провайдера/модель под текущий режим.
 *
 * Скорит каждого настроенного провайдера по нескольким критериям:
 *   - режим работы (ask/plan/code/agent) определяет «нужный класс ума»
 *   - наличие API ключа и `enabled` флаг
 *   - локальный провайдер vs облачный (приватность + 0 USD)
 *   - vision-флаг модели (нужен только когда задача того требует)
 *   - известные «code-friendly» семейства (qwen2.5-coder, deepseek-coder,
 *     claude-sonnet, gpt-4o, и т.д.)
 *   - примерная цена (если известна — реже списывает USD)
 *
 * Возвращает отсортированный список `Recommendation[]`. Первая запись —
 * лучший кандидат. Если массив пустой — настроенных и доступных
 * провайдеров нет.
 *
 * Это чистая функция, не дёргающая network/IPC. Списки установленных
 * Ollama-моделей либо доступности облачных API передаются через
 * `RecommendContext.availability` — вычислять их асинхронно — задача
 * вызывающего кода (например, ProviderPicker уже грузит Ollama list).
 */

import type { AgentMode, ProviderConfig, ProviderId } from '../types'
import { getProviderApiKey } from '../types'
import { isVisionModel } from '../utils'
import { PROVIDER_TEMPLATES } from '../providers'

/** Грубая оценка «класса ума» модели по её имени. 0..100. */
type Tier = 'frontier' | 'strong' | 'mid' | 'small' | 'unknown'

export interface RecommendContext {
  /** Все настроенные провайдеры (как они лежат в store.providers). */
  providers: ProviderConfig[]
  /** Текущий режим работы агента — определяет приоритеты. */
  mode: AgentMode
  /** Нужна ли vision-модель (картинки в attachments). По умолчанию false. */
  needsVision?: boolean
  /**
   * Опциональная карта доступности. Ключ — `providerId`. Когда значение
   * `false`, провайдер исключается. Когда `undefined` — считается доступным
   * (мы не делаем сетевых проверок здесь).
   *
   * Пример: ProviderPicker уже знает что Ollama сейчас offline — может
   * передать `{ ollama: false }`.
   */
  availability?: Partial<Record<ProviderId, boolean>>
  /**
   * Если true — раскрываем каждого провайдера в несколько кандидатов:
   * текущая модель + кандидаты из `PROVIDER_TEMPLATES.modelSuggestions`.
   * Это даёт реальное «применить лучшую» когда у пользователя одна
   * конфигурация, но плохая модель в ней.
   *
   * По умолчанию `true`. Тесты могут передать `false` чтобы проверять
   * только конкретные provider×model пары.
   */
  expandSuggestions?: boolean
}

export interface Recommendation {
  provider: ProviderConfig
  /**
   * Конкретная модель, которую предлагаем включить. Может отличаться от
   * `provider.model` если recommender решил, что в рамках того же
   * провайдера есть кандидат сильнее (например, OpenRouter с
   * `gpt-5-nano` → `deepseek-chat-v3-0324`).
   */
  model: string
  /** Финальный балл, выше — лучше. */
  score: number
  /** Короткие причины «почему хорошо подходит». Идёт в UI tooltip. */
  reasons: string[]
  /** Бейджи: `local`, `free`, `vision`, `coder`, `cheap`, `frontier`. */
  badges: ReadonlyArray<RecommendationBadge>
  /** Tier — классификатор для UI (цветовая маркировка). */
  tier: Tier
}

export type RecommendationBadge =
  | 'local'
  | 'free'
  | 'vision'
  | 'coder'
  | 'cheap'
  | 'frontier'
  | 'fast'

// ---------------------------------------------------------------------------
// Tier classification
// ---------------------------------------------------------------------------

/**
 * Классификатор «силы» модели по имени. Используется для скоринга и для
 * UI-маркеров. Не претендует на полноту — это эвристика поверх часто
 * встречающихся семейств.
 */
function classifyTier(modelId: string): Tier {
  const n = modelId.toLowerCase()

  // Small: 1-7B локалки + nano/mini варианты крупных семейств. Эту проверку
  // ставим ПЕРЕД frontier/strong, потому что regex `gpt-?5` иначе матчит
  // и `gpt-5-nano` тоже — а он явно не frontier.
  if (
    /(phi-?3|tinyllama|gpt-4\.1-nano|gpt-?5-nano|gpt-?5-mini|gpt-4o-mini|gpt-4\.1-mini|llama-?3\.?[123]-(1b|3b|4b|7b)|gemma-?2-?(2b|9b)|qwen2\.?5-?(1\.?5b|3b|7b)|mistral-7b)/.test(
      n,
    )
  ) {
    return 'small'
  }

  // Frontier: самые мощные, дорогие. Используем в agent/plan-режимах.
  if (
    /(opus|gpt-?5|gpt-4\.5|gemini-2\.5-pro|gemini-3|claude-3-opus|grok-4)/.test(n) ||
    /claude-opus-4/.test(n)
  ) {
    return 'frontier'
  }

  // Strong: верхний middle, отлично подходят для code/plan.
  if (
    /(sonnet|gpt-4o(?!-mini)|gpt-4\.1(?!-mini|-nano)|gemini-2\.0-flash-thinking|gemini-2\.5-flash|deepseek-(chat|v3|coder-v2)|llama-?3\.?[123]-70b|qwen2\.?5-?72b|grok-3)/.test(n)
  ) {
    return 'strong'
  }

  // Mid: достаточно для ask/plan на простых задачах.
  if (
    /(haiku|o3-mini|gemini-2\.0-flash|llama-?3\.?[123]-(8b|13b|17b|34b)|qwen2\.?5-?(14b|32b)|qwen2\.?5-?coder-?(7b|14b|32b)|mistral-large|deepseek-coder|nemotron-70b)/.test(
      n,
    )
  ) {
    return 'mid'
  }

  // Фоллбек: парсим параметрический хвост (после `:` или `-`), который
  // часто встречается у Ollama-тегов: `llama3.2:1b`, `qwen2.5-coder:7b`.
  const sizeMatch = n.match(/[:\-_/](\d+(?:\.\d+)?)\s*b\b/)
  if (sizeMatch) {
    const b = parseFloat(sizeMatch[1])
    if (b >= 70) return 'strong'
    if (b >= 13) return 'mid'
    if (b >= 7) return 'mid'
    return 'small'
  }

  return 'unknown'
}

const TIER_BASE_SCORE: Record<Tier, number> = {
  frontier: 90,
  strong: 75,
  mid: 55,
  small: 30,
  unknown: 40,
}

/**
 * Бонус/штраф к tier-у в зависимости от режима. Например, в `agent` мы
 * подмагнитим frontier и strong, а small — задвинем; в `ask` — наоборот,
 * small/mid плюсуются (быстро + дёшево).
 */
function tierAdjustForMode(tier: Tier, mode: AgentMode): number {
  switch (mode) {
    case 'chat':
      if (tier === 'mid') return +15
      if (tier === 'strong') return +10
      if (tier === 'small') return +5
      if (tier === 'frontier') return -5
      return 0
    case 'plan':
      // План требует структурного мышления — middle/strong идеальны.
      if (tier === 'strong') return +20
      if (tier === 'mid') return +10
      if (tier === 'frontier') return +5
      if (tier === 'small') return -15
      return 0
    case 'build':
    case 'pentest':
      // Агенту нужно много шагов и контекста — берём максимум ума.
      // Pentest особенно требователен к рассуждению о безопасности.
      if (tier === 'frontier') return +30
      if (tier === 'strong') return +20
      if (tier === 'mid') return -5
      if (tier === 'small') return -30
      return 0
  }
  return 0
}

// ---------------------------------------------------------------------------
// Misc heuristics
// ---------------------------------------------------------------------------

function isCoderModel(modelId: string): boolean {
  const n = modelId.toLowerCase()
  return /(coder|code-llama|codellama|deepseek-?coder)/.test(n)
}

function isFreeModelStr(provider: ProviderConfig, modelId: string): boolean {
  if (provider.providerId === 'ollama') return true
  if (provider.providerId === 'openai-compatible') {
    const url = provider.baseUrl?.toLowerCase() ?? ''
    if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(url)) return true
    return false
  }
  if (provider.providerId === 'openrouter') {
    return modelId.endsWith(':free')
  }
  return false
}

function isLocalProvider(provider: ProviderConfig): boolean {
  if (provider.providerId === 'ollama') return true
  if (provider.providerId === 'openai-compatible') {
    const url = provider.baseUrl?.toLowerCase() ?? ''
    return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(url)
  }
  return false
}

function isFastModel(modelId: string): boolean {
  const n = modelId.toLowerCase()
  return /(haiku|mini|flash|nano|1b|2b|3b|7b|small)/.test(n)
}

// ---------------------------------------------------------------------------
// Main scoring
// ---------------------------------------------------------------------------

function scoreProvider(
  provider: ProviderConfig,
  modelId: string,
  mode: AgentMode,
  needsVision: boolean,
): { score: number; reasons: string[]; badges: RecommendationBadge[]; tier: Tier } | null {
  if (!provider.enabled) return null
  if (!modelId) return null

  // Облачные провайдеры (кроме openrouter — он бывает free) требуют ключ.
  const needsKey = provider.providerId === 'openai' ||
    provider.providerId === 'anthropic' ||
    provider.providerId === 'capy' ||
    provider.providerId === 'openrouter' ||
    provider.providerId === 'zen' ||
    provider.providerId === 'go' ||
    provider.providerId === 'februus'
  if (needsKey) {
    const key = getProviderApiKey(provider)
    if (!key) return null
  }

  const tier = classifyTier(modelId)
  let score = TIER_BASE_SCORE[tier]
  const reasons: string[] = []
  const badges: RecommendationBadge[] = []

  // Mode tuning.
  const modeAdj = tierAdjustForMode(tier, mode)
  score += modeAdj
  if (modeAdj > 0) {
    reasons.push(modeReasonPositive(mode, tier))
  } else if (modeAdj < 0) {
    reasons.push(modeReasonNegative(mode, tier))
  }

  // Vision requirement.
  const vision = isVisionModel(modelId)
  if (vision) badges.push('vision')
  if (needsVision && vision) {
    score += 40
    reasons.push('Поддерживает изображения')
  } else if (needsVision && !vision) {
    // Не подходит вовсе.
    return null
  } else if (!needsVision && vision) {
    score -= 15
    reasons.push('Vision-модель: лишний расход VRAM/токенов')
  }

  // Code-friendly models — бонус в режиме build.
  if (isCoderModel(modelId)) {
    badges.push('coder')
    if (mode === 'build') {
      score += 20
      reasons.push('Заточена под код')
    }
  }

  // Local / privacy.
  if (isLocalProvider(provider)) {
    badges.push('local')
    score += 10
    reasons.push('Локально, без отправки данных')
  }

  // Free — большой бонус.
  if (isFreeModelStr(provider, modelId)) {
    if (!badges.includes('local')) badges.push('free')
    score += 15
    reasons.push('Бесплатно')
  } else {
    badges.push('cheap')
  }

  // Fast — мелочь, но в plan полезно.
  if (isFastModel(modelId)) {
    badges.push('fast')
    if (mode === 'plan') {
      score += 5
      reasons.push('Быстрый ответ')
    }
  }

  // Frontier бейдж.
  if (tier === 'frontier') {
    badges.push('frontier')
  }

  return { score, reasons, badges, tier }
}

function modeReasonPositive(mode: AgentMode, tier: Tier): string {
  if (mode === 'plan') return 'Хорошо строит планы'
  if (mode === 'build') {
    return tier === 'frontier' ? 'Лучшая для автономного агента' : 'Подходит для агента'
  }
  return ''
}

function modeReasonNegative(mode: AgentMode, tier: Tier): string {
  if (mode === 'plan' && tier === 'small') return 'Может пропустить шаги в плане'
  if (mode === 'build' && (tier === 'small' || tier === 'mid')) {
    return 'Может застрять в агентском цикле'
  }
  return ''
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Возвращает ранжированный список рекомендаций. Лучшая модель — index 0.
 *
 * Каждый провайдер раскрывается в несколько кандидатов:
 *   1. текущая `provider.model` (всегда первая в списке)
 *   2. модели из `PROVIDER_TEMPLATES.modelSuggestions` для этого
 *      `providerId` (для Ollama раскрытие пропускаем — там список приходит
 *      динамически с диска через `listOllamaModels`)
 *
 * Если две записи для одного провайдера дают одинаковый score, оставляем
 * только первую (текущая модель имеет приоритет — иначе UX «постоянно
 * меняется»).
 */
export function recommendModels(ctx: RecommendContext): Recommendation[] {
  const expand = ctx.expandSuggestions !== false
  const out: Recommendation[] = []

  for (const p of ctx.providers) {
    if (ctx.availability?.[p.providerId] === false) continue

    // Собираем уникальные кандидаты модели для этого провайдера.
    const candidates = new Set<string>()
    if (p.model) candidates.add(p.model)
    if (expand) {
      const tpl = PROVIDER_TEMPLATES.find((t) => t.id === p.providerId)
      // Ollama-модели приходят динамически — не вписываем `llama3.2` если
      // у пользователя его не установлено. ProviderPicker уже собирает
      // реальный список через `listOllamaModels`.
      if (tpl && p.providerId !== 'ollama') {
        for (const m of tpl.modelSuggestions) candidates.add(m)
      }
    }

    // Скорим всех кандидатов и оставляем по одному «лучшему» для
    // каждой пары (provider, free/paid). Так UI получает компактные
    // 2 рекомендации вместо 5+: одна бесплатная и одна платная для
    // конкретного провайдера.
    let bestFree: Recommendation | null = null
    let bestPaid: Recommendation | null = null
    for (const modelId of candidates) {
      let scored: ReturnType<typeof scoreProvider>
      try {
        scored = scoreProvider(p, modelId, ctx.mode, ctx.needsVision === true)
      } catch {
        scored = null
      }
      if (!scored) continue
      const isCurrent = modelId === p.model
      const adj = isCurrent ? 0.5 : 0
      const rec: Recommendation = {
        provider: p,
        model: modelId,
        score: scored.score + adj,
        reasons: scored.reasons.filter(Boolean),
        badges: scored.badges,
        tier: scored.tier,
      }
      const free = isFreeModelStr(p, modelId)
      if (free) {
        if (!bestFree || rec.score > bestFree.score) bestFree = rec
      } else {
        if (!bestPaid || rec.score > bestPaid.score) bestPaid = rec
      }
    }
    if (bestFree) out.push(bestFree)
    if (bestPaid) out.push(bestPaid)
  }

  out.sort((a, b) => b.score - a.score)
  return out
}

/**
 * Шорткат: лучшая рекомендация. `null` если кандидатов нет.
 */
export function bestRecommendation(ctx: RecommendContext): Recommendation | null {
  const list = recommendModels(ctx)
  return list[0] ?? null
}

/**
 * Текстовое объяснение для UI: «Почему именно эта?». Используется в
 * tooltip-ах и в баннере «Активно: авто-выбор».
 */
export function explainRecommendation(rec: Recommendation, mode: AgentMode): string {
  const parts: string[] = []
  parts.push(`Режим ${mode.toUpperCase()}: ${rec.provider.name} · ${rec.model}`)
  if (rec.reasons.length) parts.push(rec.reasons.join('. ') + '.')
  return parts.join('\n')
}

// ---------------------------------------------------------------------------
// Badge metadata for UI (пары иконка/подпись).
// ---------------------------------------------------------------------------

export const BADGE_META: Record<RecommendationBadge, { label: string; tone: string }> = {
  local:    { label: 'локально',  tone: 'green' },
  free:     { label: 'бесплатно', tone: 'green' },
  cheap:    { label: 'платно',    tone: 'gray'  },
  vision:   { label: 'vision',    tone: 'amber' },
  coder:    { label: 'coder',     tone: 'blue'  },
  fast:     { label: 'быстро',    tone: 'cyan'  },
  frontier: { label: 'топ',       tone: 'purple' },
}

export const TIER_LABEL: Record<Tier, string> = {
  frontier: 'Frontier',
  strong:   'Strong',
  mid:      'Mid',
  small:    'Small',
  unknown:  '',
}
