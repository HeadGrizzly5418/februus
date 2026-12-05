/**
 * React hook to read the current theme id reactively.
 *
 * Uses a MutationObserver on `<html data-theme>` so any call to
 * `applyTheme(id)` (from anywhere in the app) triggers a re-render
 * of components that depend on the theme.
 */

import { useEffect, useState } from 'react'

export function useThemeId(): string {
  const [id, setId] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.dataset.theme || 'default' : 'default',
  )
  useEffect(() => {
    if (typeof document === 'undefined') return
    const obs = new MutationObserver(() => {
      setId(document.documentElement.dataset.theme || 'default')
    })
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])
  return id
}
