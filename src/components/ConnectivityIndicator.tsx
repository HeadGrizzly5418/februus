// Feature: februus-v0-7-stability, Component: ConnectivityIndicator
//
// Визуальный индикатор состояния «дозвонились ли мы до провайдера» рядом с
// именем провайдера в Settings (REQ 7.x). Stateless, без зависимостей от store.

import { CheckCircle2, Loader2, XCircle } from 'lucide-react'

export type ConnectivityStatus =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | { kind: 'ok' }
  | { kind: 'error'; message: string }
  | { kind: 'timeout' }

export interface ConnectivityIndicatorProps {
  status: ConnectivityStatus
}

/** Truncate a tooltip message to 200 characters (REQ 7.4). */
function truncate200(s: string): string {
  return s.length > 200 ? s.slice(0, 200) : s
}

export function ConnectivityIndicator({ status }: ConnectivityIndicatorProps): JSX.Element | null {
  switch (status.kind) {
    case 'idle':
      return null
    case 'pending':
      return (
        <span title="Проверяю подключение…" aria-label="Проверка подключения">
          <Loader2 className="h-4 w-4 animate-spin text-fg-muted" aria-hidden />
        </span>
      )
    case 'ok':
      return (
        <span title="Подключение работает" aria-label="Подключение работает">
          <CheckCircle2 className="h-4 w-4 text-green-500" aria-hidden />
        </span>
      )
    case 'error':
      return (
        <span title={truncate200(status.message)} aria-label={`Ошибка подключения: ${truncate200(status.message)}`}>
          <XCircle className="h-4 w-4 text-red-500" aria-hidden />
        </span>
      )
    case 'timeout':
      return (
        <span title="Таймаут 10 секунд" aria-label="Таймаут подключения">
          <XCircle className="h-4 w-4 text-red-500" aria-hidden />
        </span>
      )
  }
}
