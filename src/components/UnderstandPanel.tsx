/**
 * Full-screen Understand Anything knowledge graph explorer.
 * Embeds the original dashboard UI inside Februus.
 */
import { lazy, Suspense, useCallback, useEffect, useState, Component, type ReactNode } from 'react'
import { X, Network, RefreshCw, ScanSearch, Loader2 } from 'lucide-react'
import { useStore } from '../store'
import { useT, t as tr } from '../lib/i18n'
import { checkUnderstandStatus, scanUnderstand } from '../understand/dataProvider'
import { invalidateSystemContextCache } from '../lib/agent/systemContext'
import { UnderstandScanHero } from './UnderstandScanHero'
import '../understand/dashboard/index.css'

const UnderstandDashboard = lazy(() =>
  import('../understand/dashboard/App').then((m) => ({ default: m.FebruusUnderstandApp })),
)

interface Props {
  open: boolean
  onClose: () => void
}

class UnderstandErrorBoundary extends Component<
  { children: ReactNode; onClose: () => void },
  { error: string | null }
> {
  state = { error: null as string | null }

  static getDerivedStateFromError(err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-fg-muted text-sm text-center max-w-lg mx-auto">
          <Network className="w-10 h-10 opacity-40" />
          <p className="text-fg">{tr('understand.loadFailed')}</p>
          <p className="text-[12px] opacity-80">{this.state.error}</p>
          <button
            type="button"
            onClick={this.props.onClose}
            className="mt-2 px-4 py-2 rounded-md bg-accent/15 text-accent hover:bg-accent/25 transition-colors"
          >
            {tr('understand.close')}
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

export function UnderstandPanel({ open, onClose }: Props) {
  const projectRoot = useStore((s) => s.project.root)
  const panelKey = useStore((s) => s.understandPanelKey)
  const setPanelKey = useStore((s) => s.setUnderstandPanelKey)
  const t = useT()

  const [hasGraph, setHasGraph] = useState<boolean | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [scanInfo, setScanInfo] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !projectRoot) {
      setHasGraph(null)
      return
    }
    let cancelled = false
    void checkUnderstandStatus(projectRoot).then((ok) => {
      if (!cancelled) setHasGraph(ok)
    })
    return () => {
      cancelled = true
    }
  }, [open, projectRoot, panelKey])

  const runScan = useCallback(async () => {
    if (!projectRoot || scanning) return
    setScanning(true)
    setScanError(null)
    setScanInfo(null)
    const res = await scanUnderstand(projectRoot)
    setScanning(false)
    if (res.ok) {
      setScanInfo(`${res.nodes} файлов · ${res.edges} связей`)
      setHasGraph(true)
      invalidateSystemContextCache(projectRoot)
      setPanelKey(Date.now())
    } else {
      setScanError(res.error)
    }
  }, [projectRoot, scanning, setPanelKey])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    },
    [onClose],
  )

  if (!open) return null

  return (
    <div
      className="understand-root understand-root--panel fixed inset-0 z-[45] flex flex-col bg-bg"
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
      aria-label={t('understand.title')}
    >
      {!projectRoot ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 text-fg-muted p-8">
          <Network className="w-12 h-12 opacity-40" />
          <p className="text-center max-w-md">{t('understand.noProject')}</p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md bg-accent/15 text-accent hover:bg-accent/25 transition-colors text-sm"
          >
            {t('understand.close')}
          </button>
        </div>
      ) : hasGraph === null ? (
        <div className="flex-1 flex items-center justify-center text-fg-muted">
          <Loader2 className="w-6 h-6 animate-spin opacity-50" />
        </div>
      ) : !hasGraph ? (
        <UnderstandScanHero
          scanning={scanning}
          error={scanError}
          onScan={runScan}
          onClose={onClose}
        />
      ) : (
        <>
          {scanInfo && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[60] px-3 py-1.5 rounded-lg bg-elevated/90 border border-border-subtle text-[12px] text-fg-muted backdrop-blur-sm pointer-events-none">
              {t('understand.graphUpdated')}: {scanInfo}
            </div>
          )}
          <UnderstandErrorBoundary onClose={onClose}>
            <Suspense
              fallback={
                <div className="flex-1 flex items-center justify-center text-fg-muted">
                  <RefreshCw className="w-6 h-6 animate-spin opacity-50" />
                </div>
              }
            >
              <UnderstandDashboard
                key={panelKey}
                projectRoot={projectRoot}
                onClose={onClose}
              />
            </Suspense>
          </UnderstandErrorBoundary>
          <div className="ua-graph-dock">
            <button
              type="button"
              onClick={runScan}
              disabled={scanning}
              className="p-2 rounded-full text-fg-muted hover:text-[#d4a54a] hover:bg-[#d4a54a]/10 transition-colors disabled:opacity-60"
              title={t('understand.rescanTitle')}
            >
              {scanning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ScanSearch className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setPanelKey(Date.now())}
              className="p-2 rounded-full text-fg-muted hover:text-[#d4a54a] hover:bg-[#d4a54a]/10 transition-colors"
              title={t('understand.refresh')}
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <div className="w-px h-5 bg-border-subtle/60 mx-0.5" />
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full text-fg-muted hover:text-fg hover:bg-elevated/80 transition-colors"
              title={t('understand.close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </>
      )}
    </div>
  )
}
