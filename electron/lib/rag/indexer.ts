/**
 * RAG indexer — индексация проекта в `.februus/index.sqlite`.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { chunkText } from '../../../src/lib/rag/chunker'
import {
  openIndex,
  upsertFile,
  getFile,
  replaceChunks,
  searchChunks,
  type SearchResult,
} from './db'

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.februus',
  '.kiro',
  'dist',
  'dist-electron',
  'build',
  'out',
  'coverage',
  '__pycache__',
  '.venv',
  'target',
  '.next',
  '.cache',
  '.sharrowkin',
])

const TEXT_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.json',
  '.md',
  '.py',
  '.html',
  '.css',
  '.scss',
  '.yaml',
  '.yml',
  '.toml',
  '.rs',
  '.go',
  '.java',
  '.kt',
  '.sql',
  '.sh',
  '.ps1',
  '.vue',
  '.svelte',
])

const MAX_FILE_BYTES = 1024 * 1024
const MAX_FILES_PER_INDEX = 800

function fileHash(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 16)
}

async function listTextFiles(root: string): Promise<string[]> {
  const out: string[] = []
  async function walk(dir: string, depth = 0) {
    if (depth > 12 || out.length >= MAX_FILES_PER_INDEX) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (out.length >= MAX_FILES_PER_INDEX) return
      if (IGNORED_DIRS.has(e.name)) continue
      const full = path.join(dir, e.name)
      if (e.isDirectory()) await walk(full, depth + 1)
      else if (e.isFile()) {
        const ext = path.extname(e.name).toLowerCase()
        if (ext && !TEXT_EXTS.has(ext)) continue
        out.push(full)
      }
    }
  }
  await walk(root)
  return out
}

export async function ensureProjectIndex(projectRoot: string): Promise<{
  indexed: number
  skipped: number
}> {
  const db = openIndex(projectRoot)
  const files = await listTextFiles(projectRoot)
  let indexed = 0
  let skipped = 0

  for (const abs of files) {
    try {
      const stat = await fs.stat(abs)
      if (stat.size > MAX_FILE_BYTES) {
        skipped++
        continue
      }
      const rel = path.relative(projectRoot, abs).replace(/\\/g, '/')
      const prev = getFile(db, rel)
      const mtime = Math.floor(stat.mtimeMs)
      if (prev && prev.mtime === mtime && prev.size === stat.size) {
        skipped++
        continue
      }
      const content = await fs.readFile(abs, 'utf8')
      const hash = fileHash(content)
      if (prev && prev.hash === hash) {
        skipped++
        continue
      }
      const fileId = upsertFile(db, rel, mtime, stat.size, hash)
      const chunks = chunkText(content, 800, 80).map((c) => ({
        idx: c.idx,
        startLine: c.startLine,
        endLine: c.endLine,
        content: c.content,
      }))
      replaceChunks(db, fileId, chunks)
      indexed++
    } catch {
      skipped++
    }
  }

  db.close()
  return { indexed, skipped }
}

export function searchProjectIndex(
  projectRoot: string,
  query: string,
  topK = 12,
): SearchResult[] {
  const db = openIndex(projectRoot)
  try {
    return searchChunks(db, query, topK)
  } finally {
    db.close()
  }
}

export function ragHitsToSearchResults(
  hits: SearchResult[],
): { path: string; line: number; preview: string }[] {
  return hits.map((h) => ({
    path: h.path,
    line: h.start_line,
    preview: h.content.split('\n')[0]?.trim().slice(0, 200) ?? '',
  }))
}
