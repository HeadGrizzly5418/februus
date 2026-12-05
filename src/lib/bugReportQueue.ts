/**
 * Очередь баг-репортов с offline-поддержкой.
 * Если сервер недоступен — репорты сохраняются в localStorage
 * и отправляются при следующем запуске приложения или при восстановлении сети.
 */
const Q_KEY = 'februus-bug-report-queue-v1'

export interface BugReportPayload {
  description: string
  email?: string
  screenshotBase64?: string | null
  agentLog?: string
  consoleState?: string
  appVersion?: string
  platform?: string
  createdAt: string
}

function readQueue(): BugReportPayload[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(Q_KEY)
    return raw ? (JSON.parse(raw) as BugReportPayload[]) : []
  } catch {
    return []
  }
}

function writeQueue(queue: BugReportPayload[]): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(Q_KEY, JSON.stringify(queue))
  } catch {
    // Trim if quota exceeded — drop oldest
    const trimmed = queue.slice(-5)
    try { localStorage.setItem(Q_KEY, JSON.stringify(trimmed)) } catch { /* give up */ }
  }
}

/** Отправить репорт сейчас или в очередь. */
export async function submitBugReport(
  payload: Omit<BugReportPayload, 'createdAt'>,
  apiUrl: string,
): Promise<{ ok: boolean; queued?: boolean; error?: string }> {
  const full: BugReportPayload = { ...payload, createdAt: new Date().toISOString() }

  try {
    const res = await fetch(`${apiUrl.replace(/\/+$/, '')}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description: full.description,
        email: full.email,
        screenshotBase64: full.screenshotBase64,
        agentLog: full.agentLog,
        consoleState: full.consoleState,
        appVersion: full.appVersion,
        platform: full.platform,
      }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'unknown' }))
      return { ok: false, error: err.error || `HTTP ${res.status}` }
    }
    return { ok: true }
  } catch (e) {
    // Offline — queue for later
    const queue = readQueue()
    if (queue.length < 20) {
      queue.push(full)
      writeQueue(queue)
    }
    return { ok: false, queued: true, error: e instanceof Error ? e.message : 'network' }
  }
}

/** Попытаться отправить ВСЕ отложенные репорты. */
export async function flushBugReportQueue(apiUrl: string): Promise<{ sent: number; failed: number }> {
  const queue = readQueue()
  if (queue.length === 0) return { sent: 0, failed: 0 }
  let sent = 0
  const remaining: BugReportPayload[] = []
  for (const report of queue) {
    try {
      const res = await fetch(`${apiUrl.replace(/\/+$/, '')}/api/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: report.description,
          email: report.email,
          screenshotBase64: report.screenshotBase64,
          agentLog: report.agentLog,
          consoleState: report.consoleState,
          appVersion: report.appVersion,
          platform: report.platform,
        }),
        signal: AbortSignal.timeout(15000),
      })
      if (res.ok) {
        sent++
      } else {
        remaining.push(report)
      }
    } catch {
      remaining.push(report)
    }
  }
  writeQueue(remaining)
  return { sent, failed: remaining.length }
}

export function getBugReportQueueSize(): number {
  return readQueue().length
}

export function clearBugReportQueue(): void {
  writeQueue([])
}
