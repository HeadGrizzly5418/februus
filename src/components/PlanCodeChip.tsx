/**
 * Plan_Code_Chip — переключатель «Plan + Code» в композере чата.
 *
 * UX-идея, как у openvibe но с доп.преимуществами:
 *   - Один chip включает orchestrator с двумя ролями: planner (тяжёлый
 *     reasoner, делает план) и coder (быстрый исполнитель). Выключает
 *     `orchestrator.singleModel`, чтобы pipeline активировался автоматически.
 *   - При нажатии на стрелку — popover с выбором конкретных моделей
 *     для каждой роли. Выбор персистится в `store.orchestrator.roles`.
 *   - Если флаг выключен или модели не назначены — pipeline сам fallback'ом
 *     уходит к обычному agent-loop (см. `agentLoop.ts` — там guard
 *     `orchFlags.orchestrator && !orchSettings.singleModel`).
 *
 * Совместимо с Ask/Code/Plan/Agent режимами:
 *   - Plan+Code = ON: для длинных запросов в Agent-режиме сначала
 *     прогоняется planner, затем coder исполняет.
 *   - Plan+Code = OFF: pipeline не активируется, всё идёт по старому пути.
 *
 * Безопасность: chip ничего не отправляет автоматически, только меняет
 * флаги в store. Никаких побочных эффектов на чат, никаких новых tool-calls.
 */

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Layers, Settings as SettingsIcon } from 'lucide-react'
import { useStore } from '../store'
import { cn } from '../utils'

interface Props {
  /** Открывает Settings-модалку из родителя — нужен fallback,
   *  когда у пользователя ещё нет нескольких провайдеров. */
  onOpenSettings: () => void
}

export function PlanCodeChip({ onOpenSettings }: Props) {
  const flags = useStore((s) => s.flags)
  const setSubsystemFlag = useStore((s) => s.setSubsystemFlag)
  const orch = useStore((s) => s.orchestrator)
  const setOrch = useStore((s) => s.setOrchestratorSettings)
  const providers = useStore((s) => s.providers)

  // PlanCode considered «ON» when orchestrator flag is on AND singleModel is
  // off — это нативный pipeline switch agentLoop'а в ChatPane.
  const enabled = flags.orchestrator && !orch.singleModel
  const canEnable = providers.length >= 2

  const [open, setOpen] = useState(false)
  const popRef = useRef<HTMLDivElement>(null)
  const arrowBtnRef = useRef<HTMLButtonElement>(null)

  // Закрываем popover при клике вне (click, не mousedown — иначе toggle
  // на chevron в mb-samurai иногда «съедается» stacking-context'ом).
  useEffect(() => {
    if (!open) return
    function onDocClick(e: MouseEvent) {
      const target = e.target as Node
      if (popRef.current?.contains(target)) return
      if (arrowBtnRef.current?.contains(target)) return
      const pop = document.getElementById('plancode-popover')
      if (pop?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('click', onDocClick, true)
    return () => document.removeEventListener('click', onDocClick, true)
  }, [open])

  function toggle() {
    if (enabled) {
      // Выключаем — оба флага: чтобы pipeline точно не активировался.
      setSubsystemFlag('orchestrator', false)
      setOrch({ singleModel: true })
      return
    }
    if (!canEnable) {
      // Открываем Settings — пользователь добавит второго провайдера.
      onOpenSettings()
      return
    }
    setSubsystemFlag('orchestrator', true)
    setOrch({ singleModel: false })
    // Если роли не привязаны — авто-настраиваем по-разумному:
    // planner = первый «сильный» (anthropic/openai/openrouter с claude/gpt),
    // coder = текущий активный.
    const cur = orch.roles
    if (!cur.planner.providerConfigId || !cur.coder.providerConfigId) {
      const planner = pickPlanner(providers) ?? providers[0]
      const coder = pickCoder(providers) ?? providers[0]
      setOrch({
        roles: {
          ...cur,
          planner: { providerConfigId: planner.id, model: planner.model },
          coder: { providerConfigId: coder.id, model: coder.model },
        },
      })
    }
  }

  const plannerLabel = providerLabel(providers, orch.roles.planner.providerConfigId)
  const coderLabel = providerLabel(providers, orch.roles.coder.providerConfigId)

  return (
    <div className="relative inline-flex z-20 isolate" ref={popRef}>
      <button
        type="button"
        onClick={toggle}
        title={
          enabled
            ? 'Plan+Code включён: planner строит план, coder исполняет'
            : canEnable
              ? 'Plan+Code: две модели (planner + coder)'
              : 'Plan+Code: добавьте второго провайдера в Настройках'
        }
        className={cn(
          'inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-medium border transition-colors',
          enabled
            ? 'bg-accent/15 border-accent/40 text-accent hover:bg-accent/25'
            : 'bg-bg-elevated border-border-subtle text-fg-muted hover:text-fg',
        )}
      >
        <Layers size={12} />
        Plan+Code
      </button>
      <button
        type="button"
        ref={arrowBtnRef}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
        }}
        title="Настроить planner / coder"
        aria-expanded={open}
        aria-haspopup="dialog"
        className={cn(
          'relative z-10 inline-flex items-center justify-center h-6 w-5 rounded-md text-[11px] border ml-0.5 transition-colors',
          'bg-bg-elevated border-border-subtle text-fg-muted hover:text-fg',
          open && 'text-fg border-accent/40',
        )}
      >
        <ChevronDown size={11} className={cn('transition-transform', open && 'rotate-180')} />
      </button>

      {open &&
        createPortal(
        <PlanCodePopover
          anchorRef={arrowBtnRef}
          onClose={() => setOpen(false)}
        >
          <div className="text-[10.5px] uppercase tracking-[0.2em] text-fg-subtle mb-1.5">
            Plan+Code
          </div>

          {!canEnable && (
            <div className="text-[11px] text-fg-muted mb-2 leading-snug">
              Нужен минимум второй провайдер. Откройте Настройки и добавьте
              сильную модель для роли planner.
            </div>
          )}

          <div className="space-y-2">
            <RoleRow
              label="Planner"
              hint="Тяжёлый reasoner для построения плана"
              providers={providers}
              selectedId={orch.roles.planner.providerConfigId}
              selectedModel={orch.roles.planner.model}
              onChange={(providerConfigId, model) =>
                setOrch({
                  roles: {
                    ...orch.roles,
                    planner: { providerConfigId, model },
                  },
                })
              }
            />
            <RoleRow
              label="Coder"
              hint="Быстрый исполнитель шагов плана"
              providers={providers}
              selectedId={orch.roles.coder.providerConfigId}
              selectedModel={orch.roles.coder.model}
              onChange={(providerConfigId, model) =>
                setOrch({
                  roles: {
                    ...orch.roles,
                    coder: { providerConfigId, model },
                  },
                })
              }
            />
          </div>

          <button
            onClick={() => {
              setOpen(false)
              onOpenSettings()
            }}
            className="mt-3 inline-flex items-center gap-1 text-[10.5px] text-fg-subtle hover:text-fg"
          >
            <SettingsIcon size={11} /> Расширенные настройки оркестратора
          </button>

          {enabled && (
            <div className="mt-3 text-[10.5px] text-fg-subtle leading-snug">
              Включён: planner = <b className="text-fg">{plannerLabel}</b>,
              coder = <b className="text-fg">{coderLabel}</b>.
            </div>
          )}
        </PlanCodePopover>,
        document.body,
      )}
    </div>
  )
}

/**
 * Popover для Plan+Code. Использует `position: fixed` от bounding-rect
 * якоря, чтобы не уезжать за правый край узкого ChatPane (та же проблема
 * была у CostMeter). Ширина зажимается в [240, 300] и адаптируется под
 * viewport — если 300px не помещается, поповер сдвигается влево.
 */
function PlanCodePopover({
  anchorRef,
  onClose,
  children,
}: {
  anchorRef: React.RefObject<HTMLButtonElement>
  onClose: () => void
  children: React.ReactNode
}) {
  const [coords, setCoords] = useState<{
    top: number
    left: number
    width: number
  } | null>(null)

  useEffect(() => {
    function compute() {
      const a = anchorRef.current
      if (!a) return
      const rect = a.getBoundingClientRect()
      const maxAvailable = Math.max(240, window.innerWidth - 32)
      const width = Math.min(300, maxAvailable)
      const minLeft = 8
      const maxLeft = window.innerWidth - width - 8
      const ideal = rect.right - width
      const left = Math.max(minLeft, Math.min(maxLeft, ideal))
      const top = rect.top - 8
      setCoords({ top, left, width })
    }
    compute()
    window.addEventListener('resize', compute)
    window.addEventListener('scroll', compute, true)
    return () => {
      window.removeEventListener('resize', compute)
      window.removeEventListener('scroll', compute, true)
    }
  }, [anchorRef])

  if (!coords) return null

  return (
    <div
      id="plancode-popover"
      role="dialog"
      aria-label="Plan+Code"
      data-solid="true"
      className="fixed z-[9000] rounded-md border border-border-subtle bg-bg-elevated shadow-2xl p-2.5"
      style={{
        top: coords.top,
        left: coords.left,
        width: coords.width,
        transform: 'translateY(-100%)',
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function RoleRow({
  label,
  hint,
  providers,
  selectedId,
  selectedModel,
  onChange,
}: {
  label: string
  hint: string
  providers: ReturnType<typeof useStore.getState>['providers']
  selectedId: string
  selectedModel: string
  onChange: (providerConfigId: string, model: string) => void
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <div className="text-[12px] font-medium text-fg">{label}</div>
        <div className="text-[10.5px] text-fg-subtle">{hint}</div>
      </div>
      <select
        value={selectedId}
        onChange={(e) => {
          const provId = e.target.value
          const prov = providers.find((p) => p.id === provId)
          onChange(provId, prov?.model ?? '')
        }}
        className="mt-1 w-full bg-bg-subtle text-fg text-[12px] rounded px-2 py-1 border border-border-subtle focus:outline-none focus:ring-1 focus:ring-accent"
      >
        <option value="">—</option>
        {providers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} ({p.model || '?'})
          </option>
        ))}
      </select>
      {selectedId && selectedModel === '' && (
        <div className="mt-1 text-[10.5px] text-amber-300">
          У провайдера не задана модель — откройте Настройки.
        </div>
      )}
    </div>
  )
}

function pickPlanner(
  providers: ReturnType<typeof useStore.getState>['providers'],
) {
  // Сильные reasoning-модели: Anthropic Sonnet/Opus, OpenAI gpt-4*/o*,
  // OpenRouter с claude/gpt в имени.
  return providers.find((p) => {
    const m = (p.model ?? '').toLowerCase()
    if (p.providerId === 'anthropic') return /opus|sonnet/.test(m) || true
    if (p.providerId === 'openai') return /gpt-4|gpt-5|o[1-9]/.test(m) || true
    if (p.providerId === 'openrouter') return /opus|sonnet|gpt-4|gpt-5/.test(m)
    return false
  })
}

function pickCoder(
  providers: ReturnType<typeof useStore.getState>['providers'],
) {
  // Быстрые исполнители: Haiku, gpt-4o-mini, qwen-coder, deepseek.
  return providers.find((p) => {
    const m = (p.model ?? '').toLowerCase()
    if (/haiku|mini|coder|deepseek|flash|nano/.test(m)) return true
    return false
  })
}

function providerLabel(
  providers: ReturnType<typeof useStore.getState>['providers'],
  id: string,
): string {
  if (!id) return '—'
  const p = providers.find((x) => x.id === id)
  if (!p) return '—'
  return p.model || p.name
}
