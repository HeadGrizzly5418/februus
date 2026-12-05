/**
 * Smart Error Classifier — leaf-модуль для Februus v0.7.0.
 *
 * Единый детерминированный классификатор ошибок облачных провайдеров.
 * На нём строятся:
 *   - retry-логика в `src/agentLoop.ts` и `src/components/ChatPane.tsx::tryOnce`,
 *   - `Error_Stats_Store` slice в `src/store.ts`,
 *   - блок «Ошибки за сессию» в `src/components/CostMeter.tsx`,
 *   - `RetryConfirmModal`.
 *
 * Контракты (см. requirements.md § Requirement 1, design.md § Components and Interfaces):
 *   - `classifyError` — чистая, детерминированная, не выбрасывает.
 *   - `BACKOFF` — фиксированная таблица backoff-кривых, не модифицируется в рантайме.
 *   - `backoffDelay` — формула `min(capMs, initialMs * multiplier^max(0, attempt))`.
 *
 * ВАЖНО: модуль leaf, не импортирует ничего из проекта (REQ 8.1).
 */

/**
 * Класс ошибки провайдера. Восемь дискретных значений покрывают всё пространство
 * ошибок, с которыми сталкивается Retry_Loop в v0.7.0.
 */
export type ErrorClass =
  | 'rate_limit'
  | 'quota_exceeded'
  | 'overloaded'
  | 'server'
  | 'network'
  | 'auth'
  | 'pool_exhausted'
  | 'model_not_found'
  | 'unknown'

/**
 * Параметры backoff-кривой для одного класса ошибки.
 */
export interface ErrorBackoff {
  /** Начальная задержка перед первой попыткой повтора (ms). */
  initialMs: number
  /** Сколько раз повторить (0 = не ретраить). */
  maxRetries: number
  /** Множитель экспоненты: 1.0 = constant backoff, 2.0 = exponential. */
  multiplier: number
  /** Верхняя граница задержки (ms). */
  capMs: number
}

/**
 * Таблица backoff-кривых по классам ошибок.
 *
 * Источник истины — design.md § Components and Interfaces (см. также roadmap.md
 * § v0.7.0.1). НЕ менять значения без обновления design.md и property-test P4.
 */
export const BACKOFF: Record<ErrorClass, ErrorBackoff> = {
  rate_limit:     { initialMs: 5_000, maxRetries: 6, multiplier: 1.0, capMs: 60_000 },
  quota_exceeded: { initialMs: 0,     maxRetries: 0, multiplier: 1.0, capMs: 0 },
  overloaded:     { initialMs: 2_000, maxRetries: 5, multiplier: 2.0, capMs: 60_000 },
  server:         { initialMs: 1_500, maxRetries: 3, multiplier: 1.5, capMs: 15_000 },
  network:        { initialMs: 500,   maxRetries: 3, multiplier: 1.5, capMs: 5_000 },
  auth:           { initialMs: 0,     maxRetries: 0, multiplier: 1.0, capMs: 0 },
  pool_exhausted: { initialMs: 0,     maxRetries: 0, multiplier: 1.0, capMs: 0 },
  // model_not_found — провайдер не знает такой модели; ретраить бесполезно,
  // нужно чтобы пользователь сменил модель в Settings.
  model_not_found:{ initialMs: 0,     maxRetries: 0, multiplier: 1.0, capMs: 0 },
  unknown:        { initialMs: 1_000, maxRetries: 2, multiplier: 1.5, capMs: 10_000 },
}

/**
 * Локализованные русские лейблы для UI.
 *
 * Source of truth — здесь, не в `CostMeter.tsx` и не в `RetryConfirmModal.tsx`
 * (REQ 5.5, 6.8).
 */
export const ERROR_CLASS_LABEL_RU: Record<ErrorClass, string> = {
  rate_limit:     'rate-limit',
  quota_exceeded: 'квота',
  overloaded:     'перегрузка',
  server:         'сервер',
  network:        'сеть',
  auth:           'ключ',
  pool_exhausted: 'пул ключей',
  model_not_found:'модель не найдена',
  unknown:        'неизвестно',
}

export const ERROR_CLASS_LABEL_EN: Record<ErrorClass, string> = {
  rate_limit:     'rate-limit',
  quota_exceeded: 'quota',
  overloaded:     'overload',
  server:         'server',
  network:        'network',
  auth:           'auth key',
  pool_exhausted: 'key pool',
  model_not_found:'model not found',
  unknown:        'unknown',
}

/** Localized short label for an error class (CostMeter, RetryConfirmModal, etc.). */
export function errorClassLabel(cls: ErrorClass, lang: 'ru' | 'en' = 'ru'): string {
  return lang === 'en' ? ERROR_CLASS_LABEL_EN[cls] : ERROR_CLASS_LABEL_RU[cls]
}

const QUOTA_RE = /quota|insufficient_quota|exceeded.*quota/i
const OVERLOAD_RE = /overload|capacity/i
const NETWORK_RE = /econnrefused|enotfound|etimedout|fetch failed|network/i

/**
 * Детерминированно классифицирует ошибку провайдера.
 *
 * Чистая функция: не мутирует `err` и не имеет module-level state (REQ 1.11, 1.12).
 * Не выбрасывает: для невалидных/частичных ошибок возвращает `'unknown'`.
 *
 * Порядок веток (см. requirements.md § Requirement 1.4–1.10):
 *   0. Zen-specific errors (ZenAuthError, ZenRateLimitError, ZenModelError)
 *   1. `auth`           — status === 401 || 403
 *   2. `quota_exceeded` — status === 429 && message+body matches /quota|.../i
 *   3. `rate_limit`     — status === 429
 *   4. `overloaded`     — status === 503 || message+body matches /overload|capacity/i
 *   5. `server`         — status >= 500
 *   6. `network`        — message+body matches /econnrefused|enotfound|.../i
 *   7. `unknown`        — default
 */
export function classifyError(
  err: Error & { status?: number; body?: string },
): ErrorClass {
  const status = err.status
  const haystack = `${err.message ?? ''} ${err.body ?? ''}`

  // 0. Specific error classes
  // Zen-specific errors (thrown by streamOpenAIViaIPC)
  if (err.name === 'ZenAuthError') return 'auth'
  if (err.name === 'ZenRateLimitError') return 'rate_limit'
  if (err.name === 'ZenModelError') return 'model_not_found'
  // SSE timeout — provider stopped responding (treat as network error)
  if (err.name === 'SSETimeoutError') return 'network'

  // 1. auth
  if (status === 401 || status === 403) return 'auth'

  // 1b. model_not_found — 404 + упоминание модели или openrouter «No endpoints»
  if (
    status === 404 ||
    /model.{0,12}not.{0,12}found|no such model|unknown model|no endpoints found|no endpoints|invalid_model|model.{0,8}not.{0,8}supported/i.test(
      haystack,
    )
  ) {
    return 'model_not_found'
  }

  // 2. quota_exceeded (более специфично, чем rate_limit)
  if (status === 429 && QUOTA_RE.test(haystack)) return 'quota_exceeded'

  // 3. rate_limit
  if (status === 429) return 'rate_limit'

  // 4. overloaded (status === 503 ИЛИ паттерн в сообщении)
  if (status === 503 || OVERLOAD_RE.test(haystack)) return 'overloaded'

  // 5. server (любой остальной 5xx)
  if (typeof status === 'number' && status >= 500) return 'server'

  // 6. network
  if (NETWORK_RE.test(haystack)) return 'network'

  // 7. unknown (default)
  return 'unknown'
}

/**
 * Возвращает задержку перед очередным retry attempt (0-based).
 *
 * Формула: `min(capMs, initialMs * multiplier^max(0, attempt))`.
 *
 * Для `attempt < 0` использует `0` (через `Math.max(0, attempt)`), не выбрасывает.
 * Property test P5 проверяет монотонность по `attempt` и ограничение сверху `capMs`.
 */
export function backoffDelay(cls: ErrorClass, attempt: number): number {
  const cfg = BACKOFF[cls]
  const safeAttempt = Math.max(0, attempt)
  return Math.min(cfg.capMs, cfg.initialMs * cfg.multiplier ** safeAttempt)
}

/** Понятное сообщение для UI вместо сырого «fetch failed». */
export function humanizeProviderError(
  message: string,
  lang: 'ru' | 'en' = 'ru',
  providerId?: string,
): string {
  const cls = classifyError(Object.assign(new Error(message), {}))
  const providerLabel =
    providerId === 'zen'
      ? 'opencode.ai (OpenCode Zen)'
      : providerId === 'go'
        ? 'opencode.ai (OpenCode Go)'
        : providerId === 'openrouter'
          ? 'openrouter.ai'
          : providerId === 'ollama'
            ? 'Ollama (localhost:11434)'
            : providerId === 'anthropic'
              ? 'api.anthropic.com'
              : providerId === 'openai'
              ? 'api.openai.com'
              : null

  if (lang === 'en') {
    switch (cls) {
      case 'network':
        if (/fetch failed/i.test(message) && providerLabel) {
          return `Network error: could not reach ${providerLabel}. Check internet/VPN/proxy and API key in Settings (Ctrl+,).`
        }
        return /fetch failed/i.test(message)
          ? 'Network error: could not reach the AI provider. Check internet/VPN and API key in Settings (Ctrl+,).'
          : `Network error: ${message.split('\n')[0]}`
      case 'auth':
        return 'Invalid or missing API key. Settings (Ctrl+,) → provider → paste your key.'
      case 'model_not_found':
        return 'Model not found on this provider — pick another model in the header.'
      default:
        return message.split('\n')[0] || message
    }
  }
  switch (cls) {
    case 'network':
      if (/fetch failed/i.test(message) && providerLabel) {
        return `Ошибка сети: не удалось связаться с ${providerLabel}. Проверьте интернет/VPN/прокси и API-ключ в настройках (Ctrl+,).`
      }
      return /fetch failed/i.test(message)
        ? 'Ошибка сети: не удалось связаться с провайдером AI. Проверьте интернет/VPN и API-ключ в настройках (Ctrl+,).'
        : `Ошибка сети: ${message.split('\n')[0]}`
    case 'auth':
      return 'Неверный или отсутствующий API-ключ. Настройки (Ctrl+,) → провайдер → вставьте ключ.'
    case 'model_not_found':
      return providerId === 'openrouter'
        ? 'Модель не найдена на OpenRouter (404) — выберите другую в шапке чата. Это не баланс: проверьте slug в Настройках → OpenRouter.'
        : 'Модель не найдена у провайдера — выберите другую модель в шапке чата.'
    default:
      return message.split('\n')[0] || message
  }
}
