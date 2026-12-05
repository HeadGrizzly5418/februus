/**
 * Arbitraries for `LSP_Message_Codec` property tests (Requirements 4.8, 4.9).
 *
 * Mirrors the canonical type in `design.md § Data Models / src/types/lsp.ts`:
 *
 *   interface LSPMessage {
 *     jsonrpc: '2.0'
 *     id?: number | string
 *     method?: string
 *     params?: unknown
 *     result?: unknown
 *     error?: { code: number; message: string; data?: unknown }
 *   }
 *
 * `arbLSPMessage` produces all four shapes via `oneof`:
 *   - request       : { jsonrpc, id, method, params }
 *   - response      : { jsonrpc, id, result }
 *   - notification  : { jsonrpc, method, params }
 *   - error response: { jsonrpc, id, error }
 *
 * Optional fields that are *not* part of the shape are simply omitted (rather
 * than set to `undefined`) so that `decode(encode(m)) ≡ m` is achievable with
 * deep-equal assertions.
 */

import * as fc from 'fast-check'

// ---------------------------------------------------------------------------
// Local type mirror (will move to src/types/lsp.ts in task 11.1)
// ---------------------------------------------------------------------------

export interface LSPMessage {
  jsonrpc: '2.0'
  id?: number | string
  method?: string
  params?: unknown
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------

const arbId = (): fc.Arbitrary<number | string> =>
  fc.oneof(
    fc.integer({ min: 0, max: 1_000_000 }),
    fc.string({ minLength: 1, maxLength: 12 }),
  )

const arbMethod = (): fc.Arbitrary<string> =>
  fc.constantFrom(
    'initialize',
    'initialized',
    'shutdown',
    'exit',
    'textDocument/didOpen',
    'textDocument/didChange',
    'textDocument/didClose',
    'textDocument/completion',
    'textDocument/hover',
    'textDocument/definition',
    'textDocument/publishDiagnostics',
    '$/cancelRequest',
    '$/progress',
  )

/**
 * JSON values that survive `JSON.parse(JSON.stringify(x))` byte-for-byte:
 * no `undefined`, no `NaN`/`Infinity`, no functions, no `-0`.
 *
 * fast-check `fc.jsonValue` иногда генерит `-0` (technically valid JSON,
 * но round-trip превращает в `0` и `toEqual` ловит regression). Мы
 * нормализуем `-0 → 0` рекурсивно перед использованием — это сохраняет
 * семантику теста (round-trip остаётся round-trip) и убирает шум.
 */
function normalizeMinusZero(v: unknown): unknown {
  if (Object.is(v, -0)) return 0
  if (Array.isArray(v)) return v.map(normalizeMinusZero)
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      out[k] = normalizeMinusZero(val)
    }
    return out
  }
  return v
}

const arbJsonValue = (): fc.Arbitrary<unknown> =>
  fc.jsonValue({ maxDepth: 3 }).map(normalizeMinusZero) as fc.Arbitrary<unknown>

const arbErrorPayload = (): fc.Arbitrary<{
  code: number
  message: string
  data?: unknown
}> =>
  fc.oneof(
    fc.record({
      code: fc.integer({ min: -32_700, max: 32_700 }),
      message: fc.string({ minLength: 0, maxLength: 80 }),
    }),
    fc.record({
      code: fc.integer({ min: -32_700, max: 32_700 }),
      message: fc.string({ minLength: 0, maxLength: 80 }),
      data: arbJsonValue(),
    }),
  )

// ---------------------------------------------------------------------------
// Shape builders
// ---------------------------------------------------------------------------

const arbRequest = (): fc.Arbitrary<LSPMessage> =>
  fc
    .record({
      id: arbId(),
      method: arbMethod(),
      // params is optional in the LSP spec; we generate either branch.
      params: fc.option(arbJsonValue(), { nil: undefined }),
    })
    .map(({ id, method, params }) => {
      const m: LSPMessage = { jsonrpc: '2.0', id, method }
      if (params !== undefined) m.params = params
      return m
    })

const arbResponseOk = (): fc.Arbitrary<LSPMessage> =>
  fc
    .record({
      id: arbId(),
      result: arbJsonValue(),
    })
    .map(({ id, result }) => ({ jsonrpc: '2.0' as const, id, result }))

const arbResponseError = (): fc.Arbitrary<LSPMessage> =>
  fc
    .record({
      id: arbId(),
      error: arbErrorPayload(),
    })
    .map(({ id, error }) => ({ jsonrpc: '2.0' as const, id, error }))

const arbNotification = (): fc.Arbitrary<LSPMessage> =>
  fc
    .record({
      method: arbMethod(),
      params: fc.option(arbJsonValue(), { nil: undefined }),
    })
    .map(({ method, params }) => {
      const m: LSPMessage = { jsonrpc: '2.0', method }
      if (params !== undefined) m.params = params
      return m
    })

// ---------------------------------------------------------------------------
// arbLSPMessage
// ---------------------------------------------------------------------------

export const arbLSPMessage = (): fc.Arbitrary<LSPMessage> =>
  fc.oneof(arbRequest(), arbResponseOk(), arbResponseError(), arbNotification())
