const recentOpens = new Map<string, number>()
const OPEN_DEDUPE_MS = 90_000

export function resetOpenUrlDedupeForTests(): void {
  recentOpens.clear()
}

/** Safe http(s) URLs for shell.openExternal and agent open_url tool. */

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:'])

/** Normalize user/agent input to a safe absolute http(s) URL, or null. */
export function normalizeOpenUrl(input: string): string | null {
  const raw = input.trim()
  if (!raw) return null
  try {
    const withProto = /^[\w+.-]+:\/\//i.test(raw) ? raw : `http://${raw}`
    const u = new URL(withProto)
    if (!ALLOWED_PROTOCOLS.has(u.protocol)) return null
    if (u.username || u.password) return null
    return u.href
  } catch {
    return null
  }
}

const DEV_URL_RE =
  /(?:https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/[^\s<>"']*)?|(?:Local:\s*)(https?:\/\/[^\s<>"']+))/gi

/** Extract dev-server URLs from terminal output (Vite, Flask, etc.). */
export function extractDevServerUrls(text: string): string[] {
  const found = new Set<string>()
  for (const m of text.matchAll(DEV_URL_RE)) {
    const raw = (m[1] ?? m[0]).replace(/^Local:\s*/i, '').trim()
    const normalized = normalizeOpenUrl(raw)
    if (normalized) found.add(normalized)
  }
  return [...found]
}

export function formatPreviewHint(urls: string[]): string {
  if (urls.length === 0) return ''
  const list = urls.join(', ')
  return `[preview] Dev server: ${list} — open_url чтобы открыть в браузере.`
}

export async function openUrlInBrowser(
  url: string,
): Promise<{ ok: boolean; error?: string; skipped?: boolean }> {
  const normalized = normalizeOpenUrl(url)
  if (!normalized) return { ok: false, error: 'Недопустимый URL (только http/https).' }
  const last = recentOpens.get(normalized) ?? 0
  if (Date.now() - last < OPEN_DEDUPE_MS) {
    return { ok: true, skipped: true }
  }
  if (!window.februus?.shell?.openExternal) {
    return { ok: false, error: 'shell.openExternal недоступен.' }
  }
  const res = await window.februus.shell.openExternal(normalized)
  if (res.ok) recentOpens.set(normalized, Date.now())
  return res
}
