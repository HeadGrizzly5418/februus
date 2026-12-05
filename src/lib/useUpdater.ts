/**
 * React hook: подписка на состояние auto-updater из main-процесса.
 *
 * Использует `window.februus.updater?.onState`, который main шлёт после
 * каждого изменения (`checking-for-update`, `update-available`, `download-
 * progress`, `update-downloaded`, `error`). На монтировании запрашивает
 * текущий snapshot через `state()` — нужно, потому что подписка ловит только
 * следующие события, а первое уведомление от electron-updater могло прийти
 * до открытия окна.
 *
 * В dev-сборке (без installer) `window.februus.updater` отсутствует — hook
 * молча возвращает `{ status: 'idle' }`.
 */

import { useEffect, useState, useCallback } from 'react'
import type { UpdaterStatus } from '../types'

interface UseUpdater {
  state: UpdaterStatus
  /** Проверить наличие обновления вручную (кнопка «Проверить»). */
  check: () => Promise<void>
  /** Скачать обновление в фоне. */
  download: () => Promise<void>
  /** Установить и перезапустить. */
  install: () => Promise<void>
  /** True, если auto-updater вообще доступен (не dev). */
  available: boolean
}

const IDLE: UpdaterStatus = { status: 'idle' }

export function useUpdater(): UseUpdater {
  const [state, setState] = useState<UpdaterStatus>(IDLE)
  const api = (typeof window !== 'undefined' ? window.februus?.updater : null) ?? null
  const available = !!api

  useEffect(() => {
    if (!api) return
    let mounted = true
    api.state().then((s) => {
      if (mounted) setState(s)
    })
    const off = api.onState((s) => {
      if (mounted) setState(s)
    })
    return () => {
      mounted = false
      off?.()
    }
  }, [api])

  const check = useCallback(async () => {
    if (!api) return
    const s = await api.check()
    setState(s)
  }, [api])

  const download = useCallback(async () => {
    if (!api) return
    const s = await api.download()
    setState(s)
  }, [api])

  const install = useCallback(async () => {
    if (!api) return
    await api.install()
  }, [api])

  return { state, check, download, install, available }
}
