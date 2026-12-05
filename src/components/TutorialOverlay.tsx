/**
 * Интерактивный тур с spotlight-подсветкой элементов интерфейса.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X, Sparkles } from 'lucide-react'
import { useStore } from '../store'
import {
  TUTORIAL_STEPS,
  getActiveSteps,
  getStepIndexById,
  type TutorialStep,
} from '../lib/tutorialSteps'
import {
  markTutorialCompleted,
  saveTutorialProgress,
} from '../lib/appTutorial'
import { getLanguage, type Language } from '../lib/i18n'
import { cn } from '../utils'

interface Props {
  initialStep?: number
  /** Показать только шаги одного модуля (из хаба / справки). */
  moduleOnly?: string
  onClose: () => void
}

interface SpotlightRect {
  top: number
  left: number
  width: number
  height: number
}

interface ConnectorLine {
  x1: number
  y1: number
  x2: number
  y2: number
}

const PADDING = 10
const CARD_GAP = 16
const CARD_W = 380
const CARD_H_EST = 240

function computeConnector(
  card: { top: number; left: number; width: number; height: number },
  spotlight: SpotlightRect,
): ConnectorLine {
  const spotCx = spotlight.left + spotlight.width / 2
  const spotCy = spotlight.top + spotlight.height / 2
  const cardCx = card.left + card.width / 2
  const cardCy = card.top + card.height / 2

  const cardBelow = card.top >= spotlight.top + spotlight.height - 4
  const cardAbove = card.top + card.height <= spotlight.top + 4
  const cardRight = card.left >= spotlight.left + spotlight.width - 4
  const cardLeft = card.left + card.width <= spotlight.left + 4

  let x1 = cardCx
  let y1 = card.top
  let x2 = spotCx
  let y2 = spotlight.top + spotlight.height

  if (cardBelow) {
    y1 = card.top
    y2 = spotlight.top + spotlight.height
  } else if (cardAbove) {
    y1 = card.top + card.height
    y2 = spotlight.top
  } else if (cardRight) {
    x1 = card.left
    x2 = spotlight.left + spotlight.width
    y1 = cardCy
    y2 = spotCy
  } else if (cardLeft) {
    x1 = card.left + card.width
    x2 = spotlight.left
    y1 = cardCy
    y2 = spotCy
  } else {
    const dy = cardCy - spotCy
    const dx = cardCx - spotCx
    if (Math.abs(dy) >= Math.abs(dx)) {
      if (dy > 0) {
        y1 = card.top
        y2 = spotlight.top + spotlight.height
      } else {
        y1 = card.top + card.height
        y2 = spotlight.top
      }
    } else if (dx > 0) {
      x1 = card.left
      x2 = spotlight.left + spotlight.width
    } else {
      x1 = card.left + card.width
      x2 = spotlight.left
    }
  }

  return { x1, y1, x2, y2 }
}

function loc(step: TutorialStep, field: 'title' | 'body' | 'hint', lang: Language): string {
  return step[field]?.[lang] ?? step[field]?.ru ?? ''
}

export function TutorialOverlay({ initialStep = 0, moduleOnly, onClose }: Props) {
  const projectRoot = useStore((s) => s.project.root)
  const layout = useStore((s) => s.layout)
  const toggleLeft = useStore((s) => s.toggleLeft)
  const toggleRight = useStore((s) => s.toggleRight)
  const togglePlan = useStore((s) => s.togglePlan)

  const hasProject = Boolean(projectRoot)
  const steps = getActiveSteps(hasProject, moduleOnly)

  function filteredIndexFromGlobal(globalIdx: number): number {
    const target = TUTORIAL_STEPS[globalIdx]
    if (!target) return 0
    const idx = steps.findIndex((s) => s.id === target.id)
    return idx >= 0 ? idx : 0
  }

  const [stepIdx, setStepIdx] = useState(() =>
    filteredIndexFromGlobal(initialStep),
  )
  const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null)
  const [cardPos, setCardPos] = useState<{ top: number; left: number } | null>(null)
  const [connector, setConnector] = useState<ConnectorLine | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const lang = getLanguage()

  const step = steps[stepIdx]
  const isFirst = stepIdx === 0
  const isLast = stepIdx === steps.length - 1

  const prepareStep = useCallback(
    (s: TutorialStep) => {
      if (!s.prepare) return
      const st = useStore.getState()
      if (s.prepare === 'ensure-files' && st.layout.leftCollapsed) toggleLeft()
      if (s.prepare === 'ensure-chat' && st.layout.rightCollapsed) toggleRight()
      if (s.prepare === 'ensure-panels') {
        if (st.layout.leftCollapsed) toggleLeft()
        if (st.layout.rightCollapsed) toggleRight()
      }
      if (s.prepare === 'ensure-plan') {
        if (st.layout.rightCollapsed) toggleRight()
        if (!st.layout.planVisible) togglePlan()
      }
    },
    [toggleLeft, toggleRight, togglePlan],
  )

  const measureTarget = useCallback(() => {
    if (!step?.target) {
      setSpotlight(null)
      setCardPos(null)
      return
    }
    const el = document.querySelector(step.target)
    if (!el) {
      setSpotlight(null)
      setCardPos(null)
      return
    }
    const rect = el.getBoundingClientRect()
    setSpotlight({
      top: rect.top - PADDING,
      left: rect.left - PADDING,
      width: rect.width + PADDING * 2,
      height: rect.height + PADDING * 2,
    })

    let top = rect.bottom + CARD_GAP
    let left = Math.max(16, rect.left)

    if (top + CARD_H_EST > window.innerHeight - 16) {
      top = rect.top - CARD_H_EST - CARD_GAP
    }
    if (top < 16) top = 16
    if (left + CARD_W > window.innerWidth - 16) {
      left = window.innerWidth - CARD_W - 16
    }
    setCardPos({ top, left })
    setConnector(null)
  }, [step])

  const updateConnector = useCallback(() => {
    if (!spotlight || !cardPos || !cardRef.current) {
      setConnector(null)
      return
    }
    const cr = cardRef.current.getBoundingClientRect()
    setConnector(
      computeConnector(
        { top: cr.top, left: cr.left, width: cr.width, height: cr.height },
        spotlight,
      ),
    )
  }, [spotlight, cardPos])

  useLayoutEffect(() => {
    if (!step) return
    prepareStep(step)
    const t = requestAnimationFrame(() => {
      measureTarget()
    })
    return () => cancelAnimationFrame(t)
  }, [step, prepareStep, measureTarget, layout.leftCollapsed, layout.rightCollapsed, layout.planVisible, projectRoot])

  useLayoutEffect(() => {
    if (!cardPos || !spotlight) return
    const t = requestAnimationFrame(() => updateConnector())
    return () => cancelAnimationFrame(t)
  }, [cardPos, spotlight, stepIdx, updateConnector])

  useEffect(() => {
    const onResize = () => {
      measureTarget()
      updateConnector()
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onResize, true)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onResize, true)
    }
  }, [measureTarget])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', handler, true)
    return () => document.removeEventListener('keydown', handler, true)
  }, [onClose])

  if (!step) return null

  function goNext() {
    if (isLast) {
      markTutorialCompleted()
      onClose()
      return
    }
    const next = stepIdx + 1
    const globalIdx = getStepIndexById(steps[next]?.id ?? '')
    saveTutorialProgress(globalIdx >= 0 ? globalIdx : next)
    setStepIdx(next)
  }

  function goPrev() {
    if (!isFirst) setStepIdx(stepIdx - 1)
  }

  function handleSkip() {
    const globalIdx = getStepIndexById(step.id)
    saveTutorialProgress(globalIdx >= 0 ? globalIdx : stepIdx)
    onClose()
  }

  const cardContent = (
    <div
      className={cn(
        'w-[min(380px,calc(100vw-32px))] rounded-xl border border-border-subtle',
        'bg-bg-elevated/95 backdrop-blur-xl shadow-2xl overflow-hidden',
      )}
      style={{
        boxShadow: '0 16px 48px rgba(0,0,0,0.4), 0 0 0 1px rgb(var(--accent) / 0.15)',
      }}
    >
      <div className="h-0.5 bg-gradient-to-r from-accent to-accent/20" />

      <div className="px-4 pt-4 pb-3">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-accent">
            {lang === 'en' ? 'Tutorial' : 'Обучение'}
          </span>
          <span className="text-[10px] text-fg-muted">
            {stepIdx + 1} / {steps.length}
          </span>
          <div className="flex-1" />
          <button
            type="button"
            onClick={handleSkip}
            className="text-fg-muted hover:text-fg p-1 rounded hover:bg-bg-subtle"
            aria-label={lang === 'en' ? 'Close' : 'Закрыть'}
          >
            <X size={14} />
          </button>
        </div>

        <h3 className="text-[15px] font-semibold text-fg leading-snug">
          {loc(step, 'title', lang)}
        </h3>
        <p className="mt-2 text-[12.5px] text-fg-muted leading-relaxed">
          {loc(step, 'body', lang)}
        </p>
        {step.hint && (
          <p className="mt-2 text-[11.5px] text-accent/90 italic border-l-2 border-accent/30 pl-2.5">
            {loc(step, 'hint', lang)}
          </p>
        )}
      </div>

      <div className="px-4 pb-3 flex gap-1">
        {steps.map((_, i) => (
          <div
            key={i}
            className="h-1 rounded-full transition-all duration-300"
            style={{
              width: i === stepIdx ? 24 : 6,
              background: i === stepIdx ? 'rgb(var(--accent))' : 'rgb(var(--border-subtle))',
            }}
          />
        ))}
      </div>

      <div className="px-4 pb-4 flex items-center gap-2">
        <button
          type="button"
          onClick={handleSkip}
          className="text-[11px] text-fg-muted hover:text-fg uppercase tracking-wider"
        >
          {lang === 'en' ? 'Skip' : 'Пропустить'}
        </button>
        <div className="flex-1" />
        {!isFirst && (
          <button
            type="button"
            onClick={goPrev}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] text-fg-muted hover:text-fg hover:bg-bg-subtle border border-border-subtle"
          >
            <ChevronLeft size={14} />
            {lang === 'en' ? 'Back' : 'Назад'}
          </button>
        )}
        <button
          type="button"
          onClick={goNext}
          className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg text-[12px] font-medium bg-accent text-accent-fg hover:brightness-110"
        >
          {isLast ? (lang === 'en' ? 'Finish' : 'Готово') : lang === 'en' ? 'Next' : 'Далее'}
          {!isLast && <ChevronRight size={14} />}
        </button>
      </div>
    </div>
  )

  return (
    <div className="fixed inset-0 z-[90] pointer-events-auto" aria-modal="true" role="dialog">
      {/* Dimmed backdrop with spotlight cutout */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none">
        <defs>
          <mask id="tutorial-spotlight-mask">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {spotlight && (
              <rect
                x={spotlight.left}
                y={spotlight.top}
                width={spotlight.width}
                height={spotlight.height}
                rx="8"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(0,0,0,0.72)"
          mask="url(#tutorial-spotlight-mask)"
        />
      </svg>

      {/* Connector arrow: card → spotlight */}
      {connector && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
          aria-hidden
        >
          <defs>
            <marker
              id="tutorial-arrowhead"
              markerWidth="8"
              markerHeight="8"
              refX="6"
              refY="4"
              orient="auto"
            >
              <path
                d="M 0 0 L 8 4 L 0 8 Z"
                fill="rgb(var(--accent))"
                fillOpacity="0.85"
              />
            </marker>
          </defs>
          <line
            x1={connector.x1}
            y1={connector.y1}
            x2={connector.x2}
            y2={connector.y2}
            stroke="rgb(var(--accent))"
            strokeWidth="1.5"
            strokeOpacity="0.65"
            strokeDasharray="5 4"
            markerEnd="url(#tutorial-arrowhead)"
          />
          <circle
            cx={connector.x2}
            cy={connector.y2}
            r="3"
            fill="rgb(var(--accent))"
            fillOpacity="0.9"
          />
        </svg>
      )}

      {/* Spotlight ring — мягкое дыхание border/glow */}
      {spotlight && (
        <div
          className="absolute pointer-events-none rounded-lg tutorial-spotlight-ring"
          style={{
            top: spotlight.top,
            left: spotlight.left,
            width: spotlight.width,
            height: spotlight.height,
            borderRadius: 8,
          }}
        />
      )}

      {/* Card: positioned near target or centered */}
      {step.target && cardPos ? (
        <div
          ref={cardRef}
          className="absolute pointer-events-auto animate-fade-in"
          style={{ top: cardPos.top, left: cardPos.left }}
        >
          {cardContent}
        </div>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-auto">
          <div className="relative max-w-md w-full animate-fade-in">
            <div className="absolute -top-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1 rounded-full bg-accent/15 border border-accent/25 text-accent text-[10px] font-medium uppercase tracking-wider">
              <Sparkles size={10} />
              Februus
            </div>
            {cardContent}
          </div>
        </div>
      )}
    </div>
  )
}
