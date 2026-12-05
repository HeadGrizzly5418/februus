/**
 * Экран первого скана — визуал «Understand Anything» (SCAN → MAP → TEACH).
 */

import { Loader2, ScanSearch, Sparkles } from 'lucide-react'
import { useLanguage } from '../lib/i18n'

interface Props {
  scanning: boolean
  error: string | null
  onScan: () => void
  onClose: () => void
}

export function UnderstandScanHero({ scanning, error, onScan, onClose }: Props) {
  const [lang] = useLanguage()
  const en = lang === 'en'

  const copy = en
    ? {
        title: 'Understand Anything',
        subtitle: "We don't just map your code. We teach it.",
        codebase: 'YOUR CODEBASE',
        tour: 'YOUR GUIDED TOUR',
        codeStructure: 'CODE STRUCTURE',
        businessLogic: 'BUSINESS LOGIC',
        knowledgeBase: 'KNOWLEDGE BASE',
        scan: 'SCAN',
        map: 'MAP',
        teach: 'TEACH',
        cta: 'Scan project',
        scanning: 'Scanning…',
        close: 'Close',
        pills: ['Guided Tours', 'Semantic Search', 'Diff Impact', 'Layer View'],
        footer: 'Works with Claude Code · Codex · Cursor · Copilot · Gemini CLI · OpenCode · and more',
      }
    : {
        title: 'Understand Anything',
        subtitle: 'Мы не просто картируем код. Мы его обучаем.',
        codebase: 'ВАША КОДОВАЯ БАЗА',
        tour: 'ВАШ GUIDED TOUR',
        codeStructure: 'СТРУКТУРА КОДА',
        businessLogic: 'БИЗНЕС-ЛОГИКА',
        knowledgeBase: 'БАЗА ЗНАНИЙ',
        scan: 'СКАН',
        map: 'КАРТА',
        teach: 'ОБУЧЕНИЕ',
        cta: 'Сканировать проект',
        scanning: 'Сканирую…',
        close: 'Закрыть',
        pills: ['Guided Tours', 'Semantic Search', 'Diff Impact', 'Layer View'],
        footer: 'Claude Code · Codex · Cursor · Copilot · Gemini CLI · OpenCode и др.',
      }

  const steps = [
    { n: 1, label: copy.scan },
    { n: 2, label: copy.map },
    { n: 3, label: copy.teach },
  ]

  return (
    <div className="ua-scan-hero flex-1 min-h-0 flex flex-col items-center justify-center relative overflow-hidden px-6 py-10">
      <div className="ua-scan-hero-glow" aria-hidden />

      <header className="relative z-10 text-center mb-8 max-w-3xl">
        <h1 className="ua-scan-title">{copy.title}</h1>
        <p className="ua-scan-subtitle mt-3">{copy.subtitle}</p>
      </header>

      <div className="relative z-10 w-full max-w-5xl grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-6 lg:gap-4 items-center">
        {/* Chaotic codebase */}
        <div className="ua-scan-panel">
          <p className="ua-scan-panel-label">{copy.codebase}</p>
          <svg viewBox="0 0 200 160" className="w-full max-w-[220px] mx-auto h-36" aria-hidden>
            <defs>
              <radialGradient id="mess-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="rgba(120,120,130,0.15)" />
                <stop offset="100%" stopColor="transparent" />
              </radialGradient>
            </defs>
            <circle cx="100" cy="80" r="70" fill="url(#mess-glow)" />
            {[
              [40, 50, 120, 90],
              [60, 110, 140, 40],
              [130, 60, 70, 120],
              [90, 30, 110, 130],
              [50, 80, 150, 70],
              [80, 100, 130, 50],
              [100, 40, 80, 110],
            ].map(([x1, y1, x2, y2], i) => (
              <line
                key={i}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="rgba(140,140,150,0.35)"
                strokeWidth="1"
              />
            ))}
            {[
              [55, 65],
              [95, 45],
              [130, 85],
              [75, 100],
              [110, 55],
            ].map(([cx, cy], i) => (
              <g key={i} transform={`translate(${cx - 8}, ${cy - 8})`}>
                <rect width="16" height="16" rx="2" fill="rgba(80,80,90,0.5)" stroke="rgba(120,120,130,0.4)" />
                <text x="8" y="11" textAnchor="middle" fill="rgba(180,180,190,0.6)" fontSize="8">
                  {'</>'}
                </text>
              </g>
            ))}
          </svg>
        </div>

        {/* Golden path SCAN → MAP → TEACH */}
        <div className="flex flex-col items-center gap-3 py-4">
          <div className="ua-golden-path hidden lg:block" aria-hidden>
            <div className="ua-golden-path-line" />
          </div>
          <div className="flex flex-col gap-4">
            {steps.map((s) => (
              <div key={s.n} className="ua-scan-step">
                <span className="ua-scan-step-num">{s.n}</span>
                <span className="ua-scan-step-label">{s.label}</span>
              </div>
            ))}
          </div>
          <div className="ua-crab-mascot mt-2" title="Februus" aria-hidden>
            🦀
          </div>
        </div>

        {/* Guided tour branches */}
        <div className="ua-scan-panel">
          <p className="ua-scan-panel-label">{copy.tour}</p>
          <div className="space-y-4 mt-2">
            {[
              { label: copy.codeStructure, nodes: [3, 2, 1] },
              { label: copy.businessLogic, nodes: [4] },
              { label: copy.knowledgeBase, nodes: [2, 3, 2] },
            ].map((branch) => (
              <div key={branch.label}>
                <p className="text-[9px] uppercase tracking-[0.2em] text-[#d4a54a]/80 mb-1.5">
                  {branch.label}
                </p>
                <svg viewBox="0 0 180 28" className="w-full h-7" aria-hidden>
                  <line x1="0" y1="14" x2="180" y2="14" stroke="rgba(212,165,74,0.25)" strokeWidth="1" />
                  {branch.nodes.map((_, i, arr) => {
                    const x = 20 + (i * 140) / Math.max(arr.length - 1, 1)
                    return (
                      <g key={i}>
                        {i > 0 && (
                          <line
                            x1={20 + ((i - 1) * 140) / Math.max(arr.length - 1, 1)}
                            y1="14"
                            x2={x}
                            y2="14"
                            stroke="#d4a54a"
                            strokeWidth="1.5"
                            className="ua-golden-edge"
                          />
                        )}
                        <circle cx={x} cy="14" r="5" fill="#d4a54a" className="ua-golden-node" />
                      </g>
                    )
                  })}
                </svg>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="relative z-10 flex flex-wrap justify-center gap-2 mt-8">
        {copy.pills.map((pill) => (
          <span key={pill} className="ua-feature-pill">
            {pill}
          </span>
        ))}
      </div>

      <div className="relative z-10 mt-8 flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={onScan}
          disabled={scanning}
          className="ua-scan-cta"
        >
          {scanning ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {copy.scanning}
            </>
          ) : (
            <>
              <ScanSearch className="w-4 h-4" />
              {copy.cta}
            </>
          )}
        </button>
        {error && <p className="text-[12px] text-red-400 max-w-sm text-center">{error}</p>}
        <button
          type="button"
          onClick={onClose}
          className="text-sm text-fg-muted hover:text-fg transition-colors"
        >
          {copy.close}
        </button>
      </div>

      <p className="relative z-10 mt-6 text-[10px] text-fg-muted/60 text-center max-w-lg flex items-center gap-1.5">
        <Sparkles size={10} className="text-accent shrink-0" />
        {copy.footer}
      </p>
    </div>
  )
}
