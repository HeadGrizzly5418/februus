/**
 * Updates modal — текущая версия, проверка update.json на сайте, changelog.
 */

import { X, Download, ExternalLink, CheckCircle2, RefreshCcw, AlertCircle, Loader2, ShieldAlert } from 'lucide-react'
import { APP_VERSION, RELEASE_NOTES } from '../version'
import { KatanaSvg } from './SakuraOverlay'
import { PentestLabBetaBadge } from './PentestLabBetaBadge'
import { useThemeId } from '../lib/useTheme'
import { useEscapeClose } from '../lib/useEscapeClose'
import { useUpdater } from '../lib/useUpdater'
import { assetUrl } from '../lib/assetUrl'

interface Props {
  open: boolean
  onClose: () => void
}

function formatSpeed(bps: number): string {
  if (!bps) return ''
  if (bps < 1024) return `${Math.round(bps)} B/s`
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(1)} KB/s`
  return `${(bps / 1024 / 1024).toFixed(1)} MB/s`
}

export function UpdatesModal({ open, onClose }: Props) {
  const themeId = useThemeId()
  const isSakura = themeId === 'sakura'
  const isMb = themeId === 'mb-samurai'
  useEscapeClose(open, onClose)
  const updater = useUpdater()
  if (!open) return null

  const u = updater.state
  const isChecking = u.status === 'checking'
  const isAvailable = u.status === 'available'
  const isDownloading = u.status === 'downloading'
  const isDownloaded = u.status === 'downloaded'
  const isError = u.status === 'error'
  const upToDate = u.status === 'not-available'
  const hasNewer = isAvailable || isDownloading || isDownloaded
  const isManifest = u.provider === 'manifest' || u.provider === 'drive'

  async function openDownloadPage() {
    const url = u.downloadUrl
    if (url && window.februus.shell) {
      await window.februus.shell.openExternal(url)
    }
  }

  return (
    <div
      onClick={onClose}
      data-solid="true"
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        data-solid-card="true"
        className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-bg-elevated border border-border-subtle rounded-xl overflow-hidden shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-border-subtle">
          <div className="flex items-center gap-2">
            <Download size={16} className="text-accent" />
            <div className="text-[14px] font-semibold text-fg">Обновления</div>
          </div>
          <button
            onClick={onClose}
            className="text-fg-muted hover:text-fg p-1 rounded hover:bg-bg-subtle"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-5 py-4 border-b border-border-subtle bg-accent/5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {isSakura && <KatanaSvg style={{ width: 100, height: 24, flexShrink: 0 }} />}
              {isMb && (
                <div
                  className="shrink-0 rounded-md overflow-hidden border"
                  style={{
                    width: 36,
                    height: 36,
                    borderColor: 'rgba(95,182,184,0.4)',
                    boxShadow: '0 0 12px rgba(95,182,184,0.25)',
                    backgroundImage: `url(${assetUrl('/themes/mb/samurai-2.png')})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }}
                />
              )}
              <div className="min-w-0">
                <div className="text-[11px] uppercase tracking-wider text-fg-subtle">
                  Установленная версия
                </div>
                <div className="text-[22px] font-mono font-bold text-fg mt-0.5">
                  v{APP_VERSION}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[12px]">
              {!updater.available ? (
                <span className="text-emerald-300 inline-flex items-center gap-1.5">
                  <CheckCircle2 size={14} />
                  Dev-сборка
                </span>
              ) : isChecking ? (
                <span className="text-fg-muted inline-flex items-center gap-1.5">
                  <Loader2 size={13} className="animate-spin" />
                  Проверка…
                </span>
              ) : hasNewer ? (
                <span className="text-amber-300 inline-flex items-center gap-1.5 font-medium">
                  <AlertCircle size={13} />
                  Устарела · v{u.version}
                </span>
              ) : isError ? (
                <span className="text-rose-300 inline-flex items-center gap-1.5">
                  <AlertCircle size={13} />
                  Ошибка
                </span>
              ) : (
                <span className="text-emerald-300 inline-flex items-center gap-1.5">
                  <CheckCircle2 size={14} />
                  {upToDate ? 'Актуальная версия' : 'Готово к проверке'}
                </span>
              )}
            </div>
          </div>

          {updater.available ? (
            <div className="mt-3 flex items-center gap-2 flex-wrap">
              <button
                onClick={() => updater.check()}
                disabled={isChecking || isDownloading}
                className="px-3 py-1.5 rounded-md text-[12px] bg-bg-subtle hover:bg-bg-elevated border border-border-subtle text-fg-muted hover:text-fg transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCcw size={12} className={isChecking ? 'animate-spin' : ''} />
                Проверить сейчас
              </button>

              {isAvailable && u.downloadUrl && (
                <button
                  onClick={() => updater.download()}
                  className="px-3 py-1.5 rounded-md text-[12px] bg-accent/15 text-accent border border-accent/30 hover:bg-accent/25 transition-colors inline-flex items-center gap-1.5"
                >
                  <Download size={12} />
                  Скачать v{u.version}
                </button>
              )}

              {isAvailable && u.downloadUrl && (
                <button
                  onClick={openDownloadPage}
                  className="px-3 py-1.5 rounded-md text-[12px] hover:bg-bg-subtle border border-border-subtle transition-colors inline-flex items-center gap-1.5"
                >
                  <ExternalLink size={12} />
                  Открыть на сайте
                </button>
              )}

              {isAvailable && !u.downloadUrl && (
                <span className="text-[11.5px] text-amber-200/90">
                  Ссылка на установщик не найдена — откройте сайт для скачивания вручную.
                </span>
              )}

              {isDownloading && (
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <div className="flex-1 h-1.5 rounded-full bg-bg-subtle overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{ width: `${Math.max(0, Math.min(100, u.progress?.percent ?? 0))}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-mono text-fg-muted whitespace-nowrap">
                    {Math.round(u.progress?.percent ?? 0)}%
                    {u.progress?.bytesPerSecond ? ` · ${formatSpeed(u.progress.bytesPerSecond)}` : ''}
                  </span>
                </div>
              )}

              {isDownloaded && (
                <button
                  onClick={() => updater.install()}
                  className="px-3 py-1.5 rounded-md text-[12px] bg-accent text-bg font-semibold hover:brightness-110 transition-all inline-flex items-center gap-1.5"
                >
                  <RefreshCcw size={12} />
                  Установить и перезапустить
                </button>
              )}
            </div>
          ) : null}

          {isError && (
            <div className="mt-3 rounded-md border border-rose-500/30 bg-rose-500/5 px-3 py-2.5">
              <div className="flex items-start gap-2">
                <AlertCircle size={14} className="text-rose-300 mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] font-semibold text-rose-200 mb-0.5">
                    {u.errorCode === 'no_config'
                      ? 'Сервер обновлений не настроен'
                      : u.errorCode === 'network'
                        ? 'Нет соединения'
                        : u.errorCode === 'not_found'
                          ? 'Файл обновления не найден'
                          : 'Не удалось проверить обновления'}
                  </div>
                  <div className="text-[11.5px] text-fg-muted leading-relaxed break-words">
                    {u.error ?? 'Неизвестная ошибка'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {hasNewer && u.releaseNotes && (
            <div className="mt-3 text-[12px] text-fg-muted leading-relaxed rounded-md border border-amber-500/25 bg-amber-500/5 px-3 py-2">
              {u.releaseNotes}
            </div>
          )}

          <div className="mt-2 text-[11.5px] text-fg-muted leading-relaxed">
            {updater.available
              ? 'Februus автоматически проверяет наличие новых версий и уведомляет, когда доступно обновление. Скачивание и установка — в один клик.'
              : 'Автопроверка обновлений включена в установленной сборке приложения.'}
          </div>
        </div>

        <div className="flex-1 overflow-auto p-5 space-y-5">
          <div className="text-[11px] uppercase tracking-wider text-fg-subtle">
            История изменений
          </div>
          {RELEASE_NOTES.map((release, i) => (
            <div
              key={release.version}
              className={
                i === 0 && release.feature
                  ? 'rounded-xl border border-rose-500/35 bg-gradient-to-br from-rose-950/30 via-bg to-bg overflow-hidden shadow-[0_0_32px_rgba(244,63,94,0.06)]'
                  : 'rounded-lg border border-border-subtle bg-bg p-4'
              }
            >
              {i === 0 && release.feature && (
                <div className="relative p-4 border-b border-rose-500/25 bg-gradient-to-r from-rose-500/10 to-transparent">
                  <div className="flex items-start gap-3">
                    <div className="shrink-0 h-10 w-10 rounded-lg flex items-center justify-center bg-rose-500/15 border border-rose-400/25">
                      <ShieldAlert size={20} className="text-rose-400" />
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="text-[18px] font-bold tracking-wide text-fg"
                          style={{ fontFamily: "'Bebas Neue', 'Oswald', sans-serif" }}
                        >
                          {release.feature.title.toUpperCase()}
                        </span>
                        {release.feature.badge === 'beta' && <PentestLabBetaBadge size="md" />}
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/30 uppercase tracking-wider">
                          v{release.version}
                        </span>
                      </div>
                      <p className="text-[12.5px] text-fg-muted leading-relaxed">
                        {release.feature.tagline}
                      </p>
                      <ul className="space-y-1">
                        {release.feature.bullets.map((b, k) => (
                          <li
                            key={k}
                            className="flex gap-2 text-[11.5px] text-fg-muted leading-relaxed"
                          >
                            <span className="text-rose-400 shrink-0">▸</span>
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}
              <div className={i === 0 && release.feature ? 'p-4' : undefined}>
              <div className="flex items-baseline justify-between mb-2">
                <div className="flex items-baseline gap-2">
                  <span
                    className={
                      i === 0
                        ? 'text-[16px] font-mono font-bold text-accent'
                        : 'text-[15px] font-mono font-semibold text-fg'
                    }
                  >
                    v{release.version}
                  </span>
                  {i === 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/30 uppercase tracking-wider">
                      текущая
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-fg-subtle font-mono">
                  {release.date}
                </span>
              </div>
              <ul className="space-y-1.5">
                {release.highlights.map((h, j) => (
                  <li
                    key={j}
                    className="flex gap-2 text-[12.5px] text-fg-muted leading-relaxed"
                  >
                    <span className="text-accent shrink-0 mt-0.5">+</span>
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
              </div>
            </div>
          ))}

          <div className="rounded-lg border border-border-subtle bg-bg-subtle/50 p-4 text-[12px] text-fg-muted leading-relaxed">
            <p>Обновления доставляются автоматически. Приложение само находит новую версию, скачивает установщик и предлагает перезапуск для установки. Всё происходит в фоне — вы просто продолжаете работать.</p>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-border-subtle flex items-center justify-between gap-2">
          <span className="text-[11.5px] text-fg-subtle">
            Идея, дизайн, реализация — Шамановский М. В.
          </span>
          {u.downloadUrl && (
            <button
              onClick={openDownloadPage}
              className="inline-flex items-center gap-1.5 text-[12px] text-fg-muted hover:text-fg px-2.5 py-1 rounded hover:bg-bg-subtle transition-colors"
            >
              <ExternalLink size={11} />
              Страница загрузки
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
