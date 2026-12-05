/**
 * Decorative overlay для темы `kslv-noh` — эстетика обложек KSLV Esquire:
 * хання-маски, VHS-glitch, охра + кровавый красный.
 *
 * v0.9.2: вместо самописной SVG-маски используем реальные `.webp`
 * картинки из `public/themes/noh/mask-1..7.webp` (7 масок). Рендеринг:
 *
 *  1. **Ambient mask in corner** — одна из масок плавно проявляется
 *     в нижнем-левом углу проводника, через 25-40 сек cross-fade
 *     меняется на следующую (random, без повторов подряд).
 *
 *  2. **Glitch flash** — раз в 60-180 сек случайная маска на 250 ms
 *     «мигает» полупрозрачно по центру экрана с горизонтальным
 *     chromatic-сдвигом и сразу гаснет. Эффект «привидение пробежало».
 *
 *  3. **VHS scanlines + slow chromatic-sweep** на overlay — GPU-only.
 *
 *  4. **Случайные creepy-laugh звуки** (3 mp3 в `public/sounds/`):
 *     один welcome-laugh при включении темы, далее каждые 5-10 минут
 *     пока окно видимо. Mute-toggle — иконка рядом с маской.
 *
 * Performance:
 *  - Все CSS-анимации — на `transform` / `opacity`, никакого layout
 *    перерасчёта.
 *  - При `document.hidden` — pause всех анимаций + audio.pause +
 *    timer.clear для glitch и laugh schedulers.
 */

import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { assetUrl } from '../lib/assetUrl'

// ─── Константы ───────────────────────────────────────────────────────────

const MASKS = [
  assetUrl('/themes/noh/mask-1.webp'),
  assetUrl('/themes/noh/mask-2.webp'),
  assetUrl('/themes/noh/mask-3.webp'),
  assetUrl('/themes/noh/mask-4.webp'),
  assetUrl('/themes/noh/mask-5.webp'),
  assetUrl('/themes/noh/mask-6.webp'),
  assetUrl('/themes/noh/mask-7.webp'),
] as const

const LAUGH_FILES = [
  assetUrl('/sounds/creepy-laugh-single-male-short.mp3'),
  assetUrl('/sounds/creepy-laugh-solitary-male-jellied-sharp.mp3'),
  assetUrl('/sounds/creepy-male-laughter-in-noisy-space.mp3'),
] as const

const MASK_ROTATION_MIN_MS = 12_000
const MASK_ROTATION_MAX_MS = 20_000
const LAUGH_MIN_MS = 5 * 60_000
const LAUGH_MAX_MS = 10 * 60_000
const GLITCH_MIN_MS = 60_000
const GLITCH_MAX_MS = 180_000

function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min))
}

function pickDifferent<T>(arr: readonly T[], not: T | null): T {
  if (arr.length <= 1) return arr[0]
  while (true) {
    const c = arr[Math.floor(Math.random() * arr.length)]
    if (c !== not) return c
  }
}

// ─── Component ───────────────────────────────────────────────────────────

export function NohOverlay() {
  const [theme, setTheme] = useState(
    () => document.documentElement.dataset.theme || 'default',
  )
  const [hidden, setHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden,
  )

  // Текущая маска в углу + предыдущая для cross-fade перехода.
  const [cornerMask, setCornerMask] = useState<string>(MASKS[0])
  const [cornerKey, setCornerKey] = useState(0) // re-key для перезапуска анимации fade-in

  // Активный glitch-flash (null = ничего не показываем).
  const [glitch, setGlitch] = useState<string | null>(null)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const laughTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rotationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const glitchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const playedWelcomeRef = useRef(false)

  // ─── Theme switching ───────────────────────────────────────────────
  useEffect(() => {
    const obs = new MutationObserver(() => {
      setTheme(document.documentElement.dataset.theme || 'default')
    })
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    return () => obs.disconnect()
  }, [])

  // ─── Visibility (window minimized / hidden tab) ────────────────────
  useEffect(() => {
    function onVis() {
      const isHidden = document.hidden
      setHidden(isHidden)
      if (isHidden) audioRef.current?.pause()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // ─── Audio helpers ─────────────────────────────────────────────────
  function playRandomLaugh() {
    if (typeof document !== 'undefined' && document.hidden) return
    try {
      const a = audioRef.current ?? new Audio()
      audioRef.current = a
      a.src = LAUGH_FILES[Math.floor(Math.random() * LAUGH_FILES.length)]
      a.volume = 0.32
      // play() возвращает Promise — autoplay-policy блокирует звук пока
      // юзер не кликнул хоть раз. Глушим ошибку молча.
      void a.play().catch(() => {})
    } catch {
      /* WebAudio недоступен */
    }
  }

  // ─── Theme deactivation cleanup ────────────────────────────────────
  useEffect(() => {
    if (theme !== 'kslv-noh') {
      audioRef.current?.pause()
      if (laughTimerRef.current) clearTimeout(laughTimerRef.current)
      if (rotationTimerRef.current) clearTimeout(rotationTimerRef.current)
      if (glitchTimerRef.current) clearTimeout(glitchTimerRef.current)
      laughTimerRef.current = null
      rotationTimerRef.current = null
      glitchTimerRef.current = null
      playedWelcomeRef.current = false
      setGlitch(null)
    }
  }, [theme])

  // ─── Welcome laugh (once per theme activation) ─────────────────────
  useEffect(() => {
    if (theme !== 'kslv-noh' || playedWelcomeRef.current) return
    playedWelcomeRef.current = true
    const id = setTimeout(playRandomLaugh, 800)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme])

  // ─── Mask rotation in corner ───────────────────────────────────────
  useEffect(() => {
    if (theme !== 'kslv-noh' || hidden) return
    function rotate() {
      setCornerMask((prev) => {
        const next = pickDifferent(MASKS, prev)
        return next
      })
      setCornerKey((k) => k + 1)
      rotationTimerRef.current = setTimeout(
        rotate,
        randInt(MASK_ROTATION_MIN_MS, MASK_ROTATION_MAX_MS),
      )
    }
    rotationTimerRef.current = setTimeout(
      rotate,
      randInt(MASK_ROTATION_MIN_MS, MASK_ROTATION_MAX_MS),
    )
    return () => {
      if (rotationTimerRef.current) {
        clearTimeout(rotationTimerRef.current)
        rotationTimerRef.current = null
      }
    }
  }, [theme, hidden])

  // ─── Glitch flash scheduler ────────────────────────────────────────
  useEffect(() => {
    if (theme !== 'kslv-noh' || hidden) return
    function schedule() {
      glitchTimerRef.current = setTimeout(() => {
        const mask = pickDifferent(MASKS, null)
        setGlitch(mask)
        // Глитч длится 250 мс, потом гаснет.
        setTimeout(() => setGlitch(null), 250)
        schedule()
      }, randInt(GLITCH_MIN_MS, GLITCH_MAX_MS))
    }
    schedule()
    return () => {
      if (glitchTimerRef.current) {
        clearTimeout(glitchTimerRef.current)
        glitchTimerRef.current = null
      }
    }
  }, [theme, hidden])

  // ─── Recurring laugh ───────────────────────────────────────────────
  useEffect(() => {
    if (theme !== 'kslv-noh' || hidden) return
    function schedule() {
      laughTimerRef.current = setTimeout(() => {
        playRandomLaugh()
        schedule()
      }, randInt(LAUGH_MIN_MS, LAUGH_MAX_MS))
    }
    schedule()
    return () => {
      if (laughTimerRef.current) {
        clearTimeout(laughTimerRef.current)
        laughTimerRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, hidden])

  if (theme !== 'kslv-noh') return null

  return (
    <>
      {/* Полноэкранный пассивный overlay: scanlines + vignette */}
      <div
        className="pointer-events-none fixed inset-0 z-[9998] overflow-hidden"
        style={{
          mixBlendMode: 'overlay',
          backgroundImage: [
            'repeating-linear-gradient(0deg, rgba(0,0,0,0.18) 0 1px, transparent 1px 3px)',
            'radial-gradient(ellipse at center, transparent 50%, rgba(0,0,0,0.6) 100%)',
          ].join(', '),
          opacity: hidden ? 0 : 0.85,
          transition: 'opacity 250ms linear',
        }}
      />

      {/* Rare flares — редкие красные блики, как будто что-то «выходит»
          сквозь экран. Spawn'ятся раз в 8-15 сек случайно, фейдят за
          1.4 сек, никогда не пересекают центр (UI читаем). */}
      {!hidden && <NohFlares />}

      <style>{`
        @keyframes noh-mask-fade-in {
          from { opacity: 0; transform: translateY(8px) scale(0.98); }
          to   { opacity: 0.42; transform: translateY(0) scale(1); }
        }
        @keyframes noh-glow-pulse {
          0%, 100% { filter: drop-shadow(0 0 8px rgba(200,54,42,0.35)) saturate(0.9); }
          50%      { filter: drop-shadow(0 0 22px rgba(200,54,42,0.7)) saturate(1.1); }
        }
        @keyframes noh-glitch-flash {
          0%   { opacity: 0; transform: translate(-50%, -50%) scale(1.04); }
          15%  { opacity: 0.55; transform: translate(calc(-50% + 4px), -50%) scale(1.0); }
          30%  { opacity: 0.45; transform: translate(calc(-50% - 6px), -50%) scale(1.0); filter: hue-rotate(-15deg); }
          60%  { opacity: 0.35; transform: translate(-50%, -50%) scale(0.99); }
          100% { opacity: 0; transform: translate(-50%, -50%) scale(0.96); }
        }
        .noh-mask-corner {
          animation: noh-mask-fade-in 1.4s ease-out forwards,
                     noh-glow-pulse 5s ease-in-out 1.4s infinite;
        }
      `}</style>

      <NohMaskCorner
        src={cornerMask}
        animKey={cornerKey}
        hidden={hidden}
      />

      {/* Тонкие drift-маски в фоне всего приложения (за UI, очень слабая
          opacity) + красные граффити-надписи на полях. Аналогично
          LockScreen, но calmer — не отвлекают от работы. */}
      {!hidden && <NohAmbientMasks />}
      {!hidden && <NohSideGraffiti />}

      {/* Glitch flash — фуллскрин, центр, 250ms */}
      {glitch && (
        <div
          className="pointer-events-none fixed inset-0 z-[9999] flex items-center justify-center overflow-hidden"
          aria-hidden
        >
          <img
            src={glitch}
            decoding="async"
            draggable={false}
            alt=""
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              maxWidth: '60vw',
              maxHeight: '70vh',
              opacity: 0,
              animation: 'noh-glitch-flash 250ms steps(8, end) forwards',
              filter: 'contrast(1.1) saturate(0.85)',
              mixBlendMode: 'screen',
            }}
          />
          {/* Дополнительная RGB-сдвинутая копия для глитч-эффекта */}
          <img
            src={glitch}
            decoding="async"
            draggable={false}
            alt=""
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              maxWidth: '60vw',
              maxHeight: '70vh',
              opacity: 0,
              animation: 'noh-glitch-flash 250ms steps(8, end) forwards',
              filter: 'hue-rotate(180deg) contrast(1.4)',
              mixBlendMode: 'difference',
              transform: 'translate(calc(-50% + 3px), -50%)',
            }}
          />
        </div>
      )}
    </>
  )
}

/**
 * Hannya-mask glyph + sound-toggle, anchored to the bottom-left of the
 * file tree (same anchor as KatanaCorner). Width adapts to sidebar width.
 *
 * Использует реальную webp-картинку с cross-fade при ротации (re-key
 * элемента → React пересоздаёт `<img>` → fade-in анимация играется
 * заново).
 */
function NohMaskCorner({
  src,
  animKey,
  hidden,
}: {
  src: string
  animKey: number
  hidden: boolean
}) {
  const layout = useStore((s) => s.layout)
  const miniPlayerOn = useStore((s) => s.flags.miniPlayer)
  const skillsPanelOpen = useStore((s) => s.skillsPanelOpen)
  // v0.9.3: миниплеер ~96px высотой; держим маску над ним с зазором 16px,
  // чтобы они не пересекались. Без миниплеера — обычный отступ снизу.
  const bottom = miniPlayerOn ? 130 : 16
  const sidebar = layout.leftCollapsed ? 240 : layout.leftWidth
  // Уменьшим максимальную ширину до 180 (было 220) — чтобы маска не съедала
  // нижнюю часть проводника. Высота равна ширине: исходные картинки
  // квадратные (~1:1), и при aspect-ratio 1:1.05 низ изображения обрезался.
  const width = Math.max(120, Math.min(sidebar - 32, 180))
  const height = width

  // Скрываем когда открыты модалки (Skills) — декорация не должна торчать
  // поверх dimming-overlay. Также прячем когда сама маска `hidden`.
  if (skillsPanelOpen) return null

  return (
    <div
      // z-30 (а не 9999) — декорация должна быть НИЖЕ модалок и плеера.
      // pointer-events-none гарантирует что она не перехватывает клики
      // по проводнику. Полупрозрачная по умолчанию (как лого), при
      // наведении возвращает полную видимость.
      className="pointer-events-none fixed z-[20] opacity-50 hover:opacity-100 transition-opacity duration-200"
      style={{ left: 16, bottom, width, height }}
    >
      <div
        className="relative overflow-hidden"
        style={{
          width,
          height,
          borderRadius: 6,
          // Двойной красный border + чёрная подложка под текстуру
          boxShadow: [
            '0 0 0 1px rgba(220,40,30,0.5)',
            '0 0 0 3px rgba(60,8,5,0.6)',
            '0 0 24px rgba(220,40,30,0.35)',
            '0 6px 18px rgba(0,0,0,0.6)',
          ].join(', '),
          background: 'linear-gradient(180deg, #150806 0%, #0a0303 100%)',
        }}
      >
        <img
          // re-key чтобы React пересоздал DOM-элемент и анимация fade-in
          // запустилась заново при смене src.
          key={animKey}
          src={src}
          decoding="async"
          loading="eager"
          draggable={false}
          alt=""
          aria-hidden
          className={hidden ? '' : 'noh-mask-corner'}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            opacity: hidden ? 0 : undefined,
            filter: 'contrast(1.05) saturate(0.95)',
          }}
        />
        {/* Scanlines поверх маски — VHS-фактура */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(0,0,0,0.3) 0 1px, transparent 1px 3px)',
            mixBlendMode: 'overlay',
            opacity: 0.6,
          }}
        />
        {/* Bottom dark gradient — лёгкая тень под подбородком, чтобы
            маска не сливалась с UI снизу. */}
        <div
          className="absolute inset-x-0 bottom-0 pointer-events-none"
          style={{
            height: '40%',
            background:
              'linear-gradient(180deg, transparent, rgba(15,3,3,0.85))',
          }}
        />
        {/* Pulse-flash при смене картинки (через тот же animKey) */}
        <div
          key={`flash-${animKey}`}
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle, rgba(255,40,30,0.45), transparent 70%)',
            opacity: 0,
            animation: hidden ? 'none' : 'noh-corner-flash 600ms ease-out forwards',
            mixBlendMode: 'screen',
          }}
        />
      </div>
      <style>{`
        @keyframes noh-corner-flash {
          0%   { opacity: 0; }
          25%  { opacity: 1; }
          100% { opacity: 0; }
        }
      `}</style>
    </div>
  )
}

/**
 * Re-export — используется в About / Settings preview если нужно
 * иконку темы. Возвращает первую маску, без анимаций.
 */
export function HannyaSvg(props: React.ImgHTMLAttributes<HTMLImageElement>) {
  return (
    <img
      src={MASKS[0]}
      decoding="async"
      draggable={false}
      alt=""
      aria-hidden
      {...props}
    />
  )
}


// ─── Ambient drift-masks (фон всего приложения) ──────────────────────────

interface AmbientMask {
  id: number
  src: string
  startLeft: number
  startTop: number
  driftX: number
  driftY: number
  duration: number
  delay: number
  startScale: number
  endScale: number
}

function makeAmbientMasks(count: number): AmbientMask[] {
  const arr: AmbientMask[] = []
  for (let i = 0; i < count; i++) {
    arr.push({
      id: Date.now() + i + Math.random(),
      src: MASKS[Math.floor(Math.random() * MASKS.length)],
      // Появляются по краям кадра, не в центре где UI.
      startLeft: Math.random() < 0.5 ? randInt(2, 18) : randInt(72, 92),
      startTop: randInt(15, 70),
      driftX: (Math.random() - 0.5) * 80,
      driftY: -50 - Math.random() * 60, // движение чуть вверх
      duration: 18000 + Math.random() * 10000,
      delay: i * 4500 + Math.random() * 2000,
      startScale: 0.35 + Math.random() * 0.15,
      endScale: 0.6 + Math.random() * 0.25,
    })
  }
  return arr
}

/**
 * Фоновые маски, тонко плывут по краям приложения. Очень низкая opacity
 * (≤ 0.18) чтобы не мешать чтению кода и UI. z-index 1 (над gradient
 * фоном, ПОД всеми панелями).
 */
function NohAmbientMasks() {
  const [masks, setMasks] = useState<AmbientMask[]>(() => makeAmbientMasks(2))

  useEffect(() => {
    let alive = true
    function spawnMore() {
      if (!alive) return
      setMasks((prev) => {
        const now = Date.now()
        const filtered = prev.filter((m) => now - m.id < 30000)
        return [...filtered, ...makeAmbientMasks(1)]
      })
    }
    const id = setInterval(spawnMore, 8000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [])

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[1] overflow-hidden"
      aria-hidden
    >
      {masks.map((m) => (
        <img
          key={m.id}
          src={m.src}
          decoding="async"
          loading="eager"
          draggable={false}
          alt=""
          style={{
            position: 'absolute',
            left: `${m.startLeft}%`,
            top: `${m.startTop}%`,
            width: 220,
            height: 'auto',
            opacity: 0,
            animation: `noh-ambient-drift ${m.duration}ms ease-in-out ${m.delay}ms forwards`,
            ['--ax-dx' as string]: `${m.driftX}px`,
            ['--ax-dy' as string]: `${m.driftY}px`,
            ['--ax-start-scale' as string]: m.startScale,
            ['--ax-end-scale' as string]: m.endScale,
            filter: 'contrast(0.9) saturate(0.7) blur(0.5px)',
            mixBlendMode: 'screen',
            WebkitMaskImage:
              'radial-gradient(ellipse at center, black 45%, transparent 88%)',
            maskImage:
              'radial-gradient(ellipse at center, black 45%, transparent 88%)',
          }}
        />
      ))}
      <style>{`
        @keyframes noh-ambient-drift {
          0%   { opacity: 0; transform: translate(0,0) scale(var(--ax-start-scale)); }
          18%  { opacity: 0.18; }
          82%  { opacity: 0.14; }
          100% { opacity: 0; transform: translate(var(--ax-dx), var(--ax-dy)) scale(var(--ax-end-scale)); }
        }
      `}</style>
    </div>
  )
}

// ─── Side graffiti (красные надписи под углом по бокам приложения) ───────
//
// Live в верхнем и нижнем диапазонах, чтобы не лезть на welcome-screen
// и editor-content по центру.

const APP_GRAFFITI_LEFT: { text: string; top: string; rotate: number; size: number }[] = [
  { text: 'NOH', top: '8%', rotate: -16, size: 44 },
  { text: 'KSLV', top: '88%', rotate: -12, size: 36 },
]

const APP_GRAFFITI_RIGHT: { text: string; top: string; rotate: number; size: number }[] = [
  { text: '666', top: '10%', rotate: 14, size: 48 },
  { text: 'HANNYA', top: '90%', rotate: 16, size: 30 },
]

/**
 * Граффити-надписи на самом краю экрана: левая 24px-полоска и правая.
 * Очень низкая opacity (~0.12) чтобы UI оставался читаемым. Появляются
 * один раз при включении темы.
 */
function NohSideGraffiti() {
  return (
    <div
      className="pointer-events-none fixed inset-0 z-[1] overflow-hidden select-none"
      aria-hidden
    >
      {/* Левый край — узкая полоска у самого бортика */}
      <div className="absolute left-0 top-0 bottom-0 w-[80px]">
        {APP_GRAFFITI_LEFT.map((g, i) => (
          <div
            key={i}
            className="absolute left-1 noh-app-graffiti"
            style={{
              top: g.top,
              transform: `rotate(${g.rotate}deg)`,
              fontFamily: "'Permanent Marker', 'Caveat', 'Bebas Neue', cursive",
              fontWeight: 900,
              fontSize: g.size,
              color: 'rgba(220,40,30,0.42)',
              letterSpacing: '0.05em',
              textShadow:
                '1px 1px 0 rgba(80,8,5,0.3), -1px 1px 0 rgba(255,80,60,0.18), 0 0 12px rgba(220,40,30,0.2)',
              animationDelay: `${i * 0.4 + 0.2}s`,
              filter: 'url(#noh-app-rough)',
              opacity: 0,
              whiteSpace: 'nowrap',
            }}
          >
            {g.text}
          </div>
        ))}
      </div>
      {/* Правый край */}
      <div className="absolute right-0 top-0 bottom-0 w-[80px]">
        {APP_GRAFFITI_RIGHT.map((g, i) => (
          <div
            key={i}
            className="absolute right-1 noh-app-graffiti"
            style={{
              top: g.top,
              transform: `rotate(${g.rotate}deg)`,
              fontFamily: "'Permanent Marker', 'Caveat', 'Bebas Neue', cursive",
              fontWeight: 900,
              fontSize: g.size,
              color: 'rgba(220,40,30,0.42)',
              letterSpacing: '0.05em',
              textShadow:
                '-1px 1px 0 rgba(80,8,5,0.3), 1px 1px 0 rgba(255,80,60,0.18), 0 0 12px rgba(220,40,30,0.2)',
              animationDelay: `${i * 0.4 + 0.5}s`,
              filter: 'url(#noh-app-rough)',
              opacity: 0,
              whiteSpace: 'nowrap',
            }}
          >
            {g.text}
          </div>
        ))}
      </div>

      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
        <defs>
          <filter id="noh-app-rough">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" />
            <feDisplacementMap in="SourceGraphic" scale="1.5" />
          </filter>
        </defs>
      </svg>

      <style>{`
        @keyframes noh-app-graffiti-in {
          0%   { opacity: 0; }
          60%  { opacity: 0.45; }
          100% { opacity: 0.32; }
        }
        .noh-app-graffiti {
          animation: noh-app-graffiti-in 1.4s ease-out forwards;
        }
      `}</style>
    </div>
  )
}


// ─── Rare red flares — «что-то выходит» сквозь экран ─────────────────────

interface Flare {
  id: number
  x: number          // % по горизонтали
  y: number          // % по вертикали
  size: number       // px — диаметр блика
  hue: 'red' | 'amber'
  duration: number   // ms
}

function makeFlare(): Flare {
  // Появляются по краям экрана (по бокам и сверху/снизу), не в центре где UI.
  const edge = Math.random()
  let x: number
  let y: number
  if (edge < 0.4) {
    // Левый край
    x = randInt(2, 18)
    y = randInt(15, 85)
  } else if (edge < 0.8) {
    // Правый край
    x = randInt(82, 98)
    y = randInt(15, 85)
  } else if (edge < 0.9) {
    // Верх
    x = randInt(20, 80)
    y = randInt(2, 18)
  } else {
    // Низ
    x = randInt(20, 80)
    y = randInt(82, 98)
  }
  return {
    id: Date.now() + Math.random(),
    x,
    y,
    size: 280 + Math.random() * 220,
    hue: Math.random() < 0.85 ? 'red' : 'amber',
    duration: 1200 + Math.random() * 600,
  }
}

/**
 * Редкие красные блики (radial-gradient soft glow), как будто что-то
 * «выходит» сквозь экран на мгновение. Spawn раз в 8-15 сек, фейдят
 * за ~1.4 сек. GPU-only, никаких setState на каждый кадр.
 */
function NohFlares() {
  const [flares, setFlares] = useState<Flare[]>([])

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null

    function schedule() {
      const delay = randInt(8000, 15000)
      timer = setTimeout(() => {
        if (!alive) return
        if (typeof document !== 'undefined' && document.hidden) {
          schedule()
          return
        }
        const flare = makeFlare()
        setFlares((prev) => [...prev, flare])
        // Удаляем после окончания анимации.
        setTimeout(() => {
          if (!alive) return
          setFlares((prev) => prev.filter((f) => f.id !== flare.id))
        }, flare.duration + 100)
        schedule()
      }, delay)
    }
    schedule()

    return () => {
      alive = false
      if (timer) clearTimeout(timer)
    }
  }, [])

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[9997] overflow-hidden"
      aria-hidden
    >
      {flares.map((f) => {
        const color =
          f.hue === 'red'
            ? 'rgba(220,40,30,0.55)'
            : 'rgba(220,140,40,0.45)'
        return (
          <div
            key={f.id}
            style={{
              position: 'absolute',
              left: `${f.x}%`,
              top: `${f.y}%`,
              width: f.size,
              height: f.size,
              transform: 'translate(-50%, -50%)',
              background: `radial-gradient(circle, ${color} 0%, transparent 65%)`,
              opacity: 0,
              animation: `noh-flare ${f.duration}ms ease-out forwards`,
              mixBlendMode: 'screen',
              filter: 'blur(8px)',
              willChange: 'opacity, transform',
            }}
          />
        )
      })}
      <style>{`
        @keyframes noh-flare {
          0%   { opacity: 0; transform: translate(-50%, -50%) scale(0.65); }
          25%  { opacity: 0.85; transform: translate(-50%, -50%) scale(1.0); }
          55%  { opacity: 0.55; transform: translate(-50%, -50%) scale(1.15); }
          100% { opacity: 0; transform: translate(-50%, -50%) scale(1.4); }
        }
      `}</style>
    </div>
  )
}
