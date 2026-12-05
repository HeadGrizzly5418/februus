/**
 * Оверлеи canvas графа: vignette при фокусе, skeleton загрузки, spotlight тура.
 */

interface VignetteProps {
  active: boolean
  tour?: boolean
}

export function GraphVignette({ active, tour }: VignetteProps) {
  if (!active) return null
  return (
    <div
      className={`ua-graph-vignette pointer-events-none ${tour ? 'ua-graph-vignette-tour' : ''}`}
      aria-hidden
    />
  )
}

interface LoadingProps {
  message: string
  tour?: boolean
}

export function GraphLoadingOverlay({ message, tour }: LoadingProps) {
  return (
    <div className="ua-graph-loading-overlay" aria-live="polite">
      <div className="ua-graph-loading-skeleton" aria-hidden>
        {Array.from({ length: 12 }).map((_, i) => (
          <div
            key={i}
            className="ua-graph-skeleton-node"
            style={{
              left: `${8 + (i % 4) * 22}%`,
              top: `${12 + Math.floor(i / 4) * 28}%`,
              animationDelay: `${i * 0.08}s`,
            }}
          />
        ))}
      </div>
      <p className="ua-graph-loading-text">
        {tour && <span className="ua-golden-dot" aria-hidden />}
        {message}
      </p>
    </div>
  )
}
