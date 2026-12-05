/**
 * Plan_Sidebar — визуализация активного `tasks.md` в стиле openvibe.
 *
 * Итерация 1: read-only вью.
 * Итерация 2: Run-кнопка делает префилл композера в чате.
 * Итерация 3: live-обновление через chokidar (electron/lib/spec/specWatcher).
 *
 * Отрисовываем чёрную узкую колонку между Editor и Chat:
 *   - Шапка `P L A N` + список найденных spec'ов (через `discoverSpecs`).
 *   - Тело — задачи активного spec'а, сгруппированные по `## секциям`,
 *     с чекбоксами и зачёркнутым текстом для done.
 *   - Refresh — иконка в шапке; есть и автообновление по `spec:changed`.
 *
 * Зависит от существующих IPC (`listFiles`, `readFile`) плюс новых
 * `spec:watch-*` (опциональны — если их нет в preload, fallback на ручной
 * Refresh). Если флаг `layout.planVisible` выключен — компонент не
 * монтируется, поэтому нулевой риск регрессий для остальных пользователей.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  ListTodo,
  Play,
  PlayCircle,
  RefreshCcw,
  X,
} from 'lucide-react'
import { useStore } from '../store'
import { cn } from '../utils'
import {
  discoverSpecs,
  groupBySections,
  loadSpec,
  type LoadedSpec,
  type SpecRef,
} from '../lib/spec/specDiscovery'
import type { SpecTask, TaskStatus } from '../lib/spec/specRunner'
import { buildPlanRunAllUserPrompt, buildPlanRunUserPrompt } from '../lib/planRunPrompt'
import { ensureCoderModelForPlanRun } from '../lib/agent/planRunModel'
import { tr, useTr, getLanguage } from '../lib/i18n'

export function PlanSidebar() {
  const projectRoot = useStore((s) => s.project.root)
  const togglePlan = useStore((s) => s.togglePlan)
  const setComposerPrefill = useStore((s) => s.setComposerPrefill)
  const setAgentMode = useStore((s) => s.setAgentMode)
  const layout = useStore((s) => s.layout)
  const toggleRight = useStore((s) => s.toggleRight)
  const [confirmRunAll, setConfirmRunAll] = useState(false)
  const tr = useTr()
  const en = getLanguage() === 'en'

  const [specs, setSpecs] = useState<SpecRef[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [active, setActive] = useState<LoadedSpec | null>(null)
  const [loading, setLoading] = useState(false)
  const refreshRef = useRef<() => Promise<void>>()

  // Перечитать список спеков. Безопасно дёрнуть несколько раз подряд.
  const refresh = useCallback(async () => {
    if (!projectRoot) {
      setSpecs([])
      setActive(null)
      setActiveId(null)
      return
    }
    setLoading(true)
    try {
      const refs = await discoverSpecs(projectRoot)
      setSpecs(refs)
      // Выбираем активный: либо тот, что уже выбран и всё ещё существует,
      // либо первый из списка.
      let nextId = activeId
      if (!nextId || !refs.some((r) => r.id === nextId)) {
        nextId = refs[0]?.id ?? null
      }
      setActiveId(nextId)
      if (nextId) {
        const ref = refs.find((r) => r.id === nextId)
        if (ref) {
          const loaded = await loadSpec(ref)
          setActive(loaded)
        } else {
          setActive(null)
        }
      } else {
        setActive(null)
      }
    } finally {
      setLoading(false)
    }
  }, [projectRoot, activeId])

  // Keep refreshRef always pointing to the latest refresh function.
  // The watcher effect below doesn't depend on refresh (intentionally),
  // so it captures a stale closure. Using the ref solves this.
  useEffect(() => {
    refreshRef.current = refresh
  }, [refresh])

  // Первичная загрузка + перезагрузка при смене проекта.
  useEffect(() => {
    void refresh()
  }, [projectRoot])

  /**
   * Live-watcher (итерация 3). Main-процесс через chokidar следит за
   * `<root>/.februus/specs/*\/tasks.md` и шлёт `spec:changed` events.
   *
   * Стратегия в renderer:
   *  - подписываемся ровно на текущий `projectRoot`,
   *  - игнорируем события чужих проектов (multi-window),
   *  - дебаунсим refresh на 200мс — несколько подряд write'ов от агента
   *    не должны приводить к гонке параллельных `loadSpec()`-вызовов.
   *
   * Если preload не предоставил `spec`-API (например, мы запущены не в
   * Electron, а в тестовом happy-dom), просто пропускаем — UI остаётся
   * работоспособным с ручным Refresh.
   */
  useEffect(() => {
    if (!projectRoot) return
    const api = window.februus?.spec
    let cancelled = false
    let debounce: ReturnType<typeof setTimeout> | null = null

    // Try to start chokidar watcher (may not be available in all environments)
    if (api) {
      void api.watch(projectRoot)
    }

    const off = api?.onChanged((event) => {
      if (cancelled) return
      const a = projectRoot.replace(/\\/g, '/')
      const b = event.projectRoot.replace(/\\/g, '/')
      if (a !== b) return
      if (debounce) clearTimeout(debounce)
      debounce = setTimeout(() => {
        if (!cancelled && refreshRef.current) void refreshRef.current()
      }, 200)
    })

    // Polling fallback: refresh every 3 seconds as a safety net.
    // Chokidar doesn't always fire on Windows (especially with WSL/remotefs).
    const pollInterval = setInterval(() => {
      if (!cancelled && refreshRef.current) void refreshRef.current()
    }, 3000)

    return () => {
      cancelled = true
      if (debounce) clearTimeout(debounce)
      clearInterval(pollInterval)
      off?.()
      if (api) void api.unwatch(projectRoot)
    }
  }, [projectRoot])

  // Когда меняется выбранный spec — подгружаем его содержимое.
  useEffect(() => {
    if (!activeId) return
    const ref = specs.find((r) => r.id === activeId)
    if (!ref) return
    void loadSpec(ref).then(setActive)
  }, [activeId, specs])

  const groups = useMemo(() => {
    if (!active) return []
    return groupBySections(active.parsed.tasks, active.parsed.raw)
  }, [active])

  /**
   * Первая «runnable» задача — pending или in_progress. Run-кнопка
   * появляется ровно у неё; для всех остальных задач кнопки нет, чтобы
   * пользователь не мог запустить будущий шаг до того как закрыт текущий.
   *
   * Возвращаем `null` когда плана ещё нет или все задачи `done/failed` —
   * в этом случае рисуем плашку «План выполнен».
   */
  const runnable = useMemo<SpecTask | null>(() => {
    if (!active) return null
    return (
      active.parsed.tasks.find(
        (t) => t.status === 'pending' || t.status === 'in_progress',
      ) ?? null
    )
  }, [active])

  /**
   * Run-action: префилл композера структурированной инструкцией. Не
   * запускаем агент сами — пользователь сам жмёт Enter в чате. Это
   * безопасно: existing agentLoop уже видит tasks.md и [~]/[x], код
   * не трогаем. Если чат-панель скрыта — сразу её показываем, чтобы
   * пользователь увидел префилл.
   */
  const runStep = useCallback(
    (task: SpecTask) => {
      if (!active) return
      // Включаем build-режим автоматически — иначе run по плану в Plan
      // не имеет смысла.
      setAgentMode('build', { skipAutoModel: true })
      ensureCoderModelForPlanRun()
      if (layout.rightCollapsed) toggleRight()
      const text = buildPlanRunUserPrompt({
        specId: active.id,
        task,
      })
    setComposerPrefill(text, true)
    },
    [active, layout.rightCollapsed, setAgentMode, setComposerPrefill, toggleRight],
  )

  /**
   * Run-all action: собирает ВСЕ pending/in_progress шаги в один промпт.
   * Loop сам идёт по `tasks.md` и видит все `[ ]`/`[~]`/`[x]` — нам нужно
   * только дать модели явное указание «выполни все шаги по очереди»
   * и список этих шагов. Это работает уже сейчас (см. `agentLoop.ts` —
   * там есть branch с next pending task).
   *
   * Перед запуском показываем confirm-плашку — массовая операция, важно
   * чтобы пользователь не запустил случайно. Confirm одна на всю сессию
   * spec'а: после согласия — сразу префилл.
   */
  const runAll = useCallback(() => {
    if (!active) return
    const open = active.parsed.tasks.filter(
      (t) => t.status === 'pending' || t.status === 'in_progress',
    )
    if (open.length === 0) return
    setAgentMode('build', { skipAutoModel: true })
    ensureCoderModelForPlanRun()
    if (layout.rightCollapsed) toggleRight()
    const text = buildPlanRunAllUserPrompt({
      specId: active.id,
      tasks: open,
    })
      setComposerPrefill(text, true)
    setConfirmRunAll(false)
  }, [active, layout.rightCollapsed, setAgentMode, setComposerPrefill, toggleRight])

  const openCount = useMemo(() => {
    if (!active) return 0
    return active.parsed.tasks.filter(
      (t) => t.status === 'pending' || t.status === 'in_progress',
    ).length
  }, [active])

  return (
    <div
      className="h-full flex flex-col bg-[#0b0b0d] text-fg"
      data-testid="plan-sidebar"
      data-tutorial="plan-sidebar"
    >
      {/* Header — letter-spaced "P L A N" как у openvibe. */}
      <div className="flex items-center gap-2 h-10 px-3 border-b border-border-subtle">
        <ListTodo size={14} className="text-fg-subtle" />
        <span
          className="text-[12px] font-semibold tracking-[0.32em] text-fg flex-1"
          style={{ fontFamily: "'Bebas Neue', 'Oswald', sans-serif" }}
        >
          P L A N
        </span>
        {openCount > 1 && (
          <button
            onClick={() => setConfirmRunAll(true)}
            title={
              en
                ? `Run ${openCount} remaining steps in sequence`
                : `Запустить ${openCount} оставшихся шагов подряд`
            }
            className="h-6 inline-flex items-center gap-1 px-2 rounded text-[10.5px] text-accent hover:bg-accent/15 transition-colors"
          >
            <PlayCircle size={12} />
            Run all
          </button>
        )}
        <button
          onClick={() => void refresh()}
          title={tr('Обновить список планов')}
          className={cn(
            'h-6 w-6 inline-flex items-center justify-center rounded text-fg-subtle hover:text-fg hover:bg-bg-subtle transition-colors',
            loading && 'animate-spin',
          )}
        >
          <RefreshCcw size={12} />
        </button>
        <button
          onClick={togglePlan}
          title={tr('Закрыть Plan-панель')}
          className="h-6 w-6 inline-flex items-center justify-center rounded text-fg-subtle hover:text-fg hover:bg-bg-subtle transition-colors"
        >
          <X size={13} />
        </button>
      </div>

      {/* Run-all confirm — нечастная мутирующая операция, имеет смысл
          подтвердить чтобы случайный клик не запустил массовый прогон.
          Плашка inline (не модалка), чтобы не «накрывать» план. */}
      {confirmRunAll && (
        <div className="px-3 py-2 border-b border-border-subtle bg-amber-500/5">
          <div className="text-[11.5px] text-fg leading-snug">
            {en
              ? `Run the agent through ${openCount} remaining steps in sequence? Every edit/create will still ask for confirmation in chat.`
              : `Запустить агента по ${openCount} оставшимся шагам подряд? Каждый edit/create всё равно потребует подтверждения в чате.`}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <button
              onClick={runAll}
              className="h-6 inline-flex items-center gap-1 px-2 rounded bg-accent/20 hover:bg-accent/30 text-accent text-[11px]"
            >
              <PlayCircle size={11} />
              {tr('Запустить все')}
            </button>
            <button
              onClick={() => setConfirmRunAll(false)}
              className="h-6 inline-flex items-center px-2 rounded text-fg-subtle hover:text-fg hover:bg-bg-subtle text-[11px]"
            >
              {tr('Отмена')}
            </button>
          </div>
        </div>
      )}

      {/* Spec selector — только если в проекте больше одного плана.
          При одном — название просто отрисовывается строчкой ниже. */}
      {specs.length > 1 && (
        <div className="px-3 py-2 border-b border-border-subtle">
          <select
            value={activeId ?? ''}
            onChange={(e) => setActiveId(e.target.value || null)}
            className="w-full bg-bg-subtle text-fg text-[12px] rounded px-2 py-1 border border-border-subtle focus:outline-none focus:ring-1 focus:ring-accent"
            style={{ colorScheme: 'dark' }}
          >
            {specs.map((s) => (
              <option key={s.id} value={s.id} style={{ backgroundColor: 'rgb(20,40,50)', color: '#c8d6dc' }}>
                {s.id}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {!projectRoot ? (
          <EmptyState
            title={tr('Откройте проект')}
            hint={tr('Plan-панель появится, когда в проекте есть `.februus/specs/<id>/tasks.md`.')}
          />
        ) : specs.length === 0 ? (
          <EmptyState
            title={tr('Планов пока нет')}
            hint={tr('Когда агент создаст `.februus/specs/<id>/tasks.md`, его задачи появятся здесь.')}
          />
        ) : !active ? (
          <EmptyState title={tr('Загрузка…')} hint="" />
        ) : (
          <div className="px-3 py-3 space-y-4">
            {/* Title + progress bar */}
            <div>
              <div className="text-[13px] font-semibold text-fg leading-snug truncate">
                {active.title}
              </div>
              <div className="mt-1 flex items-center gap-2 text-[10.5px] text-fg-subtle">
                <span>
                  {active.summary.done}/{active.summary.total}
                </span>
                <div className="flex-1 h-1 bg-bg-subtle rounded overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-500"
                    style={{
                      width: `${
                        active.summary.total === 0
                          ? 0
                          : Math.round(
                              (active.summary.done / active.summary.total) * 100,
                            )
                      }%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {groups.length === 0 ? (
              <div className="text-[11.5px] text-fg-subtle">{tr('Файл пуст или ещё не размечен.')}</div>
            ) : (
              <div className="space-y-3">
                {groups.map((g, i) => (
                  <Section
                    key={`${i}-${g.title}`}
                    title={g.title}
                    tasks={g.tasks}
                    runnableId={runnable?.id ?? null}
                    onRun={runStep}
                  />
                ))}
              </div>
            )}

            {!runnable && active.summary.total > 0 && (
              <div className="rounded border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-[11.5px] text-emerald-300">
                {en
                  ? `All tasks complete (${active.summary.done}/${active.summary.total}).`
                  : `Все задачи выполнены (${active.summary.done}/${active.summary.total}).`}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer hint — намёк что live-выполнение появится в следующих итерациях. */}
      <div className="border-t border-border-subtle px-3 py-1.5 text-[10px] text-fg-subtle">
        {tr('Run префиллит чат — отправьте Enter, чтобы агент выполнил шаг.')}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function Section({
  title,
  tasks,
  runnableId,
  onRun,
}: {
  title: string
  tasks: SpecTask[]
  runnableId: number | null
  onRun: (task: SpecTask) => void
}) {
  const [collapsed, setCollapsed] = useState(false)
  const hasTitle = title.length > 0
  return (
    <div>
      {hasTitle && (
        <button
          onClick={() => setCollapsed((v) => !v)}
          className="w-full flex items-center gap-1 text-left text-[10.5px] uppercase tracking-[0.18em] text-fg-subtle hover:text-fg transition-colors mb-1"
        >
          {collapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
          <span className="truncate">{title}</span>
        </button>
      )}
      {!collapsed && (
        <div className="space-y-1">
          {tasks.map((t) => (
            <TaskLine
              key={t.id}
              task={t}
              isRunnable={t.id === runnableId}
              onRun={onRun}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function TaskLine({
  task,
  isRunnable,
  onRun,
}: {
  task: SpecTask
  isRunnable: boolean
  onRun: (task: SpecTask) => void
}) {
  return (
    <div
      className={cn(
        'group flex items-start gap-2 text-[12px] leading-snug rounded px-1.5 py-1 hover:bg-bg-subtle/40 transition-colors min-w-0',
        isRunnable && 'bg-bg-subtle/30 border border-accent/20',
      )}
    >
      <StatusIcon status={task.status} />
      <span
        className={cn(
          'flex-1 min-w-0 truncate',
          task.status === 'done' &&
            'text-fg-muted line-through decoration-fg-subtle/50',
          task.status === 'in_progress' && 'text-amber-200',
          task.status === 'failed' && 'text-red-300',
        )}
      >
        {task.title}
      </span>
      {isRunnable && (
        <button
          onClick={() => onRun(task)}
          title={tr('Префилл чата: выполнить этот шаг')}
          className="shrink-0 inline-flex items-center gap-1 h-5 px-1.5 rounded bg-accent/15 hover:bg-accent/30 text-accent transition-colors text-[10.5px]"
        >
          <Play size={10} />
          Run
        </button>
      )}
    </div>
  )
}

function StatusIcon({ status }: { status: TaskStatus }) {
  const common = 'shrink-0 mt-0.5'
  switch (status) {
    case 'done':
      return <Check size={13} className={cn(common, 'text-emerald-400')} />
    case 'in_progress':
      return (
        <Clock
          size={13}
          className={cn(common, 'text-amber-400 animate-pulse')}
        />
      )
    case 'failed':
      return <AlertTriangle size={13} className={cn(common, 'text-red-400')} />
    case 'pending':
    default:
      return <Circle size={13} className={cn(common, 'text-fg-subtle')} />
  }
}

function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="px-4 py-8 flex flex-col items-center text-center gap-2">
      <ListTodo size={20} className="text-fg-subtle/60" />
      <div className="text-[12.5px] text-fg">{title}</div>
      {hint && <div className="text-[11px] text-fg-subtle leading-snug max-w-[220px]">{hint}</div>}
    </div>
  )
}
