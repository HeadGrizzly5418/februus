/**
 * LSP_Message_Codec — кодек для LSP сообщений.
 *
 * Requirements 4.8
 *
 * Формат: `Content-Length: <bytes>\r\n\r\n<json>`
 *
 * - `encodeLSPMessage(m)` → `Uint8Array` с заголовком и телом.
 * - `decodeLSPMessage(buf)` → `{ msg, rest } | null`.
 *   Возвращает `null` если буфер неполный (нет полного сообщения).
 */

import type { LSPMessage } from '../../types/lsp'

const HEADER_SEP = '\r\n\r\n'
const CONTENT_LENGTH_PREFIX = 'Content-Length: '

// ---------------------------------------------------------------------------
// Encoder
// ---------------------------------------------------------------------------

/**
 * Сериализует LSPMessage в Uint8Array с заголовком Content-Length.
 */
export function encodeLSPMessage(m: LSPMessage): Uint8Array {
  const body = JSON.stringify(m)
  const bodyBytes = new TextEncoder().encode(body)
  const header = `${CONTENT_LENGTH_PREFIX}${bodyBytes.byteLength}${HEADER_SEP}`
  const headerBytes = new TextEncoder().encode(header)
  const result = new Uint8Array(headerBytes.byteLength + bodyBytes.byteLength)
  result.set(headerBytes, 0)
  result.set(bodyBytes, headerBytes.byteLength)
  return result
}

// ---------------------------------------------------------------------------
// Decoder
// ---------------------------------------------------------------------------

export interface DecodeResult {
  msg: LSPMessage
  rest: Uint8Array
}

/**
 * Декодирует первое полное LSP-сообщение из буфера.
 * Возвращает `null` если буфер неполный.
 * @throws Error если заголовок или JSON невалидны.
 */
export function decodeLSPMessage(buf: Uint8Array): DecodeResult | null {
  const text = new TextDecoder().decode(buf)

  const sepIdx = text.indexOf(HEADER_SEP)
  if (sepIdx === -1) return null // неполный заголовок

  const headerSection = text.slice(0, sepIdx)
  const contentLengthLine = headerSection
    .split('\r\n')
    .find((l) => l.startsWith(CONTENT_LENGTH_PREFIX))

  if (!contentLengthLine) {
    throw new Error('decodeLSPMessage: missing Content-Length header')
  }

  const lengthStr = contentLengthLine.slice(CONTENT_LENGTH_PREFIX.length).trim()
  const contentLength = parseInt(lengthStr, 10)
  if (!Number.isFinite(contentLength) || contentLength < 0) {
    throw new Error(`decodeLSPMessage: invalid Content-Length: ${lengthStr}`)
  }

  // Вычисляем байтовое смещение начала тела.
  const headerBytes = new TextEncoder().encode(headerSection + HEADER_SEP)
  const bodyStart = headerBytes.byteLength
  const bodyEnd = bodyStart + contentLength

  if (buf.byteLength < bodyEnd) return null // неполное тело

  const bodyBytes = buf.slice(bodyStart, bodyEnd)
  const bodyText = new TextDecoder().decode(bodyBytes)

  let parsed: unknown
  try {
    parsed = JSON.parse(bodyText)
  } catch (err) {
    throw new Error(
      `decodeLSPMessage: invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    )
  }

  const msg = validateLSPMessage(parsed)
  const rest = buf.slice(bodyEnd)

  return { msg, rest }
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function validateLSPMessage(v: unknown): LSPMessage {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new Error('LSPMessage must be an object')
  }
  const obj = v as Record<string, unknown>
  if (obj.jsonrpc !== '2.0') {
    throw new Error(`LSPMessage.jsonrpc must be "2.0", got ${JSON.stringify(obj.jsonrpc)}`)
  }
  return obj as unknown as LSPMessage
}
