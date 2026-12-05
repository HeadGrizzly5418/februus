// Feature: februus-v0-7-stability, Component: RetryConfirmModal
//
// Модалка подтверждения после 3 silent retry для одного `ErrorClass`.
// Поведение и контракт см. requirements.md § Requirement 6, design.md § Components and Interfaces.

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowRightLeft, Pause, Play } from 'lucide-react'
import { ERROR_CLASS_LABEL_RU, type ErrorClass } from '../lib/errors'

export interface RetryConfirmRequest {
  errorClass: ErrorClass
  attemptsSoFar: number
  errorMessage: string
}

export interface RetryConfirmModalProps {
  /** null = модалка скрыта. */
  request: RetryConfirmRequest | null
  onAbort: () => void
  onContinue: () => void
  onSwitchProvider: () => void
  /** Длительность auto-continue в секундах. По умолчанию 5 (REQ 6.3). */
  autoContinueSec?: number
}

export function RetryConfirmModal(props: RetryConfirmModalProps): JSX.Element | null {
  const { request, onAbort, onContinue, onSwitchProvider, autoContinueSec = 5 } = props

  // Локальный countdown — пересоздаём при каждом новом request.
  const [secondsLeft, setSecondsLeft] = useState<number>(autoContinueSec)
  const triggeredRef = useRef(false)

  useEffect(() => {
    if (!request) return
    triggeredRef.current = false
    setSecondsLeft(autoContinueSec)
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          // По достижению 0 — авто-continue (REQ 6.4).
          if (!triggeredRef.current) {
            triggeredRef.current = true
            onContinue()
          }
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(interval)
  }, [request, autoContinueSec, onContinue])

  if (!request) return null

  const { errorClass, attemptsSoFar, errorMessage } = request
  const label = ERROR_CLASS_LABEL_RU[errorClass]

  const handle = (action: () => void) => () => {
    if (triggeredRef.current) return
    triggeredRef.current = true
    action()
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Подтверждение повтора"
    >
      <div className="w-[28rem] max-w-[92vw] rounded-xl border border-border-subtle bg-bg-elevated p-5 shadow-2xl">
        <div className="mb-3 flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-yellow-500" aria-hidden />
          <div className="min-w-0">
            <div className="text-base font-semibold text-fg">
              Ошибка «{label}» повторилась {attemptsSoFar}{' '}
              {attemptsSoFar === 1 ? 'раз' : 'раза'}
            </div>
            <div className="mt-1 break-words text-sm text-fg-muted">{errorMessage}</div>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={handle(onContinue)}
            className="flex items-center justify-center gap-2 rounded-md bg-accent/15 px-3 py-2 text-sm font-medium text-accent border border-accent/30 hover:bg-accent/25"
          >
            <Play className="h-4 w-4" aria-hidden />
            <span>Продолжить ({secondsLeft})</span>
          </button>

          <button
            type="button"
            onClick={handle(onSwitchProvider)}
            className="flex items-center justify-center gap-2 rounded-md border border-border-subtle bg-bg-subtle px-3 py-2 text-sm text-fg hover:bg-bg-elevated"
          >
            <ArrowRightLeft className="h-4 w-4" aria-hidden />
            <span>Сменить провайдер</span>
          </button>

          <button
            type="button"
            onClick={handle(onAbort)}
            className="flex items-center justify-center gap-2 rounded-md border border-border-subtle px-3 py-2 text-sm text-fg-muted hover:bg-bg-subtle"
          >
            <Pause className="h-4 w-4" aria-hidden />
            <span>Прервать</span>
          </button>
        </div>
      </div>
    </div>
  )
}
