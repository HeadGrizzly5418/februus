/**
 * Рендер разделов политики (общий для gate-модалки и welcome-карточки).
 */

import { getLegalPolicySections, type LegalPolicyLocale } from '../lib/legalPolicyContent'
import { cn } from '../utils'

interface Props {
  locale: LegalPolicyLocale
  compact?: boolean
  className?: string
}

export function LegalPolicyBody({ locale, compact, className }: Props) {
  const sections = getLegalPolicySections(locale)

  return (
    <div className={cn('space-y-4', className)}>
      {sections.map((section) => (
        <section key={section.title}>
          <h3
            className={cn(
              'font-semibold text-fg mb-1.5',
              compact ? 'text-[12px]' : 'text-[13px]',
            )}
          >
            {section.title}
          </h3>
          <div className="space-y-2">
            {section.paragraphs.map((p, i) => (
              <p
                key={i}
                className={cn(
                  'text-fg-muted leading-relaxed',
                  compact ? 'text-[11.5px]' : 'text-[12.5px]',
                )}
              >
                {p}
              </p>
            ))}
            {section.bullets && (
              <ul className="space-y-1.5 pl-1">
                {section.bullets.map((b, i) => (
                  <li
                    key={i}
                    className={cn(
                      'flex gap-2 text-fg-muted leading-relaxed',
                      compact ? 'text-[11.5px]' : 'text-[12.5px]',
                    )}
                  >
                    <span className="text-accent shrink-0 mt-0.5">•</span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ))}
    </div>
  )
}
