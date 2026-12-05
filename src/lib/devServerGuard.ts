/** Блок dev-серверов на ранних шагах лендинга — агент часто гоняет vite/serve в цикле. */

const DEV_SERVER_CMD =
  /(?:^|[;&|]\s*)(?:(?:npm|pnpm|bun|yarn)\s+run\s+(?:dev|preview|start|landing)|npx\s+(?:vite|serve)|vite(?:\s|$)|serve\s+-[lp]|python\s+-m\s+http\.server|start\s+https?:\/\/)/i

const START_BROWSER_CMD = /\bstart\s+(?:https?:\/\/|http:\/\/127\.0\.0\.1)/i

export function looksLikeDevServerCommand(command: string): boolean {
  const c = command.trim()
  return DEV_SERVER_CMD.test(c) || START_BROWSER_CMD.test(c)
}

/** null = разрешено */
export function devServerBlockReason(command: string, userTask?: string | null): string | null {
  if (!looksLikeDevServerCommand(command)) return null
  if (isEarlyLandingTask(userTask)) {
    return (
      'На этом шаге нужен write_file (landing/index.html или content-outline.md), не dev-сервер. ' +
      'Preview — только на шаге «Проверка в браузере».'
    )
  }
  return null
}

function isEarlyLandingTask(userTask?: string | null): boolean {
  const task = userTask?.trim() ?? ''
  return (
    /(?:лендинг|landing|index\.html|hero|структур|content-outline)/i.test(task) &&
    !/(?:провер(?:ка|ить).*браузер|browser|preview|open_url|dev server)/i.test(task)
  )
}

const LOCALHOST_PREVIEW =
  /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i

/** Блок open_url на localhost до шага «Проверка в браузере». */
export function devServerOpenUrlBlockReason(url: string, userTask?: string | null): string | null {
  if (!LOCALHOST_PREVIEW.test(url.trim())) return null
  if (!isEarlyLandingTask(userTask)) return null
  return (
    'На этом шаге preview в браузере не нужен — сначала write_file. ' +
    'open_url localhost разрешён только на шаге «Проверка в браузере».'
  )
}
