/**
 * React-хук: следит за тем, разблокированы ли DevTools-возможности.
 *
 * Поведение:
 *  - На монтировании запрашивает текущий статус через `devtools.status()`.
 *  - Подписывается на `devtools.onStateChanged` (если preload экспозит) —
 *    как только пользователь введёт Konami, статус мгновенно обновится
 *    без перезагрузки.
 *
 * Использование (в будущей developer-панели):
 *
 * ```tsx
 * function DevPanel() {
 *   const unlocked = useDevToolsUnlocked()
 *   if (!unlocked) return null
 *   return <div>...панель...</div>
 * }
 * ```
 */

import { useEffect, useState } from 'react'

export function useDevToolsUnlocked(): boolean {
  const [unlocked, setUnlocked] = useState(false)

  useEffect(() => {
    const api = window.februus?.devtools
    if (!api) return
    let mounted = true

    api
      .status()
      .then((r) => {
        if (mounted) setUnlocked(!!r?.unlocked)
      })
      .catch(() => {
        /* preload может не экспозить — оставим false */
      })

    const off = api.onStateChanged?.((s) => {
      if (mounted) setUnlocked(!!s?.unlocked)
    })

    return () => {
      mounted = false
      off?.()
    }
  }, [])

  return unlocked
}
