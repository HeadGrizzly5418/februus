/**
 * EventLog — append-only JSONL persistence for cold session resume.
 *
 * Ported from Sharrowkin's session_registry.py. Events are written to
 * `.februus/events/<session>.jsonl` line-by-line. On resume, the log
 * is replayed to rebuild the event buffer.
 *
 * Combined with the EventRingBuffer (warm), this provides:
 *  - Warm resume: replay from in-memory ring buffer (fast)
 *  - Cold resume: replay from JSONL file (survives restart)
 */

import type { AgentEvent } from '../eventSchema'

// ═══════════════════════════════════════════════════════════════════════════
// Config
// ═══════════════════════════════════════════════════════════════════════════

const EVENT_LOG_DIR = '.februus/events'
const MAX_EVENTS_PER_SESSION = 5000

// ═══════════════════════════════════════════════════════════════════════════
// EventLog
// ═══════════════════════════════════════════════════════════════════════════

export class EventLog {
  private _projectRoot: string
  private _sessionId: string
  private _buffer: string[] = []
  private _flushTimer: ReturnType<typeof setTimeout> | null = null
  private _eventCount = 0

  constructor(projectRoot: string, sessionId: string) {
    this._projectRoot = projectRoot
    this._sessionId = sessionId
  }

  private get _logPath(): string {
    return `${this._projectRoot}/${EVENT_LOG_DIR}/${this._sessionId}.jsonl`
  }

  /**
   * Append an event to the log. Batches writes for performance.
   */
  append(event: AgentEvent): void {
    if (this._eventCount >= MAX_EVENTS_PER_SESSION) return

    this._buffer.push(JSON.stringify(event))
    this._eventCount++

    // Flush every 10 events or 5 seconds
    if (this._buffer.length >= 10) {
      this.flush()
    } else if (!this._flushTimer) {
      this._flushTimer = setTimeout(() => this.flush(), 5000)
    }
  }

  /**
   * Flush buffered events to disk.
   */
  async flush(): Promise<void> {
    if (this._buffer.length === 0) return
    if (this._flushTimer) {
      clearTimeout(this._flushTimer)
      this._flushTimer = null
    }

    const lines = this._buffer.join('\n') + '\n'
    this._buffer = []

    try {
      const dir = `${this._projectRoot}/${EVENT_LOG_DIR}`
      await window.februus.createFolder(dir)
      const relPath = this._logPath.replace(this._projectRoot + '/', '')
      // Append via read + write (no native append via IPC)
      const existing = await window.februus.readFile(relPath)
      const content = existing.ok ? (existing.content ?? '') : ''
      await window.februus.writeFile(relPath, content + lines)
    } catch {
      // best-effort
    }
  }

  /**
   * Replay all events from disk.
   */
  async replay(): Promise<AgentEvent[]> {
    try {
      const relPath = this._logPath.replace(this._projectRoot + '/', '')
      const res = await window.februus.readFile(relPath)
      if (!res.ok || !res.content) return []

      const events: AgentEvent[] = []
      const lines = res.content.split('\n').filter((l) => l.trim())
      for (const line of lines) {
        try {
          const event = JSON.parse(line) as AgentEvent
          if (event.type && event.sessionId) {
            events.push(event)
          }
        } catch {
          // skip malformed lines
        }
      }
      return events
    } catch {
      return []
    }
  }

  /**
   * Get the last N events from the log.
   */
  async last(n: number): Promise<AgentEvent[]> {
    const all = await this.replay()
    return all.slice(-n)
  }

  /**
   * Get the highest seq in the log.
   */
  async lastSeq(): Promise<number> {
    const events = await this.replay()
    return events.length > 0
      ? Math.max(...events.map((e) => e.seq ?? 0))
      : -1
  }

  /**
   * Delete the log file.
   */
  async clear(): Promise<void> {
    try {
      const relPath = this._logPath.replace(this._projectRoot + '/', '')
      await window.februus.deleteFile(relPath)
    } catch {
      // ignore
    }
    this._buffer = []
    this._eventCount = 0
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Session Registry — manages event logs and checkpoint state
// ═══════════════════════════════════════════════════════════════════════════

export class SessionRegistry {
  private _projectRoot: string
  private _logs = new Map<string, EventLog>()

  constructor(projectRoot: string) {
    this._projectRoot = projectRoot
  }

  /**
   * Get or create an EventLog for a session.
   */
  getLog(sessionId: string): EventLog {
    let log = this._logs.get(sessionId)
    if (!log) {
      log = new EventLog(this._projectRoot, sessionId)
      this._logs.set(sessionId, log)
    }
    return log
  }

  /**
   * Resume a session: replay events from disk + merge with warm buffer.
   */
  async resume(
    sessionId: string,
    warmBuffer: AgentEvent[],
  ): Promise<AgentEvent[]> {
    const log = this.getLog(sessionId)
    const coldEvents = await log.replay()
    const warmSeqs = new Set(warmBuffer.map((e) => e.seq))

    // Merge: cold events not already in warm buffer
    const merged = [
      ...coldEvents.filter((e) => !warmSeqs.has(e.seq)),
      ...warmBuffer,
    ]
    merged.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))

    return merged
  }

  /**
   * Flush all session logs.
   */
  async flushAll(): Promise<void> {
    const promises = [...this._logs.values()].map((log) => log.flush())
    await Promise.all(promises)
  }

  /**
   * Cleanup expired sessions (older than 4 hours).
   */
  async cleanup(): Promise<void> {
    // Best-effort — check each log's last event timestamp
    for (const [sessionId, log] of this._logs) {
      const events = await log.last(1)
      if (events.length > 0) {
        const lastEvent = events[0]
        const age = Date.now() - new Date(lastEvent.ts).getTime()
        if (age > 4 * 60 * 60 * 1000) {
          await log.clear()
          this._logs.delete(sessionId)
        }
      }
    }
  }
}
