/**
 * Краткий блок политики на экране приветствия + кнопка полного текста.
 */

import { useState } from 'react'
import { Scale, ChevronDown, ChevronUp, FileText } from 'lucide-react'
import { useLanguage, useTr } from '../lib/i18n'
import { LegalPolicyBody } from './LegalPolicyBody'
import { LegalConsentModal } from './LegalConsentModal'
import { cn } from '../utils'

export function LegalPolicyWelcomeCard() {
  const tr = useTr()
  const [language] = useLanguage()
  const locale = language === 'en' ? 'en' : 'ru'
  const [expanded, setExpanded] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)

  return (
    <>
      <div className="mt-6 w-full max-w-2xl rounded-xl border border-border-subtle bg-bg-elevated/60 overflow-hidden">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-bg-elevated/80 transition-colors"
        >
          <div className="shrink-0 h-8 w-8 rounded-lg flex items-center justify-center bg-accent/10 border border-accent/20">
            <Scale size={15} className="text-accent" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[12px] font-semibold text-fg">{tr('legal.welcomeTitle')}</div>
            <div className="text-[11px] text-fg-subtle mt-0.5 line-clamp-2">{tr('legal.welcomeSummary')}</div>
          </div>
          {expanded ? (
            <ChevronUp size={16} className="text-fg-subtle shrink-0" />
          ) : (
            <ChevronDown size={16} className="text-fg-subtle shrink-0" />
          )}
        </button>

        <div
          className={cn(
            'grid transition-[grid-template-rows] duration-200 ease-out',
            expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
          )}
        >
          <div className="overflow-hidden">
            <div className="px-4 pb-4 pt-0 border-t border-border-subtle/80 max-h-[280px] overflow-y-auto">
              <LegalPolicyBody locale={locale} compact className="pt-3" />
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-accent hover:underline"
              >
                <FileText size={12} />
                {tr('legal.openFull')}
              </button>
            </div>
          </div>
        </div>
      </div>

      <LegalConsentModal mode="view" open={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  )
}
