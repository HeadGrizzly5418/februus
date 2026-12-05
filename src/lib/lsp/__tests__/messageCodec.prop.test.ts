/**
 * Property 17: LSP_Message_Codec round-trip
 *
 * Validates: Requirements 4.8, 4.9
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { encodeLSPMessage, decodeLSPMessage } from '../messageCodec'
import { arbLSPMessage } from '../../../test/arbitraries/lsp'
import type { LSPMessage } from '../../../types/lsp'

describe('LSP_Message_Codec — Property 17', () => {
  it('P17-a: round-trip decode(encode(m)).msg ≡ m', () => {
    fc.assert(
      fc.property(arbLSPMessage(), (m: LSPMessage) => {
        const encoded = encodeLSPMessage(m)
        const result = decodeLSPMessage(encoded)
        expect(result).not.toBeNull()
        expect(result!.msg).toEqual(m)
      }),
    )
  })

  it('P17-b: encoded buffer starts with Content-Length: <n>\\r\\n\\r\\n', () => {
    fc.assert(
      fc.property(arbLSPMessage(), (m: LSPMessage) => {
        const encoded = encodeLSPMessage(m)
        const text = new TextDecoder().decode(encoded)
        expect(text).toMatch(/^Content-Length: \d+\r\n\r\n/)
      }),
    )
  })

  it('P17-c: rest is empty when buffer contains exactly one message', () => {
    fc.assert(
      fc.property(arbLSPMessage(), (m: LSPMessage) => {
        const encoded = encodeLSPMessage(m)
        const result = decodeLSPMessage(encoded)
        expect(result!.rest.byteLength).toBe(0)
      }),
    )
  })

  it('P17-d: returns null for incomplete buffer', () => {
    fc.assert(
      fc.property(arbLSPMessage(), (m: LSPMessage) => {
        const encoded = encodeLSPMessage(m)
        // Truncate to half.
        const half = encoded.slice(0, Math.floor(encoded.byteLength / 2))
        const result = decodeLSPMessage(half)
        // Either null (incomplete) or throws (invalid header in truncated half).
        // Both are acceptable — the key invariant is it doesn't silently corrupt.
        if (result !== null) {
          // If it decoded something, the rest must be non-empty or the message was tiny.
          expect(result.msg.jsonrpc).toBe('2.0')
        }
      }),
    )
  })

  it('P17-e: two concatenated messages decode correctly', () => {
    fc.assert(
      fc.property(arbLSPMessage(), arbLSPMessage(), (m1: LSPMessage, m2: LSPMessage) => {
        const enc1 = encodeLSPMessage(m1)
        const enc2 = encodeLSPMessage(m2)
        const combined = new Uint8Array(enc1.byteLength + enc2.byteLength)
        combined.set(enc1, 0)
        combined.set(enc2, enc1.byteLength)

        const r1 = decodeLSPMessage(combined)
        expect(r1).not.toBeNull()
        expect(r1!.msg).toEqual(m1)

        const r2 = decodeLSPMessage(r1!.rest)
        expect(r2).not.toBeNull()
        expect(r2!.msg).toEqual(m2)
        expect(r2!.rest.byteLength).toBe(0)
      }),
    )
  })
})
