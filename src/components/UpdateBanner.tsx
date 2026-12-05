/**
 * UpdateBanner — закреплённая плашка под TitleBar при устаревшей версии.
 *
 * Пока доступно обновление — закрыть нельзя (pinned).
 * Скрывается только после установки или когда версия актуальна.
 */

import { Download, RefreshCcw, ExternalLink } from 'lucide-react'
import type { UpdaterStatus } from '../types'

interface Props {
  state: UpdaterStatus
  onDownload: () => void | Promise<void>
  onInstall: () => void | Promise<void>
  onOpenDetails: () => void
}

function formatSpeed(bps: number): string {
  if (!bps) return ''
  if (bps < 1024) return `${Math.round(bps)} B/s`
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(1)} KB/s`
  return `${(bps / 1024 / 1024).toFixed(1)} MB/s`
}

export function UpdateBanner({ state, onDownload, onInstall, onOpenDetails }: Props) {
  const { status, version, progress, downloadUrl, releaseNotes } = state

  return (
    <div
      role="alert"
      className="px-3 py-2 border-b border-amber-500/35 bg-amber-500/10 flex items-center gap-3 text-[12px] text-fg-muted shrink-0"
    >
      <Download size={13} className="shrink-0 text-amber-400" />

      {status === 'available' && (
        <>
          <span className="text-fg flex-1 min-w-0">
            <span className="font-medium text-amber-200">Версия устарела.</span>
            {version && (
              <span className="ml-1">
                Доступна <span className="font-mono text-accent">v{version}</span>
              </span>
            )}
            {releaseNotes && (
              <span className="ml-1 text-fg-subtle truncate hidden sm:inline">— {releaseNotes.slice(0, 80)}</span>
            )}
          </span>
          {downloadUrl ? (
            <button
              onClick={onDownload}
              className="px-2.5 py-0.5 rounded text-[11.5px] bg-accent/15 text-accent border border-accent/30 hover:bg-accent/25 transition-colors shrink-0"
            >
              Скачать
            </button>
          ) : (
            <button
              onClick={onOpenDetails}
              className="px-2.5 py-0.5 rounded text-[11.5px] bg-accent/15 text-accent border border-accent/30 hover:bg-accent/25 transition-colors shrink-0"
            >
              Обновить
            </button>
          )}
          {downloadUrl && window.februus?.shell && (
            <button
              onClick={() => void window.februus!.shell!.openExternal(downloadUrl)}
              className="px-2 py-0.5 rounded text-[11.5px] hover:bg-bg-subtle transition-colors inline-flex items-center gap-1 shrink-0"
              title="Открыть на сайте"
            >
              <ExternalLink size={11} />
              Сайт
            </button>
          )}
          <button
            onClick={onOpenDetails}
            className="px-2 py-0.5 rounded text-[11.5px] hover:bg-bg-subtle transition-colors shrink-0"
          >
            Подробнее
          </button>
        </>
      )}

      {status === 'downloading' && (
        <>
          <span className="text-fg flex-1 truncate">
            Загрузка обновления
            {version && <span className="ml-1 font-mono text-accent">v{version}</span>}
          </span>
          <div className="flex items-center gap-2 min-w-[170px]">
            <div className="flex-1 h-1.5 rounded-full bg-bg-subtle overflow-hidden">
              <div
                className="h-full bg-accent transition-all"
                style={{ width: `${Math.max(0, Math.min(100, progress?.percent ?? 0))}%` }}
              />
            </div>
            <span className="text-[11px] font-mono text-fg-muted whitespace-nowrap">
              {Math.round(progress?.percent ?? 0)}%
              {progress?.bytesPerSecond ? ` · ${formatSpeed(progress.bytesPerSecond)}` : ''}
            </span>
          </div>
        </>
      )}

      {status === 'downloaded' && (
        <>
          <span className="text-fg flex-1 truncate">
            <span className="font-medium text-amber-200">Обновление готово</span>
            {version && <span className="ml-1 font-mono text-accent">v{version}</span>}
            <span className="ml-1 text-fg-muted">— перезапустите для установки</span>
          </span>
          <button
            onClick={onInstall}
            className="px-2.5 py-0.5 rounded text-[11.5px] bg-accent text-bg font-semibold hover:brightness-110 transition-all inline-flex items-center gap-1 shrink-0"
          >
            <RefreshCcw size={11} />
            Установить и перезапустить
          </button>
        </>
      )}
    </div>
  )
}
