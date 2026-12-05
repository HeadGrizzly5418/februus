/**
 * Per-provider JSON Schema tweaks (port of opencode ProviderTransform.schema).
 */
import type { ProviderConfig } from '../types'

type JsonSchema = Record<string, unknown>

function isPlainObject(node: unknown): node is Record<string, unknown> {
  return typeof node === 'object' && node !== null && !Array.isArray(node)
}

function sanitizeMoonshot(obj: unknown): unknown {
  if (obj === null || typeof obj !== 'object') return obj
  if (Array.isArray(obj)) return obj.map(sanitizeMoonshot)
  if ('$ref' in (obj as object) && typeof (obj as JsonSchema).$ref === 'string') {
    return { $ref: (obj as JsonSchema).$ref }
  }
  const result = Object.fromEntries(
    Object.entries(obj as JsonSchema).map(([k, v]) => [k, sanitizeMoonshot(v)]),
  ) as JsonSchema
  if (Array.isArray(result.items)) result.items = (result.items as unknown[])[0] ?? {}
  return result
}

function sanitizeGemini(obj: unknown): unknown {
  if (obj === null || typeof obj !== 'object') return obj
  if (Array.isArray(obj)) return obj.map(sanitizeGemini)

  const result: JsonSchema = {}
  for (const [key, value] of Object.entries(obj as JsonSchema)) {
    if (key === 'enum' && Array.isArray(value)) {
      result[key] = value.map((v) => String(v))
      if (result.type === 'integer' || result.type === 'number') result.type = 'string'
    } else if (typeof value === 'object' && value !== null) {
      result[key] = sanitizeGemini(value)
    } else {
      result[key] = value
    }
  }

  if (result.type === 'object' && result.properties && Array.isArray(result.required)) {
    result.required = (result.required as string[]).filter(
      (field) => field in (result.properties as object),
    )
  }

  if (result.type === 'array' && result.items == null) {
    result.items = { type: 'string' }
  }

  if (result.type && result.type !== 'object') {
    delete result.properties
    delete result.required
  }

  return result
}

/** Adapt tool JSON Schema for the active provider/model. */
export function transformToolSchema(
  provider: ProviderConfig,
  schema: JsonSchema,
): JsonSchema {
  const m = provider.model.toLowerCase()
  const pid = provider.providerId

  let out = structuredClone(schema) as JsonSchema

  if (pid === 'zen' && (m.includes('kimi') || m.includes('moonshot'))) {
    const sanitized = sanitizeMoonshot(out)
    if (isPlainObject(sanitized)) out = sanitized
  }

  if (m.includes('gemini') || m.includes('glm')) {
    const sanitized = sanitizeGemini(out)
    if (isPlainObject(sanitized)) out = sanitized
  }

  // Weak/free models: drop additionalProperties — some reject strict schemas
  if (/mimo|llama|phi|gemma|mini|small|lite|free/i.test(m)) {
    delete out.additionalProperties
  }

  return out
}
