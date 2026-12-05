/**
 * Mb_Audio_Player — встроенный плеер локальной KSLV NOH-плейлиста.
 *
 * Активируется ТОЛЬКО опциональной кнопкой «Включить музыку?» из
 * `MusicWelcomePrompt`. Решение пользователя сохраняется в localStorage
 * (`mb-audio-prefs-v1`), чтобы prompt не показывался повторно.
 *
 * UX:
 *   - Маленькая floating-карточка в нижнем-левом углу (где обычно
 *     KatanaCorner для sakura). Width адаптируется к sidebar.
 *   - Авто-плей следующего трека через `audio.ended` (loop по плейлисту).
 *   - Прогресс-бар, кнопки prev/play-pause/next, slider громкости.
 *   - При смене темы или page hide / window blur — auto pause, чтобы не
 *     играло «в фоне» когда юзер не работает в редакторе.
 *   - Esc внутри карточки — закрыть плеер (оставит музыку приостановленной,
 *     prompt при перезаходе можно показать снова).
 *
 * Никаких изменений в loop/agentTools/store core — компонент полностью
 * самостоятельный, читает `theme`/`layout` из store и не пишет ничего
 * кроме своих локальных preferences.
 */

import { useEffect, useRef, useState } from 'react'
import {
  ChevronUp,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { useStore } from '../store'
import { cn } from '../utils'
import { assetUrl } from '../lib/assetUrl'
import {
  registerSlot,
  unregisterSlot,
  updateSlot,
  useCornerOffset,
  computePlayerWidth,
  COLLAPSED_CHIP_WIDTH,
} from '../lib/corner/cornerStack'

interface Track {
  src: string
  title: string
  artist: string
}

const PLAYLIST: Track[] = [
  {
    src: assetUrl('/music/KSLV_TWIN_DRAGONS.mp3'),
    title: 'TWIN DRAGONS',
    artist: 'KSLV',
  },
  {
    src: assetUrl('/music/KSLV_Noh_-_Warrior.mp3'),
    title: 'Warrior',
    artist: 'KSLV NOH',
  },
  {
    src: assetUrl('/music/KSLV_Noh_-_Off_Track.mp3'),
    title: 'Off Track',
    artist: 'KSLV NOH',
  },
  {
    src: assetUrl('/music/KSLV_Noh_-_Haunted_Woods.mp3'),
    title: 'Haunted Woods',
    artist: 'KSLV NOH',
  },
]

const PREFS_KEY = 'mb-audio-prefs-v1'

interface Prefs {
  /** Уровень громкости 0-1. Только это и персистится — остальное in-memory. */
  volume: number
}

function loadPrefs(): Prefs {
  if (typeof localStorage === 'undefined') {
    return { volume: 0.5 }
  }
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return { volume: 0.5 }
    const p = JSON.parse(raw) as Partial<Prefs> & {
      // legacy v0.10.0: эти поля раньше тоже сохранялись на диск, что
      // мешало переспросить пользователя после перезагрузки. Теперь
      // их игнорируем — оставляем backward-compat чтение чтобы
      // подобрать `volume` из старого формата.
      promptAnswered?: boolean
      enabled?: boolean
    }
    const result = {
      volume: typeof p.volume === 'number' ? p.volume : 0.5,
    }
    // Принудительно перезаписываем только новый формат на диск, чтобы
    // legacy-поля promptAnswered/enabled не висели и не путали логику
    // если разработка вернётся к их использованию в будущем.
    if (p.promptAnswered !== undefined || p.enabled !== undefined) {
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(result))
      } catch {
        /* ignore quota */
      }
    }
    return result
  } catch {
    return { volume: 0.5 }
  }
}

function savePrefs(p: Prefs): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p))
  } catch {
    /* ignore quota */
  }
}

// ---------------------------------------------------------------------------
// Welcome prompt — мини-уведомление при первом включении темы
// ---------------------------------------------------------------------------

interface PromptProps {
  onAccept: () => void
  onDecline: () => void
}

function MusicWelcomePrompt({ onAccept, onDecline }: PromptProps) {
  return (
    <div
      className="fixed bottom-4 right-4 z-[60] w-[320px] rounded-lg border bg-bg-elevated/95 backdrop-blur-md shadow-2xl overflow-hidden"
      style={{
        borderColor: 'rgba(95,182,184,0.4)',
        boxShadow:
          '0 8px 32px rgba(0,0,0,0.4), 0 0 0 1px rgba(95,182,184,0.15) inset, 0 0 24px rgba(95,182,184,0.18)',
        animation: 'mb-prompt-in 420ms cubic-bezier(0.2, 0.8, 0.2, 1) forwards',
      }}
      role="dialog"
      aria-modal="false"
    >
      <div
        className="px-3 py-2 border-b flex items-center gap-2"
        style={{ borderColor: 'rgba(95,182,184,0.25)' }}
      >
        <span
          className="text-[10.5px] font-semibold tracking-[0.32em]"
          style={{ color: 'rgba(140,210,212,0.95)' }}
        >
          K U M O · N O · S A M U R A I
        </span>
      </div>
      <div className="px-3 py-3">
        <div className="text-[12.5px] text-fg leading-snug">
          Включить фоновую музыку KSLV NOH?
        </div>
        <div className="mt-1 text-[11px] text-fg-subtle leading-snug">
          4 трека на повторе, можно выключить в любой момент. Звук
          приглушённый — не помешает работе.
        </div>
        <div className="mt-3 flex items-center gap-2 justify-end">
          <button
            onClick={onDecline}
            className="h-7 px-3 rounded text-[11.5px] text-fg-muted hover:text-fg hover:bg-bg-subtle"
          >
            Не сейчас
          </button>
          <button
            onClick={onAccept}
            className="h-7 px-3 rounded text-[11.5px] inline-flex items-center gap-1"
            style={{
              background: 'linear-gradient(135deg, #5fb6b8, #3f9094)',
              color: '#0a1418',
              fontWeight: 600,
            }}
          >
            <Play size={11} fill="currentColor" /> Включить
          </button>
        </div>
      </div>
      <style>{`
        @keyframes mb-prompt-in {
          from { opacity: 0; transform: translateY(20px) scale(0.95); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Player carousel
// ---------------------------------------------------------------------------

interface PlayerProps {
  prefs: Prefs
  onClose: () => void
  onPrefs: (next: Prefs) => void
}

function MbAudioPlayerCard({ prefs, onClose, onPrefs }: PlayerProps) {
  const layout = useStore((s) => s.layout)
  const skillsPanelOpen = useStore((s) => s.skillsPanelOpen)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  // v0.10.3 perf: ref для проверки collapsed внутри `onTime`, чтобы не
  // протаскивать setState через зависимости и не пересоздавать
  // listener'ы при каждом collapse/expand.
  const collapsedRef = useRef(false)
  const [trackIdx, setTrackIdx] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [progress, setProgress] = useState(0) // 0..1
  const [duration, setDuration] = useState(0)
  const [muted, setMuted] = useState(false)
  // Свёрнут в маленький круглый chip — экономит место когда системный
  // MiniPlayer тоже включён. Состояние локально-сессионное, не персистится.
  // По умолчанию = `flags.playersCollapsedByDefault` (true по дефолту,
  // плеер появляется сразу как chip).
  const collapsedDefault = useStore((s) => s.flags.playersCollapsedByDefault)
  const [collapsed, setCollapsed] = useState(collapsedDefault)
  // Синхронизируем ref после каждого изменения collapsed.
  useEffect(() => {
    collapsedRef.current = collapsed
  }, [collapsed])

  // Re-render при resize окна — `computePlayerWidth` использует
  // `window.innerWidth` для cap'а 45 %, без этого плеер не пересчитывает
  // ширину при ресайзе главного окна.
  const [, forceResize] = useState(0)
  useEffect(() => {
    const onResize = () => forceResize((n) => n + 1)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const track = PLAYLIST[trackIdx]!

  // Setup / autoplay при монтировании.
  useEffect(() => {
    const a = new Audio(track.src)
    a.volume = prefs.volume
    a.loop = false
    a.preload = 'auto'
    audioRef.current = a
    void a.play().catch(() => {
      /* autoplay-policy блокирует — юзер всё ещё может ткнуть Play руками */
      setPlaying(false)
    })
    let lastProgressUpdate = 0
    function onTime() {
      if (!a.duration || !Number.isFinite(a.duration)) return
      // v0.10.3 perf: throttle до ~2 fps. timeupdate стреляет ~4 раза/сек,
      // и каждый setState заставляет ВСЮ карточку пересобираться.
      // 500 мс хватает для плавного прогресс-бара.
      // Также скипаем целиком когда плеер свёрнут — chip ничего не
      // показывает, рендер бесполезен.
      const now = Date.now()
      if (now - lastProgressUpdate < 500) return
      if (collapsedRef.current) return
      lastProgressUpdate = now
      setProgress(a.currentTime / a.duration)
      setDuration(a.duration)
    }
    function onEnded() {
      setTrackIdx((i) => (i + 1) % PLAYLIST.length)
    }
    a.addEventListener('timeupdate', onTime)
    a.addEventListener('ended', onEnded)
    return () => {
      a.removeEventListener('timeupdate', onTime)
      a.removeEventListener('ended', onEnded)
      a.pause()
      a.src = ''
      audioRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackIdx])

  // Pause при потере фокуса вкладки.
  useEffect(() => {
    function onVis() {
      if (document.hidden && audioRef.current) audioRef.current.pause()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  function togglePlay() {
    const a = audioRef.current
    if (!a) return
    if (a.paused) {
      void a.play().then(() => setPlaying(true)).catch(() => {})
    } else {
      a.pause()
      setPlaying(false)
    }
  }

  function next() {
    setTrackIdx((i) => (i + 1) % PLAYLIST.length)
    setPlaying(true)
  }

  function prev() {
    const a = audioRef.current
    // Если играем больше 3 секунд — перейти к началу трека, как в обычных
    // плеерах. Иначе — к предыдущему треку в плейлисте.
    if (a && a.currentTime > 3) {
      a.currentTime = 0
      return
    }
    setTrackIdx((i) => (i - 1 + PLAYLIST.length) % PLAYLIST.length)
    setPlaying(true)
  }

  function setVolume(v: number) {
    const clamped = Math.max(0, Math.min(1, v))
    const a = audioRef.current
    if (a) a.volume = clamped
    onPrefs({ ...prefs, volume: clamped })
  }

  function toggleMute() {
    const a = audioRef.current
    if (!a) return
    a.muted = !a.muted
    setMuted(a.muted)
  }

  function seek(p: number) {
    const a = audioRef.current
    if (!a || !a.duration) return
    a.currentTime = Math.max(0, Math.min(a.duration, p * a.duration))
  }

  // ────────────────────────────────────────────────────────────────────
  // Width + cornerStack — ХУКИ ДО early-returns.
  // Если бы register/useCornerOffset были после `if (skillsPanelOpen) return null`,
  // открытие/закрытие SkillsPanel меняло бы количество вызванных хуков
  // и React выкидывал бы «Rendered more hooks than during the previous render».
  // ────────────────────────────────────────────────────────────────────
  const expandedWidth = computePlayerWidth({
    sidebarCollapsed: layout.leftCollapsed,
    sidebarWidth: layout.leftWidth,
  })
  const collapsedWidth = COLLAPSED_CHIP_WIDTH // круглый chip
  const currentWidth = collapsed ? collapsedWidth : expandedWidth

  // Регистрируем слот в общем стеке углов и обновляем ширину при
  // collapse/expand. Регистрация условна — когда плеер невидим
  // (открыт SkillsPanel), слот выбывает на это время, чтобы соседи
  // (системный MiniPlayer) могли подвинуться.
  const visible = !skillsPanelOpen
  useEffect(() => {
    if (!visible) return
    registerSlot('mb-audio', { width: currentWidth, collapsed })
    return () => unregisterSlot('mb-audio')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])
  useEffect(() => {
    if (!visible) return
    updateSlot('mb-audio', { width: currentWidth, collapsed })
  }, [visible, currentWidth, collapsed])

  const leftOffset = useCornerOffset('mb-audio')

  // Early-return ПОСЛЕ всех хуков.
  if (skillsPanelOpen) return null

  // ───── Collapsed chip ────────────────────────────────────────────
  if (collapsed) {
    return (
      <button
        onClick={() => setCollapsed(false)}
        title={`${track.title} · ${track.artist} · развернуть`}
        className="fixed bottom-3 z-[40] inline-flex items-center justify-center rounded-xl border overflow-hidden mb-audio-chip-in"
        style={{
          left: leftOffset,
          width: collapsedWidth,
          height: collapsedWidth,
          borderColor: 'rgba(125,207,209,0.5)',
          background:
            'linear-gradient(135deg, rgba(20,40,50,0.96) 0%, rgba(14,31,37,0.96) 100%)',
          boxShadow:
            '0 8px 24px rgba(0,0,0,0.45), 0 0 0 1px rgba(125,207,209,0.18) inset, 0 0 18px rgba(125,207,209,0.22), 0 0 4px rgba(255,255,255,0.08)',
          backdropFilter: 'blur(10px)',
          color: playing ? '#9adde0' : '#76949c',
        }}
      >
        <Music2
          size={18}
          className={cn(playing && 'mb-audio-chip-pulse')}
          style={{
            filter: playing
              ? 'drop-shadow(0 0 6px rgba(125,207,209,0.8)) drop-shadow(0 0 1px rgba(255,255,255,0.4))'
              : undefined,
          }}
        />
        <style>{`
          @keyframes mb-audio-chip-pulse-anim {
            0%, 100% { opacity: 0.9; }
            50%      { opacity: 1.0; }
          }
          .mb-audio-chip-pulse { animation: mb-audio-chip-pulse-anim 2.2s ease-in-out infinite; }
          @keyframes mb-audio-chip-in-anim {
            from { opacity: 0; transform: scale(0.6) translateY(8px); }
            to   { opacity: 1; transform: scale(1) translateY(0); }
          }
          .mb-audio-chip-in { animation: mb-audio-chip-in-anim 240ms cubic-bezier(0.2, 0.8, 0.2, 1); }
        `}</style>
      </button>
    )
  }

  return (
    <div
      // bottom: 12 + max-height: 100vh − 24px защищают от ухода за низ
      // окна. left учитывает соседние «слоты» через CornerStack.
      className="fixed bottom-3 z-[40] rounded-lg border overflow-hidden flex flex-col mb-audio-card-in"
      style={{
        left: leftOffset,
        width: currentWidth,
        maxHeight: 'calc(100vh - 24px)',
        borderColor: 'rgba(125,207,209,0.5)',
        background:
          'linear-gradient(180deg, rgba(20,40,50,0.94) 0%, rgba(14,31,37,0.94) 100%)',
        boxShadow:
          '0 8px 24px rgba(0,0,0,0.45), 0 0 0 1px rgba(125,207,209,0.18) inset, 0 0 22px rgba(125,207,209,0.22), 0 0 4px rgba(255,255,255,0.08)',
        backdropFilter: 'blur(10px)',
      }}
    >
      {/* Header — title + close. */}
      <div
        className="px-3 py-1.5 flex items-center gap-2 border-b"
        style={{ borderColor: 'rgba(95,182,184,0.18)' }}
      >
        <div
          className="w-1.5 h-1.5 rounded-full"
          style={{
            background: playing ? '#5fb6b8' : '#5b7780',
            boxShadow: playing
              ? '0 0 6px rgba(95,182,184,0.8)'
              : 'none',
          }}
        />
        <div className="flex-1 min-w-0">
          <div
            className="text-[11px] truncate font-medium"
            style={{ color: '#dce8ec' }}
          >
            {track.title}
          </div>
          <div
            className="text-[9.5px] truncate tracking-wider"
            style={{ color: '#8aa4ad' }}
          >
            {track.artist}
          </div>
        </div>
        <button
          onClick={() => setCollapsed(true)}
          title="Свернуть плеер"
          className="h-5 w-5 inline-flex items-center justify-center rounded text-fg-subtle hover:text-fg hover:bg-bg-subtle"
        >
          <ChevronUp size={11} />
        </button>
        <button
          onClick={onClose}
          title="Закрыть плеер"
          className="h-5 w-5 inline-flex items-center justify-center rounded text-fg-subtle hover:text-fg hover:bg-bg-subtle"
        >
          <X size={11} />
        </button>
      </div>

      {/* Progress */}
      <div
        className="px-3 py-1.5 cursor-pointer"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          seek((e.clientX - r.left) / r.width)
        }}
      >
        <div
          className="relative h-1 rounded-full overflow-hidden"
          style={{ background: 'rgba(95,182,184,0.15)' }}
        >
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{
              width: `${progress * 100}%`,
              background: 'linear-gradient(90deg, #5fb6b8, #7dcfd1)',
              transition: 'width 200ms linear',
            }}
          />
        </div>
        <div className="mt-1 flex items-center justify-between text-[9px] font-mono text-fg-subtle">
          <span>{fmt(progress * duration)}</span>
          <span>{fmt(duration)}</span>
        </div>
      </div>

      {/* Controls */}
      <div className="px-3 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            onClick={prev}
            className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-bg-subtle text-fg-muted hover:text-fg"
          >
            <SkipBack size={13} />
          </button>
          <button
            onClick={togglePlay}
            className="h-7 w-7 inline-flex items-center justify-center rounded"
            style={{
              background: 'linear-gradient(135deg, #5fb6b8, #3f9094)',
              color: '#0a1418',
            }}
          >
            {playing ? (
              <Pause size={13} fill="currentColor" />
            ) : (
              <Play size={13} fill="currentColor" />
            )}
          </button>
          <button
            onClick={next}
            className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-bg-subtle text-fg-muted hover:text-fg"
          >
            <SkipForward size={13} />
          </button>
        </div>
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          <button
            onClick={toggleMute}
            className={cn(
              'h-6 w-6 inline-flex items-center justify-center rounded text-fg-muted hover:text-fg',
            )}
          >
            {muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(prefs.volume * 100)}
            onChange={(e) => setVolume(Number(e.target.value) / 100)}
            className="flex-1 h-1 cursor-pointer accent-[#5fb6b8]"
          />
        </div>
      </div>

      <style>{`
        @keyframes mb-audio-card-in-anim {
          from { opacity: 0; transform: translateY(8px) scale(0.98); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
        .mb-audio-card-in {
          animation: mb-audio-card-in-anim 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
        }
      `}</style>
    </div>
  )
}

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// Public host
// ---------------------------------------------------------------------------

/**
 * MbAudioHost — отрисовывает Welcome-prompt и/или Player в зависимости
 * от темы и сохранённых preferences. Монтируется в App.tsx как один
 * компонент.
 */
export function MbAudioHost() {
  const [theme, setTheme] = useState(
    () => document.documentElement.dataset.theme || 'default',
  )
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs())
  const [showPlayer, setShowPlayer] = useState(false)
  const [showPrompt, setShowPrompt] = useState(false)
  // In-memory: пользователь уже отвечал в этой сессии и сказал «Не сейчас».
  // НЕ персистится — при перезагрузке приложения prompt появится снова,
  // если тема осталась `mb-samurai`. Это именно то поведение, которое
  // запросил пользователь: «предлагай музыку после перезагрузки».
  const [decisionThisSession, setDecisionThisSession] = useState<
    'pending' | 'accepted' | 'declined'
  >('pending')

  // Watch theme.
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

  // Когда тема становится mb-samurai:
  //  - если в сессии уже сказали «accepted» → плеер запущен;
  //  - если сказали «declined» → ничего;
  //  - если ещё не отвечал → prompt через 800мс.
  // promptAnswered НЕ персистится — после перезагрузки приложения
  // вопрос задаётся заново, как просил пользователь.
  useEffect(() => {
    if (theme !== 'mb-samurai') {
      setShowPlayer(false)
      setShowPrompt(false)
      return
    }
    if (decisionThisSession === 'accepted') {
      setShowPlayer(true)
      setShowPrompt(false)
      return
    }
    if (decisionThisSession === 'declined') {
      setShowPrompt(false)
      setShowPlayer(false)
      return
    }
    // pending — показываем prompt с задержкой, чтобы анимация
    // переключения темы успела проиграться.
    const id = setTimeout(() => setShowPrompt(true), 800)
    return () => clearTimeout(id)
  }, [theme, decisionThisSession])

  function acceptMusic() {
    setDecisionThisSession('accepted')
    setShowPrompt(false)
    setShowPlayer(true)
  }

  function declineMusic() {
    setDecisionThisSession('declined')
    setShowPrompt(false)
  }

  function closePlayer() {
    setDecisionThisSession('declined')
    setShowPlayer(false)
  }

  function updatePrefs(next: Prefs) {
    setPrefs(next)
    savePrefs(next)
  }

  if (theme !== 'mb-samurai') return null

  return (
    <>
      {showPrompt && (
        <MusicWelcomePrompt onAccept={acceptMusic} onDecline={declineMusic} />
      )}
      {showPlayer && (
        <MbAudioPlayerCard
          prefs={prefs}
          onClose={closePlayer}
          onPrefs={updatePrefs}
        />
      )}
    </>
  )
}
