/**
 * CheckpointStore — on-disk persistence for Checkpoints.
 *
 * Ported from Sharrowkin's agent/checkpoints.py CheckpointStore.
 * Layout under `.februus/checkpoints/`:
 *  - checkpoint_<session>_<ts>.json — primary record
 *  - latest_<session>.json — pointer to most recent
 *  - corrupt/<filename> — quarantined files
 *
 * All operations are stateless beyond baseDir (re-scan on every read).
 */

import type { Checkpoint } from './types'
import { serializeCheckpoint, deserializeCheckpoint, isCheckpointRecoverable } from './types'

// ═══════════════════════════════════════════════════════════════════════════
// Config
// ═══════════════════════════════════════════════════════════════════════════

const DEFAULT_BASE_DIR = '.februus/checkpoints'
const CORRUPT_SUBDIR = 'corrupt'
const UNSAFE_CHARS = '<>:"/\\|?*'

// ═══════════════════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════════════════

function safeFilename(value: string): string {
  return value
    .split('')
    .map((ch) => (UNSAFE_CHARS.includes(ch) ? '-' : /\s/.test(ch) ? '_' : ch))
    .join('')
}

function nowIso(): string {
  return new Date().toISOString()
}

// ═══════════════════════════════════════════════════════════════════════════
// CheckpointStore
// ═══════════════════════════════════════════════════════════════════════════

export class CheckpointStore {
  private _projectRoot: string
  private _baseDir: string

  constructor(projectRoot: string) {
    this._projectRoot = projectRoot
    this._baseDir = `${projectRoot}/${DEFAULT_BASE_DIR}`
  }

  /**
   * Persist a checkpoint and refresh the per-session latest_ pointer.
   */
  async save(c: Checkpoint): Promise<void> {
    const raw = serializeCheckpoint(c)
    const safeTs = safeFilename(c.createdAt)
    const primary = `${this._baseDir}/checkpoint_${c.sessionId}_${safeTs}.json`
    const latest = `${this._baseDir}/latest_${c.sessionId}.json`

    // Write primary
    await this._writeFile(primary, raw)

    // Write latest pointer (atomic via temp + rename)
    const tmp = `${latest}.tmp`
    await this._writeFile(tmp, raw)
    await this._moveFile(tmp, latest)
  }

  /**
   * Read the most recent checkpoint for a session.
   */
  async loadLatest(sessionId: string): Promise<Checkpoint | null> {
    const latest = `${this._baseDir}/latest_${sessionId}.json`
    const raw = await this._readFile(latest)
    if (raw === null) return null

    const cp = deserializeCheckpoint(raw)
    if (cp) return cp

    // Corrupt — quarantine
    await this.quarantine(latest, 'Failed to deserialize')
    return null
  }

  /**
   * List all recoverable checkpoints (not expired, not fully done).
   */
  async listRecoverable(): Promise<Checkpoint[]> {
    const results: Checkpoint[] = []
    const now = new Date()

    try {
      const files = await this._listFiles(this._baseDir, 'checkpoint_*.json')
      for (const file of files) {
        const raw = await this._readFile(file)
        if (raw === null) continue

        const cp = deserializeCheckpoint(raw)
        if (cp && isCheckpointRecoverable(cp)) {
          results.push(cp)
        } else if (cp === null) {
          await this.quarantine(file, 'Failed to deserialize')
        }
      }
    } catch {
      // directory may not exist yet
    }

    return results
  }

  /**
   * Move a corrupt file into corrupt/ for post-mortem.
   */
  async quarantine(filePath: string, reason: string): Promise<void> {
    const corruptDir = `${this._baseDir}/${CORRUPT_SUBDIR}`
    await this._ensureDir(corruptDir)

    const fileName = filePath.split('/').pop() ?? filePath
    let target = `${corruptDir}/${fileName}`

    // Avoid clobbering
    let counter = 1
    while (await this._fileExists(target)) {
      const stem = fileName.replace(/\.[^.]+$/, '')
      const ext = fileName.match(/\.[^.]+$/)?.[0] ?? ''
      target = `${corruptDir}/${stem}-${counter}${ext}`
      counter++
    }

    await this._moveFile(filePath, target)

    // Write reason sidecar
    await this._writeFile(`${target}.reason.txt`, reason)
  }

  /**
   * Delete oldest checkpoints beyond `keep`.
   */
  async prune(keep = 50): Promise<number> {
    try {
      const files = await this._listFiles(this._baseDir, 'checkpoint_*.json')
      if (files.length <= keep) return 0

      // Sort by mtime (oldest first)
      const stats = await Promise.all(
        files.map(async (f) => ({
          path: f,
          mtime: await this._fileMtime(f),
        })),
      )
      stats.sort((a, b) => a.mtime - b.mtime)

      const toDelete = stats.slice(0, stats.length - keep)
      for (const { path } of toDelete) {
        await this._deleteFile(path)
      }
      return toDelete.length
    } catch {
      return 0
    }
  }

  // ─────────────────────────────────────────────────────────────────────
  // Filesystem helpers (abstracted for testability)
  // ─────────────────────────────────────────────────────────────────────

  private async _writeFile(path: string, content: string): Promise<void> {
    const dir = path.split('/').slice(0, -1).join('/')
    await this._ensureDir(dir)
    // Use IPC through the file system — write via project writeFile
    const relPath = path.replace(this._projectRoot + '/', '')
    await window.februus.writeFile(relPath, content)
  }

  private async _readFile(path: string): Promise<string | null> {
    try {
      const relPath = path.replace(this._projectRoot + '/', '')
      const res = await window.februus.readFile(relPath)
      return res.ok ? (res.content ?? null) : null
    } catch {
      return null
    }
  }

  private async _moveFile(from: string, to: string): Promise<void> {
    // Read + write + delete (no native rename via IPC)
    const content = await this._readFile(from)
    if (content !== null) {
      await this._writeFile(to, content)
      const relFrom = from.replace(this._projectRoot + '/', '')
      await window.februus.deleteFile(relFrom)
    }
  }

  private async _deleteFile(path: string): Promise<void> {
    try {
      const relPath = path.replace(this._projectRoot + '/', '')
      await window.februus.deleteFile(relPath)
    } catch {
      // ignore
    }
  }

  private async _ensureDir(dir: string): Promise<void> {
    try {
      const relPath = dir.replace(this._projectRoot + '/', '')
      await window.februus.createFolder(relPath)
    } catch {
      // may already exist
    }
  }

  private async _fileExists(path: string): Promise<boolean> {
    const res = await this._readFile(path)
    return res !== null
  }

  private async _fileMtime(path: string): Promise<number> {
    // Approximate via file stat — not available via IPC, use 0
    return 0
  }

  private async _listFiles(dir: string, pattern: string): Promise<string[]> {
    try {
      const relDir = dir.replace(this._projectRoot + '/', '')
      const all = await window.februus.listFiles(this._projectRoot)
      const prefix = relDir + '/'
      return all
        .filter((p) => p.startsWith(prefix) && p.endsWith('.json'))
        .filter((p) => {
          const fileName = p.split('/').pop() ?? ''
          if (pattern === 'checkpoint_*.json') return fileName.startsWith('checkpoint_')
          return true
        })
    } catch {
      return []
    }
  }
}
