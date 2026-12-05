/**
 * Модалка после политики: пройти обучение или пропустить.
 * Вкладка «Обучение» остаётся доступной в любом случае.
 */

import { GraduationCap, BookOpen, SkipForward } from 'lucide-react'
import { markTutorialSkipped, markTutorialStarted } from '../lib/appTutorial'
import { useLanguage, useTr } from '../lib/i18n'
import { cn } from '../utils'

interface Props {
  onStartTour: () => void
  onDismiss: () => void
}

export function TutorialConsentModal({ onStartTour, onDismiss }: Props) {
  const tr = useTr()
  const [lang] = useLanguage()

  function handleStart() {
    markTutorialStarted(0)
    onStartTour()
    onDismiss()
  }

  function handleSkip() {
    markTutorialSkipped()
    onDismiss()
  }

  const subtitle =
    lang === 'en'
      ? 'A quick interactive tour will show where every feature lives. You can skip and return anytime via the Tutorial tab.'
      : 'Краткий интерактивный тур покажет, где находится каждая функция. Можно пропустить и вернуться через вкладку «Обучение».'

  return (
    <div
      data-solid="true"
      className="fixed inset-0 z-[95] bg-black/70 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-fade-in"
    >
      <div
        data-solid-card="true"
        className="w-full max-w-lg flex flex-col bg-bg-elevated border border-border-subtle rounded-2xl overflow-hidden shadow-2xl"
        style={{
          boxShadow: '0 24px 80px rgba(0,0,0,0.45), 0 0 0 1px rgb(var(--accent) / 0.12)',
        }}
      >
        <div
          className="h-1 w-full shrink-0"
          style={{
            background: 'linear-gradient(90deg, rgb(var(--accent)), rgb(var(--accent) / 0.3))',
          }}
        />

        <div className="px-6 pt-8 pb-6 text-center">
          <div className="mx-auto mb-5 h-16 w-16 rounded-2xl flex items-center justify-center bg-gradient-to-br from-accent/30 to-accent/5 border border-accent/25 shadow-[0_0_32px_rgb(var(--accent)/0.2)]">
            <GraduationCap size={32} className="text-accent" strokeWidth={1.5} />
          </div>

          <h2 className="text-xl font-semibold text-fg tracking-tight">
            {tr('tutorial.consent.title')}
          </h2>
          <p className="mt-2 text-[13px] text-fg-muted leading-relaxed max-w-sm mx-auto">
            {subtitle}
          </p>
        </div>

        <div className="px-6 pb-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={handleStart}
            className={cn(
              'w-full flex items-center justify-center gap-2.5 px-4 py-3.5 rounded-xl',
              'bg-accent text-accent-fg font-medium text-[13px]',
              'hover:brightness-110 transition-all shadow-[0_4px_20px_rgb(var(--accent)/0.25)]',
            )}
          >
            <BookOpen size={16} />
            {tr('tutorial.consent.start')}
          </button>

          <button
            type="button"
            onClick={handleSkip}
            className={cn(
              'w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl',
              'border border-border-subtle text-fg-muted text-[13px]',
              'hover:text-fg hover:bg-bg-subtle transition-colors',
            )}
          >
            <SkipForward size={15} />
            {tr('tutorial.consent.skip')}
          </button>

          <p className="text-center text-[11px] text-fg-muted/70 mt-1">
            {tr('tutorial.consent.hint')}
          </p>
        </div>
      </div>
    </div>
  )
}
