/**
 * Аккаунт Februus — email сессии и выход.
 */

import { useState } from 'react'
import { LogOut, User } from 'lucide-react'
import { useAuth } from '../lib/auth/AuthContext'

export function AccountSection() {
  const auth = useAuth()
  const [busy, setBusy] = useState(false)

  if (!auth?.enabled || !auth.session?.user?.email) return null

  const { email, name } = auth.session.user

  async function handleLogout() {
    if (busy) return
    setBusy(true)
    try {
      await auth?.logout()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border border-border-subtle bg-bg overflow-hidden">
      <div className="px-3 py-2.5 border-b border-border-subtle flex items-center gap-2">
        <User size={14} className="text-accent shrink-0" />
        <span className="text-[11px] uppercase tracking-wider text-fg-subtle">Аккаунт</span>
      </div>
      <div className="px-3 py-3 space-y-3">
        <div>
          <div className="text-[12.5px] text-fg font-medium">{name || email}</div>
          <div className="text-[11px] text-fg-muted">{email}</div>
        </div>
        <button
          type="button"
          onClick={() => void handleLogout()}
          disabled={busy}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-[12px] rounded-md border border-border-subtle text-fg-muted hover:text-fg hover:bg-bg-subtle disabled:opacity-50 transition-colors"
        >
          <LogOut size={14} />
          {busy ? 'Выход…' : 'Выйти из аккаунта'}
        </button>
        <p className="text-[10.5px] text-fg-subtle leading-relaxed">
          Сессия хранится локально. После выхода потребуется email и код доступа.
        </p>
      </div>
    </div>
  )
}
