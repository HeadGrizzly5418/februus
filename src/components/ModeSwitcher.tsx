import { MessageCircle, ListChecks, Hammer, ShieldAlert } from 'lucide-react'
import { useStore } from '../store'
import { MODE_META } from '../modes'
import type { AgentMode } from '../types'
import { cn } from '../utils'
import { useT } from '../lib/i18n'

const ICONS: Record<AgentMode, JSX.Element> = {
  chat: <MessageCircle size={12} />,
  plan: <ListChecks size={12} />,
  build: <Hammer size={12} />,
  pentest: <ShieldAlert size={12} />,
}

export function ModeSwitcher() {
  const agentMode = useStore((s) => s.agentMode)
  const fullModeActive = useStore((s) => s.fullModeActive)
  const setAgentMode = useStore((s) => s.setAgentMode)
  const t = useT()
  const modes: AgentMode[] = ['chat', 'plan', 'build', 'pentest']

  return (
    <div className="inline-flex items-center gap-1 shrink-0">
    <div
      className="inline-flex items-center bg-bg-elevated border border-border-subtle rounded-md p-0.5"
      data-tutorial="mode-switcher"
    >
      {modes.map((m) => {
        const active = m === agentMode
        return (
          <button
            key={m}
            onClick={() => setAgentMode(m)}
            title={t(`mode.${m}.hint` as const)}
            className={cn(
              'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors',
              active ? 'bg-bg-subtle text-fg' : 'text-fg-muted hover:text-fg',
            )}
            style={active ? { boxShadow: `inset 0 0 0 1px ${MODE_META[m].color}55` } : undefined}
          >
            <span style={{ color: MODE_META[m].color }}>{ICONS[m]}</span>
            {t(`mode.${m}.label` as const)}
          </button>
        )
      })}
    </div>
    {fullModeActive ? (
      <span
        title="Режим бога — промпт из v4.md. /exit — выход."
        className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-amber-500/15 text-amber-400 border border-amber-500/30"
      >
        бог
      </span>
    ) : null}
    </div>
  )
}
