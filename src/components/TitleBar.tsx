import { useState } from 'react'
import { Minus, Square, X, PanelLeft, PanelRight, Sparkles, Info, Download, FolderPlus, ListTodo, Terminal, Network, Home, ShieldAlert, GraduationCap, Bug } from 'lucide-react'
import { useStore } from '../store'
import { IconButton } from './IconButton'
import { cn } from '../utils'
import { basename } from '../utils'
import { AboutModal } from './AboutModal'
import { UpdatesModal } from './UpdatesModal'
import { UpdateBanner } from './UpdateBanner'
import { useUpdater } from '../lib/useUpdater'
import { useThemeId } from '../lib/useTheme'
import { HannyaSvg } from './NohOverlay'
import { useT } from '../lib/i18n'

export function TitleBar({
  onOpenSettings,
  onNewProject,
  onOpenTutorial,
  showTutorialBadge,
  onBugReport,
}: {
  onOpenSettings: () => void
  onNewProject?: () => void
  onOpenTutorial?: () => void
  showTutorialBadge?: boolean
  onBugReport?: () => void
}) {
  // v0.9.1 — узкие селекторы; TitleBar больше не перерендеривается на
  // изменение conversations / openTabs.
  const layout = useStore((s) => s.layout)
  const toggleLeft = useStore((s) => s.toggleLeft)
  const toggleRight = useStore((s) => s.toggleRight)
  const togglePlan = useStore((s) => s.togglePlan)
  const terminalOpen = useStore((s) => s.terminalOpen)
  const setTerminalOpen = useStore((s) => s.setTerminalOpen)
  const understandPanelOpen = useStore((s) => s.understandPanelOpen)
  const setUnderstandPanelOpen = useStore((s) => s.setUnderstandPanelOpen)
  const pentestLabOpen = useStore((s) => s.pentestLabOpen)
  const setPentestLabOpen = useStore((s) => s.setPentestLabOpen)
  const project = useStore((s) => s.project)
  const closeProject = useStore((s) => s.closeProject)
  const isMac = window.februus?.platform === 'darwin'
  const [aboutOpen, setAboutOpen] = useState(false)
  const [updatesOpen, setUpdatesOpen] = useState(false)
  const themeId = useThemeId()
  const isSakura = themeId === 'sakura'
  const isNoh = themeId === 'kslv-noh'
  const isMb = themeId === 'mb-samurai'
  const t = useT()

  // Подписка на auto-updater. Если есть `available` или `downloaded` — у
  // кнопки «Обновления» появится бирюзовая точка-индикатор, а под TitleBar
  // — компактный баннер.
  const updater = useUpdater()
  const hasUpdate =
    updater.state.status === 'available' ||
    updater.state.status === 'downloading' ||
    updater.state.status === 'downloaded'

  return (
    <>
    <div
      className={cn(
        'drag-region h-9 flex items-center gap-2 px-2 border-b border-border-subtle bg-bg select-none',
      )}
    >
      {!isMac && (
        <div className="flex items-center gap-1.5 pl-1">
          {isNoh ? (
            <>
              <HannyaSvg
                style={{
                  width: 18,
                  height: 18,
                  objectFit: 'cover',
                  borderRadius: 3,
                  filter: 'drop-shadow(0 0 6px rgba(220,40,30,0.45))',
                }}
              />
              <span
                className="text-[12.5px] font-black tracking-[0.22em]"
                style={{
                  fontFamily: "'Bebas Neue', 'Oswald', sans-serif",
                  color: '#e0473a',
                  textShadow: '0 0 8px rgba(224,71,58,0.45)',
                }}
              >
                KSLV NOH
              </span>
            </>
          ) : isSakura ? (
            <>
              <KatanaGlyph />
              <span
                className="text-[12.5px] font-bold tracking-[0.18em] text-fg"
                style={{ fontFamily: "'Bebas Neue', 'Oswald', sans-serif" }}
              >
                KATANA STYLE
              </span>
            </>
          ) : isMb ? (
            <>
              <SamuraiGlyph />
              <span
                className="text-[12.5px] font-bold tracking-[0.22em]"
                style={{
                  fontFamily: "'Bebas Neue', 'Oswald', sans-serif",
                  color: '#7dcfd1',
                  textShadow: '0 0 8px rgba(125,207,209,0.4)',
                }}
              >
                KUMO NO SAMURAI
              </span>
            </>
          ) : (
            <>
              <Sparkles size={14} className="text-accent" />
              <span className="text-[12px] font-semibold tracking-wide text-fg">Februus</span>
            </>
          )}
        </div>
      )}

      <div className="ml-2 flex items-center gap-1">
        <IconButton size="sm" onClick={toggleLeft} active={!layout.leftCollapsed} title={t('titlebar.files')} data-tutorial="files-btn">
          <PanelLeft size={14} />
        </IconButton>
        <IconButton
          size="sm"
          onClick={togglePlan}
          active={layout.planVisible}
          title="Plan-панель"
          data-tutorial="plan-btn"
        >
          <ListTodo size={14} />
        </IconButton>
        <IconButton size="sm" onClick={toggleRight} active={!layout.rightCollapsed} title={t('titlebar.chat')} data-tutorial="chat-btn">
          <PanelRight size={14} />
        </IconButton>
        <IconButton
          size="sm"
          onClick={() => setPentestLabOpen(!pentestLabOpen)}
          active={pentestLabOpen}
          title="Pentest Lab (beta) — внешние цели, offensive security"
          data-tutorial="pentest-btn"
        >
          <ShieldAlert size={14} />
        </IconButton>
        <IconButton
          size="sm"
          onClick={() => setUnderstandPanelOpen(!understandPanelOpen)}
          active={understandPanelOpen}
          title={t('titlebar.understand')}
          data-tutorial="understand-btn"
        >
          <Network size={14} />
        </IconButton>
        <IconButton
          size="sm"
          onClick={() => setTerminalOpen(!terminalOpen)}
          active={terminalOpen}
          title="Терминал"
          data-tutorial="terminal-btn"
        >
          <Terminal size={14} />
        </IconButton>
        {onOpenTutorial && (
          <IconButton
            size="sm"
            onClick={onOpenTutorial}
            title={t('titlebar.tutorial')}
            data-tutorial="tutorial-btn"
          >
            <span className="relative inline-flex">
              <GraduationCap size={14} />
              {showTutorialBadge && (
                <span
                  className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-accent"
                  style={{ boxShadow: '0 0 6px rgb(var(--accent))' }}
                  aria-hidden
                />
              )}
            </span>
          </IconButton>
        )}
        {onBugReport && (
          <IconButton
            size="sm"
            onClick={onBugReport}
            title="Сообщить о проблеме (баг, ошибка, предложение)"
          >
            <Bug size={14} className="text-red-400" style={{ filter: 'drop-shadow(0 0 4px rgba(248,113,113,0.5))' }} />
          </IconButton>
        )}
        {onNewProject && (
          <IconButton size="sm" onClick={onNewProject} title="Новый проект из шаблона">
            <FolderPlus size={14} />
          </IconButton>
        )}
        {project.root && (
          <IconButton size="sm" onClick={closeProject} title={t('welcome.home')}>
            <Home size={14} />
          </IconButton>
        )}
      </div>

      <div className="flex-1 text-center text-[12px] text-fg-muted truncate">
        {project.root ? basename(project.root) : t('titlebar.openProjectHint')}
      </div>

      <IconButton
        size="sm"
        onClick={() => setUpdatesOpen(true)}
        title={t('titlebar.updates')}
        active={hasUpdate}
      >
        <span className="relative inline-flex">
          <Download size={13} />
          {hasUpdate && (
            <span
              className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-accent"
              style={{ boxShadow: '0 0 6px var(--accent, #7dcfd1)' }}
            />
          )}
        </span>
      </IconButton>
      <IconButton size="sm" onClick={() => setAboutOpen(true)} title={t('titlebar.about')}>
        <Info size={13} />
      </IconButton>
      <button
        onClick={onOpenSettings}
        data-tutorial="settings-btn"
        className="no-drag h-7 px-2.5 rounded-md text-[12px] text-fg-muted hover:text-fg hover:bg-bg-subtle transition-colors"
      >
        {t('settings.openLabel')}
      </button>

      {!isMac && (
        <div className="flex items-center">
          <button
            onClick={() => window.februus.window.minimize()}
            className="no-drag h-9 w-11 inline-flex items-center justify-center text-fg-muted hover:bg-bg-subtle"
          >
            <Minus size={14} />
          </button>
          <button
            onClick={() => window.februus.window.maximize()}
            className="no-drag h-9 w-11 inline-flex items-center justify-center text-fg-muted hover:bg-bg-subtle"
          >
            <Square size={12} />
          </button>
          <button
            onClick={() => window.februus.window.close()}
            className="no-drag h-9 w-11 inline-flex items-center justify-center text-fg-muted hover:bg-red-500/80 hover:text-white"
          >
            <X size={14} />
          </button>
        </div>
      )}

    </div>
    {/* Модалки вынесены из div'а TitleBar (bg-bg) наружу — в теме mb-samurai
        backdrop-filter + isolation на bg-bg создают новый containing-block,
        и position:fixed модалки привязывались к 36px TitleBar вместо viewport. */}
    <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
    <UpdatesModal open={updatesOpen} onClose={() => setUpdatesOpen(false)} />
    {/* Inline баннер под TitleBar — появляется только когда есть апдейт. */}
    {hasUpdate && (
      <UpdateBanner
        state={updater.state}
        onDownload={() => updater.download()}
        onInstall={() => updater.install()}
        onOpenDetails={() => setUpdatesOpen(true)}
      />
    )}
    </>
  )
}


/**
 * Compact katana SVG used as a brand mark in sakura theme.
 */
function KatanaGlyph() {
  return (
    <svg width="22" height="14" viewBox="0 0 88 36" fill="none" aria-hidden>
      <defs>
        <linearGradient id="ktb-blade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fff" />
          <stop offset="60%" stopColor="#ffe5ee" />
          <stop offset="100%" stopColor="#ff8aaf" />
        </linearGradient>
      </defs>
      {/* Blade */}
      <path d="M 28 17 Q 50 12, 84 14 L 84 18 Q 50 20, 28 22 Z" fill="url(#ktb-blade)" />
      {/* Tsuba */}
      <rect x="22" y="13" width="4" height="12" rx="1" fill="#3a1a35" />
      <circle cx="24" cy="19" r="5" fill="#5a2a4d" stroke="#ff8aaf" strokeWidth="0.8" />
      {/* Tsuka */}
      <rect x="4" y="15" width="18" height="8" rx="1.5" fill="#21111e" stroke="#4c2747" strokeWidth="0.6" />
      {[7, 11, 15, 19].map((x) => (
        <line key={x} x1={x} y1="15" x2={x + 2} y2="23" stroke="#9e7a91" strokeWidth="0.5" />
      ))}
      {/* Pommel */}
      <rect x="0" y="16" width="4" height="6" rx="0.8" fill="#5a2a4d" />
    </svg>
  )
}


/**
 * SamuraiGlyph — мини-иконка для темы Кумо но Самурай. Стилизованный
 * самурай со спины + бирюзовый glow вокруг. Не PNG — SVG, чтобы
 * нормально масштабировалась и подсвечивалась через filter.
 */
function SamuraiGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <defs>
        <linearGradient id="mb-glyph-blade" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#bce8ec" />
          <stop offset="100%" stopColor="#5fb6b8" />
        </linearGradient>
        <radialGradient id="mb-glyph-moon" cx="0.7" cy="0.3" r="0.5">
          <stop offset="0%" stopColor="rgba(220,235,238,0.65)" />
          <stop offset="100%" stopColor="rgba(95,182,184,0)" />
        </radialGradient>
      </defs>
      {/* Луна за спиной */}
      <circle cx="17" cy="6" r="5" fill="url(#mb-glyph-moon)" />
      {/* Голова + узел волос */}
      <circle cx="11.5" cy="7.5" r="2.2" fill="#1a3540" stroke="#5fb6b8" strokeWidth="0.6" />
      <ellipse cx="11.5" cy="5.4" rx="0.9" ry="1.3" fill="#5fb6b8" />
      {/* Плащ — широкое одеяние силуэта */}
      <path
        d="M 6.5 22 L 7.5 12 Q 9 10.5 11.5 10.5 Q 14 10.5 15.5 12 L 16.5 22 Z"
        fill="#1a3540"
        stroke="#5fb6b8"
        strokeWidth="0.5"
      />
      {/* Меч за спиной — диагональная линия */}
      <line
        x1="9"
        y1="11"
        x2="14"
        y2="20"
        stroke="url(#mb-glyph-blade)"
        strokeWidth="0.9"
        strokeLinecap="round"
      />
    </svg>
  )
}
