import { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  File as FileIcon,
  FileCode2,
  FileText,
  FileJson,
  FileImage,
  FileVideo,
  FileAudio,
  FileArchive,
  Settings,
  FileType,
  Paintbrush,
  Terminal,
  Database,
  Shield,
  Package,
  Layers,
  Binary,
  Code2,
  FolderPlus,
  FilePlus,
  RefreshCw,
  Search,
  Paperclip,
  Edit2,
  Copy,
  Trash2,
  ExternalLink,
} from 'lucide-react'
import { useStore } from '../store'
import type { FileNode } from '../types'
import { cn, basename } from '../utils'
import { IconButton } from './IconButton'
import { tr, useTr, useT, getLanguage } from '../lib/i18n'

type CtxMenu = {
  x: number
  y: number
  node: FileNode | null
} | null

/**
 * Marquee selection box (rubber-band) state. Активен пока пользователь
 * зажал ЛКМ на пустой области проводника и тянет курсор. Координаты —
 * относительно scroll-контейнера, чтобы прямоугольник правильно
 * «ехал» при автоскролле.
 */
type Marquee = {
  startX: number
  startY: number
  currX: number
  currY: number
  /** Set путей, которые УЖЕ были выделены до начала marquee — нужен для
   *  поддержки Ctrl+drag (toggle): новый rubber-band прибавляется. */
  baseSelection: Set<string>
  additive: boolean
} | null

/**
 * Returns label/null for the "Open externally" action depending on file ext.
 */
function getOpenLabel(node: FileNode): string | null {
  if (node.isDir) return null
  const ext = (node.name.split('.').pop() ?? '').toLowerCase()
  if (['html', 'htm', 'pdf', 'svg'].includes(ext)) return 'Открыть в браузере'
  if (['bat', 'cmd', 'exe', 'ps1', 'sh'].includes(ext)) return 'Запустить'
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico'].includes(ext))
    return 'Открыть изображение'
  if (['mp4', 'webm', 'mov', 'mkv', 'mp3', 'wav', 'ogg', 'flac'].includes(ext))
    return 'Открыть в плеере'
  return 'Открыть в системе'
}

function hasQuickOpenButton(node: FileNode): boolean {
  if (node.isDir) return false
  const ext = (node.name.split('.').pop() ?? '').toLowerCase()
  return ['html', 'htm', 'bat', 'cmd', 'exe', 'pdf'].includes(ext)
}

/**
 * Плоский список path'ов в порядке отображения (с учётом expanded-папок).
 * Используется для shift+click range-selection.
 */
function flattenVisible(
  nodes: FileNode[],
  expanded: Record<string, boolean>,
  forceExpand: boolean,
): string[] {
  const out: string[] = []
  for (const n of nodes) {
    out.push(n.path)
    if (n.isDir && (forceExpand || expanded[n.path])) {
      out.push(...flattenVisible(n.children ?? [], expanded, forceExpand))
    }
  }
  return out
}

export function FileTree() {
  const project = useStore((s) => s.project)
  const setProject = useStore((s) => s.setProject)
  const refreshTree = useStore((s) => s.refreshTree)
  const openFile = useStore((s) => s.openFile)
  const attachedPaths = useStore((s) => s.attachedPaths)
  const toggleAttached = useStore((s) => s.toggleAttached)
  const activeTabPath = useStore((s) => s.activeTabPath)
  const closeTab = useStore((s) => s.closeTab)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [filter, setFilter] = useState('')
  const [ctxMenu, setCtxMenu] = useState<CtxMenu>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState<{ parent: string | null; kind: 'file' | 'folder' } | null>(null)

  // Multi-select: путей в Set + last-clicked для Shift-range.
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [lastClickedPath, setLastClickedPath] = useState<string | null>(null)

  // Marquee (rubber-band) selection.
  const scrollRef = useRef<HTMLDivElement>(null)
  const [marquee, setMarquee] = useState<Marquee>(null)
  const tr = useTr()
  const t = useT()

  async function openProject() {
    const res = await window.februus.openDirectory()
    if (!res) return
    setProject(res.root, res.tree)
  }

  async function openNewWindow() {
    await window.februus.window.newWindow?.()
  }

  function toggle(p: string) {
    setExpanded((e) => ({ ...e, [p]: !e[p] }))
  }

  const filtered = useMemo(() => {
    if (!filter.trim()) return project.tree
    const q = filter.toLowerCase()
    return filterTree(project.tree, q)
  }, [project.tree, filter])

  const visibleOrder = useMemo(
    () => flattenVisible(filtered, expanded, !!filter.trim()),
    [filtered, expanded, filter],
  )

  // Закрыть selection когда сменился project root.
  useEffect(() => {
    setSelectedPaths(new Set())
    setLastClickedPath(null)
  }, [project.root])

  // Закрыть context menu — на любой клик вне меню или Esc.
  useEffect(() => {
    if (!ctxMenu) return
    const isInsideMenu = (target: EventTarget | null): boolean => {
      const el = target as Element | null
      return !!el && !!el.closest?.('[data-context-menu="1"]')
    }
    const onClick = (e: MouseEvent) => {
      if (isInsideMenu(e.target)) return
      setCtxMenu(null)
    }
    const onContextMenu = (e: MouseEvent) => {
      if (isInsideMenu(e.target)) return
      setCtxMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCtxMenu(null)
    }
    document.addEventListener('click', onClick)
    document.addEventListener('contextmenu', onContextMenu)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', onClick)
      document.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('keydown', onKey)
    }
  }, [ctxMenu])

  // Auto-clear error toast after 4s.
  useEffect(() => {
    if (!error) return
    const t = setTimeout(() => setError(null), 4000)
    return () => clearTimeout(t)
  }, [error])

  /**
   * Click по item'у. Поддерживает три модификатора:
   *  - без модификаторов: одиночный select + open file
   *  - Ctrl/Cmd: toggle (добавить/убрать) текущий path
   *  - Shift: выделить диапазон от lastClickedPath до текущего
   */
  function handleItemClick(node: FileNode, e: React.MouseEvent) {
    if (renaming) return

    const ctrl = e.ctrlKey || e.metaKey
    const shift = e.shiftKey

    if (shift && lastClickedPath) {
      const a = visibleOrder.indexOf(lastClickedPath)
      const b = visibleOrder.indexOf(node.path)
      if (a !== -1 && b !== -1) {
        const [from, to] = a < b ? [a, b] : [b, a]
        const range = visibleOrder.slice(from, to + 1)
        const next = ctrl ? new Set(selectedPaths) : new Set<string>()
        for (const p of range) next.add(p)
        setSelectedPaths(next)
        return
      }
    }

    if (ctrl) {
      const next = new Set(selectedPaths)
      if (next.has(node.path)) next.delete(node.path)
      else next.add(node.path)
      setSelectedPaths(next)
      setLastClickedPath(node.path)
      return
    }

    // Обычный click — открыть файл / переключить папку и сделать
    // одиночный select.
    setSelectedPaths(new Set([node.path]))
    setLastClickedPath(node.path)
    if (node.isDir) {
      toggle(node.path)
    } else {
      openFile(node.path, node.name)
    }
  }

  // ──────────────────────────────────────────────────────────────────
  // Rubber-band selection
  // ──────────────────────────────────────────────────────────────────
  //
  // Стартует на mousedown в scroll-контейнере при условии что target —
  // это сам контейнер (а не TreeNode внутри). Cursor-движение
  // обрабатывается глобально через document, чтобы выделение не
  // обрывалось когда мышь покидает контейнер.

  function onContainerMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    if (e.button !== 0) return // только ЛКМ
    const target = e.target as HTMLElement
    // Если кликнули на строку файла — пусть обрабатывает её handleItemClick.
    if (target.closest('[data-file-row="1"]')) return
    if (target.closest('[data-context-menu="1"]')) return

    const additive = e.ctrlKey || e.metaKey
    const baseSelection = additive ? new Set(selectedPaths) : new Set<string>()
    if (!additive) {
      setSelectedPaths(new Set())
    }

    const cont = scrollRef.current
    if (!cont) return
    const rect = cont.getBoundingClientRect()
    const x = e.clientX - rect.left + cont.scrollLeft
    const y = e.clientY - rect.top + cont.scrollTop
    setMarquee({ startX: x, startY: y, currX: x, currY: y, baseSelection, additive })
  }

  // Подписки на window/document пока marquee активен.
  useEffect(() => {
    if (!marquee) return

    function getMarqueeBox(): { x1: number; y1: number; x2: number; y2: number } | null {
      if (!marquee) return null
      const x1 = Math.min(marquee.startX, marquee.currX)
      const x2 = Math.max(marquee.startX, marquee.currX)
      const y1 = Math.min(marquee.startY, marquee.currY)
      const y2 = Math.max(marquee.startY, marquee.currY)
      return { x1, y1, x2, y2 }
    }

    function recomputeSelection(box: { x1: number; y1: number; x2: number; y2: number }) {
      const cont = scrollRef.current
      if (!cont) return
      const contRect = cont.getBoundingClientRect()
      // Игнорируем «случайные» клики без растягивания: меньше 3px по
      // обоим осям — оставляем только базовое выделение.
      const dx = box.x2 - box.x1
      const dy = box.y2 - box.y1
      if (dx < 3 && dy < 3) {
        setSelectedPaths(new Set(marquee!.baseSelection))
        return
      }
      const rows = cont.querySelectorAll<HTMLElement>('[data-file-row="1"]')
      const next = new Set(marquee!.baseSelection)
      rows.forEach((row) => {
        const r = row.getBoundingClientRect()
        const rx1 = r.left - contRect.left + cont.scrollLeft
        const ry1 = r.top - contRect.top + cont.scrollTop
        const rx2 = rx1 + r.width
        const ry2 = ry1 + r.height
        const intersects = !(rx2 < box.x1 || rx1 > box.x2 || ry2 < box.y1 || ry1 > box.y2)
        const path = row.dataset.path
        if (!path) return
        if (intersects) {
          if (marquee!.additive && marquee!.baseSelection.has(path)) {
            next.delete(path) // toggle
          } else {
            next.add(path)
          }
        }
      })
      setSelectedPaths(next)
    }

    function onMove(e: MouseEvent) {
      const cont = scrollRef.current
      if (!cont) return
      const rect = cont.getBoundingClientRect()
      const x = e.clientX - rect.left + cont.scrollLeft
      const y = e.clientY - rect.top + cont.scrollTop
      setMarquee((m) => (m ? { ...m, currX: x, currY: y } : m))

      // Live-recompute selection как только координаты обновились.
      const box = {
        x1: Math.min(marquee!.startX, x),
        y1: Math.min(marquee!.startY, y),
        x2: Math.max(marquee!.startX, x),
        y2: Math.max(marquee!.startY, y),
      }
      recomputeSelection(box)

      // Auto-scroll если курсор у края контейнера.
      const edge = 16
      if (e.clientY < rect.top + edge) cont.scrollTop -= 8
      else if (e.clientY > rect.bottom - edge) cont.scrollTop += 8
    }

    function onUp() {
      const box = getMarqueeBox()
      if (box) recomputeSelection(box)
      setMarquee(null)
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [marquee])

  // ──────────────────────────────────────────────────────────────────
  // Bulk delete + Delete-key shortcut
  // ──────────────────────────────────────────────────────────────────

  /** Удалить набор путей с одним подтверждением. Возвращает кол-во ошибок. */
  const bulkDelete = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return
      const en = getLanguage() === 'en'
      const label =
        paths.length === 1
          ? `«${basename(paths[0])}»`
          : en
            ? `${paths.length} files`
            : `${paths.length} ${pluralRu(paths.length, ['файл', 'файла', 'файлов'])}`
      const confirmMsg = en
        ? `Delete ${label}? This cannot be undone.`
        : `Удалить ${label}? Это действие нельзя отменить.`
      if (!window.confirm(confirmMsg)) return
      const errors: string[] = []
      for (const p of paths) {
        const r = await window.februus.deleteFile(p)
        if (!r.ok) errors.push(`${basename(p)}: ${r.error ?? (en ? 'error' : 'ошибка')}`)
        // Закрыть таб если файл открыт.
        closeTab(p)
      }
      setSelectedPaths(new Set())
      setLastClickedPath(null)
      await refreshTree()
      if (errors.length) {
        setError(
          errors.length === 1
            ? errors[0]
            : en
              ? `Failed to delete ${errors.length} of ${paths.length}`
              : `Не удалось удалить ${errors.length} из ${paths.length}`,
        )
      }
    },
    [closeTab, refreshTree],
  )

  // Delete-key: bulk-delete текущего selection (если фокус не в input).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Delete') return
      if (selectedPaths.size === 0) return
      const t = e.target as HTMLElement
      if (
        t &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'TEXTAREA' ||
          t.isContentEditable)
      )
        return
      e.preventDefault()
      bulkDelete([...selectedPaths])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedPaths, bulkDelete])

  // ──────────────────────────────────────────────────────────────────
  // Single-item operations (rename, duplicate, single delete, create)
  // ──────────────────────────────────────────────────────────────────

  async function doRename(node: FileNode, newName: string) {
    const trimmed = newName.trim()
    if (!trimmed || trimmed === node.name) {
      setRenaming(null)
      return
    }
    if (/[\\/:*?"<>|]/.test(trimmed)) {
      setError(tr('Имя содержит недопустимые символы'))
      setRenaming(null)
      return
    }
    const sep = node.path.includes('\\') ? '\\' : '/'
    const parent = node.path.slice(0, node.path.length - node.name.length).replace(/[\\/]+$/, '')
    const newPath = parent + sep + trimmed
    const res = await window.februus.renameFile(node.path, newPath)
    setRenaming(null)
    if (!res.ok) {
      setError(res.error ?? tr('Не удалось переименовать'))
      return
    }
    await refreshTree()
  }

  async function doDuplicate(node: FileNode) {
    const res = await window.februus.duplicateFile(node.path)
    if (!res.ok) {
      setError(res.error ?? tr('Не удалось дублировать'))
      return
    }
    await refreshTree()
  }

  async function doOpenExternal(node: FileNode) {
    const api = window.februus.shell
    if (!api) {
      setError(tr('Системное открытие недоступно — пересоберите приложение'))
      return
    }
    const res = await api.openPath(node.path)
    if (!res.ok) {
      setError(res.error ?? tr('Не удалось открыть файл'))
    }
  }

  async function doCreate(name: string) {
    if (!creating) return
    const trimmed = name.trim()
    if (!trimmed) {
      setCreating(null)
      return
    }
    if (/[\\/:*?"<>|]/.test(trimmed)) {
      setError(tr('Имя содержит недопустимые символы'))
      setCreating(null)
      return
    }
    const sep = (creating.parent ?? project.root ?? '').includes('\\') ? '\\' : '/'
    const parent = (creating.parent ?? project.root ?? '').replace(/[\\/]+$/, '')
    const newPath = parent + sep + trimmed
    const res = creating.kind === 'file'
      ? await window.februus.createFile(newPath, '')
      : await window.februus.createFolder(newPath)
    setCreating(null)
    if (!res.ok) {
      setError(res.error ?? tr('Не удалось создать'))
      return
    }
    if (creating.parent) setExpanded((e) => ({ ...e, [creating.parent!]: true }))
    await refreshTree()
    if (creating.kind === 'file') {
      await openFile(newPath, trimmed)
    }
  }

  return (
    <div className="flex flex-col h-full bg-bg relative" data-tutorial="file-tree">
      <div className="h-9 flex items-center justify-between px-3 border-b border-border-subtle">
        <div className="text-[11px] uppercase tracking-wider text-fg-subtle font-medium">{tr('Проводник')}</div>
        <div className="flex items-center">
          <IconButton size="sm" onClick={openProject} title={t('titlebar.openFolder')}>
            <FolderOpen size={14} />
          </IconButton>
          <IconButton size="sm" onClick={openNewWindow} title={t('titlebar.newWindow')}>
            <Copy size={14} />
          </IconButton>
          {project.root && (
            <IconButton size="sm" onClick={() => refreshTree()} title={tr('Обновить')}>
              <RefreshCw size={13} />
            </IconButton>
          )}
        </div>
      </div>

      {!project.root ? (
        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center gap-3">
          <Folder size={28} className="text-fg-subtle" />
          <div className="text-[12px] text-fg-muted">
            {tr('Откройте папку проекта, чтобы дать ИИ доступ к коду.')}
          </div>
          <button
            onClick={openProject}
            className="px-3 py-1.5 rounded-md text-[12px] bg-accent hover:bg-accent-hover text-white transition-colors"
          >
            {tr('Открыть папку')}
          </button>
        </div>
      ) : (
        <>
          <div className="px-2 py-2 border-b border-border-subtle">
            <div className="relative">
              <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={tr('Поиск по файлам')}
                className="w-full pl-7 pr-2 py-1.5 text-[12px] bg-bg-elevated border border-border-subtle rounded-md outline-none focus:border-accent/50 placeholder:text-fg-subtle"
              />
            </div>
            <div className="px-1 mt-2 flex items-center justify-between gap-2 text-[11px] text-fg-subtle">
              <span className="truncate" title={project.root}>{project.root}</span>
              {selectedPaths.size > 1 && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-accent/15 text-accent border border-accent/30">
                  {tr('выделено:')} {selectedPaths.size}
                </span>
              )}
            </div>
          </div>
          <div
            ref={scrollRef}
            className="flex-1 overflow-auto py-1 relative select-none"
            onMouseDown={onContainerMouseDown}
            onContextMenu={(e) => {
              // Только для пустого пространства (не на строках файлов/папок)
              const target = e.target as HTMLElement
              if (target.closest('[data-file-row="1"]')) return
              if (target.closest('[data-context-menu="1"]')) return
              e.preventDefault()
              e.stopPropagation()
              setSelectedPaths(new Set())
              setCtxMenu({ x: e.clientX, y: e.clientY, node: null })
            }}
          >
            {creating && creating.parent === null && (
              <CreateInput
                kind={creating.kind}
                depth={0}
                onSubmit={doCreate}
                onCancel={() => setCreating(null)}
              />
            )}
            {filtered.map((n) => (
              <TreeNode
                key={n.path}
                node={n}
                depth={0}
                expanded={expanded}
                onToggle={toggle}
                onItemClick={handleItemClick}
                onAttach={toggleAttached}
                attached={attachedPaths}
                activePath={activeTabPath}
                forceExpand={!!filter.trim()}
                selectedPaths={selectedPaths}
                onContextMenu={(e, n) => {
                  e.preventDefault()
                  e.stopPropagation()
                  // Если ПКМ по элементу не входящему в текущее
                  // выделение — переустанавливаем selection в один.
                  if (!selectedPaths.has(n.path)) {
                    setSelectedPaths(new Set([n.path]))
                    setLastClickedPath(n.path)
                  }
                  setCtxMenu({ x: e.clientX, y: e.clientY, node: n })
                }}
                renaming={renaming}
                onRenameSubmit={doRename}
                onRenameCancel={() => setRenaming(null)}
                creating={creating}
                onCreateSubmit={doCreate}
                onCreateCancel={() => setCreating(null)}
                onOpenExternal={doOpenExternal}
              />
            ))}

            {/* Marquee rectangle */}
            {marquee && (() => {
              const x1 = Math.min(marquee.startX, marquee.currX)
              const y1 = Math.min(marquee.startY, marquee.currY)
              const w = Math.abs(marquee.currX - marquee.startX)
              const h = Math.abs(marquee.currY - marquee.startY)
              if (w < 3 && h < 3) return null
              return (
                <div
                  className="pointer-events-none absolute border border-accent/60 bg-accent/10 rounded-sm"
                  style={{ left: x1, top: y1, width: w, height: h }}
                />
              )
            })()}
          </div>
        </>
      )}

      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          node={ctxMenu.node}
          selectionCount={
            ctxMenu.node && selectedPaths.has(ctxMenu.node.path) ? selectedPaths.size : 1
          }
          onClose={() => setCtxMenu(null)}
          onRename={() => {
            if (ctxMenu.node) {
              setRenaming(ctxMenu.node.path)
            }
            setCtxMenu(null)
          }}
          onDuplicate={() => {
            if (ctxMenu.node) {
              doDuplicate(ctxMenu.node)
            }
            setCtxMenu(null)
          }}
          onDelete={() => {
            if (!ctxMenu.node) return
            // Если узел в selection и selection > 1 — bulk-delete.
            const targets =
              selectedPaths.has(ctxMenu.node.path) && selectedPaths.size > 1
                ? [...selectedPaths]
                : [ctxMenu.node.path]
            bulkDelete(targets)
            setCtxMenu(null)
          }}
          onNewFile={() => {
            const parent = ctxMenu.node?.isDir ? ctxMenu.node.path : null
            setCreating({ parent, kind: 'file' })
            if (parent) setExpanded((e) => ({ ...e, [parent]: true }))
            setCtxMenu(null)
          }}
          onNewFolder={() => {
            const parent = ctxMenu.node?.isDir ? ctxMenu.node.path : null
            setCreating({ parent, kind: 'folder' })
            if (parent) setExpanded((e) => ({ ...e, [parent]: true }))
            setCtxMenu(null)
          }}
          onCopyPath={() => {
            if (ctxMenu.node) {
              navigator.clipboard.writeText(ctxMenu.node.path).catch(() => {})
            }
            setCtxMenu(null)
          }}
          onOpenExternal={() => {
            if (ctxMenu.node) {
              doOpenExternal(ctxMenu.node)
            }
            setCtxMenu(null)
          }}
        />
      )}

      {error && (
        <div className="absolute bottom-3 left-3 right-3 px-3 py-2 rounded-md bg-red-500/15 border border-red-500/30 text-red-200 text-[12px] z-50">
          {error}
        </div>
      )}
    </div>
  )
}

function pluralRu(n: number, forms: [string, string, string]) {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return forms[2]
  if (b > 1 && b < 5) return forms[1]
  if (b === 1) return forms[0]
  return forms[2]
}

function getFileIcon(name: string) {
  const ext = (name.split('.').pop() ?? '').toLowerCase()
  const map: Record<string, typeof FileIcon> = {
    // Web
    html: FileCode2,
    htm: FileCode2,
    css: Paintbrush,
    scss: Paintbrush,
    less: Paintbrush,
    // JS / TS
    js: Code2,
    jsx: Code2,
    ts: Code2,
    tsx: Code2,
    mjs: Code2,
    cjs: Code2,
    // Data
    json: FileJson,
    jsonl: FileJson,
    yaml: FileText,
    yml: FileText,
    toml: FileText,
    xml: FileText,
    csv: FileText,
    tsv: FileText,
    // Config / dotfiles
    env: Settings,
    gitignore: Shield,
    editorconfig: Settings,
    prettierrc: Settings,
    eslintrc: Settings,
    // Markdown / text
    md: FileText,
    mdx: FileText,
    txt: FileText,
    log: FileText,
    rtf: FileText,
    // Images
    png: FileImage,
    jpg: FileImage,
    jpeg: FileImage,
    gif: FileImage,
    webp: FileImage,
    bmp: FileImage,
    ico: FileImage,
    svg: FileImage,
    avif: FileImage,
    tiff: FileImage,
    // Video
    mp4: FileVideo,
    webm: FileVideo,
    mov: FileVideo,
    mkv: FileVideo,
    avi: FileVideo,
    flv: FileVideo,
    // Audio
    mp3: FileAudio,
    wav: FileAudio,
    ogg: FileAudio,
    flac: FileAudio,
    aac: FileAudio,
    m4a: FileAudio,
    // Archives
    zip: FileArchive,
    tar: FileArchive,
    gz: FileArchive,
    rar: FileArchive,
    '7z': FileArchive,
    // Shell / scripts
    bat: Terminal,
    cmd: Terminal,
    sh: Terminal,
    bash: Terminal,
    zsh: Terminal,
    ps1: Terminal,
    fish: Terminal,
    // Code / compiled
    py: FileCode2,
    rb: FileCode2,
    go: FileCode2,
    rs: FileCode2,
    java: FileCode2,
    kt: FileCode2,
    swift: FileCode2,
    c: FileCode2,
    cpp: FileCode2,
    h: FileCode2,
    hpp: FileCode2,
    cs: FileCode2,
    php: FileCode2,
    lua: FileCode2,
    r: FileCode2,
    dart: FileCode2,
    vue: FileCode2,
    svelte: FileCode2,
    astro: FileCode2,
    // Build / package
    lock: Shield,
    'package-lock.json': Package,
    'pnpm-lock.yaml': Package,
    'yarn.lock': Package,
    dockerfile: Layers,
    dockerignore: Layers,
    makefile: Layers,
    cmake: Layers,
    // Database
    sql: Database,
    sqlite: Database,
    db: Database,
    // Docs
    pdf: FileType,
    doc: FileType,
    docx: FileType,
    xls: FileType,
    xlsx: FileType,
    ppt: FileType,
    pptx: FileType,
    // Fonts
    woff: Layers,
    woff2: Layers,
    ttf: Layers,
    otf: Layers,
    eot: Layers,
    // WASM / binary
    wasm: Binary,
    so: Binary,
    dll: Binary,
    exe: Binary,
    bin: Binary,
  }
  return map[ext] ?? FileIcon
}

function TreeNode({
  node,
  depth,
  expanded,
  onToggle,
  onItemClick,
  onAttach,
  attached,
  activePath,
  forceExpand,
  selectedPaths,
  onContextMenu,
  renaming,
  onRenameSubmit,
  onRenameCancel,
  creating,
  onCreateSubmit,
  onCreateCancel,
  onOpenExternal,
}: {
  node: FileNode
  depth: number
  expanded: Record<string, boolean>
  onToggle: (p: string) => void
  onItemClick: (n: FileNode, e: React.MouseEvent) => void
  onAttach: (p: string) => void
  attached: string[]
  activePath: string | null
  forceExpand: boolean
  selectedPaths: Set<string>
  onContextMenu: (e: React.MouseEvent, n: FileNode) => void
  renaming: string | null
  onRenameSubmit: (n: FileNode, newName: string) => void
  onRenameCancel: () => void
  creating: { parent: string | null; kind: 'file' | 'folder' } | null
  onCreateSubmit: (name: string) => void
  onCreateCancel: () => void
  onOpenExternal: (n: FileNode) => void
}) {
  const isOpen = forceExpand || !!expanded[node.path]
  const isAttached = attached.includes(node.path)
  const isActive = activePath === node.path
  const isRenaming = renaming === node.path
  const isSelected = selectedPaths.has(node.path)

  if (node.isDir) {
    return (
      <div>
        <div
          data-file-row="1"
          data-path={node.path}
          onClick={(e) => onItemClick(node, e)}
          onContextMenu={(e) => onContextMenu(e, node)}
          className={cn(
            'w-full flex items-center gap-1 px-2 py-1 text-[12.5px] cursor-pointer',
            isSelected
              ? 'bg-accent/15 text-fg ring-1 ring-inset ring-accent/40'
              : 'text-fg-muted hover:bg-bg-subtle hover:text-fg',
          )}
          style={{ paddingLeft: 8 + depth * 12 }}
        >
          {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {isOpen ? <FolderOpen size={13} className="text-amber-400/80" /> : <Folder size={13} className="text-amber-400/70" />}
          {isRenaming ? (
            <RenameInput initial={node.name} onSubmit={(v) => onRenameSubmit(node, v)} onCancel={onRenameCancel} />
          ) : (
            <span className="truncate text-left">{node.name}</span>
          )}
        </div>
        {isOpen && (
          <>
            {creating && creating.parent === node.path && (
              <CreateInput
                kind={creating.kind}
                depth={depth + 1}
                onSubmit={onCreateSubmit}
                onCancel={onCreateCancel}
              />
            )}
            {node.children?.map((c) => (
              <TreeNode
                key={c.path}
                node={c}
                depth={depth + 1}
                expanded={expanded}
                onToggle={onToggle}
                onItemClick={onItemClick}
                onAttach={onAttach}
                attached={attached}
                activePath={activePath}
                forceExpand={forceExpand}
                selectedPaths={selectedPaths}
                onContextMenu={onContextMenu}
                renaming={renaming}
                onRenameSubmit={onRenameSubmit}
                onRenameCancel={onRenameCancel}
                creating={creating}
                onCreateSubmit={onCreateSubmit}
                onCreateCancel={onCreateCancel}
                onOpenExternal={onOpenExternal}
              />
            ))}
          </>
        )}
      </div>
    )
  }

  return (
    <div
      data-file-row="1"
      data-path={node.path}
      className={cn(
        'group w-full flex items-center gap-1 px-2 py-1 text-[12.5px] cursor-pointer',
        isSelected
          ? 'bg-accent/15 text-fg ring-1 ring-inset ring-accent/40'
          : isActive
            ? 'bg-bg-subtle text-fg'
            : 'text-fg-muted hover:text-fg hover:bg-bg-subtle',
      )}
      style={{ paddingLeft: 8 + depth * 12 + 12 }}
      onClick={(e) => onItemClick(node, e)}
      onContextMenu={(e) => onContextMenu(e, node)}
    >
      {(() => {
        const Icon = getFileIcon(node.name)
        return <Icon size={12} className="text-fg-subtle" />
      })()}
      {isRenaming ? (
        <RenameInput initial={node.name} onSubmit={(v) => onRenameSubmit(node, v)} onCancel={onRenameCancel} />
      ) : (
        <span className="truncate flex-1">{node.name}</span>
      )}
      {!isRenaming && (
        <>
          {hasQuickOpenButton(node) && (
            <button
              onClick={(e) => {
                e.stopPropagation()
                onOpenExternal(node)
              }}
              title={tr(getOpenLabel(node) ?? 'Открыть')}
              className="opacity-0 group-hover:opacity-100 transition p-0.5 rounded text-fg-subtle hover:text-accent"
            >
              <ExternalLink size={11} />
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation()
              onAttach(node.path)
            }}
            title={isAttached ? tr('Убрать из контекста ИИ') : tr('Прикрепить к чату')}
            className={cn(
              'opacity-0 group-hover:opacity-100 transition p-0.5 rounded',
              isAttached && 'opacity-100 text-accent',
            )}
          >
            <Paperclip size={11} />
          </button>
        </>
      )}
    </div>
  )
}

function RenameInput({
  initial,
  onSubmit,
  onCancel,
}: {
  initial: string
  onSubmit: (value: string) => void
  onCancel: () => void
}) {
  const [v, setV] = useState(initial)
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    const dot = initial.lastIndexOf('.')
    if (dot > 0) el.setSelectionRange(0, dot)
    else el.select()
  }, [initial])

  return (
    <input
      ref={ref}
      value={v}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onSubmit(v)
        else if (e.key === 'Escape') onCancel()
      }}
      onBlur={() => onSubmit(v)}
      className="flex-1 px-1 py-0.5 text-[12.5px] bg-bg-elevated border border-accent/50 rounded outline-none text-fg"
    />
  )
}

function CreateInput({
  kind,
  depth,
  onSubmit,
  onCancel,
}: {
  kind: 'file' | 'folder'
  depth: number
  onSubmit: (name: string) => void
  onCancel: () => void
}) {
  const [v, setV] = useState('')
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    ref.current?.focus()
  }, [])

  const Icon = kind === 'folder' ? Folder : FileIcon

  return (
    <div
      className="flex items-center gap-1 px-2 py-1"
      style={{ paddingLeft: 8 + depth * 12 + 12 }}
    >
      <Icon
        size={12}
        className={kind === 'folder' ? 'text-amber-400/70' : 'text-fg-subtle'}
      />
      <input
        ref={ref}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSubmit(v)
          else if (e.key === 'Escape') onCancel()
        }}
        onBlur={() => (v.trim() ? onSubmit(v) : onCancel())}
        placeholder={kind === 'file' ? tr('имя файла.html') : tr('имя папки')}
        className="flex-1 px-1 py-0.5 text-[12.5px] bg-bg-elevated border border-accent/50 rounded outline-none text-fg placeholder:text-fg-subtle"
      />
    </div>
  )
}

function ContextMenu({
  x,
  y,
  node,
  selectionCount,
  onClose: _onClose,
  onRename,
  onDuplicate,
  onDelete,
  onNewFile,
  onNewFolder,
  onCopyPath,
  onOpenExternal,
}: {
  x: number
  y: number
  node: FileNode | null
  /** Сколько узлов фактически будет затронуто действием «Удалить». */
  selectionCount: number
  onClose: () => void
  onRename: () => void
  onDuplicate: () => void
  onDelete: () => void
  onNewFile: () => void
  onNewFolder: () => void
  onCopyPath: () => void
  onOpenExternal: () => void
}) {
  void _onClose
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    let nx = x
    let ny = y
    if (r.right > window.innerWidth) nx = Math.max(0, window.innerWidth - r.width - 4)
    if (r.bottom > window.innerHeight) ny = Math.max(0, window.innerHeight - r.height - 4)
    setPos({ x: nx, y: ny })
  }, [x, y])

  const isMulti = selectionCount > 1
  const isDir = node?.isDir ?? false
  const deleteLabel = isMulti
    ? getLanguage() === 'en'
      ? `Delete ${selectionCount} files`
      : `Удалить ${selectionCount} ${pluralRu(selectionCount, ['файл', 'файла', 'файлов'])}`
    : tr('Удалить')

  return (
    <div
      ref={ref}
      data-context-menu="1"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: pos.x, top: pos.y }}
      className="fixed z-50 min-w-[200px] py-1 rounded-md border border-border-subtle bg-bg-elevated shadow-2xl text-[12.5px]"
    >
      {/* Пункты для папки или пустого пространства */}
      {!isMulti && (isDir || !node) && (
        <>
          <MenuItem icon={<FilePlus size={12} />} onClick={onNewFile}>
            {tr('Новый файл')}
          </MenuItem>
          <MenuItem icon={<FolderPlus size={12} />} onClick={onNewFolder}>
            {tr('Новая папка')}
          </MenuItem>
          <Sep />
        </>
      )}
      {!isMulti && node && !node.isDir && getOpenLabel(node) && (
        <>
          <MenuItem icon={<ExternalLink size={12} />} onClick={onOpenExternal}>
            {tr(getOpenLabel(node) ?? 'Открыть')}
          </MenuItem>
          <Sep />
        </>
      )}
      {!isMulti && node && (
        <>
          <MenuItem icon={<Edit2 size={12} />} onClick={onRename}>
            {tr('Переименовать')}
            <Shortcut>F2</Shortcut>
          </MenuItem>
          <MenuItem icon={<Copy size={12} />} onClick={onDuplicate}>
            {tr('Дублировать')}
          </MenuItem>
          <MenuItem icon={<Copy size={12} />} onClick={onCopyPath}>
            {tr('Копировать путь')}
          </MenuItem>
          <Sep />
        </>
      )}
      {node && (
        <MenuItem icon={<Trash2 size={12} />} onClick={onDelete} danger>
          {deleteLabel}
          <Shortcut>Del</Shortcut>
        </MenuItem>
      )}
    </div>
  )
}

function MenuItem({
  icon,
  children,
  onClick,
  danger,
}: {
  icon: React.ReactNode
  children: React.ReactNode
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'w-full px-3 py-1.5 flex items-center gap-2 hover:bg-bg-subtle transition-colors text-left',
        danger ? 'text-red-300 hover:bg-red-500/10' : 'text-fg',
      )}
    >
      <span className="text-fg-muted">{icon}</span>
      <span className="flex-1">{children}</span>
    </button>
  )
}

function Shortcut({ children }: { children: React.ReactNode }) {
  return <span className="text-[10.5px] text-fg-subtle font-mono">{children}</span>
}

function Sep() {
  return <div className="my-1 border-t border-border-subtle" />
}

function filterTree(nodes: FileNode[], q: string): FileNode[] {
  const out: FileNode[] = []
  for (const n of nodes) {
    if (n.isDir) {
      const children = filterTree(n.children ?? [], q)
      if (children.length || n.name.toLowerCase().includes(q)) {
        out.push({ ...n, children })
      }
    } else if (n.name.toLowerCase().includes(q) || basename(n.path).toLowerCase().includes(q)) {
      out.push(n)
    }
  }
  return out
}
