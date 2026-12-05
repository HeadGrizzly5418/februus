/**
 * Decorative overlay shown only when the active theme is `sakura`.
 *
 * - Falling sakura petals on a transparent canvas behind everything.
 * - Subtle katana SVG glyph anchored to the bottom-right of the editor area.
 * - Pointer-events: none — never intercepts clicks.
 *
 * v0.9.1: pause анимаций при `document.hidden` чтобы не жечь CPU/GPU
 * пока окно свёрнуто или закрыто фокусом. Petal count снижен 18 → 10
 * — этого достаточно для эффекта, GPU рисует в 2 раза меньше слоёв.
 */

import { useEffect, useState } from 'react'
import { useStore } from '../store'

const PETAL_COUNT = 10

interface PetalConfig {
  id: number
  left: number       // % across viewport
  delay: number      // s before first appearance
  duration: number   // s for full fall
  scale: number
  drift: number      // px horizontal drift at end
}

function generatePetals(): PetalConfig[] {
  return Array.from({ length: PETAL_COUNT }, (_, i) => ({
    id: i,
    left: Math.random() * 100,
    delay: Math.random() * 8,
    duration: 8 + Math.random() * 10,
    scale: 0.5 + Math.random() * 0.9,
    drift: 30 + Math.random() * 80,
  }))
}

export function SakuraOverlay() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'default')
  const [petals] = useState(generatePetals)
  // v0.9.1: pause petals when window/tab hidden — спасает CPU/GPU
  // ноутбука при свёрнутом окне.
  const [hidden, setHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden,
  )

  // Watch for data-theme changes to enable/disable the overlay.
  useEffect(() => {
    const obs = new MutationObserver(() => {
      setTheme(document.documentElement.dataset.theme || 'default')
    })
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    function onVis() {
      setHidden(document.hidden)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  if (theme !== 'sakura') return null

  return (
    <div className="pointer-events-none fixed inset-0 z-[9999] overflow-hidden">
      {petals.map((p) => (
        <div
          key={p.id}
          className="sakura-petal"
          style={
            {
              left: `${p.left}%`,
              animation: `fall ${p.duration}s linear ${p.delay}s infinite`,
              animationPlayState: hidden ? 'paused' : 'running',
              transform: `scale(${p.scale})`,
              willChange: 'transform, opacity',
              ['--drift' as string]: `${p.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
      <KatanaCorner />
    </div>
  )
}

/**
 * Decorative katana glyph anchored to the bottom-LEFT, sized to match the
 * sidebar width and lifted above the mini-player (if it's enabled) so the
 * two decorations don't overlap.
 */
function KatanaCorner() {
  const layout = useStore((s) => s.layout)
  const miniPlayerOn = useStore((s) => s.flags.miniPlayer)
  // Bottom offset: stack above mini-player (~96px tall) when it's visible.
  const bottom = miniPlayerOn ? 110 : 16
  // Width follows the sidebar; clamp to readable range.
  const sidebar = layout.leftCollapsed ? 240 : layout.leftWidth
  const width = Math.max(120, Math.min(sidebar - 32, 220))

  return (
    <KatanaSvg
      style={{ position: 'absolute', left: 16, bottom, width, opacity: 0.28 }}
    />
  )
}

/**
 * Reusable katana SVG. Same artwork as the title-bar glyph but scalable.
 * Pass any SVG props via ...rest.
 */
export function KatanaSvg(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 320 64" fill="none" aria-hidden {...props}>
      <defs>
        <linearGradient id="kt-blade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.95" />
          <stop offset="50%" stopColor="#ffe5ee" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#ff8aaf" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id="kt-edge" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Long curved blade */}
      <path d="M 70 30 Q 200 18, 305 22 L 305 30 Q 200 28, 72 36 Z" fill="url(#kt-blade)" />
      <path d="M 80 28 Q 200 20, 300 24" stroke="url(#kt-edge)" strokeWidth="1" fill="none" />
      {/* Tsuba (guard) */}
      <rect x="60" y="22" width="6" height="20" rx="1" fill="#3a1a35" />
      <circle cx="63" cy="32" r="9" fill="#5a2a4d" stroke="#ff8aaf" strokeWidth="1" />
      {/* Tsuka (handle) */}
      <rect x="20" y="27" width="42" height="10" rx="2" fill="#21111e" stroke="#4c2747" />
      {[24, 32, 40, 48, 56].map((x) => (
        <line key={x} x1={x} y1="27" x2={x + 3} y2="37" stroke="#9e7a91" strokeWidth="0.6" />
      ))}
      {/* Pommel */}
      <rect x="14" y="28" width="6" height="8" rx="1" fill="#5a2a4d" />
    </svg>
  )
}
