/**
 * Audit_Codec — кодек одной JSON-Lines записи Audit_Log.
 *
 * Реализует требования Req 8.7 / 8.8 и раздел 8.3 design.md:
 *
 *   - `encodeAuditEvent(e)` → одна строка JSON + ровно один `\n`.
 *   - Каноническая форма ключей:
 *       * на верхнем уровне: `ts`, `kind`, остальные ключи в алфавитном порядке;
 *       * внутри `ModelRef` (распознаётся структурно): `provider`, `model`,
 *         `daily_limit`, что совпадает с порядком `printRoutingConfig`;
 *       * для остальных вложенных объектов: алфавитный порядок ключей.
 *   - `undefined`-значения вырезаются (никогда не пишем `null` для опциональных
 *     полей; `null` оставляем только там, где он значим — например, `picked`).
 *   - `decodeAuditEvent(line)` устойчив к опциональному завершающему `\n`.
 *   - Round-trip property:
 *       `decodeAuditEvent(encodeAuditEvent(normalizeAuditEvent(e))) ≡ normalizeAuditEvent(e)`.
 */

import type { AuditEvent } from '../../types/audit'
import { AUDIT_KINDS } from '../../types/audit'

const AUDIT_KIND_SET: ReadonlySet<string> = new Set<string>(AUDIT_KINDS)

/**
 * Приводит событие к канонической форме: убирает все поля со значением
 * `undefined` (рекурсивно). `null`-значения сохраняются.
 */
export function normalizeAuditEvent(e: AuditEvent): AuditEvent {
  return stripUndefined(e) as AuditEvent
}

/**
 * Сериализует событие как одну строку JSON-Lines с завершающим `\n`.
 */
export function encodeAuditEvent(e: AuditEvent): string {
  const normalized = normalizeAuditEvent(e)
  return canonicalStringify(normalized, /* atRoot */ true) + '\n'
}

/**
 * Десериализует одну JSON-Lines строку в типизированное событие.
 * Принимает строку как с завершающим `\n`, так и без него.
 */
export function decodeAuditEvent(line: string): AuditEvent {
  const stripped = line.endsWith('\n') ? line.slice(0, -1) : line
  if (stripped.includes('\n')) {
    throw new Error('decodeAuditEvent: line contains embedded newline')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(stripped)
  } catch (err) {
    throw new Error(
      `decodeAuditEvent: invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
  return validateAuditEvent(parsed)
}

// ---------------------------------------------------------------------------
// Внутренние утилиты
// ---------------------------------------------------------------------------

function stripUndefined(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripUndefined)
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue
      out[k] = stripUndefined(v)
    }
    return out
  }
  return value
}

function validateAuditEvent(v: unknown): AuditEvent {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new Error('decodeAuditEvent: payload must be a JSON object')
  }
  const obj = v as Record<string, unknown>
  if (typeof obj.ts !== 'number' || !Number.isFinite(obj.ts)) {
    throw new Error('decodeAuditEvent: missing or invalid `ts`')
  }
  if (typeof obj.kind !== 'string' || !AUDIT_KIND_SET.has(obj.kind)) {
    throw new Error(`decodeAuditEvent: invalid kind ${JSON.stringify(obj.kind)}`)
  }
  return obj as unknown as AuditEvent
}

/**
 * Каноническая JSON-сериализация:
 *  - детерминированный порядок ключей,
 *  - без пробелов,
 *  - без `undefined`-полей,
 *  - запрещает NaN/Infinity (как и стандартный JSON).
 */
function canonicalStringify(value: unknown, atRoot = false): string {
  if (value === null) return 'null'
  const t = typeof value
  if (t === 'string' || t === 'boolean') {
    return JSON.stringify(value)
  }
  if (t === 'number') {
    if (!Number.isFinite(value as number)) {
      throw new Error('canonicalStringify: non-finite number is not JSON-representable')
    }
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return '[' + value.map(item => canonicalStringify(item, false)).join(',') + ']'
  }
  if (t === 'object') {
    const obj = value as Record<string, unknown>
    const keys = Object.keys(obj).filter(k => obj[k] !== undefined)
    const ordered = orderKeys(keys, atRoot, obj)
    return (
      '{' +
      ordered
        .map(k => JSON.stringify(k) + ':' + canonicalStringify(obj[k], false))
        .join(',') +
      '}'
    )
  }
  throw new Error(`canonicalStringify: unsupported value of type ${t}`)
}

function orderKeys(
  keys: string[],
  atRoot: boolean,
  value: Record<string, unknown>,
): string[] {
  if (atRoot) {
    const head: string[] = []
    if (keys.includes('ts')) head.push('ts')
    if (keys.includes('kind')) head.push('kind')
    const rest = keys.filter(k => k !== 'ts' && k !== 'kind').sort()
    return [...head, ...rest]
  }
  if (looksLikeModelRef(value)) {
    const preferred = ['provider', 'model', 'daily_limit']
    const head = preferred.filter(k => keys.includes(k))
    const tail = keys.filter(k => !preferred.includes(k)).sort()
    return [...head, ...tail]
  }
  return [...keys].sort()
}

/**
 * Распознаёт `ModelRef` по структуре. В union `AuditEvent` единственные
 * объекты с одновременно строковыми `provider` и `model` — это `ModelRef`
 * (внутри `candidates` и `picked`).
 */
function looksLikeModelRef(v: Record<string, unknown>): boolean {
  return typeof v.provider === 'string' && typeof v.model === 'string'
}
