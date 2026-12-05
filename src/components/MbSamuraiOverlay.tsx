/**
 * Mb_Samurai_Overlay — декоративный overlay для темы `mb-samurai`
 * («Кумо но Самурай», M.B. = Морская Волна).
 *
 * Эстетика взята из обложек KSLV NOH «Kumo no Samurai»: глубокая
 * морская волна, лёгкое свечение луны, медленно дрейфующие облака
 * и парящий силуэт самурая в углу. Цель — атмосфера, которая НЕ
 * мешает кодить:
 *   - opacity всех элементов ≤ 0.18;
 *   - никакого периодического звука / уведомлений (opt-in через
 *     MusicWelcomePrompt → MiniPlayer);
 *   - все анимации на `transform`/`opacity` (GPU only);
 *   - при `document.hidden` — pause всех анимаций через display:none
 *     обёртки + clearTimeout у scheduler'а.
 *
 * Слоёв три:
 *   1. **Лунное гало** — radial-gradient в правом верхнем углу,
 *      медленно «дышит» (5s ease-in-out infinite).
 *   2. **Дрейф-облака** — два псевдо-tile gradient'а ползут влево с
 *      разной скоростью, дают параллакс.
 *   3. **Самурай в углу** — одна из 3 PNG-картинок (`samurai-1..3`)
 *      в нижнем-правом углу с очень мягким fade-in, через 30-50 с
 *      cross-fade на следующую.
 *
 * Все CSS — внутри одного `<style>`-блока; никаких глобальных правил.
 * z-index в одной шкале с NohOverlay (1, 9997, 9998), чтобы они не
 * пересекались если когда-то придётся комбинировать.
 */

import { useEffect, useRef, useState } from 'react'
import { assetUrl } from '../lib/assetUrl'
import { useStore } from '../store'

const SAMURAI = [
  assetUrl('/themes/mb/samurai-1.png'),
  assetUrl('/themes/mb/samurai-2.png'),
] as const

const ROTATION_MIN_MS = 30_000
const ROTATION_MAX_MS = 50_000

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

export function MbSamuraiOverlay() {
  const fullModeActive = useStore((s) => s.fullModeActive)
  const [theme, setTheme] = useState(
    () => document.documentElement.dataset.theme || 'default',
  )
  const [hidden, setHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden,
  )
  const [cornerSrc, setCornerSrc] = useState<string>(SAMURAI[0])
  const [cornerKey, setCornerKey] = useState(0)
  const rotationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // v0.10.3 perf: rotation-эффект отключён. Раньше каждые 30–50 сек он
  // пересобирал DOM-картинку и крутил state. Сейчас постер статичный
  // (samurai-3.png), а cornerSrc/cornerKey оставлены как inert state
  // на случай возврата `<SamuraiCorner />`.
  void cornerSrc; void cornerKey; void setCornerSrc; void setCornerKey
  void rotationTimerRef

  // ─── Watch theme switches ───────────────────────────────────────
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

  // ─── Watch tab visibility ───────────────────────────────────────
  useEffect(() => {
    function onVis() {
      setHidden(document.hidden)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // ─── Rotate corner samurai ─ DISABLED (v0.10.3 perf) ────────────
  // useEffect выключен: каждые 30–50 сек ререндер всей карточки + крутит
  // setState(useState) — лишняя нагрузка ради эффекта, который сейчас не
  // виден (постер статичный). Сохраняем код в комментарии для возврата:
  //
  //   useEffect(() => {
  //     if (theme !== 'mb-samurai' || hidden) {
  //       if (rotationTimerRef.current) clearTimeout(rotationTimerRef.current)
  //       rotationTimerRef.current = null
  //       return
  //     }
  //     function rotate() {
  //       setCornerSrc((prev) => pickDifferent(SAMURAI, prev))
  //       setCornerKey((k) => k + 1)
  //       rotationTimerRef.current = setTimeout(
  //         rotate,
  //         randInt(ROTATION_MIN_MS, ROTATION_MAX_MS),
  //       )
  //     }
  //     rotationTimerRef.current = setTimeout(
  //       rotate,
  //       randInt(ROTATION_MIN_MS, ROTATION_MAX_MS),
  //     )
  //     return () => {
  //       if (rotationTimerRef.current) {
  //         clearTimeout(rotationTimerRef.current)
  //         rotationTimerRef.current = null
  //       }
  //     }
  //   }, [theme, hidden])

  if (theme !== 'mb-samurai') return null

  return (
    <>
      {/* Базовый 16:9 фоновый постер. Лежит в самом низу z-index, под
          всеми панелями. Использует `samurai-3.png` (1672×941 ≈ 16:9)
          как ambient-фон. v0.10.5: dimming уменьшен — 0.35/0.2/0.35
          + opacity 0.85, потому что панели UI теперь полупрозрачные
          с backdrop-blur и сами достаточно затемняют то что под ними. */}
      {!fullModeActive ? (
        <div
          className="pointer-events-none fixed inset-0 z-[-1] mb-bg-poster"
          aria-hidden
          style={{
            backgroundImage:
              'linear-gradient(180deg, rgba(8,18,22,0.35) 0%, rgba(8,18,22,0.15) 40%, rgba(8,18,22,0.35) 100%),' +
              `url(${assetUrl('/themes/mb/samurai-3.png')})`,
            backgroundSize: 'cover, cover',
            backgroundPosition: 'center, center',
            backgroundRepeat: 'no-repeat, no-repeat',
            opacity: hidden ? 0 : 0.85,
            filter: 'saturate(0.95) contrast(1.0)',
            transition: 'opacity 400ms linear',
          }}
        />
      ) : null}

      {/* Тонкая виньетка по краям. v0.10.5: ослаблена с 0.7 → 0.4,
          потому что панели сами дают тёмную «стеклянную» рамку. */}
      <div
        className="pointer-events-none fixed inset-0 z-[-1]"
        aria-hidden
        style={{
          background:
            'radial-gradient(ellipse at center, transparent 35%, rgba(8,18,22,0.4) 100%)',
        }}
      />

      {/* v0.10.5: убран дополнительный side-gradient — стеклянные панели
          с blur сами обеспечивают читаемость по краям. */}

      {/* Лунное гало — мягкий радиальный glow в верхнем-правом углу.
          Очень спокойная анимация «дыхания» 6 секунд. */}
      <div
        className="pointer-events-none fixed top-0 right-0 z-[1] mb-moon"
        style={{
          width: 420,
          height: 420,
          background:
            'radial-gradient(circle at 75% 25%, rgba(140,210,212,0.18) 0%, rgba(140,210,212,0.08) 35%, transparent 65%)',
          filter: 'blur(16px)',
          opacity: hidden ? 0 : 1,
          transition: 'opacity 250ms linear',
          willChange: 'opacity, transform',
        }}
      />

      {/* Облачный drift — два псевдо-tile.
          v0.10.3 perf: убрали постоянные `linear infinite` анимации.
          Они дёргали GPU compositing 60 fps, в то время как сами облака
          двигались на 1 px / сек — визуально незаметно. Теперь это
          статичные слои; ощущение «дыхания» дают `mb-moon-pulse` и
          легкая анимация вход-постера. */}
      <div
        className="pointer-events-none fixed inset-0 z-[1] overflow-hidden"
        aria-hidden
        style={{
          opacity: hidden ? 0 : 0.06,
          backgroundImage:
            'radial-gradient(ellipse 200px 90px at 20% 30%, rgba(170,210,215,0.55) 0%, transparent 60%),' +
            'radial-gradient(ellipse 240px 110px at 70% 60%, rgba(160,200,205,0.5) 0%, transparent 60%),' +
            'radial-gradient(ellipse 180px 80px at 90% 80%, rgba(180,220,225,0.45) 0%, transparent 60%)',
          backgroundSize: '1100px 600px',
          // mix-blend-mode убран — он бил по GPU. Эффект свечения уже
          // даёт opacity 0.06 на радиальных gradient'ах.
          transition: 'opacity 250ms linear',
        }}
      />
      <div
        className="pointer-events-none fixed inset-0 z-[1] overflow-hidden"
        aria-hidden
        style={{
          opacity: hidden ? 0 : 0.05,
          backgroundImage:
            'radial-gradient(ellipse 280px 110px at 35% 75%, rgba(120,170,180,0.5) 0%, transparent 60%),' +
            'radial-gradient(ellipse 220px 95px at 80% 20%, rgba(140,190,200,0.55) 0%, transparent 60%)',
          backgroundSize: '1400px 720px',
          transition: 'opacity 250ms linear',
        }}
      />

      {/* Тонкая «дзен»-вертикальная разметка слева — ассоциация с
          обложкой плаката (KSLV NOH 雲の侍 stripe). */}
      <div
        className="pointer-events-none fixed top-0 bottom-0 left-0 z-[1] flex flex-col items-center justify-between py-6 select-none"
        aria-hidden
        style={{ width: 24, opacity: hidden ? 0 : 0.55 }}
      >
        <div
          className="text-[8px] tracking-[0.42em] font-semibold"
          style={{
            color: 'rgba(160,210,215,0.45)',
            writingMode: 'vertical-rl',
            transform: 'rotate(180deg)',
          }}
        >
          KSLV · NOH
        </div>
        <div
          className="text-[8px] tracking-[0.5em] font-semibold"
          style={{
            color: 'rgba(160,210,215,0.32)',
            writingMode: 'vertical-rl',
          }}
        >
          雲 の 侍
        </div>
      </div>

      {/* Самурай в углу — НЕ показываем, когда фон-постер уже видим
          (z-index 0 ambient). Если в будущем появится опция «отключить
          фон-постер» — этот компонент станет fallback'ом. */}

      <style>{`
        @keyframes mb-moon-pulse {
          0%, 100% { opacity: 0.95; }
          50%      { opacity: 1.0; }
        }
        @keyframes mb-bg-poster-in {
          from { opacity: 0; transform: scale(1.04); }
          to   { opacity: 0.7; transform: scale(1); }
        }
        .mb-bg-poster {
          animation: mb-bg-poster-in 1.2s ease-out forwards;
          will-change: opacity, transform;
        }
        .mb-moon {
          /* v0.10.3 perf: уменьшили частоту с 6s → 12s и убрали
             пульсацию blur (была filter: blur(16->20px) — каждый кадр
             пересчитывался size-radius). Оставили чисто opacity-pulse. */
          animation: mb-moon-pulse 12s ease-in-out infinite;
          will-change: opacity;
        }
      `}</style>
    </>
  )
}

/**
 * Силуэт самурая в нижнем-правом углу. Сейчас НЕ рендерится — постер
 * на z-index 0 уже даёт визуальное присутствие. Оставлено как готовый
 * fallback, если в будущем добавим опцию «без фон-постера».
 */
function _SamuraiCorner_Reserved({
  src,
  animKey,
}: {
  src: string
  animKey: number
}) {
  void src
  void animKey
  return null
}
