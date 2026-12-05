/**
 * SkillsPanel — модалка для просмотра, фильтрации и удаления skills
 * (REQ 17). Открывается hotkey-action `'open-skills'` (default `Ctrl+K`).
 *
 * Контракт:
 *
 *  - Если `flags.skills === false` — placeholder с подсказкой
 *    «Подсистема Skills отключена. Включите в Настройках → Дополнительно.»
 *    + кнопка-ссылка, открывающая Settings (REQ 17.6).
 *
 *  - Если `flags.skills === true` — двухколоночный layout:
 *      - слева: список skills, grouped by `category`, с filter input
 *        (case-insensitive substring против `name`, `description`,
 *        `tags[i]`, REQ 17.3) и category-filter dropdown (REQ 17.4).
 *      - справа: markdown-preview выбранного skill (REQ 17.2).
 *
 *  - Кнопка «Удалить» (REQ 17.5) рядом с выбранным skill открывает
 *    confirmation dialog «Удалить skill `<category>/<name>`?». На accept
 *    вызывается `deleteSkill(...)` через renderer wrapper и затем
 *    `store.rebuildSkillIndex()`.
 *
 *  - z-index выше editor, ниже RetryConfirmModal — реализовано через
 *    inline-style `zIndex: 40` (RetryConfirmModal использует `z-50`,
 *    REQ 17.7).
 *
 * Источник истины skillIndex — store (REQ 26). Этот компонент чисто
 * декларативный: рендерит из store, мутирует state через store-actions.
 */

import { useMemo, useState, useEffect, useRef } from 'react'
import { X, Trash2, Sparkles, AlertCircle } from 'lucide-react'
import { useStore } from '../store'
import { Markdown } from './Markdown'
import { deleteSkill, type SkillFileRef } from '../lib/skills/skills'
import { serializeSkill, type Skill } from '../lib/skills/skillFrontmatterCodec'

interface Props {
  open: boolean
  onClose: () => void
  /**
   * Callback to open Settings (REQ 17.6). Передаётся снаружи (App.tsx),
   * чтобы SkillsPanel оставался независимым от глобального
   * `settingsOpen`-state.
   */
  onOpenSettings?: () => void
}

export function SkillsPanel({ open, onClose, onOpenSettings }: Props) {
  const flagsSkills = useStore((s) => s.flags.skills)
  const skillIndex = useStore((s) => s.skillIndex)
  const projectRoot = useStore((s) => s.project.root)
  const rebuildSkillIndex = useStore((s) => s.rebuildSkillIndex)

  const [textFilter, setTextFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [selected, setSelected] = useState<Skill | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Skill | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [catDropdownOpen, setCatDropdownOpen] = useState(false)
  const catDropdownRef = useRef<HTMLDivElement>(null)

  // Закрываем confirmation-диалог при закрытии панели.
  useEffect(() => {
    if (!open) {
      setConfirmDelete(null)
      setDeleteError(null)
      setCatDropdownOpen(false)
    }
  }, [open])

  // Закрываем dropdown при клике вне
  useEffect(() => {
    if (!catDropdownOpen) return
    const handler = (e: MouseEvent) => {
      if (catDropdownRef.current && !catDropdownRef.current.contains(e.target as Node)) {
        setCatDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [catDropdownOpen])

  // Сброс выделения, если skill вылетел из индекса (например, удалили).
  useEffect(() => {
    if (!skillIndex || !selected) return
    const stillExists = skillIndex.skills.some(
      (s) =>
        s.meta.category === selected.meta.category &&
        s.meta.name === selected.meta.name,
    )
    if (!stillExists) setSelected(null)
  }, [skillIndex, selected])

  // ESC — закрыть панель (стандартное поведение модалок).
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        // Если открыт confirmation — сначала закрываем его, не панель.
        if (confirmDelete) {
          setConfirmDelete(null)
          setDeleteError(null)
        } else {
          onClose()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose, confirmDelete])

  // ──────────────────────────────────────────────────────────────────
  // ВАЖНО: ВСЕ `useMemo` идут до early-return'ов (Rules of Hooks).
  // Раньше они стояли ПОСЛЕ `if (!open) return null` и `if (!flagsSkills)
  // return placeholder` — при переключении флага React видел новое
  // количество хуков и падал «Rendered more hooks than during the
  // previous render».
  // ──────────────────────────────────────────────────────────────────
  const allSkills: Skill[] = skillIndex?.skills ?? []
  const allCategories = useMemo(() => {
    const set = new Set<string>()
    for (const s of allSkills) set.add(s.meta.category)
    return Array.from(set).sort()
  }, [allSkills])

  // Фильтрация: text + category. text — case-insensitive substring против
  // `name`, `description` или любого `tags[i]` (REQ 17.3).
  const filtered = useMemo(() => {
    const q = textFilter.trim().toLowerCase()
    return allSkills.filter((s) => {
      if (categoryFilter !== 'all' && s.meta.category !== categoryFilter) {
        return false
      }
      if (!q) return true
      const haystack = [
        s.meta.name,
        s.meta.description,
        ...s.meta.tags,
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [allSkills, textFilter, categoryFilter])

  // Группировка для левой колонки: { category → skills[] }.
  const grouped = useMemo(() => {
    const out = new Map<string, Skill[]>()
    for (const s of filtered) {
      const arr = out.get(s.meta.category) ?? []
      arr.push(s)
      out.set(s.meta.category, arr)
    }
    // Стабильная сортировка skills внутри категории по имени.
    for (const arr of out.values()) {
      arr.sort((a, b) => a.meta.name.localeCompare(b.meta.name))
    }
    return new Map(
      [...out.entries()].sort((a, b) => a[0].localeCompare(b[0])),
    )
  }, [filtered])

  // Markdown-preview content: реконструируем через serializeSkill, чтобы
  // фронтматтер был читаемым в preview.
  const previewContent = useMemo(
    () => (selected ? serializeSkill(selected.meta, selected.body) : ''),
    [selected],
  )

  if (!open) return null

  // ──────────────────────────────────────────────────────────────────
  // Placeholder при выключенном флаге (REQ 17.6)
  // ──────────────────────────────────────────────────────────────────
  if (!flagsSkills) {
    return (
      <div
        className="fixed inset-0 flex items-center justify-center bg-black/65 backdrop-blur-sm"
        style={{ zIndex: 40 }}
        role="dialog"
        aria-modal="true"
        aria-label="Skills"
      >
        <div className="rounded-lg border border-border-subtle bg-bg shadow-2xl max-w-md w-full mx-4 p-6">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles size={18} className="text-purple-400" />
            <h2 className="text-base font-semibold text-fg">Skills</h2>
            <button
              onClick={onClose}
              className="ml-auto text-fg-subtle hover:text-fg p-1"
              aria-label="Закрыть"
            >
              <X size={16} />
            </button>
          </div>
          <p className="text-sm text-fg-muted mb-4">
            Подсистема Skills отключена. Включите в Настройках → Дополнительно.
          </p>
          {onOpenSettings && (
            <button
              onClick={() => {
                onClose()
                onOpenSettings()
              }}
              className="text-xs px-3 py-1.5 rounded bg-accent hover:bg-accent-hover text-white"
            >
              Открыть Настройки
            </button>
          )}
        </div>
      </div>
    )
  }

  async function handleDelete(s: Skill) {
    if (!projectRoot) {
      setDeleteError('Проект не открыт.')
      return
    }
    if (!s.path) {
      setDeleteError('У skill нет path — невозможно удалить.')
      return
    }
    const ref: SkillFileRef = {
      category: s.meta.category,
      name: s.meta.name,
      path: s.path,
    }
    try {
      await deleteSkill(projectRoot, ref)
      setConfirmDelete(null)
      setDeleteError(null)
      await rebuildSkillIndex()
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center"
      style={{ zIndex: 40 }}
      role="dialog"
      aria-modal="true"
      aria-label="Skills"
    >
      <div className="rounded-lg border border-border-subtle bg-bg shadow-2xl w-[min(1100px,95vw)] h-[min(720px,85vh)] flex flex-col">
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border-subtle">
          <Sparkles size={16} className="text-purple-400" />
          <h2 className="text-sm font-semibold text-fg">Skills</h2>
          <span className="text-[11px] text-fg-subtle ml-2">
            {allSkills.length}{' '}
            {allSkills.length === 1 ? 'skill' : 'skills'}
          </span>
          <SemanticStatusBadge />
          <button
            onClick={onClose}
            className="ml-auto text-fg-subtle hover:text-fg p-1"
            aria-label="Закрыть"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-[300px_1fr]">
          {/* Левая колонка: фильтры + список */}
          <div className="border-r border-border-subtle flex flex-col min-h-0">
            <div className="px-3 py-2 border-b border-border-subtle space-y-2">
              <input
                type="text"
                placeholder="Поиск (name, description, tags)…"
                value={textFilter}
                onChange={(e) => setTextFilter(e.target.value)}
                className="w-full text-xs px-2 py-1.5 rounded bg-bg-subtle border border-border-subtle text-fg placeholder-fg-subtle focus:outline-none focus:border-accent"
              />
              <div ref={catDropdownRef} className="relative">
                <button
                  type="button"
                  onClick={() => setCatDropdownOpen((v) => !v)}
                  className="w-full text-xs px-2 py-1.5 rounded bg-bg-subtle border border-border-subtle text-fg text-left focus:outline-none focus:border-accent flex items-center justify-between"
                >
                  <span>{categoryFilter === 'all' ? '(все)' : categoryFilter}</span>
                  <svg width="10" height="6" viewBox="0 0 10 6" fill="none" className="shrink-0 ml-1 opacity-50">
                    <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                {catDropdownOpen && (
                  <div className="absolute z-50 mt-1 left-0 right-0 rounded-md border border-border-subtle bg-bg-elevated shadow-2xl py-1 max-h-[160px] overflow-auto">
                    <button
                      type="button"
                      onClick={() => { setCategoryFilter('all'); setCatDropdownOpen(false) }}
                      className={
                        'w-full text-left px-2 py-1 text-xs hover:bg-bg-subtle ' +
                        (categoryFilter === 'all' ? 'text-accent' : 'text-fg')
                      }
                    >
                      (все)
                    </button>
                    {allCategories.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => { setCategoryFilter(c); setCatDropdownOpen(false) }}
                        className={
                          'w-full text-left px-2 py-1 text-xs hover:bg-bg-subtle ' +
                          (categoryFilter === c ? 'text-accent' : 'text-fg')
                        }
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-auto">
              {grouped.size === 0 ? (
                <div className="px-3 py-3 text-[11.5px] text-fg-muted">
                  Ничего не найдено.
                </div>
              ) : (
                <div className="py-2">
                  {[...grouped.entries()].map(([cat, items]) => (
                    <div key={cat} className="mb-2">
                      <div className="px-3 py-1 text-[10.5px] uppercase tracking-wider text-fg-subtle font-medium">
                        {cat}
                      </div>
                      {items.map((s) => {
                        const isSelected =
                          selected?.meta.category === s.meta.category &&
                          selected?.meta.name === s.meta.name
                        return (
                          <button
                            key={`${s.meta.category}/${s.meta.name}`}
                            onClick={() => setSelected(s)}
                            className={
                              'w-full text-left px-3 py-1.5 text-[12px] hover:bg-bg-subtle ' +
                              (isSelected
                                ? 'bg-accent/15 text-fg border-l-2 border-accent'
                                : 'text-fg-muted border-l-2 border-transparent')
                            }
                          >
                            <div className="font-mono truncate">{s.meta.name}</div>
                            {s.meta.description && (
                              <div className="text-[10.5px] text-fg-subtle truncate">
                                {s.meta.description}
                              </div>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Правая колонка: preview */}
          <div className="flex flex-col min-h-0">
            {selected ? (
              <>
                <div className="flex items-center gap-2 px-4 py-2 border-b border-border-subtle">
                  <span className="text-[12px] font-mono text-fg">
                    {selected.meta.category}/{selected.meta.name}
                  </span>
                  <button
                    onClick={() => setConfirmDelete(selected)}
                    className="ml-auto inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded text-fg-muted hover:text-red-300 hover:bg-red-500/10"
                  >
                    <Trash2 size={12} />
                    Удалить
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-auto px-4 py-3">
                  <Markdown content={previewContent} />
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-[12px] text-fg-muted">
                Выберите skill слева для просмотра
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Confirmation dialog (REQ 17.5) */}
      {confirmDelete && (
        <div
          className="fixed inset-0 flex items-center justify-center bg-black/50"
          style={{ zIndex: 41 }}
          role="dialog"
          aria-modal="true"
          aria-label="Подтверждение удаления"
        >
          <div className="rounded-lg border border-border-subtle bg-bg shadow-2xl max-w-sm w-full mx-4 p-5">
            <h3 className="text-sm font-semibold text-fg mb-2">
              Удалить skill?
            </h3>
            <p className="text-xs text-fg-muted mb-4">
              Файл{' '}
              <span className="font-mono">
                {confirmDelete.meta.category}/{confirmDelete.meta.name}
              </span>{' '}
              будет удалён без возможности восстановления.
            </p>
            {deleteError && (
              <div className="flex items-start gap-2 mb-3 px-2.5 py-1.5 rounded border border-red-500/20 bg-red-500/5 text-[11px] text-red-200/90">
                <AlertCircle size={11} className="mt-0.5 shrink-0" />
                <span>{deleteError}</span>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  setConfirmDelete(null)
                  setDeleteError(null)
                }}
                className="text-xs px-3 py-1.5 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle"
              >
                Отмена
              </button>
              <button
                onClick={() => handleDelete(confirmDelete)}
                className="text-xs px-3 py-1.5 rounded bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-500/40"
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Бейдж статуса семантического матчинга. Показывается когда
 * `flags.skillsSemantic === true`. Цвет индикатора:
 *   - зелёный «семантика готова» — индекс построен;
 *   - оранжевый «индексация…» — строится прямо сейчас;
 *   - серый «substring fallback» — Ollama недоступна, работает обычный
 *     поиск (это нормально, не ошибка).
 */
function SemanticStatusBadge() {
  const enabled = useStore((s) => s.flags.skillsSemantic)
  const ctx = useStore((s) => s.skillSemanticContext)
  if (!enabled) return null
  const ready = ctx !== null && ctx.skillEmbeddings.size > 0
  return (
    <span
      className={
        ready
          ? 'text-[9.5px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
          : 'text-[9.5px] px-1.5 py-0.5 rounded-full bg-fg-subtle/15 text-fg-subtle border border-fg-subtle/30'
      }
      title={
        ready
          ? `Семантический индекс: ${ctx!.skillEmbeddings.size} skills, стеки: ${
              ctx!.stacks.size > 0 ? Array.from(ctx!.stacks).join(', ') : '—'
            }`
          : 'Семантика не готова — работает substring fallback'
      }
    >
      {ready ? '✓ семантика' : '○ substring'}
    </span>
  )
}
