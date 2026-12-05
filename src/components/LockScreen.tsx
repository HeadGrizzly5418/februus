/**
 * LockScreen — пароль при запуске приложения.
 *
 * Поведение:
 *  - При неправильном вводе — короткая встряска и подсказка.
 *  - При правильном — катана пролетает по диагонали, звуковой "swing+slice"
 *    через WebAudio API (никаких внешних файлов), панель разрезается
 *    надвое, обе половинки разъезжаются и через ~900мс запускается onUnlock.
 *  - В теме «Сакура» катана — основной герой; в стандартной — sparkles
 *    с анимацией появления.
 */

import { useEffect, useRef, useState } from 'react'
import { Sparkles, Lock, Eye, EyeOff } from 'lucide-react'
import { verifyPassword, getHint } from '../lib/appLock'
import { useThemeId } from '../lib/useTheme'
import { KatanaSvg } from './SakuraOverlay'
import { assetUrl } from '../lib/assetUrl'

type Phase = 'idle' | 'verifying' | 'unlocking' | 'wrong'

export function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const themeId = useThemeId()
  const isSakura = themeId === 'sakura'
  const isNoh = themeId === 'kslv-noh'
  const isMb = themeId === 'mb-samurai'
  const [password, setPassword] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const hint = getHint()

  async function submit(e?: React.FormEvent) {
    e?.preventDefault()
    if (phase !== 'idle' && phase !== 'wrong') return
    setPhase('verifying')
    setError(null)
    const ok = await verifyPassword(password)
    if (!ok) {
      setPhase('wrong')
      setError('Неверный пароль')
      // Reset animation state after shake.
      setTimeout(() => setPhase('idle'), 600)
      return
    }
    // Success: play sound + animate, then unlock.
    setPhase('unlocking')
    if (isNoh) {
      playRandomLaugh()
    } else if (isMb) {
      playWaveSound()
    } else {
      playSlashSound()
    }
    setTimeout(onUnlock, 1100)
  }

  return (
    <div className="fixed inset-0 z-[10000] overflow-hidden bg-bg">
      {/* Background haze for visual interest */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(800px 500px at 50% 40%, rgb(var(--accent) / 0.08), transparent 70%)',
        }}
      />

      {/* Sakura petals when on sakura theme */}
      {isSakura && <PetalRain />}

      {/* KSLV Noh — маски подплывают из глубины + красные граффити по бокам */}
      {isNoh && <NohBackdrop wrong={phase === 'wrong'} />}

      {/* Кумо но Самурай (M.B.) — морская дымка, лунный halo, тёмный
          прибрежный туман */}
      {isMb && <MbBackdrop />}

      {/* The two halves that slide apart on success */}
      <div
        className={cn(
          'absolute inset-0 flex flex-col transition-none',
          phase === 'unlocking' && 'pointer-events-none',
        )}
      >
        <div
          className={cn(
            'flex-1 transform origin-top transition-all duration-[800ms]',
            phase === 'unlocking'
              ? '-translate-y-full opacity-0 [transition-timing-function:cubic-bezier(0.4,0,0.2,1)]'
              : '',
          )}
          style={{
            background:
              'linear-gradient(180deg, rgb(var(--bg-elevated)) 0%, rgb(var(--bg)) 100%)',
            borderBottom: '1px solid rgb(var(--border))',
          }}
        />
        <div
          className={cn(
            'flex-1 transform origin-bottom transition-all duration-[800ms]',
            phase === 'unlocking'
              ? 'translate-y-full opacity-0 [transition-timing-function:cubic-bezier(0.4,0,0.2,1)]'
              : '',
          )}
          style={{
            background:
              'linear-gradient(0deg, rgb(var(--bg-elevated)) 0%, rgb(var(--bg)) 100%)',
            borderTop: '1px solid rgb(var(--border))',
          }}
        />
      </div>

      {/* Center content */}
      <div className="absolute inset-0 flex items-center justify-center p-8">
        <div
          className={cn(
            'w-full max-w-md flex flex-col items-center transition-all duration-300',
            phase === 'unlocking' && 'opacity-0 scale-95',
            phase === 'wrong' && 'animate-shake',
          )}
        >
          {/* Brand block — appears with a fade-in entrance */}
          <div className="animate-fade-in mb-8">
            {isNoh ? (
              <div className="flex flex-col items-center gap-2">
                <div
                  className="text-[56px] tracking-[0.18em] font-black leading-none noh-title-glitch"
                  style={{
                    color: '#e0473a',
                    fontFamily: "'Bebas Neue', 'Oswald', sans-serif",
                    textShadow: '0 0 18px rgba(224,71,58,0.5), 0 0 40px rgba(140,20,12,0.35)',
                  }}
                  data-text="FEBRUUS"
                >
                  FEBRUUS
                </div>
                <div
                  className="text-[12px] tracking-[0.5em] uppercase mt-2"
                  style={{
                    color: 'rgba(232,194,132,0.85)',
                    fontFamily: "'Bebas Neue', sans-serif",
                  }}
                >
                  · noh ·
                </div>
              </div>
            ) : isSakura ? (
              <div className="flex flex-col items-center gap-2">
                <div className="animate-katana-enter">
                  <KatanaSvg style={{ width: 220, height: 56 }} />
                </div>
                <div
                  className="text-[42px] tracking-[0.1em] font-bold leading-none"
                  style={{
                    color: 'rgb(var(--fg))',
                    fontFamily: "'Bebas Neue', 'Oswald', sans-serif",
                  }}
                >
                  FEBRUUS
                </div>
                <div
                  className="text-[12px] tracking-[0.4em] uppercase"
                  style={{
                    color: 'rgb(var(--accent))',
                    fontFamily: "'Bebas Neue', sans-serif",
                  }}
                >
                  katana style
                </div>
              </div>
            ) : isMb ? (
              <div className="flex flex-col items-center gap-3">
                <div
                  className="relative rounded-2xl overflow-hidden border"
                  style={{
                    width: 96,
                    height: 96,
                    borderColor: 'rgba(125,207,209,0.55)',
                    boxShadow:
                      '0 0 32px rgba(125,207,209,0.45), 0 0 0 1px rgba(125,207,209,0.2) inset',
                    backgroundImage: `url(${assetUrl('/themes/mb/samurai-1.png')})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'top center',
                    animation: 'mb-lock-brand-pulse 5s ease-in-out infinite',
                  }}
                >
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(14,31,37,0.0) 35%, rgba(14,31,37,0.85) 100%)',
                    }}
                  />
                </div>
                <div
                  className="text-[42px] tracking-[0.1em] font-bold leading-none"
                  style={{
                    color: '#e8f1f3',
                    fontFamily: "'Bebas Neue', 'Oswald', sans-serif",
                    textShadow:
                      '0 0 22px rgba(125,207,209,0.55), 0 0 50px rgba(95,182,184,0.3)',
                  }}
                >
                  FEBRUUS
                </div>
                <div
                  className="text-[12px] tracking-[0.4em] uppercase"
                  style={{
                    color: 'rgba(168,224,227,0.9)',
                    fontFamily: "'Bebas Neue', sans-serif",
                    textShadow: '0 0 10px rgba(125,207,209,0.4)',
                  }}
                >
                  · KUMO NO SAMURAI ·
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <div className="relative h-20 w-20 rounded-2xl flex items-center justify-center bg-gradient-to-br from-accent/30 to-accent/10 border border-accent/40 animate-pulse-glow">
                  <Sparkles size={40} className="text-accent" strokeWidth={1.6} />
                </div>
                <div
                  className="text-[42px] tracking-[0.1em] font-bold leading-none"
                  style={{
                    color: 'rgb(var(--fg))',
                    fontFamily: "'Bebas Neue', 'Oswald', sans-serif",
                  }}
                >
                  FEBRUUS
                </div>
              </div>
            )}
          </div>

          {/* Password form */}
          <form onSubmit={submit} className="w-full space-y-3">
            <div className="relative">
              <Lock
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle pointer-events-none"
              />
              <input
                ref={inputRef}
                type={showPwd ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Введи пароль"
                disabled={phase === 'verifying' || phase === 'unlocking'}
                className={cn(
                  'w-full pl-9 pr-9 py-3 rounded-lg outline-none text-[14px] transition-colors',
                  'bg-bg-elevated text-fg placeholder:text-fg-subtle',
                  'border-2',
                  phase === 'wrong'
                    ? 'border-red-500/60'
                    : 'border-border-subtle focus:border-accent/60',
                )}
                style={{ caretColor: 'rgb(var(--accent))' }}
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg p-0.5"
                tabIndex={-1}
              >
                {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>

            {error && (
              <div className="text-[12px] text-red-300/90 text-center">{error}</div>
            )}

            {hint && phase === 'wrong' && (
              <div className="text-[11px] text-fg-subtle text-center italic">
                Подсказка: {hint}
              </div>
            )}

            <button
              type="submit"
              disabled={!password || phase === 'verifying' || phase === 'unlocking'}
              className={cn(
                'w-full py-3 rounded-lg text-[13px] font-medium transition-all',
                'bg-accent text-white hover:bg-accent-hover',
                'disabled:opacity-50 disabled:cursor-not-allowed',
              )}
              style={{
                boxShadow:
                  phase === 'verifying'
                    ? '0 0 0 4px rgb(var(--accent) / 0.2)'
                    : 'none',
              }}
            >
              {phase === 'verifying'
                ? 'Проверяю…'
                : isNoh
                  ? 'Снять маску'
                  : isSakura
                    ? 'Извлечь меч'
                    : isMb
                      ? 'Поднять волну'
                      : 'Войти'}
            </button>
          </form>
        </div>
      </div>

      {/* Unlock animation — depends on active theme */}
      {phase === 'unlocking' && !isNoh && !isMb && (
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-1/2 -left-[300px] -translate-y-1/2 animate-katana-slash">
            <KatanaSvg style={{ width: 600, height: 100 }} />
          </div>
          {/* The slash trail line in the middle */}
          <div className="absolute left-0 right-0 top-1/2 h-[2px] -translate-y-1/2 animate-slash-trail bg-gradient-to-r from-transparent via-white to-transparent" />
        </div>
      )}
      {phase === 'unlocking' && isNoh && <NohUnlockBurst />}
      {phase === 'unlocking' && isMb && <MbUnlockWave />}

      {/* Local styles for animations specific to LockScreen. */}
      <style>{`
        @keyframes katana-enter {
          0% { transform: translateX(-120%) rotate(-25deg); opacity: 0; }
          60% { transform: translateX(8%) rotate(-5deg); opacity: 1; }
          100% { transform: translateX(0) rotate(0deg); opacity: 1; }
        }
        .animate-katana-enter {
          animation: katana-enter 700ms cubic-bezier(0.16, 1, 0.3, 1) both;
        }
        @keyframes pulse-glow {
          0%, 100% { box-shadow: 0 0 0 0 rgb(var(--accent) / 0.35); }
          50% { box-shadow: 0 0 30px 6px rgb(var(--accent) / 0.25); }
        }
        .animate-pulse-glow {
          animation: pulse-glow 2.4s ease-in-out infinite;
        }
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-8px); }
          50% { transform: translateX(8px); }
          75% { transform: translateX(-4px); }
        }
        .animate-shake {
          animation: shake 0.45s ease-in-out;
        }
        @keyframes katana-slash {
          0% { transform: translateX(0) rotate(-12deg); opacity: 0; filter: blur(2px); }
          15% { opacity: 1; filter: blur(0); }
          50% { transform: translateX(60vw) rotate(-12deg); opacity: 1; }
          100% { transform: translateX(140vw) rotate(-12deg); opacity: 0; }
        }
        .animate-katana-slash {
          animation: katana-slash 900ms cubic-bezier(0.7, 0, 0.3, 1) forwards;
          filter: drop-shadow(0 0 20px rgb(var(--accent) / 0.6));
        }
        @keyframes slash-trail {
          0% { transform: scaleX(0); opacity: 0; }
          20% { transform: scaleX(0); opacity: 1; }
          60% { transform: scaleX(1); opacity: 1; }
          100% { transform: scaleX(1); opacity: 0; }
        }
        .animate-slash-trail {
          transform-origin: left center;
          animation: slash-trail 900ms cubic-bezier(0.7, 0, 0.3, 1) forwards;
          box-shadow: 0 0 20px rgb(var(--accent) / 0.8);
        }
      `}</style>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Petal rain — light version for the lock screen (full SakuraOverlay
// requires the app to be rendered).
// ---------------------------------------------------------------------------

function PetalRain() {
  const [petals] = useState(() =>
    Array.from({ length: 14 }, (_, i) => ({
      id: i,
      left: Math.random() * 100,
      delay: Math.random() * 6,
      duration: 8 + Math.random() * 8,
      scale: 0.5 + Math.random() * 0.8,
    })),
  )
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {petals.map((p) => (
        <div
          key={p.id}
          className="sakura-petal"
          style={{
            left: `${p.left}%`,
            animation: `fall ${p.duration}s linear ${p.delay}s infinite`,
            transform: `scale(${p.scale})`,
          }}
        />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// KSLV Noh backdrop — маски подплывают из глубины и красные граффити-слоганы
// под углом по бокам экрана. Эстетика обложек KSLV: кровавый красный +
// scratchy text, лёгкий VHS-шум.
// ---------------------------------------------------------------------------

const NOH_MASKS = [
  assetUrl('/themes/noh/mask-1.webp'),
  assetUrl('/themes/noh/mask-2.webp'),
  assetUrl('/themes/noh/mask-3.webp'),
  assetUrl('/themes/noh/mask-4.webp'),
  assetUrl('/themes/noh/mask-5.webp'),
  assetUrl('/themes/noh/mask-6.webp'),
  assetUrl('/themes/noh/mask-7.webp'),
] as const

const GRAFFITI_LEFT: { text: string; top: string; rotate: number; size: number }[] = [
  { text: 'NOH', top: '8%', rotate: -18, size: 88 },
  { text: 'кровь и тишина', top: '38%', rotate: -8, size: 28 },
  { text: 'не верь маске', top: '62%', rotate: -22, size: 38 },
  { text: 'KSLV', top: '88%', rotate: -12, size: 64 },
]

const GRAFFITI_RIGHT: { text: string; top: string; rotate: number; size: number }[] = [
  { text: '666', top: '14%', rotate: 14, size: 96 },
  { text: 'оставь надежду', top: '34%', rotate: 6, size: 28 },
  { text: 'HANNYA', top: '58%', rotate: 18, size: 52 },
  { text: 'твой код видит тебя', top: '82%', rotate: 9, size: 22 },
]

interface FloatingMask {
  id: number
  src: string
  startLeft: number     // % по горизонтали в начале
  driftX: number        // px горизонтального смещения к концу
  duration: number      // ms — сколько маска плывёт от глубины до камеры
  delay: number         // ms — задержка появления
  startScale: number    // начальный размер (далеко)
  endScale: number      // финальный размер (близко к камере)
}

function makeFloatingMasks(count: number): FloatingMask[] {
  const arr: FloatingMask[] = []
  for (let i = 0; i < count; i++) {
    arr.push({
      id: Date.now() + i + Math.random(),
      src: NOH_MASKS[Math.floor(Math.random() * NOH_MASKS.length)],
      startLeft: 15 + Math.random() * 70,
      driftX: (Math.random() - 0.5) * 240,
      duration: 7000 + Math.random() * 5000,
      delay: i * 1500 + Math.random() * 800,
      startScale: 0.18 + Math.random() * 0.1,
      endScale: 0.85 + Math.random() * 0.55,
    })
  }
  return arr
}

function NohBackdrop({ wrong }: { wrong: boolean }) {
  // Поток масок: периодически добавляем новую партию, старые удаляются
  // когда заканчивается их анимация.
  const [masks, setMasks] = useState<FloatingMask[]>(() => makeFloatingMasks(3))

  useEffect(() => {
    let alive = true
    function spawnMore() {
      if (!alive) return
      setMasks((prev) => {
        // Удаляем старые (>15s от создания) и добавляем 1-2 новых.
        const now = Date.now()
        const filtered = prev.filter((m) => now - m.id < 16000)
        return [...filtered, ...makeFloatingMasks(1 + Math.floor(Math.random() * 2))]
      })
    }
    const id = setInterval(spawnMore, 3500)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [])

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {/* Дымка по краям — красный vignette + лёгкий шум */}
      <div
        className="absolute inset-0"
        style={{
          background: [
            'radial-gradient(900px 700px at 50% 50%, transparent 35%, rgba(40,5,5,0.55) 75%, rgba(15,2,2,0.85) 100%)',
            'radial-gradient(600px 400px at 50% 0%, rgba(180,40,30,0.15), transparent 60%)',
            'radial-gradient(500px 350px at 50% 100%, rgba(100,15,12,0.2), transparent 60%)',
          ].join(', '),
        }}
      />
      {/* VHS scanlines */}
      <div
        className="absolute inset-0"
        style={{
          mixBlendMode: 'overlay',
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(0,0,0,0.22) 0 1px, transparent 1px 3px)',
          opacity: 0.6,
        }}
      />

      {/* Граффити слева под углом */}
      <div className="absolute left-0 top-0 bottom-0 w-[28vw] pointer-events-none select-none">
        {GRAFFITI_LEFT.map((g, i) => (
          <div
            key={i}
            className="absolute left-2 noh-graffiti"
            style={{
              top: g.top,
              transform: `rotate(${g.rotate}deg)`,
              fontFamily: "'Permanent Marker', 'Caveat', 'Bebas Neue', cursive",
              fontWeight: 900,
              fontSize: g.size,
              color: 'rgba(220,40,30,0.75)',
              letterSpacing: '0.05em',
              textShadow:
                '2px 2px 0 rgba(80,8,5,0.4), -1px 1px 0 rgba(255,80,60,0.3), 0 0 18px rgba(220,40,30,0.35)',
              animationDelay: `${i * 0.25}s`,
              filter: 'url(#noh-rough)',
              opacity: 0,
            }}
          >
            {g.text}
          </div>
        ))}
      </div>

      {/* Граффити справа под углом */}
      <div className="absolute right-0 top-0 bottom-0 w-[28vw] pointer-events-none select-none">
        {GRAFFITI_RIGHT.map((g, i) => (
          <div
            key={i}
            className="absolute right-2 noh-graffiti"
            style={{
              top: g.top,
              transform: `rotate(${g.rotate}deg)`,
              fontFamily: "'Permanent Marker', 'Caveat', 'Bebas Neue', cursive",
              fontWeight: 900,
              fontSize: g.size,
              color: 'rgba(220,40,30,0.75)',
              letterSpacing: '0.05em',
              textShadow:
                '-2px 2px 0 rgba(80,8,5,0.4), 1px 1px 0 rgba(255,80,60,0.3), 0 0 18px rgba(220,40,30,0.35)',
              animationDelay: `${0.4 + i * 0.25}s`,
              filter: 'url(#noh-rough)',
              opacity: 0,
            }}
          >
            {g.text}
          </div>
        ))}
      </div>

      {/* Floating masks — подплывают из глубины */}
      {masks.map((m) => (
        <img
          key={m.id}
          src={m.src}
          decoding="async"
          loading="eager"
          draggable={false}
          alt=""
          aria-hidden
          style={{
            position: 'absolute',
            left: `${m.startLeft}%`,
            top: '50%',
            width: 280,
            height: 'auto',
            transform: 'translate(-50%, -50%)',
            opacity: 0,
            animation: `noh-mask-float ${m.duration}ms cubic-bezier(0.4, 0, 0.6, 1) ${m.delay}ms forwards`,
            ['--drift-x' as string]: `${m.driftX}px`,
            ['--start-scale' as string]: m.startScale,
            ['--end-scale' as string]: m.endScale,
            filter: 'contrast(1.1) saturate(0.9) drop-shadow(0 0 30px rgba(220,40,30,0.4))',
            mixBlendMode: 'screen',
            WebkitMaskImage:
              'radial-gradient(ellipse at center, black 50%, transparent 90%)',
            maskImage:
              'radial-gradient(ellipse at center, black 50%, transparent 90%)',
          }}
        />
      ))}

      {/* SVG-фильтр для «царапанных» граффити */}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
        <defs>
          <filter id="noh-rough">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" />
            <feDisplacementMap in="SourceGraphic" scale="2" />
          </filter>
        </defs>
      </svg>

      <style>{`
        @keyframes noh-mask-float {
          0% {
            opacity: 0;
            transform: translate(-50%, -50%) scale(var(--start-scale));
          }
          15% {
            opacity: 0.55;
          }
          70% {
            opacity: 0.4;
            transform: translate(calc(-50% + var(--drift-x)), -50%) scale(var(--end-scale));
          }
          100% {
            opacity: 0;
            transform: translate(calc(-50% + var(--drift-x)), -50%) scale(calc(var(--end-scale) * 1.1));
          }
        }
        @keyframes noh-graffiti-in {
          0%   { opacity: 0; transform: var(--g-rotate) translateX(-12px); }
          60%  { opacity: 0.85; }
          100% { opacity: 0.75; transform: var(--g-rotate) translateX(0); }
        }
        .noh-graffiti {
          animation: noh-graffiti-in 1.2s ease-out forwards;
        }
        @keyframes noh-title-glitch-anim {
          0%, 100% { text-shadow: 0 0 18px rgba(224,71,58,0.5), 0 0 40px rgba(140,20,12,0.35); transform: translate(0,0); }
          20%      { text-shadow: 3px 0 0 rgba(255,40,30,0.7), -3px 0 0 rgba(80,150,200,0.55); transform: translate(-1px, 0); }
          22%      { text-shadow: -3px 0 0 rgba(255,40,30,0.7), 3px 0 0 rgba(80,150,200,0.55); transform: translate(2px, 0); }
          24%      { text-shadow: 0 0 18px rgba(224,71,58,0.5), 0 0 40px rgba(140,20,12,0.35); transform: translate(0,0); }
          70%      { text-shadow: 0 0 18px rgba(224,71,58,0.5), 0 0 40px rgba(140,20,12,0.35); transform: translate(0,0); }
          72%      { text-shadow: 2px 0 0 rgba(255,40,30,0.6), -2px 0 0 rgba(80,150,200,0.4); transform: translate(1px, 0); }
          74%      { text-shadow: 0 0 18px rgba(224,71,58,0.5), 0 0 40px rgba(140,20,12,0.35); transform: translate(0,0); }
        }
        .noh-title-glitch {
          animation: noh-title-glitch-anim 6s steps(1, end) infinite;
        }
        @keyframes noh-shake-strong {
          0%, 100% { transform: translateX(0); }
          15% { transform: translateX(-12px) skewX(-1deg); }
          30% { transform: translateX(10px) skewX(1deg); }
          45% { transform: translateX(-8px); }
          60% { transform: translateX(6px); }
          75% { transform: translateX(-4px); }
        }
      `}</style>

      {/* Красная вспышка при неверном пароле */}
      {wrong && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(255,30,20,0.35), transparent 70%)',
            animation: 'noh-flash 350ms ease-out forwards',
          }}
        />
      )}
      <style>{`
        @keyframes noh-flash {
          0% { opacity: 0; }
          30% { opacity: 1; }
          100% { opacity: 0; }
        }
      `}</style>
    </div>
  )
}

// ---------------------------------------------------------------------------
// WebAudio "katana slash" — synthesised on the fly so we don't ship a wav.
// ---------------------------------------------------------------------------

function playSlashSound() {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext
    const ctx: AudioContext = new Ctx()
    const now = ctx.currentTime

    // ── Layer 1: airy "swoosh" — band-passed white noise that sweeps.
    const noiseLen = 0.55
    const buf = ctx.createBuffer(1, ctx.sampleRate * noiseLen, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.7
    const noiseSrc = ctx.createBufferSource()
    noiseSrc.buffer = buf
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(800, now)
    bp.frequency.exponentialRampToValueAtTime(4500, now + 0.18)
    bp.frequency.exponentialRampToValueAtTime(900, now + 0.5)
    bp.Q.value = 5
    const noiseGain = ctx.createGain()
    noiseGain.gain.setValueAtTime(0.0001, now)
    noiseGain.gain.exponentialRampToValueAtTime(0.55, now + 0.04)
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5)
    noiseSrc.connect(bp).connect(noiseGain).connect(ctx.destination)
    noiseSrc.start(now)
    noiseSrc.stop(now + noiseLen)

    // ── Layer 2: metallic "ring" — short detuned sine pair with fast decay.
    const carrierFreqs = [820, 1230]
    carrierFreqs.forEach((f, i) => {
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(f, now + 0.18)
      osc.frequency.exponentialRampToValueAtTime(f * 0.92, now + 0.5)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, now + 0.18)
      g.gain.exponentialRampToValueAtTime(0.18 / (i + 1), now + 0.21)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.55)
      osc.connect(g).connect(ctx.destination)
      osc.start(now + 0.18)
      osc.stop(now + 0.6)
    })

    // ── Layer 3: low "whoom" thud — body of the swing.
    const thud = ctx.createOscillator()
    thud.type = 'sine'
    thud.frequency.setValueAtTime(180, now)
    thud.frequency.exponentialRampToValueAtTime(50, now + 0.25)
    const thudG = ctx.createGain()
    thudG.gain.setValueAtTime(0.0001, now)
    thudG.gain.exponentialRampToValueAtTime(0.25, now + 0.04)
    thudG.gain.exponentialRampToValueAtTime(0.0001, now + 0.4)
    thud.connect(thudG).connect(ctx.destination)
    thud.start(now)
    thud.stop(now + 0.45)

    // Auto-close the audio context when the slash sound finishes.
    setTimeout(() => ctx.close().catch(() => {}), 700)
  } catch {
    /* WebAudio unavailable — silently skip sound */
  }
}

// ---------------------------------------------------------------------------
// KSLV Noh — random laugh on unlock + mask-burst animation.
// ---------------------------------------------------------------------------

/**
 * Случайный creepy-laugh при unlock в Noh-теме. Файлы лежат в
 * `public/sounds/` — тот же набор что использует NohOverlay.
 */
function playRandomLaugh() {
  try {
    const files = [
      assetUrl('/sounds/creepy-laugh-single-male-short.mp3'),
      assetUrl('/sounds/creepy-laugh-solitary-male-jellied-sharp.mp3'),
      assetUrl('/sounds/creepy-male-laughter-in-noisy-space.mp3'),
    ]
    const a = new Audio(files[Math.floor(Math.random() * files.length)])
    a.volume = 0.5
    void a.play().catch(() => {
      /* autoplay-policy блокирует, если пользователь не успел кликнуть */
    })
  } catch {
    /* WebAudio недоступен */
  }
}

/**
 * NohUnlockBurst — взрыв из 6 случайных масок, разлетающихся от центра
 * наружу с фейдом. Заменяет «катана пролетает» в Noh-теме.
 */
function NohUnlockBurst() {
  const masks = [
    assetUrl('/themes/noh/mask-1.webp'),
    assetUrl('/themes/noh/mask-2.webp'),
    assetUrl('/themes/noh/mask-3.webp'),
    assetUrl('/themes/noh/mask-4.webp'),
    assetUrl('/themes/noh/mask-5.webp'),
    assetUrl('/themes/noh/mask-6.webp'),
    assetUrl('/themes/noh/mask-7.webp'),
  ]
  const burst = useState(() =>
    Array.from({ length: 6 }, (_, i) => {
      const angle = (i / 6) * Math.PI * 2 + Math.random() * 0.4
      const distance = 380 + Math.random() * 220
      return {
        id: i,
        src: masks[Math.floor(Math.random() * masks.length)],
        dx: Math.cos(angle) * distance,
        dy: Math.sin(angle) * distance,
        rot: (Math.random() - 0.5) * 60,
        delay: Math.random() * 80,
      }
    }),
  )[0]

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {/* Красная вспышка */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(255,40,30,0.55), transparent 60%)',
          animation: 'noh-unlock-flash 1100ms ease-out forwards',
        }}
      />
      {/* Маски разлетаются */}
      {burst.map((m) => (
        <img
          key={m.id}
          src={m.src}
          decoding="async"
          draggable={false}
          alt=""
          aria-hidden
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: 220,
            height: 'auto',
            transform: 'translate(-50%, -50%) scale(0.4)',
            opacity: 0,
            animation: `noh-unlock-mask 1100ms cubic-bezier(0.2, 0.7, 0.2, 1) ${m.delay}ms forwards`,
            ['--dx' as string]: `${m.dx}px`,
            ['--dy' as string]: `${m.dy}px`,
            ['--rot' as string]: `${m.rot}deg`,
            filter: 'contrast(1.1) saturate(0.9) drop-shadow(0 0 30px rgba(220,40,30,0.6))',
            mixBlendMode: 'screen',
            WebkitMaskImage:
              'radial-gradient(ellipse at center, black 50%, transparent 90%)',
            maskImage:
              'radial-gradient(ellipse at center, black 50%, transparent 90%)',
          }}
        />
      ))}
      <style>{`
        @keyframes noh-unlock-flash {
          0%   { opacity: 0; }
          15%  { opacity: 1; }
          100% { opacity: 0; }
        }
        @keyframes noh-unlock-mask {
          0% {
            opacity: 0;
            transform: translate(-50%, -50%) scale(0.4) rotate(0deg);
          }
          18% {
            opacity: 0.85;
            transform: translate(-50%, -50%) scale(1.05) rotate(0deg);
          }
          100% {
            opacity: 0;
            transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) scale(1.4) rotate(var(--rot));
          }
        }
      `}</style>
    </div>
  )
}

// Keep helper local so the component file stays self-contained.
function cn(...xs: (string | false | null | undefined)[]): string {
  return xs.filter(Boolean).join(' ')
}


// ---------------------------------------------------------------------------
// Кумо но Самурай (M.B.) — морская волна вместо катаны.
// ---------------------------------------------------------------------------

/**
 * Тихий «splash + wash» звук для unlock в Mb-теме. Полностью на
 * WebAudio — никаких файлов, как и `playSlashSound`. Структура:
 *  - layer 1: low-frequency rumble (большая волна катится),
 *  - layer 2: bandpassed white noise sweep (брызги/прибой),
 *  - layer 3: тонкий high-frequency shimmer (соль на ветру).
 * Громкость и продолжительность — как у slash, чтобы UX был похож.
 */
function playWaveSound() {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext
    const ctx: AudioContext = new Ctx()
    const now = ctx.currentTime

    // ── Layer 1: глубокий rumble (волна катится).
    const rumble = ctx.createOscillator()
    rumble.type = 'sine'
    rumble.frequency.setValueAtTime(85, now)
    rumble.frequency.exponentialRampToValueAtTime(40, now + 0.6)
    const rumbleG = ctx.createGain()
    rumbleG.gain.setValueAtTime(0.0001, now)
    rumbleG.gain.exponentialRampToValueAtTime(0.32, now + 0.12)
    rumbleG.gain.exponentialRampToValueAtTime(0.0001, now + 0.95)
    rumble.connect(rumbleG).connect(ctx.destination)
    rumble.start(now)
    rumble.stop(now + 1.0)

    // ── Layer 2: bandpass-noise — прибой.
    const noiseLen = 1.0
    const buf = ctx.createBuffer(1, ctx.sampleRate * noiseLen, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.5
    const noise = ctx.createBufferSource()
    noise.buffer = buf
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(420, now)
    bp.frequency.exponentialRampToValueAtTime(1700, now + 0.3)
    bp.frequency.exponentialRampToValueAtTime(380, now + 0.9)
    bp.Q.value = 1.1
    const noiseG = ctx.createGain()
    noiseG.gain.setValueAtTime(0.0001, now)
    noiseG.gain.exponentialRampToValueAtTime(0.4, now + 0.15)
    noiseG.gain.exponentialRampToValueAtTime(0.0001, now + 0.95)
    noise.connect(bp).connect(noiseG).connect(ctx.destination)
    noise.start(now)
    noise.stop(now + noiseLen)

    // ── Layer 3: высокий shimmer — соль на ветру.
    const shimmerFreqs = [1450, 2100, 2800]
    shimmerFreqs.forEach((f, i) => {
      const o = ctx.createOscillator()
      o.type = 'sine'
      o.frequency.setValueAtTime(f, now + 0.3 + i * 0.05)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, now + 0.3 + i * 0.05)
      g.gain.exponentialRampToValueAtTime(0.05 / (i + 1), now + 0.32 + i * 0.05)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.85)
      o.connect(g).connect(ctx.destination)
      o.start(now + 0.3 + i * 0.05)
      o.stop(now + 0.95)
    })

    setTimeout(() => ctx.close().catch(() => {}), 1100)
  } catch {
    /* WebAudio unavailable — silently skip */
  }
}

/**
 * MbBackdrop — фон LockScreen в теме Кумо но Самурай. Очень глубокий
 * морской градиент + плавающее облако в правом-верхнем углу + лёгкие
 * горизонтальные «штрихи дождя/ветра». Полностью пассивный, никаких
 * scheduler'ов.
 */
function MbBackdrop() {
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden>
      {/* Полноэкранный 16:9 постер «Кумо но Самурай» — главный визуал
          LockScreen. Чтобы оставить читаемый ввод пароля, поверх
          накладываем тёмный gradient + лёгкий blur снизу. */}
      <div
        className="absolute inset-0 mb-lock-poster"
        style={{
          backgroundImage: `url(${assetUrl('/themes/mb/samurai-3.png')})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
          filter: 'saturate(0.9) contrast(0.95)',
        }}
      />
      {/* Лёгкое затемнение по краям + к центру — чтобы input хорошо
          читался поверх любой части постера. */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 900px 700px at 50% 55%, rgba(8,16,20,0.55) 0%, rgba(8,16,20,0.85) 70%, rgba(6,12,16,0.95) 100%)',
        }}
      />
      {/* Лунный glow в правом-верхнем углу поверх затемнения */}
      <div
        className="absolute"
        style={{
          right: '8%',
          top: '6%',
          width: 260,
          height: 260,
          borderRadius: '50%',
          background:
            'radial-gradient(circle, rgba(220,235,238,0.35) 0%, rgba(180,215,220,0.18) 40%, transparent 70%)',
          filter: 'blur(6px)',
          animation: 'mb-lock-moon 9s ease-in-out infinite',
          mixBlendMode: 'screen',
        }}
      />
      {/* Тонкая горизонтальная линия — горизонт */}
      <div
        className="absolute inset-x-0"
        style={{
          top: '63%',
          height: 1,
          background:
            'linear-gradient(90deg, transparent, rgba(140,210,212,0.32), transparent)',
          opacity: 0.7,
        }}
      />
      {/* Decorative stripe слева — postery KSLV NOH с вертикальным
          текстом, как на исходной обложке. */}
      <div
        className="absolute top-8 bottom-8 left-3 flex flex-col items-center justify-between select-none"
        style={{ width: 28 }}
      >
        <div
          className="text-[9.5px] tracking-[0.42em] font-bold"
          style={{
            color: 'rgba(195,232,236,0.85)',
            writingMode: 'vertical-rl',
            transform: 'rotate(180deg)',
            textShadow: '0 0 8px rgba(95,182,184,0.5)',
          }}
        >
          KSLV · NOH
        </div>
        <div
          className="text-[10px] tracking-[0.5em] font-bold"
          style={{
            color: 'rgba(195,232,236,0.7)',
            writingMode: 'vertical-rl',
          }}
        >
          雲 の 侍
        </div>
      </div>
      <style>{`
        @keyframes mb-lock-poster-in {
          from { opacity: 0; transform: scale(1.04); }
          to   { opacity: 1; transform: scale(1); }
        }
        .mb-lock-poster {
          animation: mb-lock-poster-in 1.6s cubic-bezier(0.2, 0.8, 0.2, 1) forwards;
          opacity: 0;
        }
        @keyframes mb-lock-moon {
          0%, 100% { transform: scale(1); filter: blur(6px); }
          50%      { transform: scale(1.05); filter: blur(10px); }
        }
      `}</style>
    </div>
  )
}

/**
 * MbUnlockWave — анимация unlock'а: горизонтальная бирюзовая волна
 * проходит по экрану, оставляя за собой светящийся след. Замена
 * «катана пролетает» для темы M.B.
 */
function MbUnlockWave() {
  return (
    <div className="absolute inset-0 pointer-events-none" aria-hidden>
      {/* Сама волна — широкий радиальный glow, движется слева направо */}
      <div
        className="absolute top-1/2 -translate-y-1/2 mb-wave-runner"
        style={{
          left: 0,
          width: '50%',
          height: 320,
          background:
            'radial-gradient(ellipse at center, rgba(140,220,225,0.55) 0%, rgba(95,182,184,0.35) 30%, transparent 65%)',
          filter: 'blur(12px)',
          mixBlendMode: 'screen',
        }}
      />
      {/* Тонкий пик — горизонтальная линия в центре волны */}
      <div
        className="absolute left-0 right-0 top-1/2 h-[2px] -translate-y-1/2 mb-wave-line"
        style={{
          background:
            'linear-gradient(90deg, transparent 0%, rgba(220,245,247,0.95) 50%, transparent 100%)',
          boxShadow:
            '0 0 18px rgba(140,220,225,0.85), 0 0 6px rgba(255,255,255,0.6)',
          transformOrigin: 'left center',
        }}
      />
      {/* Капли-частицы поверх трассы */}
      <div className="absolute inset-0">
        {Array.from({ length: 14 }).map((_, i) => {
          const top = 42 + Math.random() * 16
          const delay = (i / 14) * 0.7
          return (
            <span
              key={i}
              className="absolute mb-wave-droplet"
              style={{
                left: 0,
                top: `${top}%`,
                width: 4,
                height: 4,
                borderRadius: '50%',
                background: 'rgba(220,245,247,0.85)',
                boxShadow: '0 0 6px rgba(140,220,225,0.9)',
                animationDelay: `${delay}s`,
              }}
            />
          )
        })}
      </div>
      <style>{`
        @keyframes mb-wave-run {
          0%   { transform: translate(-60%, -50%) scaleX(0.6); opacity: 0; }
          15%  { opacity: 0.95; }
          100% { transform: translate(160%, -50%) scaleX(1.1); opacity: 0; }
        }
        @keyframes mb-wave-line-grow {
          0%   { transform: translate(0, -50%) scaleX(0); }
          15%  { transform: translate(0, -50%) scaleX(0.4); }
          100% { transform: translate(0, -50%) scaleX(1); }
        }
        @keyframes mb-wave-droplet {
          0%   { transform: translate(0, 0); opacity: 0; }
          20%  { opacity: 1; }
          100% { transform: translate(80vw, -20px); opacity: 0; }
        }
        .mb-wave-runner   { animation: mb-wave-run 1100ms cubic-bezier(0.7, 0, 0.3, 1) forwards; }
        .mb-wave-line     { animation: mb-wave-line-grow 1100ms cubic-bezier(0.7, 0, 0.3, 1) forwards; }
        .mb-wave-droplet  { animation: mb-wave-droplet 1100ms ease-out forwards; }
      `}</style>
    </div>
  )
}


// Дополнительный keyframe для бренд-аватара на LockScreen в теме mb-samurai.
// Хранится отдельным `<style>` тегом через document.head — чтобы не
// захламлять основной style-блок темы Sakura.
if (typeof document !== 'undefined' && !document.getElementById('mb-lock-brand-style')) {
  const tag = document.createElement('style')
  tag.id = 'mb-lock-brand-style'
  tag.textContent = `
    @keyframes mb-lock-brand-pulse {
      0%, 100% {
        box-shadow:
          0 0 32px rgba(125,207,209,0.45),
          0 0 0 1px rgba(125,207,209,0.2) inset;
      }
      50% {
        box-shadow:
          0 0 48px rgba(125,207,209,0.65),
          0 0 0 1px rgba(168,224,227,0.35) inset;
      }
    }
  `
  document.head.appendChild(tag)
}
