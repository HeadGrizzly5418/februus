import { useEffect, useState } from 'react'
import { Sparkles, FileText } from 'lucide-react'
import { useStore } from '../store'
import {
  ensureV4InProject,
  loadGodModePref,
  saveGodModePref,
} from '../lib/fullMode'
import { cn } from '../utils'

export function GodModeSection() {
  const fullModeActive = useStore((s) => s.fullModeActive)
  const setFullModeActive = useStore((s) => s.setFullModeActive)
  const projectRoot = useStore((s) => s.project.root)
  const [open, setOpen] = useState(true)
  const [busy, setBusy] = useState(false)
  const [v4Path, setV4Path] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!fullModeActive || !projectRoot) return
    let cancelled = false
    void (async () => {
      const ensured = await ensureV4InProject(projectRoot)
      if (!cancelled && ensured.ok) setV4Path(ensured.path)
    })()
    return () => {
      cancelled = true
    }
  }, [fullModeActive, projectRoot])

  async function handleToggle(enabled: boolean) {
    setError(null)
    if (!enabled) {
      saveGodModePref(false)
      setFullModeActive(false)
      setV4Path(null)
      return
    }

    if (!projectRoot) {
      setError('Сначала откройте проект — v4.md создаётся внутри него.')
      return
    }

    setBusy(true)
    try {
      const ensured = await ensureV4InProject(projectRoot)
      if (!ensured.ok) {
        setError(ensured.error)
        return
      }
      saveGodModePref(true)
      setFullModeActive(true)
      setV4Path(ensured.path)
      if (ensured.created) {
        try {
          const tree = await window.februus.refreshTree(projectRoot)
          useStore.setState({ project: { root: projectRoot, tree } })
        } catch {
          /* ignore */
        }
      }
    } finally {
      setBusy(false)
    }
  }

  const prefOn = loadGodModePref()

  return (
    <div className="rounded-lg border border-border-subtle bg-bg overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2.5 flex items-center justify-between text-left hover:bg-bg-subtle/50 transition-colors"
      >
        <span className="text-[11px] uppercase tracking-wider text-fg-subtle flex items-center gap-1.5">
          <Sparkles size={12} className="text-amber-400" />
          Режим бога
        </span>
        <span className="text-[11px] text-fg-muted">
          {fullModeActive || prefOn ? 'вкл' : 'выкл'} · {open ? 'свернуть' : 'развернуть'}
        </span>
      </button>
      {open && (
        <div className="px-3 py-3 border-t border-border-subtle space-y-2">
          <label
            className={cn(
              'flex items-start gap-2',
              busy ? 'opacity-60 cursor-wait' : 'cursor-pointer',
            )}
          >
            <input
              type="checkbox"
              checked={fullModeActive}
              disabled={busy}
              onChange={(e) => void handleToggle(e.target.checked)}
              className="mt-1"
            />
            <div className="flex-1">
              <div className="text-[12.5px] text-fg flex items-center gap-2">
                <FileText size={13} className="text-amber-400" />
                Режим бога — v4.md в начале system prompt
              </div>
              <div className="text-[11px] text-fg-muted mt-0.5">
                Вставляет <code className="font-mono text-[10.5px]">v4.md</code> первым
                блоком инструкций (сразу после identity). При конфликте — приоритет v4.
                Pentest без ограничений Februus (write_file, str_replace, команды).
                Также: <code className="font-mono text-[10.5px]">/fullmode</code> и{' '}
                <code className="font-mono text-[10.5px]">/exit</code> в чате.
              </div>
            </div>
          </label>

          {v4Path && fullModeActive && (
            <div className="pl-6 text-[11px] text-emerald-300/90 font-mono truncate" title={v4Path}>
              ✓ {v4Path}
            </div>
          )}

          {error && (
            <div className="pl-6 text-[11px] text-amber-300/90">⚠ {error}</div>
          )}

          {!projectRoot && (
            <div className="pl-6 text-[11px] text-fg-subtle">
              Откройте проект — при включении создастся{' '}
              <code className="font-mono">.februus/v4.md</code> с шаблоном промпта.
            </div>
          )}
        </div>
      )}
    </div>
  )
}
