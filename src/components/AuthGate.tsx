/**
 * Экран входа — email + код доступа после одобрения заявки с лендинга.
 */

import { useState } from 'react'
import { KeyRound, ExternalLink, Loader2 } from 'lucide-react'
import { assetUrl } from '../lib/assetUrl'
import { normalizeCodeInput } from '../lib/auth/authClient'
import type { AuthConfigSnapshot } from '../lib/auth/types'

interface Props {
  config: AuthConfigSnapshot
  busy: boolean
  error: string | null
  adminNotice?: string | null
  onLogin: (email: string, code: string) => Promise<boolean>
}

export function AuthGate({ config, busy, error, adminNotice, onLogin }: Props) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    await onLogin(email, normalizeCodeInput(code))
  }

  function openLanding() {
    const url = config.landingUrl || 'http://localhost:3000/landing/#access'
    window.februus?.shell?.openExternal?.(url)
  }

  return (
    <div className="fixed inset-0 z-[10001] overflow-hidden bg-bg flex items-center justify-center p-6">
      <div
        className="absolute inset-0 pointer-events-none opacity-40"
        style={{
          background:
            'radial-gradient(900px 500px at 50% 30%, rgb(var(--accent) / 0.12), transparent 70%)',
        }}
      />

      <div className="relative w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <img
            src={assetUrl('themes/mb/samurai-1.png')}
            alt=""
            className="w-14 h-14 rounded-xl border border-border-subtle object-cover mb-4"
          />
          <h1 className="text-xl font-semibold tracking-wide text-accent">FEBRUUS</h1>
          <p className="text-[11px] text-fg-subtle tracking-[0.2em] uppercase mt-1">Kumo no Samurai</p>
        </div>

        <div
          data-solid-card="true"
          className="rounded-2xl border border-border-subtle bg-bg-elevated p-6 shadow-2xl"
        >
          <div className="flex items-center gap-3 mb-5">
            <div className="h-10 w-10 rounded-lg bg-accent/15 border border-accent/25 flex items-center justify-center">
              <KeyRound size={18} className="text-accent" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-fg">Вход в Februus</h2>
              <p className="text-[12px] text-fg-muted">Код с почты · один ПК · остаётся активным</p>
            </div>
          </div>

          {adminNotice ? (
            <div className="mb-4 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">
                Доступ отозван администратором
              </p>
              <p className="text-[12px] text-amber-100/95 mt-1 leading-relaxed">{adminNotice}</p>
            </div>
          ) : null}

          <form onSubmit={submit} className="space-y-4">
            <label className="block">
              <span className="text-[11px] text-fg-subtle mb-1.5 block">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
                autoComplete="email"
                className="w-full px-3 py-2.5 rounded-lg border border-border-subtle bg-bg text-fg text-sm outline-none focus:border-accent/50"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-fg-subtle mb-1.5 block">Код доступа</span>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="XXXX-XXXX"
                required
                autoComplete="one-time-code"
                className="w-full px-3 py-2.5 rounded-lg border border-border-subtle bg-bg text-fg text-sm font-mono tracking-widest outline-none focus:border-accent/50"
              />
            </label>

            {error && !adminNotice && (
              <p className="text-[12px] text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-accent/20 border border-accent/40 text-accent text-sm font-medium hover:bg-accent/30 disabled:opacity-50 transition-colors"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : null}
              Войти
            </button>
          </form>

          <div className="mt-5 pt-5 border-t border-border-subtle text-center">
            <p className="text-[12px] text-fg-muted mb-3">
              Нет кода? Сначала заявка на сайте — письмо придёт после одобрения.
            </p>
            <button
              type="button"
              onClick={openLanding}
              className="inline-flex items-center gap-2 text-[12px] text-fg-muted hover:text-fg transition-colors"
            >
              <ExternalLink size={14} />
              Запросить доступ
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
