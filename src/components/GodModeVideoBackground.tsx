/**
 * Фон режима бога — зацикленное видео `video/video1.*` вместо
 * статичного постера «Кумо но Самурай».
 */
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { assetUrl } from '../lib/assetUrl'
import { GOD_MODE_VIDEO_SOURCES } from '../lib/godModeVideo'

export function GodModeVideoBackground() {
  const fullModeActive = useStore((s) => s.fullModeActive)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [hidden, setHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden,
  )

  useEffect(() => {
    function onVis() {
      setHidden(document.hidden)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => {
    const v = videoRef.current
    if (!v || !fullModeActive) return
    if (hidden) {
      v.pause()
      return
    }
    void v.play().catch(() => {})
  }, [fullModeActive, hidden])

  if (!fullModeActive) return null

  return (
    <>
      <video
        ref={videoRef}
        className="pointer-events-none fixed inset-0 z-[-1] god-mode-video"
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        aria-hidden
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          opacity: hidden ? 0 : 0.85,
          filter: 'saturate(0.95) contrast(1.0)',
          transition: 'opacity 400ms linear',
        }}
      >
        {GOD_MODE_VIDEO_SOURCES.map((s) => (
          <source key={s.path} src={assetUrl(s.path)} type={s.type} />
        ))}
      </video>

      <div
        className="pointer-events-none fixed inset-0 z-[-1]"
        aria-hidden
        style={{
          background:
            'linear-gradient(180deg, rgba(8,18,22,0.35) 0%, rgba(8,18,22,0.15) 40%, rgba(8,18,22,0.35) 100%)',
        }}
      />

      <div
        className="pointer-events-none fixed inset-0 z-[-1]"
        aria-hidden
        style={{
          background:
            'radial-gradient(ellipse at center, transparent 35%, rgba(8,18,22,0.4) 100%)',
        }}
      />
    </>
  )
}
