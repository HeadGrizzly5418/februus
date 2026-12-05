import { useEffect, useRef, useState } from 'react'
import Editor, { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'
import { X, Save, FileCode2, Circle, Sparkles, Columns2, Square as SquareIcon } from 'lucide-react'
import { useStore } from '../store'
import { cn, detectLanguage, relativePath } from '../utils'
import { IconButton } from './IconButton'
import { KatanaSvg } from './SakuraOverlay'
import { useThemeId } from '../lib/useTheme'
import { assetUrl } from '../lib/assetUrl'
import { tr, useTr } from '../lib/i18n'

loader.config({ monaco })

// Register a refined dark theme once
let themeRegistered = false
function ensureTheme(m: typeof monaco) {
  if (themeRegistered) return
  m.editor.defineTheme('februus-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6b6b75', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'a18bff' },
      { token: 'string', foreground: 'e5c07b' },
      { token: 'number', foreground: 'd19a66' },
      { token: 'type', foreground: '7fd1ff' },
      { token: 'function', foreground: '95e1c6' },
    ],
    colors: {
      'editor.background': '#0b0b0d',
      'editor.foreground': '#e8e8ea',
      'editorLineNumber.foreground': '#3a3a45',
      'editorLineNumber.activeForeground': '#9a9aa3',
      'editor.lineHighlightBackground': '#131316',
      'editor.selectionBackground': '#7c5cff33',
      'editor.inactiveSelectionBackground': '#7c5cff1a',
      'editorCursor.foreground': '#e8e8ea',
      'editorIndentGuide.background1': '#1a1a1f',
      'editorIndentGuide.activeBackground1': '#26262c',
      'editorWidget.background': '#131316',
      'editorWidget.border': '#26262c',
      'scrollbar.shadow': '#00000000',
    },
  })
  themeRegistered = true
}

const editorOptions: monaco.editor.IStandaloneEditorConstructionOptions = {
  fontSize: 13,
  fontFamily: 'JetBrains Mono, ui-monospace, monospace',
  fontLigatures: true,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  smoothScrolling: true,
  cursorSmoothCaretAnimation: 'on',
  renderLineHighlight: 'all',
  padding: { top: 12, bottom: 12 },
  tabSize: 2,
  wordWrap: 'on',
  automaticLayout: true,
  guides: { indentation: true },
  scrollbar: { vertical: 'auto', horizontal: 'auto', useShadows: false },
}

export function EditorPane() {
  const openTabs = useStore((s) => s.openTabs)
  const activeTabPath = useStore((s) => s.activeTabPath)
  const setActiveTab = useStore((s) => s.setActiveTab)
  const closeTab = useStore((s) => s.closeTab)
  const updateTabContent = useStore((s) => s.updateTabContent)
  const saveTab = useStore((s) => s.saveTab)
  const project = useStore((s) => s.project)
  const splitEnabled = useStore((s) => s.flags.splitEditor)
  const tr = useTr()

  // Right pane state (only used when split mode is on). Stores a separate
  // active path; it can be different from the main pane.
  const [splitOpen, setSplitOpen] = useState(false)
  const [rightPath, setRightPath] = useState<string | null>(null)
  const right = openTabs.find((t) => t.path === rightPath) ?? null
  // If the right tab gets closed elsewhere, drop our reference.
  useEffect(() => {
    if (rightPath && !openTabs.find((t) => t.path === rightPath)) setRightPath(null)
  }, [openTabs, rightPath])
  // If split was disabled in settings, close the right pane.
  useEffect(() => {
    if (!splitEnabled) setSplitOpen(false)
  }, [splitEnabled])

  const active = openTabs.find((t) => t.path === activeTabPath)
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        const cur = activeRef.current
        if (cur) {
          e.preventDefault()
          e.stopPropagation()
          useStore.getState().saveTab(cur.path)
        }
      }
    }
    // capture phase to win over child handlers (Monaco, textarea, etc.)
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [])

  return (
    <div className="flex flex-col h-full bg-bg" data-tutorial="editor">
      {/* Tabs */}
      <div className="flex items-center border-b border-border-subtle bg-bg overflow-x-auto">
        {openTabs.length === 0 ? (
          <div className="h-9 flex items-center px-3 text-[11px] uppercase tracking-wider text-fg-subtle">
            {tr('Редактор')}
          </div>
        ) : (
          openTabs.map((t) => (
            <button
              key={t.path}
              onClick={() => setActiveTab(t.path)}
              className={cn(
                'group h-9 px-3 inline-flex items-center gap-2 text-[12.5px] border-r border-border-subtle transition-colors',
                activeTabPath === t.path
                  ? 'bg-bg-elevated text-fg'
                  : 'text-fg-muted hover:text-fg hover:bg-bg-subtle',
              )}
              title={t.path}
            >
              <FileCode2 size={12} className="text-fg-subtle" />
              <span className="truncate max-w-[160px]">{t.name}</span>
              {t.dirty ? (
                <Circle size={8} className="text-accent fill-accent" />
              ) : null}
              <span
                onClick={(e) => {
                  e.stopPropagation()
                  closeTab(t.path)
                }}
                className="opacity-0 group-hover:opacity-100 transition rounded hover:bg-bg-subtle p-0.5"
              >
                <X size={12} />
              </span>
            </button>
          ))
        )}
        <div className="flex-1" />
        {splitEnabled && active && (
          <div className="px-1 flex items-center">
            <IconButton
              size="sm"
              onClick={() => {
                if (splitOpen) {
                  setSplitOpen(false)
                  setRightPath(null)
                } else {
                  setSplitOpen(true)
                  // Default the right pane to the same file so user can edit
                  // two views; they can switch via tab clicks below.
                  setRightPath(active.path)
                }
              }}
              active={splitOpen}
              title={splitOpen ? tr('Объединить редакторы') : tr('Разделить редактор')}
            >
              {splitOpen ? <SquareIcon size={13} /> : <Columns2 size={13} />}
            </IconButton>
          </div>
        )}
        {active && (
          <div className="px-2 flex items-center gap-1">
            <IconButton
              size="sm"
              onClick={() => saveTab(active.path)}
              disabled={!active.dirty}
              title={tr('Сохранить (Ctrl+S)')}
            >
              <Save size={13} />
            </IconButton>
          </div>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 flex">
        <div className={cn('min-h-0 min-w-0', splitOpen ? 'flex-1 border-r border-border-subtle' : 'flex-1')}>
          {active ? (
            <Editor
              key={'left::' + active.path}
              language={detectLanguage(active.name)}
              value={active.content}
              theme="februus-dark"
              beforeMount={(m: typeof monaco) => ensureTheme(m)}
              onMount={(editor: monaco.editor.IStandaloneCodeEditor, m: typeof monaco) => {
                editor.addCommand(m.KeyMod.CtrlCmd | m.KeyCode.KeyS, () => {
                  const cur = useStore.getState().openTabs.find(
                    (t) => t.path === useStore.getState().activeTabPath,
                  )
                  if (cur) useStore.getState().saveTab(cur.path)
                })
              }}
              onChange={(v: string | undefined) => updateTabContent(active.path, v ?? '')}
              options={editorOptions}
            />
          ) : (
            <EmptyEditor projectRoot={project.root} />
          )}
        </div>

        {splitOpen && (
          <div className="flex-1 min-h-0 min-w-0 flex flex-col">
            {/* Mini-tab strip for the right pane: pick which open file to show. */}
            <div className="h-9 flex items-center border-b border-border-subtle bg-bg overflow-x-auto">
              {openTabs.length === 0 ? (
                <div className="px-3 text-[11px] uppercase tracking-wider text-fg-subtle">
                  {tr('правая панель')}
                </div>
              ) : (
                openTabs.map((t) => (
                  <button
                    key={'r-' + t.path}
                    onClick={() => setRightPath(t.path)}
                    className={cn(
                      'h-9 px-3 inline-flex items-center gap-2 text-[12.5px] border-r border-border-subtle transition-colors',
                      rightPath === t.path
                        ? 'bg-bg-elevated text-fg'
                        : 'text-fg-muted hover:text-fg hover:bg-bg-subtle',
                    )}
                    title={t.path}
                  >
                    <FileCode2 size={12} className="text-fg-subtle" />
                    <span className="truncate max-w-[140px]">{t.name}</span>
                    {t.dirty && <Circle size={8} className="text-accent fill-accent" />}
                  </button>
                ))
              )}
            </div>
            <div className="flex-1 min-h-0">
              {right ? (
                <Editor
                  key={'right::' + right.path}
                  language={detectLanguage(right.name)}
                  value={right.content}
                  theme="februus-dark"
                  beforeMount={(m: typeof monaco) => ensureTheme(m)}
                  onChange={(v: string | undefined) => updateTabContent(right.path, v ?? '')}
                  options={editorOptions}
                />
              ) : (
                <div className="h-full flex items-center justify-center text-[12px] text-fg-subtle">
                  {tr('Выбери файл сверху')}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Status bar */}
      <div className="h-6 px-3 flex items-center justify-between border-t border-border-subtle bg-bg text-[11px] text-fg-subtle">
        <div className="truncate">
          {active ? relativePath(project.root, active.path) : tr('Файл не выбран')}
        </div>
        <div className="flex items-center gap-3">
          {active && <span>{detectLanguage(active.name)}</span>}
          {active && <span>UTF-8</span>}
          {active?.dirty && <span className="text-accent">{tr('не сохранён')}</span>}
        </div>
      </div>
    </div>
  )
}

function EmptyEditor({ projectRoot }: { projectRoot: string | null }) {
  const themeId = useThemeId()
  const isSakura = themeId === 'sakura'
  const isNoh = themeId === 'kslv-noh'
  const isMb = themeId === 'mb-samurai'

  // Хоткеи на welcome-экране — ровно те, что реально слушает App.tsx
  // (см. `src/lib/hotkeys.ts::DEFAULT_HOTKEYS`). Не пишем сюда то, чего
  // приложение не делает — пользователь будет нажимать впустую.
  const shortcuts: { label: string; keys: string[] }[] = [
    { label: 'Чат',                      keys: ['Ctrl', 'J'] },
    { label: 'Боковая панель',           keys: ['Ctrl', 'B'] },
    { label: 'Новый чат',                keys: ['Ctrl', 'N'] },
    { label: 'Сохранить файл',           keys: ['Ctrl', 'S'] },
    { label: 'Skills',                   keys: ['Ctrl', 'K'] },
    { label: 'Настройки',                keys: ['Ctrl', ','] },
    { label: 'Полный экран',             keys: ['F11'] },
    { label: 'Остановить ИИ / закрыть',  keys: ['Esc'] },
    { label: 'Воспроизведение / пауза',  keys: ['F8'] },
  ]

  return (
    <div
      className={cn(
        'h-full flex flex-col items-center justify-center px-8 select-none relative overflow-hidden',
        // В тёмных «постерных» темах (kumo-no-samurai, kslv-noh) делаем фон
        // прозрачным, чтобы под welcome-экраном был виден ambient-постер
        // (самурай, hannya-маски). У FileTree, ChatPane, TitleBar остаются
        // непрозрачные `bg-bg`, а в EditorPane без вкладок постер виден.
        isMb || isNoh ? 'bg-transparent' : '',
      )}
    >
      {/* KSLV Noh — декоративные граффити-слоганы по краям welcome-экрана */}
      {isNoh && (
        <>
          <div
            className="absolute select-none pointer-events-none"
            style={{
              left: 24,
              top: '12%',
              transform: 'rotate(-14deg)',
              fontFamily: "'Permanent Marker', 'Caveat', 'Bebas Neue', cursive",
              fontWeight: 900,
              fontSize: 84,
              color: 'rgba(220,40,30,0.16)',
              letterSpacing: '0.05em',
              textShadow: '2px 2px 0 rgba(80,8,5,0.18)',
            }}
          >
            NOH
          </div>
          <div
            className="absolute select-none pointer-events-none"
            style={{
              right: 32,
              bottom: '14%',
              transform: 'rotate(8deg)',
              fontFamily: "'Permanent Marker', 'Caveat', 'Bebas Neue', cursive",
              fontWeight: 900,
              fontSize: 56,
              color: 'rgba(220,40,30,0.14)',
              letterSpacing: '0.06em',
            }}
          >
            HANNYA
          </div>
          <div
            className="absolute select-none pointer-events-none"
            style={{
              right: 60,
              top: '20%',
              transform: 'rotate(15deg)',
              fontFamily: "'Permanent Marker', 'Caveat', cursive",
              fontWeight: 700,
              fontSize: 22,
              color: 'rgba(220,40,30,0.22)',
              letterSpacing: '0.08em',
            }}
          >
            не верь маске
          </div>
        </>
      )}

      {/* Brand row */}
      <div className="flex items-center gap-4 mb-10 relative z-10">
        {isNoh ? (
          <img
            src={assetUrl('/themes/noh/mask-1.webp')}
            decoding="async"
            loading="eager"
            width={64}
            height={64}
            draggable={false}
            alt=""
            aria-hidden
            style={{
              width: 64,
              height: 64,
              objectFit: 'contain',
              filter: 'drop-shadow(0 0 18px rgba(200,54,42,0.5)) saturate(1.05)',
              WebkitMaskImage: 'radial-gradient(ellipse at center, black 60%, transparent 100%)',
              maskImage: 'radial-gradient(ellipse at center, black 60%, transparent 100%)',
            }}
          />
        ) : isSakura ? (
          <KatanaSvg style={{ width: 130, height: 32 }} />
        ) : isMb ? (
          <div
            className="relative rounded-2xl overflow-hidden border"
            style={{
              width: 64,
              height: 64,
              borderColor: 'rgba(125,207,209,0.5)',
              boxShadow:
                '0 0 24px rgba(125,207,209,0.4), 0 0 0 1px rgba(125,207,209,0.18) inset',
              backgroundImage: `url(${assetUrl('/themes/mb/samurai-1.png')})`,
              backgroundSize: 'cover',
              backgroundPosition: 'top center',
            }}
          >
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(180deg, rgba(14,31,37,0.0) 35%, rgba(14,31,37,0.7) 100%)',
              }}
            />
          </div>
        ) : (
          <div className="relative h-16 w-16 rounded-2xl flex items-center justify-center bg-gradient-to-br from-accent/30 to-accent/10 border border-accent/40">
            <Sparkles size={32} className="text-accent" strokeWidth={1.6} />
            <div className="absolute inset-0 rounded-2xl shadow-[0_0_30px_rgb(var(--accent)/0.25)] pointer-events-none" />
          </div>
        )}
        <div
          className={cn(
            'text-[56px] leading-none font-bold tracking-[0.06em] text-fg',
            isNoh && 'noh-welcome-title',
          )}
          style={{
            fontFamily: "'Bebas Neue', 'Oswald', sans-serif",
            color: isNoh ? '#e0473a' : isMb ? '#a8e0e3' : undefined,
            textShadow: isNoh
              ? '0 0 18px rgba(224,71,58,0.45), 0 0 40px rgba(140,20,12,0.3)'
              : isMb
              ? '0 0 18px rgba(125,207,209,0.45), 0 0 40px rgba(95,182,184,0.25)'
              : undefined,
          }}
          data-text="FEBRUUS"
        >
          FEBRUUS
        </div>
      </div>

      {isSakura && (
        <div
          className="-mt-6 mb-8 text-[12px] tracking-[0.3em] uppercase"
          style={{ color: 'rgb(var(--accent))', fontFamily: "'Bebas Neue', sans-serif" }}
        >
          katana style
        </div>
      )}
      {isNoh && (
        <div
          className="-mt-6 mb-8 text-[12px] tracking-[0.5em] uppercase relative z-10"
          style={{ color: 'rgba(232,194,132,0.85)', fontFamily: "'Bebas Neue', sans-serif" }}
        >
          · KSLV · NOH ·
        </div>
      )}
      {isMb && (
        <div
          className="-mt-6 mb-8 text-[12px] tracking-[0.4em] uppercase relative z-10"
          style={{
            color: 'rgba(168,224,227,0.85)',
            fontFamily: "'Bebas Neue', sans-serif",
            textShadow: '0 0 12px rgba(125,207,209,0.3)',
          }}
        >
          · KUMO NO SAMURAI ·
        </div>
      )}

      {/* Shortcuts. v0.10.5: для тем mb-samurai/kslv-noh добавлен
          собственный локальный backdrop-blur + полупрозрачная плёнка,
          чтобы кнопки/лейблы читались на ярком постере самурая/Hannya. */}
      <div
        className={cn(
          'grid grid-cols-[auto_auto] gap-x-5 gap-y-2.5 text-[13px]',
          (isMb || isNoh) &&
            'px-6 py-5 rounded-xl backdrop-blur-md bg-black/45 border border-white/5 shadow-2xl',
        )}
      >
        {shortcuts.map((s) => (
          <div key={s.label} className="contents">
            <div
              className="text-fg-muted text-right self-center"
              style={
                isMb || isNoh
                  ? { textShadow: '0 1px 3px rgba(0,0,0,0.85)' }
                  : undefined
              }
            >
              {tr(s.label)}
            </div>
            <div className="flex items-center gap-1.5">
              {s.keys.map((k, i) => (
                <kbd
                  key={i}
                  className="px-2 py-0.5 min-w-[28px] text-center text-[11.5px] font-mono text-fg bg-bg-elevated border border-border-subtle rounded shadow-sm"
                >
                  {k}
                </kbd>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Hint */}
      <div
        className="mt-10 text-[12px] text-fg-subtle text-center max-w-md"
        style={
          isMb || isNoh
            ? { textShadow: '0 1px 3px rgba(0,0,0,0.85)' }
            : undefined
        }
      >
        {projectRoot ? (
          <>
            <FileCode2 size={14} className="inline -mt-0.5 mr-1" />
            {tr('Выбери файл слева, чтобы начать редактирование.')}
          </>
        ) : (
          tr('Открой папку проекта слева, чтобы начать работу.')
        )}
      </div>
    </div>
  )
}
