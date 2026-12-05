import { useStore } from '../store'
import { effectiveTotalContext, totalConversationTokens } from '../contextBuilder'
import { cn } from '../utils'

interface Props {
  size?: number
  className?: string
}

export function ContextMeter({ size = 22, className }: Props) {
  // v0.9.1 — узкие селекторы.
  const conversations = useStore((s) => s.conversations)
  const activeConversationId = useStore((s) => s.activeConversationId)
  const providers = useStore((s) => s.providers)
  const activeProviderId = useStore((s) => s.activeProviderId)
  const conv = conversations.find((c) => c.id === activeConversationId)
  const provider = providers.find((p) => p.id === activeProviderId)
  if (!provider) return null

  const total = effectiveTotalContext(provider)
  const used = conv ? totalConversationTokens(conv) : 0
  const pct = total > 0 ? Math.min(1, used / total) : 0

  let tone: 'ok' | 'warn' | 'bad' = 'ok'
  if (pct >= 0.85) tone = 'bad'
  else if (pct >= 0.6) tone = 'warn'

  const stroke =
    tone === 'bad' ? '#ef4444' : tone === 'warn' ? '#f59e0b' : '#34d399'

  const r = (size - 4) / 2
  const c = 2 * Math.PI * r
  const dash = c * pct
  const summarized = (conv?.summarizedUpTo ?? 0) > 0

  const tooltip = `Контекст: ${formatNum(used)} / ${formatNum(total)} токенов (${Math.round(
    pct * 100,
  )}%)${summarized ? ' · старые сообщения сжаты в память' : ''}`

  return (
    <div
      className={cn('relative inline-flex items-center justify-center shrink-0', className)}
      title={tooltip}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#26262c"
          strokeWidth={2}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={stroke}
          strokeWidth={2}
          strokeDasharray={`${dash} ${c}`}
          strokeLinecap="round"
          style={{ transition: 'stroke-dasharray 0.3s ease' }}
        />
      </svg>
      <span
        className="absolute text-[8.5px] font-semibold tabular-nums"
        style={{ color: stroke }}
      >
        {Math.round(pct * 100)}
      </span>
      {summarized && (
        <span
          className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-accent"
          aria-hidden
        />
      )}
    </div>
  )
}

function formatNum(n: number): string {
  if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k'
  return String(n)
}
