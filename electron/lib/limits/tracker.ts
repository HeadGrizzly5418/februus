/**
 * Limit_Tracker — in-memory счётчики + персистентность + midnight reset.
 *
 * Requirements 7.1, 7.2, 7.5, 7.6, 7.7
 *
 * Ключ модели: `${provider}::${model}`
 * Файл: `<userData>/limits.json`
 * Атомарная запись: `limits.json.tmp` → rename.
 * Corruption recovery: повреждённая запись обнуляется, пишется audit-событие.
 * Midnight reset: `resetIfNewDay(now)` вызывается при старте, на каждом
 * `isExhausted`/`increment` и через `setInterval(60_000)`.
 */

import { app } from 'electron'
import path from 'node:path'
import fs from 'node:fs/promises'
import type { ModelLimitEntry, LimitsSnapshot } from '../../../src/types/limits'
import { appendAuditEvent } from '../audit/log'

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const models = new Map<string, ModelLimitEntry>()
let resetTimer: ReturnType<typeof setInterval> | null = null

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function limitsFilePath(): string {
  return path.join(app.getPath('userData'), 'limits.json')
}

function todayLocal(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function emptyEntry(): ModelLimitEntry {
  return { date: todayLocal(), count: 0, exhausted: false }
}

// ---------------------------------------------------------------------------
// Midnight reset
// ---------------------------------------------------------------------------

export function resetIfNewDay(now: Date = new Date()): void {
  const today = (() => {
    const y = now.getFullYear()
    const m = String(now.getMonth() + 1).padStart(2, '0')
    const d = String(now.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  })()

  for (const [key, entry] of models.entries()) {
    if (entry.date !== today) {
      models.set(key, { date: today, count: 0, exhausted: false })
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function isExhausted(modelKey: string): boolean {
  resetIfNewDay()
  return models.get(modelKey)?.exhausted ?? false
}

export function increment(modelKey: string, limit?: number): void {
  resetIfNewDay()
  const entry = models.get(modelKey) ?? emptyEntry()
  entry.count += 1
  if (limit !== undefined && entry.count >= limit) {
    entry.exhausted = true
  }
  models.set(modelKey, entry)
}

export function markExhausted(modelKey: string): void {
  resetIfNewDay()
  const entry = models.get(modelKey) ?? emptyEntry()
  entry.exhausted = true
  models.set(modelKey, entry)
}

export function getEntry(modelKey: string): ModelLimitEntry {
  resetIfNewDay()
  return models.get(modelKey) ?? emptyEntry()
}

export function snapshot(): LimitsSnapshot {
  const result: Record<string, ModelLimitEntry> = {}
  for (const [k, v] of models.entries()) {
    result[k] = { ...v }
  }
  return { version: 1, models: result }
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export async function save(): Promise<void> {
  const fp = limitsFilePath()
  const tmp = `${fp}.tmp`
  await fs.mkdir(path.dirname(fp), { recursive: true })
  await fs.writeFile(tmp, JSON.stringify(snapshot()), 'utf8')
  await fs.rename(tmp, fp)
}

export async function load(): Promise<void> {
  const fp = limitsFilePath()
  try {
    const raw = await fs.readFile(fp, 'utf8')
    const parsed = JSON.parse(raw) as unknown
    if (
      parsed === null ||
      typeof parsed !== 'object' ||
      (parsed as LimitsSnapshot).version !== 1 ||
      typeof (parsed as LimitsSnapshot).models !== 'object'
    ) {
      return
    }
    const snap = parsed as LimitsSnapshot
    const today = todayLocal()
    for (const [key, entry] of Object.entries(snap.models)) {
      if (
        typeof entry.date !== 'string' ||
        typeof entry.count !== 'number' ||
        typeof entry.exhausted !== 'boolean'
      ) {
        // Corrupted entry — reset and audit.
        models.set(key, emptyEntry())
        appendAuditEvent({
          ts: Date.now(),
          kind: 'limit',
          model: key,
          action: 'corrupted',
        }).catch(() => {})
        continue
      }
      // Reset if stale date.
      if (entry.date !== today) {
        models.set(key, { date: today, count: 0, exhausted: false })
      } else {
        models.set(key, { ...entry })
      }
    }
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      // File exists but is corrupt — start fresh.
      models.clear()
    }
  }
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

export async function start(): Promise<void> {
  await load()
  resetIfNewDay()
  if (resetTimer) clearInterval(resetTimer)
  resetTimer = setInterval(() => resetIfNewDay(), 60_000)
}

export function stop(): void {
  if (resetTimer) {
    clearInterval(resetTimer)
    resetTimer = null
  }
}

// ---------------------------------------------------------------------------
// IPC registration (called from main.ts)
// ---------------------------------------------------------------------------

export function registerLimitsIPC(): void {
  const { ipcMain } = require('electron') as typeof import('electron')

  ipcMain.handle('limits:get', (_e: unknown, modelKey: string) => {
    return { ok: true, entry: getEntry(modelKey) }
  })

  ipcMain.handle('limits:increment', async (_e: unknown, modelKey: string, limit?: number) => {
    increment(modelKey, limit)
    await save().catch(() => {})
    return { ok: true }
  })

  ipcMain.handle('limits:markExhausted', async (_e: unknown, modelKey: string) => {
    markExhausted(modelKey)
    await save().catch(() => {})
    return { ok: true }
  })

  ipcMain.handle('limits:snapshot', () => {
    return { ok: true, snapshot: snapshot() }
  })
}
