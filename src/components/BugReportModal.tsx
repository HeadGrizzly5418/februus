/**
 * Модалка отправки баг-репорта.
 * Собирает: описание, скриншот (опционально), agent log (авто).
 * При недоступности сервера — сохраняет в очередь.
 */
import { useState, useEffect, useCallback } from 'react'
import { Bug, X, Send, Paperclip, Image as ImageIcon, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react'
import { useStore } from '../store'
import { useAuth } from '../lib/auth/AuthContext'
import { submitBugReport, getBugReportQueueSize } from '../lib/bugReportQueue'
import { cn } from '../utils'

const APP_VERSION = '0.12.8'

interface Props {
  open: boolean
  onClose: () => void
}

export function BugReportModal({ open, onClose }: Props) {
  const auth = useAuth()
  const [description, setDescription] = useState('')
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<'idle' | 'success' | 'queued' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState('')
  const [reports, setReports] = useState<Array<{
    id: number
    description: string
    status: string
    adminNote: string | null
    createdAt: string
  }>>([])
  const queueSize = getBugReportQueueSize()

  // Reset state when opening
  useEffect(() => {
    if (open) {
      setDescription('')
      setScreenshotDataUrl(null)
      setSending(false)
      setResult('idle')
      setErrorMsg('')
      void loadReports()
    }
  }, [open])

  async function loadReports() {
    try {
      const token = auth?.session?.token
      if (!token) return
      const apiUrl = (auth?.config?.apiUrl || 'https://februus.pro').replace(/\/$/, '')
      const res = await fetch(`${apiUrl}/api/user/bug-reports`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.ok) {
        const data = await res.json()
        if (data.ok) setReports(data.reports || [])
      }
    } catch {
      /* ignore */
    }
  }

  function statusLabel(s: string) {
    return s === 'new' ? '🆕 Новый'
      : s === 'in_progress' ? '🔄 В работе'
      : s === 'resolved' ? '✅ Решён'
      : s === 'wontfix' ? '❌ Не баг'
      : s
  }

  // Paste handler for screenshots from clipboard
  const onPaste = useCallback((e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items
    if (!items) return
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (!file) continue
        const reader = new FileReader()
        reader.onload = () => setScreenshotDataUrl(reader.result as string)
        reader.readAsDataURL(file)
        return
      }
    }
  }, [])

  // File input handler
  const onFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => setScreenshotDataUrl(reader.result as string)
    reader.readAsDataURL(file)
  }, [])

  async function handleSubmit() {
    if (sending) return
    if (!description.trim() || description.trim().length < 5) {
      setErrorMsg('Опишите проблему (минимум 5 символов).')
      return
    }
    setSending(true)
    setErrorMsg('')

    // Collect agent log from the current conversation
    let agentLog = ''
    let consoleState = ''
    try {
      const convId = useStore.getState().activeConversationId
      if (convId) {
        const conv = useStore.getState().findConversationById(convId)
        if (conv) {
          agentLog = conv.messages
            .filter((m) => !m.hidden)
            .map((m) => {
              const role = m.role === 'user' ? 'USER' : m.role === 'assistant' ? 'AGENT' : m.role === 'tool' ? 'TOOL' : m.role
              const content = m.content || ''
              const toolName = m.toolName ? ` [${m.toolName}]` : ''
              return `[${role}${toolName}] ${content.slice(0, 500)}`
            })
            .join('\n\n')
            .slice(0, 50000)
        }
      }
      // Platform info
      consoleState = JSON.stringify({
        platform: navigator.platform,
        userAgent: navigator.userAgent.slice(0, 200),
        screen: `${window.screen.width}x${window.screen.height}`,
      })
    } catch { /* best effort */ }

    const apiUrl = auth?.config?.apiUrl || 'https://februus.pro'
    const res = await submitBugReport(
      {
        description: description.trim(),
        email: auth?.session?.user?.email,
        screenshotBase64: screenshotDataUrl,
        agentLog,
        consoleState,
        appVersion: APP_VERSION,
        platform: navigator.platform,
      },
      apiUrl,
    )

    setSending(false)
    if (res.ok) {
      setResult('success')
    } else if (res.queued) {
      setResult('queued')
    } else {
      setResult('error')
      setErrorMsg(res.error || 'Неизвестная ошибка')
    }
  }

  if (!open) return null

  return (
    <div
      data-solid="true"
      className="fixed inset-0 z-[95] bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        data-solid-card="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92vh] flex flex-col bg-bg-elevated border border-border-subtle rounded-2xl overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center gap-3 px-5 py-3.5 border-b border-border-subtle shrink-0">
          <div className="h-9 w-9 rounded-lg flex items-center justify-center bg-red-400/15 border border-red-400/25">
            <Bug size={17} className="text-red-400" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-[14px] font-semibold text-fg">Сообщить о проблеме</h2>
            <p className="text-[11px] text-fg-muted">Отчёт уйдёт администратору</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-fg-muted hover:text-fg hover:bg-bg-subtle">
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        {result === 'success' ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 gap-3">
            <CheckCircle2 size={40} className="text-emerald-400" />
            <div className="text-[14px] font-medium text-fg">Отчёт отправлен!</div>
            <div className="text-[12px] text-fg-muted text-center">Спасибо — администратор рассмотрит и свяжется при необходимости.</div>
            <button type="button" onClick={onClose} className="mt-2 px-4 py-2 rounded-lg bg-accent text-accent-fg text-[13px]">OK</button>
          </div>
        ) : result === 'queued' ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 gap-3">
            <AlertTriangle size={36} className="text-amber-400" />
            <div className="text-[14px] font-medium text-fg">Отчёт сохранён</div>
            <div className="text-[12px] text-fg-muted text-center">
              Сервер недоступен. Отчёт отправится автоматически при следующем подключении.
              {queueSize > 0 && <> В очереди: {queueSize} репорт(ов).</>}
            </div>
            <button type="button" onClick={onClose} className="mt-2 px-4 py-2 rounded-lg bg-accent text-accent-fg text-[13px]">OK</button>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Description */}
              <div>
                <label className="block text-[11px] font-medium text-fg-muted mb-1.5">Опишите проблему *</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Что пошло не так? Какие шаги привели к ошибке?"
                  rows={4}
                  className="w-full px-3 py-2 text-[12px] bg-bg border border-border-subtle rounded-lg resize-none outline-none focus:border-red-400/50 placeholder:text-fg-subtle"
                  onPaste={onPaste}
                />
              </div>

              {/* Screenshot */}
              <div>
                <label className="block text-[11px] font-medium text-fg-muted mb-1.5">
                  Скриншот (Ctrl+V в поле описания или кнопка)
                </label>
                {screenshotDataUrl ? (
                  <div className="relative inline-block">
                    <img src={screenshotDataUrl} alt="Screenshot" className="max-h-32 rounded-lg border border-border-subtle" />
                    <button
                      type="button"
                      onClick={() => setScreenshotDataUrl(null)}
                      className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-red-500 text-white flex items-center justify-center"
                    >
                      <X size={10} />
                    </button>
                  </div>
                ) : (
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-border-subtle text-[11px] text-fg-muted hover:text-fg hover:border-fg-muted/30 cursor-pointer transition-colors">
                    <ImageIcon size={14} />
                    Прикрепить скриншот
                    <input type="file" accept="image/*" onChange={onFileSelect} className="hidden" />
                  </label>
                )}
              </div>

              {/* Auto-collected info */}
              <div className="text-[10.5px] text-fg-subtle leading-relaxed px-2 py-1.5 rounded-md bg-bg-subtle/30">
                В отчёт автоматически включаются: ваша почта, agent log текущей сессии, версия приложения ({APP_VERSION}),
                платформа ({navigator.platform}). Никакие файлы проекта не отправляются.
              </div>

              {/* Queue info */}
              {queueSize > 0 && (
                <div className="text-[10.5px] text-amber-400/80 px-2 py-1.5 rounded-md bg-amber-400/5 border border-amber-400/10">
                  В очереди на отправку: {queueSize} репорт(ов). Они уйдут при восстановлении связи.
                </div>
              )}

              {/* Error */}
              {errorMsg && (
                <div className="text-[11px] text-red-400 px-2 py-1.5 rounded-md bg-red-400/5 border border-red-400/10">
                  {errorMsg}
                </div>
              )}

              {/* История репортов с ответами админа */}
              {reports.length > 0 && (
                <div className="pt-2 border-t border-border-subtle">
                  <div className="text-[10.5px] uppercase tracking-wider text-fg-subtle mb-2">
                    Мои репорты ({reports.length})
                  </div>
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {reports.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-md border border-border-subtle bg-bg-subtle/30 p-2.5 text-[11px]"
                      >
                        <div className="flex items-start justify-between gap-2 mb-1">
                          <div className="text-fg-muted line-clamp-2 flex-1">{r.description}</div>
                          <span className="shrink-0 text-[10px] text-fg-subtle">#{r.id}</span>
                        </div>
                        <div className="flex items-center gap-2 text-[10px]">
                          <span className="text-fg-subtle">{statusLabel(r.status)}</span>
                          <span className="text-fg-subtle">·</span>
                          <span className="text-fg-subtle">
                            {new Date(r.createdAt).toLocaleDateString('ru')}
                          </span>
                        </div>
                        {r.adminNote && (
                          <div className="mt-1.5 px-2 py-1.5 rounded bg-emerald-400/5 border border-emerald-400/15">
                            <div className="text-[9.5px] uppercase tracking-wider text-emerald-400/80 mb-0.5">
                              💬 Ответ
                            </div>
                            <div className="text-fg leading-snug">{r.adminNote}</div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3 border-t border-border-subtle shrink-0 flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg text-[12px] text-fg-muted hover:text-fg hover:bg-bg-subtle transition-colors"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={sending}
                className={cn(
                  'ml-auto inline-flex items-center gap-2 px-4 py-1.5 rounded-lg text-[12px] font-medium',
                  'bg-red-500/90 text-white hover:bg-red-500',
                  'disabled:opacity-50 disabled:cursor-not-allowed transition-colors',
                )}
              >
                {sending ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Send size={14} />
                )}
                Отправить
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
