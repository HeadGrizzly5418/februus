/**
 * Index_Serializer — round-trip JSON сериализация IndexSnapshot.
 *
 * Requirements 3.10
 *
 * Канонизация:
 *  - `files` сортируются по `path` ASC.
 *  - `chunks` сортируются по `idx` ASC.
 *  - `vector` не является частью инварианта (не сериализуется).
 *
 * Чистые функции без IO — работают в renderer и main.
 */

import type { IndexedChunk, IndexedFile, IndexSnapshot } from './types'

// ---------------------------------------------------------------------------
// Публичный API
// ---------------------------------------------------------------------------

/**
 * Сериализует `IndexSnapshot` в JSON-строку (каноническая форма).
 */
export function indexToJson(snapshot: IndexSnapshot): string {
  return JSON.stringify(normalizeSnapshot(snapshot))
}

/**
 * Десериализует JSON-строку в `IndexSnapshot`.
 * @throws SyntaxError если JSON невалиден.
 * @throws Error если структура не соответствует схеме.
 */
export function indexFromJson(s: string): IndexSnapshot {
  const parsed = JSON.parse(s) as unknown
  return validateSnapshot(parsed)
}

/**
 * Приводит снапшот к канонической форме:
 *  - files сортируются по path ASC
 *  - chunks сортируются по idx ASC
 *  - vector поля удаляются
 */
export function normalizeSnapshot(snapshot: IndexSnapshot): IndexSnapshot {
  const files = snapshot.files
    .map((f) => ({
      path: f.path,
      mtime: f.mtime,
      size: f.size,
      hash: f.hash,
      chunks: [...f.chunks]
        .sort((a, b) => a.idx - b.idx)
        .map(({ idx, startLine, endLine, content }) => ({
          idx,
          startLine,
          endLine,
          content,
        })),
    }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))

  return { version: 1, files }
}

// ---------------------------------------------------------------------------
// Валидация
// ---------------------------------------------------------------------------

function validateSnapshot(v: unknown): IndexSnapshot {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new Error('IndexSnapshot must be an object')
  }
  const obj = v as Record<string, unknown>
  if (obj.version !== 1) {
    throw new Error(`IndexSnapshot: unsupported version ${obj.version}`)
  }
  if (!Array.isArray(obj.files)) {
    throw new Error('IndexSnapshot: files must be an array')
  }
  const files = (obj.files as unknown[]).map(validateFile)
  return { version: 1, files }
}

function validateFile(v: unknown): IndexedFile {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new Error('IndexedFile must be an object')
  }
  const obj = v as Record<string, unknown>
  if (typeof obj.path !== 'string') throw new Error('IndexedFile: path must be string')
  if (typeof obj.mtime !== 'number') throw new Error('IndexedFile: mtime must be number')
  if (typeof obj.size !== 'number') throw new Error('IndexedFile: size must be number')
  if (typeof obj.hash !== 'string') throw new Error('IndexedFile: hash must be string')
  if (!Array.isArray(obj.chunks)) throw new Error('IndexedFile: chunks must be array')
  const chunks = (obj.chunks as unknown[]).map(validateChunk)
  return {
    path: obj.path,
    mtime: obj.mtime,
    size: obj.size,
    hash: obj.hash,
    chunks,
  }
}

function validateChunk(v: unknown): IndexedChunk {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new Error('IndexedChunk must be an object')
  }
  const obj = v as Record<string, unknown>
  if (typeof obj.idx !== 'number') throw new Error('IndexedChunk: idx must be number')
  if (typeof obj.startLine !== 'number') throw new Error('IndexedChunk: startLine must be number')
  if (typeof obj.endLine !== 'number') throw new Error('IndexedChunk: endLine must be number')
  if (typeof obj.content !== 'string') throw new Error('IndexedChunk: content must be string')
  return {
    idx: obj.idx,
    startLine: obj.startLine,
    endLine: obj.endLine,
    content: obj.content,
  }
}
