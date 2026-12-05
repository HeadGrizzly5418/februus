/**
 * Cost meter — total spent USD across all model calls in this session.
 *
 * Sits next to ContextMeter in the chat composer. Click to expand a small
 * popover with per-provider breakdown and a reset button.
 *
 * v0.10.1: popover вынесен в отдельный портально-стилевой компонент
 * `CostPopover`, использующий `position: fixed` относительно viewport
 * и `getBoundingClientRect` для якоря. Это страхует от любых
 * родительских overflow / transform — поповер больше никогда не уезжает
 * за правый край узкого ChatPane.
 */

import { useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { useStore } from '../store'
import type { UsageEntry } from '../store'
import { ERROR_CLASS_LABEL_RU, type ErrorClass } from '../lib/errors'
import { cn } from '../utils'
import { tr, useTr, getLanguage } from '../lib/i18n'

export function CostMeter({ className }: { className?: string }) {
  const usage = useStore((s) => s.usage)
  const errorStats = useStore((s) => s.errorStats)
  const clearUsage = useStore((s) => s.clearUsage)
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const tr = useTr()

  // Закрытие по клику снаружи. На popover'е есть `onMouseDown`-stop,
  // на кнопке — toggle, поэтому простая проверка contains() ловит
  // только клики мимо обоих.
  useEffect(() => {
    if (!open) return
    function onClick(e: MouseEvent) {
      const target = e.target as Node
      if (btnRef.current?.contains(target)) return
      // popover тоже стоит проигнорировать, если он успел открыться
      // и зашёл в тот же event-loop (быстрый клик).
      const pop = document.getElementById('cost-meter-popover')
      if (pop && pop.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open])

  const groups = aggregateByModel(usage.entries)
  const tone =
    usage.totalUsd === 0
      ? 'text-fg-subtle'
      : usage.totalUsd < 0.01
        ? 'text-emerald-400'
        : usage.totalUsd < 0.5
          ? 'text-fg-muted'
          : 'text-amber-300'

  return (
    <div className={cn('relative inline-flex', className)}>
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md hover:bg-bg-subtle transition-colors',
          'text-[11px] font-mono tabular-nums',
          tone,
        )}
        title={tr('Расход за эту сессию Februus (не баланс OpenRouter/Zen)')}
      >
        {formatUsd(usage.totalUsd)}
      </button>

      {open && (
        <CostPopover
          anchorRef={btnRef}
          onClose={() => setOpen(false)}
          usage={usage}
          groups={groups}
          errorStats={errorStats}
          clearUsage={clearUsage}
        />
      )}
    </div>
  )
}

/**
 * Popover с расходом и разбивкой по моделям. Координаты считаются от
 * `anchorRef.current.getBoundingClientRect()`:
 *
 *   - `right` = расстояние от правого края viewport до правого края
 *     якоря (минимум 8px от края, чтобы не лезть впритык).
 *   - `top`   = верх якоря — popover показывается СВЕРХУ кнопки за
 *     счёт `transform: translateY(-100%)` (старое поведение
 *     `bottom-[calc(100%+6px)]`).
 *   - `width` = `min(360px, calc(100vw - right - 16px))` — ширина
 *     зажимается так, чтобы поповер уместился между правой границей
 *     кнопки и левым краем viewport. Никогда не выходит за viewport.
 */
function CostPopover({
  anchorRef,
  onClose,
  usage,
  groups,
  errorStats,
  clearUsage,
}: {
  anchorRef: React.RefObject<HTMLButtonElement>
  onClose: () => void
  usage: { totalUsd: number; totalTokens: number; entries: UsageEntry[] }
  groups: Group[]
  errorStats: Record<ErrorClass, number>
  clearUsage: () => void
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
      // Ширина: clamp от 240 до 360 с учётом viewport. Дополнительно
      // 16px воздуха слева и справа, чтобы не залипать в края окна.
      const maxAvailable = Math.max(240, window.innerWidth - 32)
      const width = Math.min(360, maxAvailable)
      // По правому краю якоря: `left = rect.right − width`. Если
      // получается отрицательное (шире окна), сдвигаем к левому краю.
      const minLeft = 8
      const maxLeft = window.innerWidth - width - 8
      const ideal = rect.right - width
      const left = Math.max(minLeft, Math.min(maxLeft, ideal))
      // Поповер открывается ВВЕРХ от кнопки: `top = rect.top − 8`,
      // содержимое потом сдвигается на свою высоту через transform.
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
      id="cost-meter-popover"
      role="dialog"
      aria-label={tr('Расход за сессию')}
      className="fixed z-50 max-h-[60vh] overflow-hidden flex flex-col rounded-lg border border-border-subtle bg-bg-elevated shadow-2xl text-[12px]"
      style={{
        top: coords.top,
        left: coords.left,
        width: coords.width,
        // Поповер показывается СВЕРХУ кнопки — translate перемещает
        // его на свою высоту вверх (низ совпадает с rect.top - 8).
        transform: 'translateY(-100%)',
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="px-3 py-2 border-b border-border-subtle flex items-center justify-between gap-2 shrink-0">
        <span className="text-fg-muted">{tr('Расход за сессию')}</span>
        <button
          onClick={() => {
            clearUsage()
            onClose()
          }}
          className="inline-flex items-center gap-1 text-[11px] text-fg-subtle hover:text-fg px-1.5 py-0.5 rounded hover:bg-bg-subtle"
          title={tr('Сбросить счётчик')}
        >
          <RotateCcw size={10} />
          {tr('сброс')}
        </button>
      </div>

      <div className="px-3 py-2 flex items-baseline justify-between gap-2 border-b border-border-subtle shrink-0">
        <span className="text-[11px] text-fg-subtle">{tr('всего')}</span>
        <span className="font-mono tabular-nums text-fg">
          {formatUsd(usage.totalUsd)}
        </span>
      </div>
      <div className="px-3 py-1.5 flex items-baseline justify-between gap-2 border-b border-border-subtle shrink-0">
        <span className="text-[11px] text-fg-subtle">{tr('токенов')}</span>
        <span className="font-mono tabular-nums text-fg-muted">
          {formatNum(usage.totalTokens)}
        </span>
      </div>

      {groups.length === 0 ? (
        <div className="px-3 py-3 text-[11.5px] text-fg-subtle text-center shrink-0">
          {tr('Пока ни одного запроса не сделано.')}
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-auto py-1">
          {groups.map((g) => (
            <div
              key={g.key}
              className="px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-bg-subtle/60"
            >
              <div className="min-w-0 flex-1">
                <div className="text-[11.5px] font-mono text-fg truncate" title={g.model}>
                  {g.model}
                </div>
                <div className="text-[10.5px] text-fg-subtle truncate">
                  {g.providerKind} · {g.calls}{' '}
                  {getLanguage() === 'en'
                    ? g.calls === 1
                      ? 'call'
                      : 'calls'
                    : pluralRu(g.calls, ['вызов', 'вызова', 'вызовов'])}{' '}
                  · {formatNum(g.tokens)} {getLanguage() === 'en' ? 'tok.' : 'ток.'}
                </div>
              </div>
              <span className="font-mono tabular-nums text-[11.5px] text-fg shrink-0">
                {formatUsd(g.usd)}
              </span>
            </div>
          ))}
        </div>
      )}

      {hasAnyError(errorStats) && (
        <div className="shrink-0 px-3 py-2 border-t border-border-subtle">
          <div className="text-[10px] uppercase tracking-wider text-fg-subtle mb-1">
            {tr('Ошибки за сессию')}
          </div>
          <div className="text-[11.5px] font-mono text-fg-muted break-words">
            {formatErrorStats(errorStats)}
          </div>
        </div>
      )}

      <div className="shrink-0 px-3 py-2 border-t border-border-subtle text-[10.5px] text-fg-subtle leading-snug">
        {tr('Цены берутся из метаданных провайдера (OpenRouter — в реальном времени, OpenAI/Anthropic — встроенный список). Локальные модели считаются бесплатными.')}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface Group {
  key: string
  providerKind: string
  model: string
  calls: number
  tokens: number
  usd: number
}

function aggregateByModel(entries: UsageEntry[]): Group[] {
  const map = new Map<string, Group>()
  for (const e of entries) {
    const key = `${e.providerKind}::${e.model}`
    const cur = map.get(key)
    if (cur) {
      cur.calls += 1
      cur.tokens += e.promptTokens + e.completionTokens
      cur.usd += e.costUsd
    } else {
      map.set(key, {
        key,
        providerKind: e.providerKind,
        model: e.model,
        calls: 1,
        tokens: e.promptTokens + e.completionTokens,
        usd: e.costUsd,
      })
    }
  }
  return Array.from(map.values()).sort((a, b) => b.usd - a.usd)
}

function formatUsd(n: number): string {
  if (n === 0) return '$0.00'
  if (n < 0.01) return '<$0.01'
  if (n < 1) return `$${n.toFixed(3)}`
  if (n < 100) return `$${n.toFixed(2)}`
  return `$${n.toFixed(0)}`
}

function formatNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M'
  if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k'
  return String(n)
}

function pluralRu(n: number, forms: [string, string, string]): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m100 >= 11 && m100 <= 14) return forms[2]
  if (m10 === 1) return forms[0]
  if (m10 >= 2 && m10 <= 4) return forms[1]
  return forms[2]
}

/**
 * Returns true if at least one ErrorClass counter is non-zero (REQ 5.1, 5.3).
 */
function hasAnyError(stats: Record<ErrorClass, number>): boolean {
  for (const cls in stats) {
    if (stats[cls as ErrorClass] > 0) return true
  }
  return false
}

/**
 * Format errorStats as a middle-dot-separated string, sorted by count desc,
 * then by class name asc (REQ 5.2). Uses ERROR_CLASS_LABEL_RU for labels (REQ 5.5).
 *
 * Example: `{ rate_limit: 5, server: 2, network: 1 }` →
 *   `5× rate-limit · 2× сервер · 1× сеть`.
 */
function formatErrorStats(stats: Record<ErrorClass, number>): string {
  const entries: [ErrorClass, number][] = []
  for (const cls in stats) {
    const c = cls as ErrorClass
    if (stats[c] > 0) entries.push([c, stats[c]])
  }
  entries.sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1]
    return a[0].localeCompare(b[0])
  })
  return entries
    .map(([cls, n]) => `${n}× ${ERROR_CLASS_LABEL_RU[cls]}`)
    .join(' · ')
}
