/**
 * Property 33: Audit_Codec round-trip
 *
 * Validates: Requirements 8.7, 8.8
 *
 * Проверяем:
 *  P33-a  Round-trip: `decodeAuditEvent(encodeAuditEvent(e)) ≡ normalizeAuditEvent(e)`
 *  P33-b  Единственный `\n`-терминатор: `encodeAuditEvent(e)` заканчивается ровно
 *         одним `\n` и не содержит `\n` внутри.
 *  P33-c  Детерминизм: два вызова `encodeAuditEvent` с одним и тем же событием
 *         возвращают идентичные строки.
 *  P33-d  Канонический порядок ключей: первые два ключа — `ts` и `kind`.
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import {
  encodeAuditEvent,
  decodeAuditEvent,
  normalizeAuditEvent,
} from '../codec'
import { arbAuditEvent } from '../../../test/arbitraries/audit'
import type { AuditEvent } from '../../../types/audit'

// ---------------------------------------------------------------------------
// P33-a: round-trip
// ---------------------------------------------------------------------------

describe('Audit_Codec — Property 33', () => {
  it('P33-a: round-trip decode(encode(e)) ≡ normalize(e)', () => {
    fc.assert(
      fc.property(arbAuditEvent(), (e: AuditEvent) => {
        const encoded = encodeAuditEvent(e)
        const decoded = decodeAuditEvent(encoded)
        const normalized = normalizeAuditEvent(e)
        expect(decoded).toEqual(normalized)
      }),
    )
  })

  // ---------------------------------------------------------------------------
  // P33-b: единственный \n-терминатор
  // ---------------------------------------------------------------------------

  it('P33-b: encoded line ends with exactly one \\n and contains no embedded \\n', () => {
    fc.assert(
      fc.property(arbAuditEvent(), (e: AuditEvent) => {
        const encoded = encodeAuditEvent(e)

        // Должна заканчиваться на \n
        expect(encoded.endsWith('\n')).toBe(true)

        // Внутри строки (без последнего символа) не должно быть \n
        const withoutTrailing = encoded.slice(0, -1)
        expect(withoutTrailing.includes('\n')).toBe(false)
      }),
    )
  })

  // ---------------------------------------------------------------------------
  // P33-c: детерминизм
  // ---------------------------------------------------------------------------

  it('P33-c: encoding is deterministic — same event produces identical output', () => {
    fc.assert(
      fc.property(arbAuditEvent(), (e: AuditEvent) => {
        const first = encodeAuditEvent(e)
        const second = encodeAuditEvent(e)
        expect(first).toBe(second)
      }),
    )
  })

  // ---------------------------------------------------------------------------
  // P33-d: канонический порядок ключей — ts, kind первые
  // ---------------------------------------------------------------------------

  it('P33-d: canonical key order — ts and kind are the first two keys', () => {
    fc.assert(
      fc.property(arbAuditEvent(), (e: AuditEvent) => {
        const encoded = encodeAuditEvent(e)
        const jsonLine = encoded.endsWith('\n') ? encoded.slice(0, -1) : encoded
        const parsed = JSON.parse(jsonLine) as Record<string, unknown>
        const keys = Object.keys(parsed)

        expect(keys[0]).toBe('ts')
        expect(keys[1]).toBe('kind')
      }),
    )
  })

  // ---------------------------------------------------------------------------
  // P33-e: decodeAuditEvent принимает строку без завершающего \n
  // ---------------------------------------------------------------------------

  it('P33-e: decodeAuditEvent accepts line without trailing \\n', () => {
    fc.assert(
      fc.property(arbAuditEvent(), (e: AuditEvent) => {
        const encoded = encodeAuditEvent(e)
        const withoutNewline = encoded.slice(0, -1)
        const decoded = decodeAuditEvent(withoutNewline)
        const normalized = normalizeAuditEvent(e)
        expect(decoded).toEqual(normalized)
      }),
    )
  })
})
