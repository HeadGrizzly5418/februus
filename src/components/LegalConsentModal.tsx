/**
 * Модалка политики — режим gate (первый запуск) или view (просмотр с welcome).
 */

import { useState } from 'react'
import { Scale, X } from 'lucide-react'
import { acceptLegalConsent } from '../lib/legalConsent'
import { useLanguage, useTr } from '../lib/i18n'
import { LegalPolicyBody } from './LegalPolicyBody'
import { cn } from '../utils'

interface Props {
  mode: 'gate' | 'view'
  open: boolean
  onAccept?: () => void
  onClose?: () => void
}

export function LegalConsentModal({ mode, open, onAccept, onClose }: Props) {
  const tr = useTr()
  const [language] = useLanguage()
  const locale = language === 'en' ? 'en' : 'ru'
  const [checked, setChecked] = useState(false)
  const isGate = mode === 'gate'

  if (!open) return null

  function handleAccept() {
    if (isGate && !checked) return
    acceptLegalConsent()
    onAccept?.()
    if (!isGate) onClose?.()
  }

  function handleDecline() {
    window.februus?.window?.close?.()
  }

  return (
    <div
      data-solid="true"
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 animate-fade-in"
      onClick={isGate ? undefined : onClose}
    >
      <div
        data-solid-card="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92vh] flex flex-col bg-bg-elevated border border-border-subtle rounded-xl overflow-hidden shadow-2xl"
      >
        <header className="flex items-start gap-3 px-5 py-4 border-b border-border-subtle bg-bg shrink-0">
          <div className="shrink-0 h-10 w-10 rounded-lg flex items-center justify-center bg-accent/15 border border-accent/25">
            <Scale size={20} className="text-accent" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-[15px] font-semibold text-fg">{tr('legal.title')}</h2>
            <p className="text-[12px] text-fg-muted mt-0.5 leading-relaxed">{tr('legal.subtitle')}</p>
          </div>
          {!isGate && (
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 text-fg-muted hover:text-fg p-1 rounded hover:bg-bg-subtle"
              aria-label={tr('legal.close')}
            >
              <X size={16} />
            </button>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 min-h-0">
          <LegalPolicyBody locale={locale} />
        </div>

        <footer className="shrink-0 border-t border-border-subtle px-5 py-4 space-y-3 bg-bg">
          {isGate && (
            <label className="flex items-start gap-3 cursor-pointer group">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border-subtle accent-accent shrink-0"
              />
              <span className="text-[12px] text-fg-muted leading-relaxed group-hover:text-fg transition-colors">
                {tr('legal.checkbox')}
              </span>
            </label>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            {isGate && (
              <button
                type="button"
                onClick={handleDecline}
                className="px-4 py-2.5 rounded-lg text-[12px] border border-border-subtle text-fg-muted hover:text-fg hover:bg-bg-subtle transition-colors"
              >
                {tr('legal.decline')}
              </button>
            )}
            {isGate ? (
              <button
                type="button"
                disabled={!checked}
                onClick={handleAccept}
                className={cn(
                  'px-4 py-2.5 rounded-lg text-[12px] font-semibold transition-all',
                  checked
                    ? 'bg-accent text-accent-fg hover:opacity-90'
                    : 'bg-bg-subtle text-fg-subtle cursor-not-allowed opacity-60',
                )}
              >
                {tr('legal.accept')}
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-lg text-[12px] font-medium bg-bg border border-border-subtle hover:bg-bg-elevated transition-colors"
              >
                {tr('legal.close')}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}
