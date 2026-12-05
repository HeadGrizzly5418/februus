/**
 * Router — выбор модели по режиму и политике.
 *
 * Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 9.3
 *
 * Режимы:
 *  - `auto`       — первый не-exhausted кандидат из всех списков (free → paid → local).
 *  - `free_only`  — только из `free_models`.
 *  - `paid_only`  — только из `paid_models`.
 *  - `local_only` — только из `local_fallback` (baseUrl localhost/127.0.0.1/::1).
 *
 * Локальность определяется по `baseUrl` host ∈ {localhost, 127.0.0.1, ::1}.
 */

import type { ModelRef, RoutingConfig } from '../../types/router'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RouterContext {
  /** Routing config (from routing.yaml or global settings). */
  config: RoutingConfig
  /** Function to check if a model is exhausted. */
  isExhausted?: (modelKey: string) => boolean
  /** Language hint for language-specific routing (future use). */
  language?: string
}

export interface PickResult {
  picked: ModelRef | null
  reason: string
  candidates: ModelRef[]
}

// ---------------------------------------------------------------------------
// Locality check
// ---------------------------------------------------------------------------

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1'])

export function isLocalModel(ref: ModelRef): boolean {
  // A model is "local" if its provider is ollama or openai-compatible
  // pointing at a local host.
  if (ref.provider === 'ollama') return true
  // For openai-compatible, check if there's a baseUrl hint in the model string.
  // Convention: model string may contain "@localhost" or "@127.0.0.1".
  const atIdx = ref.model.lastIndexOf('@')
  if (atIdx >= 0) {
    const host = ref.model.slice(atIdx + 1).split(':')[0]
    return LOCAL_HOSTS.has(host)
  }
  return false
}

// ---------------------------------------------------------------------------
// Candidates
// ---------------------------------------------------------------------------

export function candidatesForMode(
  cfg: RoutingConfig,
  _language?: string,
): ModelRef[] {
  switch (cfg.mode) {
    case 'free_only':
      return [...cfg.free_models]
    case 'paid_only':
      return [...cfg.paid_models]
    case 'local_only':
      return [...cfg.local_fallback]
    case 'auto':
    default:
      // Priority: free → paid → local
      return [...cfg.free_models, ...cfg.paid_models, ...cfg.local_fallback]
  }
}

// ---------------------------------------------------------------------------
// pickModel
// ---------------------------------------------------------------------------

/**
 * Picks the first non-exhausted model for the given context.
 * Returns `null` if all candidates are exhausted or the list is empty.
 */
export function pickModel(ctx: RouterContext): PickResult {
  const candidates = candidatesForMode(ctx.config, ctx.language)

  if (candidates.length === 0) {
    return {
      picked: null,
      reason: `no_candidates_for_mode:${ctx.config.mode}`,
      candidates: [],
    }
  }

  // Filter by mode constraints.
  const filtered = filterByMode(candidates, ctx.config.mode)

  if (filtered.length === 0) {
    return {
      picked: null,
      reason: `no_models_match_mode:${ctx.config.mode}`,
      candidates,
    }
  }

  // Pick first non-exhausted.
  const isEx = ctx.isExhausted ?? (() => false)
  for (const ref of filtered) {
    const key = `${ref.provider}::${ref.model}`
    if (!isEx(key)) {
      return {
        picked: ref,
        reason: 'first_available',
        candidates,
      }
    }
  }

  // All exhausted — apply on_limit policy.
  const policy = ctx.config.limits.on_limit
  const fallbackPool =
    policy === 'switch_to_local'
      ? ctx.config.local_fallback
      : ctx.config.paid_models

  for (const ref of fallbackPool) {
    const key = `${ref.provider}::${ref.model}`
    if (!isEx(key)) {
      return {
        picked: ref,
        reason: `fallback_policy:${policy}`,
        candidates,
      }
    }
  }

  return {
    picked: null,
    reason: 'all_exhausted',
    candidates,
  }
}

// ---------------------------------------------------------------------------
// Mode filtering
// ---------------------------------------------------------------------------

function filterByMode(refs: ModelRef[], mode: RoutingConfig['mode']): ModelRef[] {
  switch (mode) {
    case 'local_only':
      return refs.filter(isLocalModel)
    case 'free_only':
    case 'paid_only':
    case 'auto':
    default:
      return refs
  }
}
