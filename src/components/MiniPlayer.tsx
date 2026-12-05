/**
 * Mini-player — floating widget at bottom-left.
 *
 * - Опрашивает Windows.Media.Control каждые 2 сек на метаданные/позицию/громкость.
 * - Показывает название трека, исполнителя, прогресс-бар и регулятор громкости.
 * - Управляет через media-keys (play/pause, next, prev) и системную громкость
 *   через IAudioEndpointVolume.
 * - Ширина адаптируется к ширине левой панели проводника, чтобы не залезать
 *   на область редактора.
 */

import { useEffect, useRef, useState } from 'react'
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Volume1,
  Music,
  X,
  ChevronUp,
} from 'lucide-react'
import { useStore } from '../store'
import { cn } from '../utils'
import {
  registerSlot,
  unregisterSlot,
  updateSlot,
  useCornerOffset,
  computePlayerWidth,
  COLLAPSED_CHIP_WIDTH,
} from '../lib/corner/cornerStack'

type MediaAction = 'play-pause' | 'next' | 'prev' | 'volume-up' | 'volume-down' | 'mute'

interface MediaStatus {
  status: string
  title: string
  artist: string
  album: string
  position: number
  duration: number
  volume: number | null
  muted: boolean
}

const POLL_MS = 5000

/**
 * v0.9.1 perf: при невидимом или неактивном окне приостанавливаем поллинг
 * GSMTC, чтобы PowerShell-child-process в main не жрал CPU. Также частоту
 * подняли с 2 до 5 секунд — это всё равно ощущается «живым» в трее, но в
 * 2.5 раза меньше IPC-вызовов и PowerShell-парсинга.
 */

export function MiniPlayer() {
  const enabled = useStore((s) => s.flags.miniPlayer)
  const layout = useStore((s) => s.layout)
  const setSubsystemFlag = useStore((s) => s.setSubsystemFlag)
  // Скрываем плеер когда открыты модалки/панели — иначе он торчит
  // полупрозрачным пятном поверх их фона.
  const skillsPanelOpen = useStore((s) => s.skillsPanelOpen)

  const [status, setStatus] = useState<MediaStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [optimisticPos, setOptimisticPos] = useState<number | null>(null)
  const [optimisticVol, setOptimisticVol] = useState<number | null>(null)
  // Collapsed-state — миниатюрный chip 44×44. Сессионно, не персистится.
  // По умолчанию свёрнут если включён `flags.playersCollapsedByDefault`
  // (по дефолту true, чтобы плеер не загораживал FileTree). Пользователь
  // разворачивает кликом.
  const collapsedDefault = useStore((s) => s.flags.playersCollapsedByDefault)
  const [collapsed, setCollapsed] = useState(collapsedDefault)
  // Optimistic play/pause flag — flipped instantly on user click so the icon
  // swaps without waiting for the next 2-second status poll.
  const [optimisticPlaying, setOptimisticPlaying] = useState<boolean | null>(null)

  // Smooth in-second progress between polls — when status is "playing" we
  // tick a counter every 250ms so the bar moves continuously.
  const lastTickRef = useRef<number>(Date.now())
  const [tick, setTick] = useState(0)

  // Re-render on window resize so the adaptive width stays correct.
  const [, force] = useState(0)
  useEffect(() => {
    const onResize = () => force((n) => n + 1)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Debounce volume writes — slider fires `onChange` ~30 times per drag,
  // so we coalesce them. Refs are declared up here (before any early return)
  // so the hook count stays constant across renders.
  const volumeWriteTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastVolumeRequested = useRef<number | null>(null)
  // Tracks "we just sent a volume write at this timestamp" so the next status
  // poll doesn't snap the slider back to the stale system value before the
  // backend has actually applied the change.
  const lastVolumeWriteAt = useRef<number>(0)

  // Poll backend for status.
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const fetchOnce = async () => {
      // v0.9.1: не дергаем PowerShell когда окно невидимо. Status в трее
      // обновится при возврате фокуса.
      if (typeof document !== 'undefined' && document.hidden) return
      const api = window.februus.media
      if (!api) return
      try {
        const r = await api.status()
        if (!alive) return
        if (r.ok) {
          setStatus({
            status: r.status ?? 'none',
            title: r.title ?? '',
            artist: r.artist ?? '',
            album: r.album ?? '',
            position: r.position ?? 0,
            duration: r.duration ?? 0,
            volume: r.volume ?? null,
            muted: !!r.muted,
          })
          // Drop position/play overrides immediately — those reflect actions
          // already executed (seek/play-pause) and the system has caught up.
          setOptimisticPos(null)
          setOptimisticPlaying(null)
          // Volume override only clears when no write has been issued in the
          // last 1.5s and the polled value is within 2% of our last request.
          // This prevents snap-back during a drag and also lets the slider
          // re-sync to the system tray when the user changes volume from
          // outside the app.
          const polled = r.volume
          const sinceWrite = Date.now() - lastVolumeWriteAt.current
          setOptimisticVol((prev) => {
            if (prev == null) return null
            if (sinceWrite < 1500) return prev
            if (polled == null) return prev
            return Math.abs(polled - prev) <= 2 ? null : prev
          })
        }
      } catch {
        /* ignore — keep last status */
      }
    }
    fetchOnce()
    // v0.10.3 perf: при свёрнутом плеере опрашиваем PowerShell GSMTC
    // в 6 раз реже (30 сек). Chip не показывает прогресс / громкость,
    // поэтому ему достаточно знать «играет/не играет» с большим лагом.
    // При expand → useEffect перезапустится и подхватит новый интервал.
    const id = setInterval(fetchOnce, collapsed ? POLL_MS * 6 : POLL_MS)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [enabled, collapsed])

  // Smooth playback ticker.
  useEffect(() => {
    if (!enabled) return
    if (status?.status !== 'playing') return
    // v0.10.3 perf: tick не нужен в свёрнутом плеере — chip не показывает
    // позиции/прогресса, кадры зря.
    if (collapsed) return
    // v0.9.1: 500 ms вместо 250 ms — для прогресс-бара хватает; при
    // 250 ms tick'ает 4 раза/сек даже при свернутом окне → постоянная
    // нагрузка на CPU. Также пауза при скрытом документе.
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      lastTickRef.current = Date.now()
      setTick((n) => n + 1)
    }, 500)
    return () => clearInterval(id)
  }, [enabled, status?.status, collapsed])

  // ────────────────────────────────────────────────────────────────────
  // Adaptive width + cornerStack — ХУКИ ДО early-returns.
  //
  // Это критично: если бы register/update/useCornerOffset стояли после
  // `if (!enabled) return null`, при выключении флага React увидел бы
  // меньше хуков, чем в предыдущий рендер, и сломался с «Rendered more
  // hooks than during the previous render».
  //
  // Когда плеер не виден (enabled=false или skillsPanelOpen) — мы просто
  // не регистрируем себя в стеке. Соседи не сдвигаются.
  // ────────────────────────────────────────────────────────────────────
  const sidebarWidth = layout.leftCollapsed ? 0 : layout.leftWidth
  const maxWidth = computePlayerWidth({
    sidebarCollapsed: layout.leftCollapsed,
    sidebarWidth,
  })
  const collapsedWidth = COLLAPSED_CHIP_WIDTH
  const currentWidth = collapsed ? collapsedWidth : maxWidth

  const visible = enabled && !skillsPanelOpen
  useEffect(() => {
    if (!visible) return
    registerSlot('media', { width: currentWidth, collapsed })
    return () => unregisterSlot('media')
    // Регистрация только при появлении/исчезновении видимости и
    // первичной ширины. Дальнейшие изменения делает второй useEffect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])
  useEffect(() => {
    if (!visible) return
    updateSlot('media', { width: currentWidth, collapsed })
  }, [visible, currentWidth, collapsed])
  const leftOffset = useCornerOffset('media')

  // Early-returns ПОСЛЕ всех хуков.
  if (!enabled) return null
  // Прячем плеер когда открыта Skills-панель — она полноэкранная
  // модалка и плеер всё равно недоступен для клика.
  if (skillsPanelOpen) return null

  const hasTrack = !!(status && (status.title || status.artist))
  // Optimistic-aware playing flag: when user just clicked play/pause we flip
  // it instantly, then defer to the real status when polling catches up.
  const playing = optimisticPlaying ?? status?.status === 'playing'
  const muted = status?.muted ?? false
  const volume = optimisticVol ?? status?.volume ?? 50

  // Position with smooth in-second extrapolation.
  let position = status?.position ?? 0
  if (optimisticPos !== null) position = optimisticPos
  else if (playing && status) {
    const elapsedMs = (tick * 250) % POLL_MS
    position = Math.min(status.duration || Infinity, position + elapsedMs / 1000)
  }
  const duration = status?.duration ?? 0
  const pct = duration > 0 ? Math.min(1, position / duration) : 0

  async function send(action: MediaAction) {
    const api = window.februus.media
    if (!api) {
      setError('Не доступно: пересоберите приложение')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const r = await api.sendKey(action)
      if (!r.ok) {
        setError(r.code === 'unsupported' ? 'Только Windows' : r.error ?? 'Ошибка')
      }
    } finally {
      setBusy(false)
    }
  }

  function changeVolume(v: number) {
    const api = window.februus.media
    if (!api) return
    setOptimisticVol(v)
    lastVolumeRequested.current = v
    if (volumeWriteTimer.current) clearTimeout(volumeWriteTimer.current)
    volumeWriteTimer.current = setTimeout(() => {
      const target = lastVolumeRequested.current
      if (target == null) return
      lastVolumeRequested.current = null
      lastVolumeWriteAt.current = Date.now()
      api.setVolume(target).then((r) => {
        if (!r.ok) {
          setError(r.error ?? 'Громкость не применилась')
        }
      }).catch(() => {})
    }, 80)
  }

  // Adaptive width:
  //   - When sidebar is collapsed, anchor to a fixed compact 240 px.
  //   - When open, follow sidebar size strictly: no minimum clamp, otherwise
  //     a narrow sidebar would let the player overflow into the editor.
  //   - Cap at 360 so we don't grow forever on huge sidebars.
  // ─── Уже посчитано выше (до early-returns), здесь только комментарий
  //     для будущих читателей: переменные maxWidth / leftOffset /
  //     currentWidth / collapsedWidth объявлены до `if (!enabled)`. ───

  // Collapsed chip — компактная иконка 44×44, плавный entry.
  if (collapsed) {
    return (
      <button
        onClick={() => setCollapsed(false)}
        title={hasTrack ? `${status!.title} — развернуть плеер` : 'Развернуть плеер'}
        className={cn(
          'fixed bottom-3 z-30 inline-flex items-center justify-center rounded-xl',
          'border border-border-subtle bg-bg-elevated/95 backdrop-blur',
          'shadow-lg shadow-black/40',
          'opacity-70 hover:opacity-100 transition-all duration-200 mini-chip-in',
          playing ? 'text-accent' : 'text-fg-subtle',
        )}
        style={{
          left: leftOffset,
          width: collapsedWidth,
          height: collapsedWidth,
        }}
      >
        <Music
          size={18}
          className={cn(playing && 'mini-chip-pulse')}
          style={{
            filter: playing
              ? 'drop-shadow(0 0 6px rgb(var(--accent) / 0.7)) drop-shadow(0 0 1px rgba(255,255,255,0.3))'
              : undefined,
          }}
        />
        <style>{`
          @keyframes mini-chip-pulse-anim {
            0%, 100% { opacity: 0.9; }
            50%      { opacity: 1.0; }
          }
          .mini-chip-pulse { animation: mini-chip-pulse-anim 2.2s ease-in-out infinite; }
          @keyframes mini-chip-in-anim {
            from { opacity: 0; transform: scale(0.6) translateY(8px); }
            to   { opacity: 0.7; transform: scale(1) translateY(0); }
          }
          .mini-chip-in { animation: mini-chip-in-anim 240ms cubic-bezier(0.2, 0.8, 0.2, 1); }
        `}</style>
      </button>
    )
  }

  return (
    <div
      className={cn(
        // z-30 — ниже SkillsPanel (zIndex:40) и Settings/About (z-50),
        // но выше FileTree (нет z) чтобы плеер был кликабелен поверх
        // проводника. SkillsPanel перекрывает плеер целиком.
        'fixed bottom-3 z-30 select-none mini-card-in',
        'flex flex-col gap-1.5 px-2.5 py-2',
        'rounded-xl border border-border-subtle bg-bg-elevated/95 backdrop-blur',
        'shadow-lg shadow-black/40',
        // Полупрозрачность по умолчанию, чтобы плеер не «глушил» список
        // файлов в проводнике; при hover/focus возвращаем полную
        // непрозрачность для управления.
        'opacity-60 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200',
      )}
      style={{ width: currentWidth, left: leftOffset }}
      title="Управление музыкой Windows"
    >
      {/* Track row — унифицированная вёрстка с MbAudioPlayer:
          точка-индикатор слева, два text-row, кнопки справа. */}
      <div className="flex items-center gap-2 min-w-0">
        <div
          className="w-1.5 h-1.5 shrink-0 rounded-full"
          style={{
            background: playing
              ? 'rgb(var(--accent))'
              : hasTrack
                ? 'rgb(var(--fg-subtle))'
                : 'rgb(var(--fg-subtle))',
            opacity: hasTrack ? 1 : 0.4,
            boxShadow: playing
              ? '0 0 6px rgb(var(--accent) / 0.7)'
              : 'none',
          }}
        />
        <div className="min-w-0 flex-1">
          {hasTrack ? (
            <>
              <div className="text-[12px] text-fg truncate font-medium leading-tight">
                {status!.title || 'Без названия'}
              </div>
              <div className="text-[10.5px] text-fg-subtle truncate leading-tight mt-0.5">
                {status!.artist || '—'}
              </div>
            </>
          ) : (
            <>
              <div className="text-[12px] text-fg truncate font-medium leading-tight">
                Februus
              </div>
              <div className="text-[10.5px] text-fg-subtle truncate leading-tight mt-0.5">
                ничего не играет
              </div>
            </>
          )}
        </div>
        <button
          onClick={() => setCollapsed(true)}
          title="Свернуть плеер"
          className="h-5 w-5 inline-flex items-center justify-center shrink-0 rounded text-fg-subtle hover:text-fg hover:bg-bg-subtle"
        >
          <ChevronUp size={11} />
        </button>
        <button
          onClick={() => setSubsystemFlag('miniPlayer', false)}
          title="Скрыть плеер (включить снова в настройках)"
          className="p-1 rounded text-fg-subtle hover:text-fg hover:bg-bg-subtle"
        >
          <X size={11} />
        </button>
      </div>

      {/* Progress / seek */}
      <SeekBar
        position={position}
        duration={duration}
        disabled={!hasTrack || duration <= 0}
        onSeek={(t) => {
          // Optimistic UI: jump the bar immediately, then ask Windows to seek.
          // If the player doesn't support seek (some apps don't), the next
          // status poll will snap back to the real position.
          setOptimisticPos(t)
          window.februus.media?.seek(t).then((r) => {
            if (!r.ok && r.code === 'not_supported') {
              setError('Это приложение не поддерживает перемотку')
              setOptimisticPos(null)
            }
          })
        }}
      />
      <div className="flex items-center justify-between text-[10px] text-fg-subtle font-mono tabular-nums">
        <span>{formatTime(position)}</span>
        <span>{duration > 0 ? formatTime(duration) : '--:--'}</span>
      </div>

      {/* Controls + volume row */}
      <div className="flex items-center gap-1.5">
        <PlayerBtn onClick={() => send('prev')} title="Предыдущий" disabled={busy}>
          <SkipBack size={13} />
        </PlayerBtn>
        <PlayerBtn
          onClick={() => {
            // Flip the icon immediately so it reflects user intent before
            // the next 2-second status poll arrives.
            setOptimisticPlaying(!playing)
            send('play-pause')
          }}
          title={playing ? 'Пауза' : 'Воспроизвести'}
          disabled={busy}
          accent
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </PlayerBtn>
        <PlayerBtn onClick={() => send('next')} title="Следующий" disabled={busy}>
          <SkipForward size={13} />
        </PlayerBtn>

        <div className="ml-1 flex items-center gap-1.5 flex-1 min-w-0">
          <button
            onClick={() => send('mute')}
            title={muted ? 'Включить звук' : 'Заглушить'}
            className="p-1 rounded text-fg-muted hover:text-fg shrink-0"
          >
            {muted ? <VolumeX size={13} /> : volume > 50 ? <Volume2 size={13} /> : <Volume1 size={13} />}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(volume)}
            onChange={(e) => changeVolume(Number(e.target.value))}
            className="flex-1 min-w-0 h-1 accent-accent cursor-pointer"
            title={`${Math.round(volume)}%`}
          />
        </div>
      </div>

      {error && (
        <div className="text-[10.5px] text-amber-300/90 truncate" title={error}>
          ⚠ {error}
        </div>
      )}

      <style>{`
        @keyframes mini-card-in-anim {
          from { opacity: 0; transform: translateY(8px) scale(0.98); }
          to   { opacity: 0.6; transform: translateY(0) scale(1); }
        }
        .mini-card-in {
          animation: mini-card-in-anim 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
        }
      `}</style>
    </div>
  )
}

function SeekBar({
  position,
  duration,
  disabled,
  onSeek,
}: {
  position: number
  duration: number
  disabled: boolean
  onSeek: (sec: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const pct = duration > 0 ? Math.min(1, position / duration) : 0

  function handle(e: React.MouseEvent) {
    if (disabled) return
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const x = Math.max(0, Math.min(r.width, e.clientX - r.left))
    onSeek((x / r.width) * duration)
  }

  return (
    <div
      ref={ref}
      onClick={handle}
      onMouseMove={(e) => e.buttons === 1 && handle(e)}
      className={cn(
        'relative h-1.5 rounded-full bg-bg-subtle overflow-hidden',
        disabled ? 'opacity-50 cursor-default' : 'cursor-pointer',
      )}
    >
      <div
        className="absolute inset-y-0 left-0 bg-accent rounded-full"
        style={{ width: `${pct * 100}%`, transition: 'width 0.2s linear' }}
      />
    </div>
  )
}

function PlayerBtn({
  children,
  onClick,
  title,
  disabled,
  accent,
}: {
  children: React.ReactNode
  onClick: () => void
  title: string
  disabled?: boolean
  accent?: boolean
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      disabled={disabled}
      className={cn(
        'inline-flex items-center justify-center w-7 h-7 rounded-md transition-colors shrink-0',
        accent
          ? 'bg-accent text-white hover:bg-accent-hover'
          : 'text-fg-muted hover:text-fg hover:bg-bg-subtle',
        disabled && 'opacity-50 pointer-events-none',
      )}
    >
      {children}
    </button>
  )
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '--:--'
  const total = Math.floor(sec)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}
