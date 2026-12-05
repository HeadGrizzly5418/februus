import {
  ensureNotificationPermission,
  showOsNotification,
} from './osNotification'

/**
 * Smart Break Reminder.
 *
 * Tracks real user activity (mousemove / mousedown / keydown) inside the
 * Februus window. While active, increments today's "active seconds" counter.
 * When the user is idle longer than `IDLE_THRESHOLD_MS`, the timer pauses.
 *
 * After every `WORK_INTERVAL_MS` of *cumulative active* time we emit a
 * `break-reminder` event so the UI can show a notification.
 *
 * History is persisted as a per-day map (YYYY-MM-DD → seconds) under
 * `februus-break-history-v1`, capped to the last 30 days.
 */

const LS_HISTORY = 'februus-break-history-v1'
const LS_LAST_BREAK = 'februus-break-last-v1'
const LS_CUMULATIVE = 'februus-break-cumulative-v1'
const LS_SNOOZE_UNTIL = 'februus-break-snooze-v1'

export interface BreakSettings {
  workIntervalMin: number   // emit reminder after N minutes of active work
  breakDurationMin: number  // suggested rest length
  idleThresholdSec: number  // idle gap after which we stop counting
  soundEnabled: boolean
}

export const DEFAULT_BREAK_SETTINGS: BreakSettings = {
  workIntervalMin: 50,
  breakDurationMin: 8,
  idleThresholdSec: 60,
  soundEnabled: true,
}

const LS_SETTINGS = 'februus-break-settings-v1'

export function loadBreakSettings(): BreakSettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_BREAK_SETTINGS }
  try {
    const raw = localStorage.getItem(LS_SETTINGS)
    if (!raw) return { ...DEFAULT_BREAK_SETTINGS }
    return { ...DEFAULT_BREAK_SETTINGS, ...JSON.parse(raw) }
  } catch {
    return { ...DEFAULT_BREAK_SETTINGS }
  }
}
export function saveBreakSettings(s: BreakSettings): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(s))
  } catch {
    /* ignore */
  }
}

/** Show OS notification (Electron main process — works when renderer permissions blocked). */
export async function showBreakNotification(title: string, body: string): Promise<void> {
  await showOsNotification(title, body)
}

export async function ensureBreakNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  return ensureNotificationPermission()
}

// ─── Daily history ───
type HistoryMap = Record<string, number> // 'YYYY-MM-DD' → seconds

function todayKey(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}

export function loadHistory(): HistoryMap {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(LS_HISTORY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as HistoryMap
    return typeof parsed === 'object' && parsed ? parsed : {}
  } catch {
    return {}
  }
}

function saveHistory(h: HistoryMap): void {
  if (typeof localStorage === 'undefined') return
  // Trim to last 30 days
  const keys = Object.keys(h).sort().slice(-30)
  const trimmed: HistoryMap = {}
  for (const k of keys) trimmed[k] = h[k]
  try {
    localStorage.setItem(LS_HISTORY, JSON.stringify(trimmed))
  } catch {
    /* ignore */
  }
}

export function getTodaySeconds(): number {
  return loadHistory()[todayKey()] ?? 0
}

/** Returns the last 7 days (oldest first) as { date, seconds }. */
export function getLast7Days(): { date: string; seconds: number; label: string }[] {
  const h = loadHistory()
  const out: { date: string; seconds: number; label: string }[] = []
  const dayLabels = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
  for (let i = 6; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const key = todayKey(d)
    out.push({ date: key, seconds: h[key] ?? 0, label: dayLabels[d.getDay()] })
  }
  return out
}

// ─── Engine ───

type Listener = () => void

class BreakEngine {
  private running = false
  private lastActivityMs = Date.now()
  private cumulativeMs = 0      // active milliseconds since last break event
  private snoozeUntilMs = 0
  private tickerId: ReturnType<typeof setInterval> | null = null
  private listenersBreak: Set<Listener> = new Set()
  private listenersTick: Set<Listener> = new Set()
  private lastBreakAt = 0
  private settings: BreakSettings = loadBreakSettings()

  // Activity sources
  private onActivity = () => { this.lastActivityMs = Date.now() }

  start(): void {
    if (this.running) return
    this.running = true
    this.lastActivityMs = Date.now()
    this.lastBreakAt = Number(localStorage.getItem(LS_LAST_BREAK) || 0) || Date.now()
    this.snoozeUntilMs = Number(localStorage.getItem(LS_SNOOZE_UNTIL) || 0) || 0
    if (this.snoozeUntilMs > 0 && this.snoozeUntilMs <= Date.now()) {
      this.snoozeUntilMs = 0
      try {
        localStorage.removeItem(LS_SNOOZE_UNTIL)
      } catch { /* ignore */ }
    }
    const saved = Number(localStorage.getItem(LS_CUMULATIVE) || 0)
    this.cumulativeMs = Number.isFinite(saved) && saved > 0 ? saved : 0
    window.addEventListener('mousemove', this.onActivity, { passive: true })
    window.addEventListener('mousedown', this.onActivity, { passive: true })
    window.addEventListener('keydown', this.onActivity, { passive: true })
    window.addEventListener('wheel', this.onActivity, { passive: true })
    window.addEventListener('focus', this.onActivity, { passive: true })
    document.addEventListener('visibilitychange', this.onVisibility)
    this.tickerId = setInterval(() => this.tick(), 5000)
  }

  private onVisibility = () => {
    if (document.visibilityState === 'visible') this.lastActivityMs = Date.now()
  }

  stop(): void {
    if (!this.running) return
    this.persistCumulative()
    this.running = false
    window.removeEventListener('mousemove', this.onActivity)
    window.removeEventListener('mousedown', this.onActivity)
    window.removeEventListener('keydown', this.onActivity)
    window.removeEventListener('wheel', this.onActivity)
    window.removeEventListener('focus', this.onActivity)
    document.removeEventListener('visibilitychange', this.onVisibility)
    if (this.tickerId) clearInterval(this.tickerId)
    this.tickerId = null
  }

  refreshSettings(): void {
    this.settings = loadBreakSettings()
  }

  private persistCumulative(): void {
    try {
      localStorage.setItem(LS_CUMULATIVE, String(this.cumulativeMs))
    } catch { /* ignore */ }
  }

  private emitBreak(): void {
    const now = Date.now()
    this.cumulativeMs = 0
    this.persistCumulative()
    this.lastBreakAt = now
    try {
      localStorage.setItem(LS_LAST_BREAK, String(now))
    } catch { /* ignore */ }
    for (const l of this.listenersBreak) l()
  }

  private tick(): void {
    const now = Date.now()

    // Snooze ended — fire reminder now.
    if (this.snoozeUntilMs > 0 && now >= this.snoozeUntilMs) {
      this.snoozeUntilMs = 0
      try {
        localStorage.removeItem(LS_SNOOZE_UNTIL)
      } catch { /* ignore */ }
      for (const l of this.listenersTick) l()
      this.emitBreak()
      return
    }

    if (this.snoozeUntilMs > now) {
      for (const l of this.listenersTick) l()
      return
    }

    const idleMs = now - this.lastActivityMs
    const idleThresholdMs = this.settings.idleThresholdSec * 1000
    if (idleMs < idleThresholdMs) {
      // Active — count this 5s slice.
      this.cumulativeMs += 5000
      this.persistCumulative()
      const h = loadHistory()
      const k = todayKey()
      h[k] = (h[k] ?? 0) + 5
      saveHistory(h)
    }
    for (const l of this.listenersTick) l()
    const workMs = this.settings.workIntervalMin * 60 * 1000
    if (this.cumulativeMs >= workMs) {
      this.emitBreak()
    }
  }

  /** Manual reset — e.g. when the user dismisses a reminder or starts a break. */
  resetCumulative(): void {
    this.cumulativeMs = 0
    this.snoozeUntilMs = 0
    this.persistCumulative()
    this.lastBreakAt = Date.now()
    try {
      localStorage.setItem(LS_LAST_BREAK, String(this.lastBreakAt))
      localStorage.removeItem(LS_SNOOZE_UNTIL)
    } catch { /* ignore */ }
  }

  /** «Через N мин» — показать напоминание снова через N минут. */
  snooze(minutes: number): void {
    this.snoozeUntilMs = Date.now() + minutes * 60 * 1000
    this.cumulativeMs = 0
    this.persistCumulative()
    try {
      localStorage.setItem(LS_SNOOZE_UNTIL, String(this.snoozeUntilMs))
    } catch { /* ignore */ }
  }

  /** Settings UI: проверить карточку и OS-уведомление без ожидания интервала. */
  triggerTestBreak(): void {
    this.emitBreak()
  }

  getCumulativeSec(): number {
    return Math.floor(this.cumulativeMs / 1000)
  }

  getSnoozeRemainingSec(): number {
    if (this.snoozeUntilMs <= Date.now()) return 0
    return Math.ceil((this.snoozeUntilMs - Date.now()) / 1000)
  }

  getSettings(): BreakSettings {
    return this.settings
  }

  onBreak(fn: Listener): () => void {
    this.listenersBreak.add(fn)
    return () => this.listenersBreak.delete(fn)
  }
  onTick(fn: Listener): () => void {
    this.listenersTick.add(fn)
    return () => this.listenersTick.delete(fn)
  }
}

export const breakEngine = new BreakEngine()
