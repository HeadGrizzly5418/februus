/**
 * Router_Config_Parser/Printer — YAML кодек для RoutingConfig.
 *
 * Requirements 6.6, 6.7, 6.8
 *
 * - `parseRoutingConfig(yaml)` → `RoutingConfig` или бросает `RoutingConfigError`.
 * - `printRoutingConfig(c)` → детерминированная YAML-строка.
 * - Фиксированный порядок ключей: mode, free_models, paid_models, local_fallback, limits.
 * - Внутри ModelRef: provider, model, daily_limit (если есть).
 * - js-yaml с `noRefs: true`, `lineWidth: 200`, `quotingType: '"'`.
 */

import * as yaml from 'js-yaml'
import type { ModelRef, RoutingConfig, RoutingConfigError } from '../../types/router'

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export const DEFAULT_ROUTING_CONFIG: RoutingConfig = {
  mode: 'auto',
  free_models: [],
  paid_models: [],
  local_fallback: [],
  limits: { on_limit: 'switch_to_paid' },
}

// ---------------------------------------------------------------------------
// Printer
// ---------------------------------------------------------------------------

/**
 * Сериализует `RoutingConfig` в YAML-строку с фиксированным порядком ключей.
 */
export function printRoutingConfig(c: RoutingConfig): string {
  // Строим объект с фиксированным порядком ключей вручную.
  const obj = {
    mode: c.mode,
    free_models: c.free_models.map(printModelRef),
    paid_models: c.paid_models.map(printModelRef),
    local_fallback: c.local_fallback.map(printModelRef),
    limits: { on_limit: c.limits.on_limit },
  }
  return yaml.dump(obj, {
    noRefs: true,
    lineWidth: 200,
    quotingType: '"',
    forceQuotes: false,
    sortKeys: false,
  })
}

function printModelRef(ref: ModelRef): Record<string, unknown> {
  const obj: Record<string, unknown> = {
    provider: ref.provider,
    model: ref.model,
  }
  if (ref.daily_limit !== undefined) {
    obj.daily_limit = ref.daily_limit
  }
  return obj
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/**
 * Разбирает YAML-строку в `RoutingConfig`.
 * @throws `RoutingConfigError` при невалидном YAML или несоответствии схеме.
 */
export function parseRoutingConfig(yamlStr: string): RoutingConfig {
  let parsed: unknown
  try {
    parsed = yaml.load(yamlStr)
  } catch (err) {
    const line = extractYamlErrorLine(err)
    const message = err instanceof Error ? err.message : String(err)
    throw makeError(line, message)
  }

  return validateRoutingConfig(parsed)
}

function validateRoutingConfig(v: unknown): RoutingConfig {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw makeError(1, 'RoutingConfig must be a YAML mapping')
  }
  const obj = v as Record<string, unknown>

  const mode = validateMode(obj.mode)
  const free_models = validateModelRefArray(obj.free_models, 'free_models')
  const paid_models = validateModelRefArray(obj.paid_models, 'paid_models')
  const local_fallback = validateModelRefArray(obj.local_fallback, 'local_fallback')
  const limits = validateLimits(obj.limits)

  return { mode, free_models, paid_models, local_fallback, limits }
}

const VALID_MODES = new Set(['auto', 'free_only', 'paid_only', 'local_only'])

function validateMode(v: unknown): RoutingConfig['mode'] {
  if (typeof v !== 'string' || !VALID_MODES.has(v)) {
    throw makeError(1, `mode must be one of: ${[...VALID_MODES].join(', ')}, got ${JSON.stringify(v)}`)
  }
  return v as RoutingConfig['mode']
}

function validateModelRefArray(v: unknown, field: string): ModelRef[] {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) {
    throw makeError(1, `${field} must be an array`)
  }
  return v.map((item, i) => validateModelRef(item, `${field}[${i}]`))
}

function validateModelRef(v: unknown, path: string): ModelRef {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw makeError(1, `${path} must be a mapping`)
  }
  const obj = v as Record<string, unknown>
  if (typeof obj.provider !== 'string' || obj.provider.length === 0) {
    throw makeError(1, `${path}.provider must be a non-empty string`)
  }
  if (typeof obj.model !== 'string' || obj.model.length === 0) {
    throw makeError(1, `${path}.model must be a non-empty string`)
  }
  const ref: ModelRef = { provider: obj.provider, model: obj.model }
  if (obj.daily_limit !== undefined) {
    if (typeof obj.daily_limit !== 'number' || !Number.isInteger(obj.daily_limit) || obj.daily_limit < 1) {
      throw makeError(1, `${path}.daily_limit must be a positive integer`)
    }
    ref.daily_limit = obj.daily_limit
  }
  return ref
}

function validateLimits(v: unknown): RoutingConfig['limits'] {
  if (v === undefined || v === null) {
    return { on_limit: 'switch_to_paid' }
  }
  if (typeof v !== 'object' || Array.isArray(v)) {
    throw makeError(1, 'limits must be a mapping')
  }
  const obj = v as Record<string, unknown>
  if (obj.on_limit !== 'switch_to_paid' && obj.on_limit !== 'switch_to_local') {
    throw makeError(1, `limits.on_limit must be 'switch_to_paid' or 'switch_to_local'`)
  }
  return { on_limit: obj.on_limit }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeError(line: number, message: string): RoutingConfigError & Error {
  const err = new Error(message) as Error & RoutingConfigError
  err.line = line
  err.message = message
  return err
}

function extractYamlErrorLine(err: unknown): number {
  if (err instanceof yaml.YAMLException && err.mark) {
    return (err.mark.line ?? 0) + 1
  }
  return 1
}
