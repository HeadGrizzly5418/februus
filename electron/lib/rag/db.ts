/**
 * RAG SQLite schema и обвязка better-sqlite3.
 *
 * Requirements 3.3
 *
 * Схема:
 *  - `files`      — метаданные файлов (path, mtime, size, hash).
 *  - `chunks`     — чанки текста (file_id, idx, start_line, end_line, content).
 *  - `chunks_fts` — FTS5 индекс по content для полнотекстового поиска.
 *
 * Расположение: `<projectRoot>/.februus/index.sqlite`
 */

import Database from 'better-sqlite3'
import path from 'node:path'
import fs from 'node:fs'

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS files (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  path    TEXT    NOT NULL UNIQUE,
  mtime   INTEGER NOT NULL DEFAULT 0,
  size    INTEGER NOT NULL DEFAULT 0,
  hash    TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS chunks (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id    INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  idx        INTEGER NOT NULL,
  start_line INTEGER NOT NULL,
  end_line   INTEGER NOT NULL,
  content    TEXT    NOT NULL,
  UNIQUE(file_id, idx)
);

CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
  content,
  content='chunks',
  content_rowid='id'
);

-- Triggers to keep FTS in sync.
CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN
  INSERT INTO chunks_fts(rowid, content) VALUES (new.id, new.content);
END;

CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN
  INSERT INTO chunks_fts(chunks_fts, rowid, content) VALUES ('delete', old.id, old.content);
END;

CREATE TRIGGER IF NOT EXISTS chunks_au AFTER UPDATE ON chunks BEGIN
  INSERT INTO chunks_fts(chunks_fts, rowid, content) VALUES ('delete', old.id, old.content);
  INSERT INTO chunks_fts(rowid, content) VALUES (new.id, new.content);
END;
`

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export type RAGDatabase = Database.Database

/**
 * Opens (or creates) the SQLite index at `<projectRoot>/.februus/index.sqlite`.
 * Creates the schema if it doesn't exist yet.
 */
export function openIndex(projectRoot: string): RAGDatabase {
  const dir = path.join(projectRoot, '.februus')
  fs.mkdirSync(dir, { recursive: true })
  const dbPath = path.join(dir, 'index.sqlite')
  const db = new Database(dbPath)
  db.exec(SCHEMA)
  return db
}

// ---------------------------------------------------------------------------
// File operations
// ---------------------------------------------------------------------------

export interface FileRecord {
  id: number
  path: string
  mtime: number
  size: number
  hash: string
}

export function upsertFile(
  db: RAGDatabase,
  filePath: string,
  mtime: number,
  size: number,
  hash: string,
): number {
  const existing = db
    .prepare('SELECT id FROM files WHERE path = ?')
    .get(filePath) as { id: number } | undefined

  if (existing) {
    db.prepare('UPDATE files SET mtime = ?, size = ?, hash = ? WHERE id = ?').run(
      mtime,
      size,
      hash,
      existing.id,
    )
    return existing.id
  }

  const result = db
    .prepare('INSERT INTO files (path, mtime, size, hash) VALUES (?, ?, ?, ?)')
    .run(filePath, mtime, size, hash)
  return result.lastInsertRowid as number
}

export function getFile(db: RAGDatabase, filePath: string): FileRecord | null {
  return (
    (db.prepare('SELECT * FROM files WHERE path = ?').get(filePath) as FileRecord | undefined) ??
    null
  )
}

export function deleteFile(db: RAGDatabase, filePath: string): void {
  db.prepare('DELETE FROM files WHERE path = ?').run(filePath)
}

// ---------------------------------------------------------------------------
// Chunk operations
// ---------------------------------------------------------------------------

export interface ChunkRecord {
  id: number
  file_id: number
  idx: number
  start_line: number
  end_line: number
  content: string
}

export function replaceChunks(
  db: RAGDatabase,
  fileId: number,
  chunks: Array<{ idx: number; startLine: number; endLine: number; content: string }>,
): void {
  db.prepare('DELETE FROM chunks WHERE file_id = ?').run(fileId)
  const insert = db.prepare(
    'INSERT INTO chunks (file_id, idx, start_line, end_line, content) VALUES (?, ?, ?, ?, ?)',
  )
  const insertMany = db.transaction(
    (rows: Array<{ idx: number; startLine: number; endLine: number; content: string }>) => {
      for (const row of rows) {
        insert.run(fileId, row.idx, row.startLine, row.endLine, row.content)
      }
    },
  )
  insertMany(chunks)
}

// ---------------------------------------------------------------------------
// FTS search
// ---------------------------------------------------------------------------

export interface SearchResult {
  path: string
  idx: number
  start_line: number
  end_line: number
  content: string
  rank: number
}

export function searchChunks(
  db: RAGDatabase,
  query: string,
  topK = 8,
): SearchResult[] {
  if (!query.trim()) return []
  try {
    const rows = db
      .prepare(
        `SELECT f.path, c.idx, c.start_line, c.end_line, c.content, rank
         FROM chunks_fts
         JOIN chunks c ON chunks_fts.rowid = c.id
         JOIN files f ON c.file_id = f.id
         WHERE chunks_fts MATCH ?
         ORDER BY rank
         LIMIT ?`,
      )
      .all(query, topK) as SearchResult[]
    return rows
  } catch {
    return []
  }
}
