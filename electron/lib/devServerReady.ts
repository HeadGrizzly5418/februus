/**
 * Ожидание ответа Vite dev server перед loadURL в Electron.
 * При сборке main/preload (~10–15 с) HTTP-сервер может временно не принимать соединения.
 */

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function waitForDevServer(
  baseUrl: string,
  opts?: { timeoutMs?: number; log?: (msg: string) => void },
): Promise<void> {
  const origin = baseUrl.replace(/\/$/, '').split('?')[0]
  const timeoutMs = opts?.timeoutMs ?? 120_000
  const log = opts?.log ?? (() => {})
  const deadline = Date.now() + timeoutMs
  let delay = 250
  let attempt = 0

  while (Date.now() < deadline) {
    attempt++
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 4000)
      const res = await fetch(origin, { signal: ctrl.signal, redirect: 'follow' })
      clearTimeout(timer)
      if (res.ok || res.status === 304) {
        if (attempt > 1) log(`[februus] dev server ready after ${attempt} attempts`)
        return
      }
    } catch {
      /* retry */
    }
    if (attempt === 1 || attempt % 10 === 0) {
      log(`[februus] waiting for dev server ${origin}…`)
    }
    await sleep(delay)
    delay = Math.min(Math.floor(delay * 1.35), 2500)
  }

  throw new Error(`Dev server not reachable within ${timeoutMs}ms: ${origin}`)
}
