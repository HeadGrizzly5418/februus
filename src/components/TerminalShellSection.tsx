import { useCallback, useEffect, useState } from 'react'
import { Shield, Terminal } from 'lucide-react'
import { useStore } from '../store'
import type { TerminalShell } from '../types/settings'

export function TerminalShellSection() {
  const terminal = useStore((s) => s.terminal)
  const setTerminalSettings = useStore((s) => s.setTerminalSettings)
  const isWindows = window.februus?.platform === 'win32'
  const [elevatedRunning, setElevatedRunning] = useState(false)
  const [elevatedMsg, setElevatedMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const refreshElevated = useCallback(async () => {
    const api = window.februus?.term?.elevatedStatus
    if (!api) return
    try {
      const s = await api()
      setElevatedRunning(s.running)
    } catch {
      setElevatedRunning(false)
    }
  }, [])

  useEffect(() => {
    void refreshElevated()
  }, [refreshElevated])

  async function requestAdmin() {
    const api = window.februus?.term?.elevatedInit
    if (!api) {
      setElevatedMsg('Доступно после перезапуска Februus (обновите сборку).')
      return
    }
    setBusy(true)
    setElevatedMsg(null)
    try {
      const r = await api()
      if (r.ok) {
        setElevatedMsg('Admin-сессия активна. ИИ может запускать winpmem, vol3 и др.')
        setElevatedRunning(true)
      } else {
        setElevatedMsg(r.error ?? 'Не удалось получить права администратора.')
      }
    } catch (e) {
      setElevatedMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!isWindows) {
    return (
      <div className="rounded-lg border border-border-subtle bg-bg-subtle/40 p-3 text-[11px] text-fg-muted">
        Elevated shell — только Windows.
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-border-subtle bg-bg-subtle/40 p-3 space-y-2">
      <div className="flex items-center gap-2 text-[12.5px] font-medium text-fg">
        <Terminal size={14} className="text-sky-400" />
        Shell и права администратора
      </div>
      <p className="text-[11px] text-fg-muted leading-relaxed">
        ИИ и встроенный терминал используют выбранную оболочку. Режим admin — один UAC,
        дальше команды (WinPMEM, vol3, netstat) выполняются elevated.
      </p>
      <label className="block text-[11px] text-fg-muted">
        Оболочка
        <select
          value={terminal.shell}
          onChange={(e) => setTerminalSettings({ shell: e.target.value as TerminalShell })}
          className="mt-1 w-full px-2 py-1 rounded border border-border-subtle bg-bg-elevated text-[12px] text-fg"
        >
          <option value="auto">Авто (PowerShell на Windows)</option>
          <option value="powershell">PowerShell</option>
          <option value="pwsh">PowerShell 7 (pwsh)</option>
          <option value="cmd">CMD (консоль)</option>
        </select>
      </label>
      <label className="flex items-start gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={terminal.elevated}
          onChange={(e) => setTerminalSettings({ elevated: e.target.checked })}
          className="mt-1"
        />
        <div className="flex-1">
          <div className="text-[12.5px] text-fg flex items-center gap-1">
            <Shield size={12} className="text-amber-400" />
            Запускать команды от администратора
          </div>
          <div className="text-[11px] text-fg-muted">
            При первой команде появится UAC. После подтверждения агент работает elevated
            до закрытия Februus.
          </div>
        </div>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void requestAdmin()}
          className="px-2.5 py-1 rounded text-[11.5px] bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 disabled:opacity-50"
        >
          {busy ? 'Ожидание UAC…' : 'Запросить admin сейчас'}
        </button>
        <span className="text-[11px] font-mono text-fg-muted">
          {elevatedRunning ? '● admin worker активен' : '○ обычные права'}
        </span>
      </div>
      {elevatedMsg && <p className="text-[11px] text-fg-muted">{elevatedMsg}</p>}
    </div>
  )
}
