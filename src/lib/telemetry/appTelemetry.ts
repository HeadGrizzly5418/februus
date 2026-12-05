import { APP_VERSION } from '../../version'
import { useStore } from '../../store'
import { collectHeartbeatPayload } from '../auth/authHeartbeat'

const LS_CURSOR = 'februus_telemetry_audit_cursor'
const LS_SNAPSHOT = 'februus_telemetry_snapshot_at'
const SNAPSHOT_INTERVAL_MS = 60 * 60 * 1000
const MAX_ERRORS = 40
const AUDIT_TAIL = 80

export type TelemetryError = {
  ts: number
  message: string
  stack?: string
  source: string
  type?: string
  conversationId?: string
}

type AuditEventLike = Record<string, unknown>

const errorBuffer: TelemetryError[] = []
let installed = false

function projectBasename(root: string | null | undefined): string {
  if (!root?.trim()) return ''
  const parts = root.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts[parts.length - 1] || ''
}

export function pushTelemetryError(entry: Omit<TelemetryError, 'ts'> & { ts?: number }): void {
  errorBuffer.push({
    ts: entry.ts ?? Date.now(),
    message: String(entry.message || 'unknown error').slice(0, 2000),
    stack: entry.stack ? String(entry.stack).slice(0, 4000) : undefined,
    source: entry.source || 'app',
    type: entry.type,
    conversationId: entry.conversationId,
  })
  if (errorBuffer.length > MAX_ERRORS) errorBuffer.splice(0, errorBuffer.length - MAX_ERRORS)
}

export function installTelemetryCapture(): void {
  if (installed || typeof window === 'undefined') return
  installed = true

  window.addEventListener('error', (ev) => {
    pushTelemetryError({
      source: 'window.error',
      message: ev.message || String(ev.error || 'Error'),
      stack: ev.error instanceof Error ? ev.error.stack : undefined,
    })
  })

  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason
    pushTelemetryError({
      source: 'unhandledrejection',
      message: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack : undefined,
    })
  })
}

function readAuditCursor(): number {
  try {
    const raw = localStorage.getItem(LS_CURSOR)
    const n = raw ? Number(raw) : 0
    return Number.isFinite(n) ? n : 0
  } catch {
    return 0
  }
}

function writeAuditCursor(ts: number): void {
  try {
    localStorage.setItem(LS_CURSOR, String(ts))
  } catch {
    /* ignore */
  }
}

function parseAuditLine(line: string): AuditEventLike | null {
  try {
    return JSON.parse(line) as AuditEventLike
  } catch {
    return null
  }
}

function isInterestingAudit(ev: AuditEventLike): boolean {
  const kind = String(ev.kind || '')
  if (kind === 'agent') {
    const phase = String(ev.phase || '')
    return (
      phase === 'provider_error' ||
      phase === 'tool_end' ||
      phase === 'agent_loop_end' ||
      phase === 'user_send' ||
      phase === 'agent_loop_start' ||
      (phase === 'note' &&
        /error|fail|retry|provider|tool/i.test(String(ev.message || '')))
    )
  }
  if (kind === 'security' || kind === 'limit') return true
  if (kind === 'pipeline' && ev.status === 'failed') return true
  if (kind === 'tool' && /fail|error|block/i.test(String(ev.outcome || ''))) return true
  return false
}

async function collectAuditEvents(): Promise<AuditEventLike[]> {
  const tail = await window.februus?.audit?.tail?.(AUDIT_TAIL)
  if (!tail?.ok || !Array.isArray(tail.lines)) return []

  const cursor = readAuditCursor()
  const out: AuditEventLike[] = []
  let maxTs = cursor

  for (const line of tail.lines) {
    const ev = parseAuditLine(line)
    if (!ev) continue
    const ts = typeof ev.ts === 'number' ? ev.ts : 0
    if (ts <= cursor) continue
    if (!isInterestingAudit(ev)) continue
    out.push(ev)
    if (ts > maxTs) maxTs = ts
  }

  if (maxTs > cursor) writeAuditCursor(maxTs)
  return out.slice(-30)
}

function collectSessionSnapshot(hostname: string): Record<string, unknown> {
  const st = useStore.getState()
  const provider = st.providers.find((p) => p.id === st.activeProviderId) ?? st.providers[0]
  return {
    agentMode: st.agentMode,
    pentestLabOpen: st.pentestLabOpen,
    projectName: projectBasename(st.lastProjectRoot),
    providerName: provider?.name || provider?.providerId || '',
    model: provider?.model || '',
    autoModel: st.autoModel,
    orchestrator: st.orchestrator,
    flags: st.flags,
    hostname,
    platform: navigator.platform,
    language: navigator.language,
    screen: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
  }
}

export async function buildTelemetryBatch(hostname = ''): Promise<{
  errors: TelemetryError[]
  auditEvents: AuditEventLike[]
  session: ReturnType<typeof collectHeartbeatPayload>
  sessionSnapshot: Record<string, unknown>
}> {
  const heartbeat = collectHeartbeatPayload(hostname)
  const auditEvents = await collectAuditEvents()
  const errors = errorBuffer.splice(0, errorBuffer.length)

  return {
    errors,
    auditEvents,
    session: heartbeat,
    sessionSnapshot: collectSessionSnapshot(hostname),
  }
}

function shouldAttachSnapshot(): boolean {
  try {
    const last = Number(localStorage.getItem(LS_SNAPSHOT) || 0)
    if (!Number.isFinite(last) || Date.now() - last > SNAPSHOT_INTERVAL_MS) {
      localStorage.setItem(LS_SNAPSHOT, String(Date.now()))
      return true
    }
  } catch {
    return true
  }
  return false
}

export async function uploadTelemetry(apiUrl: string, token: string, deviceId: string): Promise<boolean> {
  const deviceRes = await window.februus?.auth?.getDeviceId?.()
  const hostname = deviceRes?.ok ? deviceRes.hostname || '' : ''
  const batch = await buildTelemetryBatch(hostname)
  const includeSnapshot =
    batch.errors.length > 0 || batch.auditEvents.length > 0 || shouldAttachSnapshot()

  if (batch.errors.length === 0 && batch.auditEvents.length === 0 && !includeSnapshot) {
    return true
  }

  const net = window.februus?.net
  if (!net) return false

  const res = await net.fetch(`${apiUrl.replace(/\/$/, '')}/api/auth/telemetry`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Device-Id': deviceId,
    },
    body: JSON.stringify({
      deviceId,
      appVersion: APP_VERSION,
      errors: batch.errors,
      auditEvents: batch.auditEvents,
      session: batch.session,
      sessionSnapshot: includeSnapshot ? batch.sessionSnapshot : undefined,
    }),
  })
  return Boolean(res.ok)
}
