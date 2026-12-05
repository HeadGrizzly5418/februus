/**
 * New_Project_Dialog — модалка создания проекта из встроенного шаблона.
 *
 * UX:
 *   1. Выбор шаблона из реестра `PROJECT_TEMPLATES`.
 *   2. Имя проекта — короткий идентификатор (нормализуется в kebab-case).
 *   3. Родительская папка — выбирается через `window.februus.openDirectory`
 *      (использует существующий IPC, не вводим новый dialog-handler).
 *   4. Кнопка «Создать»: сборка файлов через `template.build(name)`,
 *      запись через `window.februus.project.createFromTemplate`,
 *      авто-открытие созданной папки в FileTree.
 *
 * Безопасность:
 *   - main отказывает на непустую целевую папку (предотвращает потерю
 *     чужого кода);
 *   - main валидирует каждый relPath через `assertInsideRoot` —
 *     попытка вырваться через `..` или абсолютный путь обрабатывается;
 *   - никаких shell-команд / npm install — пользователь сам решает.
 *
 * Никаких изменений в Settings/store/loop. Если IPC `project` отсутствует
 * (старая preload-сборка), кнопка показывает дружественное сообщение.
 */

import { useEffect, useState } from 'react'
import { FolderPlus, Folder, X, Loader2, Check, AlertTriangle } from 'lucide-react'
import { PROJECT_TEMPLATES, findTemplate } from '../templates/projects'
import { useStore } from '../store'
import { tr, useTr, getLanguage } from '../lib/i18n'

interface Props {
  open: boolean
  onClose: () => void
}

export function NewProjectDialog({ open, onClose }: Props) {
  const setProject = useStore((s) => s.setProject)
  const tr = useTr()
  const en = getLanguage() === 'en'

  const [templateId, setTemplateId] = useState<string>(PROJECT_TEMPLATES[0]?.id ?? '')
  const [name, setName] = useState('my-app')
  const [parentDir, setParentDir] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ root: string; written: number } | null>(null)

  // Сбрасываем состояние при открытии модалки (но НЕ скидываем выбор
  // шаблона — пользователь может несколько раз создавать одинаковое).
  useEffect(() => {
    if (open) {
      setError(null)
      setResult(null)
      setBusy(false)
    }
  }, [open])

  if (!open) return null

  const template = findTemplate(templateId)
  const projectAvailable = !!window.februus?.project
  const safeName = normalizeName(name)
  const target = parentDir ? joinPath(parentDir, safeName) : null

  async function pickParent() {
    const res = await window.februus.openDirectory()
    if (!res) return
    setParentDir(res.root)
  }

  async function create() {
    setError(null)
    if (!template) {
      setError(tr('Выберите шаблон.'))
      return
    }
    if (!parentDir) {
      setError(tr('Укажите родительскую папку.'))
      return
    }
    if (!safeName) {
      setError(tr('Имя проекта должно содержать буквы.'))
      return
    }
    if (!target) {
      setError(tr('Не удалось вычислить путь проекта.'))
      return
    }
    if (!projectAvailable) {
      setError(
        tr('IPC project недоступен в этой сборке. Перезапустите приложение или обновите Februus.'),
      )
      return
    }
    setBusy(true)
    try {
      const files = template.build(safeName)
      const r = await window.februus.project!.createFromTemplate(target, files)
      if (!r.ok) {
        setError(tr(translateError(r.error, r.details)))
        return
      }
      setResult({ root: target, written: r.written })
      // Открываем как активный проект (как обычный openDirectory flow).
      const tree = await window.februus.refreshTree(target)
      setProject(target, tree)
    } catch (e: any) {
      setError(e?.message ?? String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div className="w-[520px] max-w-[90vw] rounded-lg border border-border-subtle bg-bg-elevated shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center gap-2 px-4 h-10 border-b border-border-subtle">
          <FolderPlus size={14} className="text-accent" />
          <div className="text-[12.5px] font-semibold text-fg flex-1">
            {tr('Новый проект из шаблона')}
          </div>
          <button
            onClick={onClose}
            disabled={busy}
            className="h-7 w-7 inline-flex items-center justify-center rounded text-fg-subtle hover:text-fg hover:bg-bg-subtle disabled:opacity-50"
          >
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3">
          {result ? (
            <div className="rounded border border-emerald-500/30 bg-emerald-500/5 p-3">
              <div className="flex items-center gap-2 text-emerald-300 text-[12.5px] font-medium">
                <Check size={14} />
                {tr('Проект создан')}
              </div>
              <div className="mt-1 text-[11.5px] text-fg-muted leading-snug break-all">
                {result.root}
              </div>
              <div className="mt-1 text-[11px] text-fg-subtle">
                {en
                  ? `Files written: ${result.written}. Open a terminal and install dependencies (npm/pip — depending on the template).`
                  : `Записано файлов: ${result.written}. Откройте терминал и установите зависимости (npm/pip — в зависимости от шаблона).`}
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  onClick={onClose}
                  className="h-7 px-3 rounded bg-accent/15 hover:bg-accent/25 text-accent text-[12px]"
                >
                  {tr('Готово')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Template select */}
              <div>
                <label className="text-[10.5px] uppercase tracking-[0.18em] text-fg-subtle">
                  {tr('Шаблон')}
                </label>
                <select
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                  disabled={busy}
                  className="mt-1 w-full bg-bg-subtle text-fg text-[12.5px] rounded px-2 py-1.5 border border-border-subtle focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60"
                >
                  {PROJECT_TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} — {t.description}
                    </option>
                  ))}
                </select>
              </div>

              {/* Name */}
              <div>
                <label className="text-[10.5px] uppercase tracking-[0.18em] text-fg-subtle">
                  {tr('Имя проекта')}
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={busy}
                  placeholder="my-app"
                  className="mt-1 w-full bg-bg-subtle text-fg text-[12.5px] rounded px-2 py-1.5 border border-border-subtle focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60"
                />
                {name !== safeName && (
                  <div className="mt-1 text-[11px] text-fg-subtle">
                    {tr('Будет нормализовано:')} <code className="text-fg">{safeName}</code>
                  </div>
                )}
              </div>

              {/* Parent dir */}
              <div>
                <label className="text-[10.5px] uppercase tracking-[0.18em] text-fg-subtle">
                  {tr('Родительская папка')}
                </label>
                <div className="mt-1 flex items-center gap-2">
                  <button
                    onClick={pickParent}
                    disabled={busy}
                    className="h-8 inline-flex items-center gap-1 px-2 rounded bg-bg-subtle hover:bg-bg-subtle/80 border border-border-subtle text-fg text-[12px] disabled:opacity-60"
                  >
                    <Folder size={12} />
                    {tr('Выбрать…')}
                  </button>
                  <div className="flex-1 min-w-0 text-[11.5px] text-fg-muted truncate">
                    {parentDir ?? tr('не выбрана')}
                  </div>
                </div>
                {target && (
                  <div className="mt-1 text-[11px] text-fg-subtle break-all">
                    {tr('Будет создана папка')} <code className="text-fg">{target}</code>
                  </div>
                )}
              </div>

              {/* Status */}
              {error && (
                <div className="rounded border border-red-500/30 bg-red-500/5 p-2 text-[11.5px] text-red-300 leading-snug flex items-start gap-2">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                  <div>{error}</div>
                </div>
              )}
              {!projectAvailable && (
                <div className="rounded border border-amber-500/30 bg-amber-500/5 p-2 text-[11.5px] text-amber-200 leading-snug">
                  {en
                    ? 'Project-from-template creation was added in this version. If the "Create" button does nothing, restart the app to refresh preload.'
                    : 'Создание проектов из шаблонов добавлено в этой версии. Если кнопка «Создать» не работает — перезапустите приложение, чтобы обновился preload.'}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!result && (
          <div className="px-4 py-2.5 border-t border-border-subtle flex items-center justify-end gap-2">
            <button
              onClick={onClose}
              disabled={busy}
              className="h-7 px-3 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle text-[12px] disabled:opacity-50"
            >
              {tr('Отмена')}
            </button>
            <button
              onClick={create}
              disabled={busy || !template || !parentDir || !safeName}
              className="h-7 px-3 rounded bg-accent/20 hover:bg-accent/30 text-accent text-[12px] inline-flex items-center gap-1 disabled:opacity-50"
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <FolderPlus size={12} />}
              {tr('Создать')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

/**
 * Нормализуем имя проекта в kebab-case. Точно такая же логика, как
 * `safeName` внутри шаблона (см. `templates/projects/index.ts`),
 * чтобы UI показал ровно ту строку, которую увидит шаблон.
 */
function normalizeName(raw: string): string {
  const norm = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 41)
  return norm
}

/** Платформенно-нейтральная склейка двух сегментов. */
function joinPath(parent: string, child: string): string {
  const sep = parent.includes('\\') && !parent.includes('/') ? '\\' : '/'
  const trimmed = parent.replace(/[\\/]+$/, '')
  return `${trimmed}${sep}${child}`
}

function translateError(code: string, details?: string[]): string {
  switch (code) {
    case 'invalid_target':
      return 'Не указан целевой путь.'
    case 'target_must_be_absolute':
      return 'Целевой путь должен быть абсолютным.'
    case 'target_not_empty':
      return 'Папка не пуста — выберите другое имя или другую родительскую папку.'
    case 'invalid_files':
      return 'Шаблон вернул пустой набор файлов.'
    case 'all_writes_failed':
      return `Не удалось записать ни одного файла: ${(details ?? []).join('; ')}`
    case 'cannot_create_target':
      return 'Не удалось создать целевую папку. Проверьте права на родительскую.'
    default:
      return code
  }
}
