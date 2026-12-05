/**
 * Хаб обучения — вкладка «Обучение» в TitleBar.
 * Справка, интерактивный тур, продолжение с места остановки.
 */

import { useEffect, useState } from 'react'
import {
  GraduationCap,
  X,
  BookOpen,
  Play,
  RotateCcw,
  ExternalLink,
  ChevronRight,
  Eye,
  CheckCircle2,
} from 'lucide-react'
import { useStore } from '../store'
import { getGuideCategories } from '../lib/guideContent'
import {
  getTutorialProgress,
  getTutorialResumeStep,
  markTutorialHubOpened,
  markTutorialStarted,
  readTutorialRecord,
} from '../lib/appTutorial'
import { useLanguage, useT } from '../lib/i18n'
import { cn } from '../utils'

export interface TutorialStartOptions {
  fromStep?: number
  moduleOnly?: string
}

interface Props {
  open: boolean
  onClose: () => void
  onStartTour: (opts?: TutorialStartOptions) => void
}

export function TutorialHubModal({ open, onClose, onStartTour }: Props) {
  const t = useT()
  const [lang] = useLanguage()
  const projectRoot = useStore((s) => s.project.root)
  const categories = getGuideCategories(lang)
  const record = readTutorialRecord()
  const progress = getTutorialProgress(Boolean(projectRoot))
  const canResume =
    record?.decision === 'started' &&
    typeof record.lastStep === 'number' &&
    record.lastStep > 0 &&
    !progress.isCompleted

  const [expandedCat, setExpandedCat] = useState<string | null>(categories[0]?.id ?? null)

  useEffect(() => {
    if (open) markTutorialHubOpened()
  }, [open])

  if (!open) return null

  const progressLabel = progress.isCompleted
    ? t('tutorial.hub.progressDone')
    : t('tutorial.hub.progress')
        .replace('{done}', String(progress.done))
        .replace('{total}', String(progress.total))

  async function openGuideWindow(catId?: string, sectionId?: string) {
    await window.februus?.window?.openGuide?.(
      catId && sectionId ? { catId, sectionId } : undefined,
    )
  }

  function handleStartFull() {
    markTutorialStarted(0)
    onStartTour({ fromStep: 0 })
    onClose()
  }

  function handleResume() {
    const step = getTutorialResumeStep()
    markTutorialStarted(step)
    onStartTour({ fromStep: step })
    onClose()
  }

  function handleShowModule(moduleId: string) {
    markTutorialStarted(0)
    onStartTour({ moduleOnly: moduleId })
    onClose()
  }

  return (
    <div
      data-solid="true"
      className="fixed inset-0 z-[85] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        data-solid-card="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-bg-elevated border border-border-subtle rounded-2xl overflow-hidden shadow-2xl"
      >
        <header className="flex items-center gap-3 px-5 py-4 border-b border-border-subtle shrink-0">
          <div className="h-10 w-10 rounded-xl flex items-center justify-center bg-accent/15 border border-accent/25">
            <GraduationCap size={20} className="text-accent" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold text-fg">{t('tutorial.hub.title')}</h2>
              {progress.isCompleted && (
                <CheckCircle2 size={16} className="text-accent shrink-0" aria-hidden />
              )}
            </div>
            <p className="text-[12px] text-fg-muted mt-0.5">{t('tutorial.hub.subtitle')}</p>
            {progress.total > 0 && (
              <p className="text-[11px] text-fg-muted/80 mt-1">{progressLabel}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-fg-muted hover:text-fg p-1.5 rounded-lg hover:bg-bg-subtle"
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto min-h-0">
          {/* Quick actions */}
          <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5 border-b border-border-subtle bg-bg/50">
            <button
              type="button"
              onClick={handleStartFull}
              className={cn(
                'flex flex-col items-start gap-2 p-3.5 rounded-xl border border-accent/25',
                'bg-accent/8 hover:bg-accent/15 transition-colors text-left group',
              )}
            >
              <Play size={18} className="text-accent" />
              <span className="text-[13px] font-medium text-fg">{t('tutorial.hub.startTour')}</span>
              <span className="text-[11px] text-fg-muted leading-snug">
                {t('tutorial.hub.startTourHint')}
              </span>
            </button>

            {canResume && (
              <button
                type="button"
                onClick={handleResume}
                className={cn(
                  'flex flex-col items-start gap-2 p-3.5 rounded-xl border border-border-subtle',
                  'bg-bg-subtle/50 hover:bg-bg-subtle transition-colors text-left',
                )}
              >
                <RotateCcw size={18} className="text-fg-muted" />
                <span className="text-[13px] font-medium text-fg">{t('tutorial.hub.resume')}</span>
                <span className="text-[11px] text-fg-muted leading-snug">
                  {t('tutorial.hub.resumeHint')}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void openGuideWindow()}
              className={cn(
                'flex flex-col items-start gap-2 p-3.5 rounded-xl border border-border-subtle',
                'bg-bg-subtle/50 hover:bg-bg-subtle transition-colors text-left',
                !canResume && 'sm:col-span-2',
              )}
            >
              <BookOpen size={18} className="text-fg-muted" />
              <span className="text-[13px] font-medium text-fg flex items-center gap-1.5">
                {t('tutorial.hub.openGuide')}
                <ExternalLink size={12} className="text-fg-muted" />
              </span>
              <span className="text-[11px] text-fg-muted leading-snug">
                {t('tutorial.hub.openGuideHint')}
              </span>
            </button>
          </div>

          {/* Category overview */}
          <div className="p-4 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-fg-muted px-1 mb-3">
              {t('tutorial.hub.categories')}
            </p>
            {categories.map((cat) => {
              const expanded = expandedCat === cat.id
              return (
                <div
                  key={cat.id}
                  className="rounded-xl border border-border-subtle overflow-hidden bg-bg/30"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedCat(expanded ? null : cat.id)}
                    className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-bg-subtle/50 transition-colors"
                  >
                    <span className="text-lg shrink-0">{cat.icon}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium text-fg">{cat.title}</div>
                      <div className="text-[11px] text-fg-muted truncate">{cat.description}</div>
                    </div>
                    <ChevronRight
                      size={14}
                      className={cn(
                        'text-fg-muted shrink-0 transition-transform',
                        expanded && 'rotate-90',
                      )}
                    />
                  </button>
                  {expanded && (
                    <div className="border-t border-border-subtle px-4 py-2 space-y-1">
                      {cat.sections.map((sec) => (
                        <div
                          key={sec.id}
                          className="flex items-center justify-between gap-2 py-2 px-2 rounded-lg hover:bg-bg-subtle/40"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] text-fg">{sec.title}</div>
                            <div className="text-[10.5px] text-fg-muted truncate">{sec.summary}</div>
                          </div>
                          {sec.tourModule && (
                            <div className="shrink-0 flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void openGuideWindow(cat.id, sec.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] text-fg-muted hover:text-fg border border-border-subtle hover:bg-bg-subtle transition-colors"
                                title={t('tutorial.hub.readHint')}
                              >
                                <BookOpen size={10} />
                                {t('tutorial.hub.read')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleShowModule(sec.tourModule!)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-accent-fg bg-accent/90 hover:brightness-110 transition-all"
                                title={t('tutorial.hub.showHint')}
                              >
                                <Eye size={10} />
                                {t('tutorial.hub.show')}
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
