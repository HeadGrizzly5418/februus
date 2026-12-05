/**
 * Секция прогрессии — XP, уровень, квесты, токены, рефералы.
 * Показывается в Настройках рядом с Аккаунтом.
 */
import { useState, useEffect } from 'react'
import { Trophy, Star, Zap, EyeOff, Eye, CheckCircle2, Circle, Sparkles, ChevronRight, Target, Coins, UserPlus, Copy, ExternalLink } from 'lucide-react'
import {
  getProgressionState,
  deriveProgress,
  getQuestsWithStatus,
  dismissQuest,
  undismissQuest,
  type QuestWithStatus,
  type DerivedProgress,
} from '../lib/progression/progressionStore'
import { useAuth } from '../lib/auth/AuthContext'
import type { QuestDifficulty } from '../lib/progression/quests'
import { cn } from '../utils'

function difficultyColor(d: QuestDifficulty) {
  switch (d) {
    case 'easy':   return 'text-emerald-400'
    case 'medium': return 'text-amber-400'
    case 'hard':   return 'text-orange-400'
    case 'epic':   return 'text-purple-400'
  }
}

function difficultyBg(d: QuestDifficulty) {
  switch (d) {
    case 'easy':   return 'bg-emerald-400/10 border-emerald-400/25'
    case 'medium': return 'bg-amber-400/10 border-amber-400/25'
    case 'hard':   return 'bg-orange-400/10 border-orange-400/25'
    case 'epic':   return 'bg-purple-400/10 border-purple-400/25'
  }
}

function difficultyLabel(d: QuestDifficulty) {
  switch (d) {
    case 'easy':   return 'Лёгкое'
    case 'medium': return 'Среднее'
    case 'hard':   return 'Сложное'
    case 'epic':   return 'Эпик'
  }
}

export function ProgressionSection() {
  const [tick, setTick] = useState(0)
  const auth = useAuth()
  const state = getProgressionState()
  const prog = deriveProgress(state)
  const quests = getQuestsWithStatus(state)
  const [expanded, setExpanded] = useState<string | null>(null)

  // Token balance & referral (fetched from server)
  const [tokenBalance, setTokenBalance] = useState<number | null>(null)
  const [tokenPerRequest] = useState(2)
  const [refCode, setRefCode] = useState('')
  const [refLink, setRefLink] = useState('')
  const [refInvites, setRefInvites] = useState(0)
  const [refClaimed, setRefClaimed] = useState(0)
  const [copyToast, setCopyToast] = useState(false)

  useEffect(() => {
    if (!auth?.session?.token) return
    const apiUrl = auth.config?.apiUrl || ''
    // Fetch token balance
    fetch(`${apiUrl}/api/user/tokens`, {
      headers: { Authorization: `Bearer ${auth.session.token}` },
    })
      .then((r) => r.json())
      .then((d) => { if (d.ok) setTokenBalance(d.balance) })
      .catch(() => {})
    // Fetch referral info
    fetch(`${apiUrl}/api/user/referral`, {
      headers: { Authorization: `Bearer ${auth.session.token}` },
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) {
          setRefCode(d.code)
          setRefLink(d.link)
          setRefInvites(d.totalInvites)
          setRefClaimed(d.claimedInvites)
        }
      })
      .catch(() => {})
  }, [auth?.session?.token, auth?.config?.apiUrl])

  function refresh() { setTick((t) => t + 1) }

  async function copyRefLink() {
    if (!refLink) return
    try {
      await navigator.clipboard.writeText(refLink)
    } catch {
      // fallback
      const ta = document.createElement('textarea')
      ta.value = refLink
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopyToast(true)
    setTimeout(() => setCopyToast(false), 2000)
  }

  return (
    <div className="rounded-lg border border-border-subtle bg-bg overflow-hidden">
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-border-subtle flex items-center gap-2">
        <Trophy size={14} className="text-amber-400 shrink-0" />
        <span className="text-[11px] uppercase tracking-wider text-fg-subtle">Прогрессия</span>
        <span className="ml-auto text-[10px] text-fg-subtle">
          {prog.completedCount}/{prog.totalQuests}
        </span>
      </div>

      {/* Token balance + referral — для авторизованных пользователей */}
      {auth?.session?.token && (
        <div className="px-3 py-3 border-b border-border-subtle space-y-3">
          {/* Token balance */}
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg flex items-center justify-center bg-blue-400/10 border border-blue-400/25">
              <Coins size={16} className="text-blue-400" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-baseline gap-1.5">
                <span className={cn(
                  'text-[15px] font-bold tabular-nums',
                  tokenBalance != null && tokenBalance <= 10 ? 'text-red-400' :
                  tokenBalance != null && tokenBalance <= 50 ? 'text-amber-400' : 'text-fg',
                )}>
                  {tokenBalance != null ? tokenBalance : '—'}
                </span>
                <span className="text-[11px] text-fg-muted">токенов</span>
              </div>
              <div className="text-[10px] text-fg-subtle">
                −{tokenPerRequest} токена за AI-запрос через Februus
              </div>
            </div>
            {tokenBalance != null && tokenBalance <= 10 && (
              <span className="text-[10px] text-red-400 bg-red-400/10 px-2 py-0.5 rounded-full font-medium">
                Мало!
              </span>
            )}
          </div>

          {/* Mini XP bar for token context */}
          <div className="h-1 rounded-full bg-bg-subtle overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-700 ease-out"
              style={{
                width: `${Math.min(((tokenBalance ?? 0) / 1000) * 100, 100)}%`,
                background: (tokenBalance ?? 0) <= 50
                  ? 'linear-gradient(90deg, #f87171, #ef4444)'
                  : 'linear-gradient(90deg, #60a5fa, #3b82f6, #6366f1)',
              }}
            />
          </div>

          {/* Referral */}
          <div className="flex items-center gap-2">
            <UserPlus size={12} className="text-fg-subtle shrink-0" />
            <span className="text-[10.5px] text-fg-muted flex-1">
              Рефералов: <b className="text-fg">{refInvites}</b> · зачислено: <b className="text-fg">{refClaimed}</b>
              {refInvites > 0 && <span className="text-emerald-400"> (+{refClaimed * 200} токенов)</span>}
            </span>
          </div>

          {/* Referral link + copy button */}
          {refCode && (
            <div className="flex items-center gap-1.5">
              <code className="flex-1 text-[10px] bg-bg-subtle px-2 py-1.5 rounded-md text-fg-muted truncate font-mono select-all">
                {refLink}
              </code>
              <button
                type="button"
                onClick={() => void copyRefLink()}
                className="shrink-0 p-1.5 rounded-md border border-border-subtle text-fg-muted hover:text-fg hover:bg-bg-subtle transition-colors relative"
                title="Копировать реферальную ссылку"
              >
                {copyToast ? <Copy size={11} className="text-emerald-400" /> : <Copy size={11} />}
              </button>
            </div>
          )}
          {copyToast && (
            <div className="text-[10px] text-emerald-400 animate-pulse">Скопировано!</div>
          )}
        </div>
      )}

      {/* XP & Level */}
      <div className="px-3 py-3 space-y-3 border-b border-border-subtle">
        {/* Level badge */}
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl flex items-center justify-center bg-gradient-to-br from-amber-400/25 to-amber-400/5 border border-amber-400/30 shadow-[0_0_16px_rgba(251,191,36,0.12)]">
            <Star size={20} className="text-amber-400" strokeWidth={1.5} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-fg">
              Уровень {prog.level} — {prog.levelTitle}
            </div>
            <div className="text-[11px] text-fg-muted">
              {prog.totalXp} XP всего
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[10px] text-fg-subtle">до LVL {prog.level + 1}</div>
            <div className="text-[11px] text-fg-muted tabular-nums">
              {prog.xpInLevel}/{prog.xpForNext} XP
            </div>
          </div>
        </div>

        {/* XP bar */}
        <div className="h-2 rounded-full bg-bg-subtle overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-700 ease-out"
            style={{
              width: `${Math.min(prog.pctToNext, 100)}%`,
              background: 'linear-gradient(90deg, #fbbf24, #f59e0b, #d97706)',
            }}
          />
        </div>
      </div>

      {/* Active quests */}
      <div className="px-3 py-2 space-y-1.5 max-h-[420px] overflow-y-auto">
        {quests
          .filter((q) => q.status !== 'dismissed')
          .map((q) => (
            <QuestCard
              key={q.id}
              quest={q}
              expanded={expanded === q.id}
              onToggle={() => setExpanded(expanded === q.id ? null : q.id)}
              onDismiss={() => { dismissQuest(q.id); refresh() }}
              onUndismiss={() => { undismissQuest(q.id); refresh() }}
            />
          ))}
      </div>

      {/* Dismissed toggle */}
      {quests.some((q) => q.status === 'dismissed') && (
        <div className="px-3 py-2 border-t border-border-subtle">
          <small className="text-[10.5px] text-fg-subtle">
            Скрыто: {quests.filter((q) => q.status === 'dismissed').length} квест(ов).
          </small>
        </div>
      )}
    </div>
  )
}

function QuestCard({
  quest,
  expanded,
  onToggle,
  onDismiss,
}: {
  quest: QuestWithStatus
  expanded: boolean
  onToggle: () => void
  onDismiss?: () => void
  onUndismiss?: () => void
}) {
  const done = quest.status === 'completed'
  return (
    <div
      className={cn(
        'rounded-xl border overflow-hidden transition-colors',
        done
          ? 'border-emerald-400/15 bg-emerald-400/3'
          : 'border-border-subtle bg-bg-elevated/40 hover:bg-bg-elevated/70',
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-start gap-3 px-3 py-2.5 text-left"
      >
        {/* Icon + status */}
        <div className="shrink-0 relative mt-0.5">
          <span className="text-lg">{quest.icon}</span>
          {done && (
            <CheckCircle2 size={11} className="absolute -bottom-0.5 -right-0.5 text-emerald-400 bg-bg rounded-full" />
          )}
        </div>

        {/* Content */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className={cn('text-[12.5px] font-medium', done ? 'text-emerald-300/70' : 'text-fg')}>
              {quest.title}
            </span>
            <span className={cn(
              'text-[9.5px] px-1.5 py-0.5 rounded-full border font-medium',
              difficultyColor(quest.difficulty),
              difficultyBg(quest.difficulty),
            )}>
              {difficultyLabel(quest.difficulty)}
            </span>
          </div>
          <div className={cn('text-[11px] mt-0.5 line-clamp-2', done ? 'text-fg-subtle' : 'text-fg-muted')}>
            {quest.description}
          </div>
          {/* XP reward */}
          <div className="flex items-center gap-3 mt-1.5">
            <span className="inline-flex items-center gap-1 text-[10.5px] text-amber-400/90 font-medium">
              <Zap size={10} />
              +{quest.xpReward} XP
            </span>
            {done && quest.completedAt && (
              <span className="text-[10px] text-fg-subtle">
                {new Date(quest.completedAt).toLocaleDateString('ru')}
              </span>
            )}
          </div>
        </div>

        <ChevronRight
          size={14}
          className={cn('text-fg-muted shrink-0 transition-transform mt-1', expanded && 'rotate-90')}
        />
      </button>

      {/* Expanded: steps + recommended provider + tips */}
      {expanded && (
        <div className="border-t border-border-subtle px-3 py-2.5 space-y-2.5 bg-bg/40">
          {/* Recommended provider */}
          {quest.recommendedProvider && !done && (
            <div className="px-2.5 py-2 rounded-lg border border-accent/15 bg-accent/5">
              <div className="text-[10px] uppercase tracking-wider text-accent mb-1 font-semibold">Рекомендация</div>
              <div className="text-[11px] text-fg-muted">
                <b className="text-accent">{quest.recommendedProvider.providerId === 'februus' ? 'Februus' : quest.recommendedProvider.providerId}</b>
                {' '}· модель <code className="font-mono text-[10.5px] text-fg">{quest.recommendedProvider.model}</code>
              </div>
              <div className="text-[10.5px] text-fg-subtle mt-0.5">{quest.recommendedProvider.reason}</div>
            </div>
          )}

          {/* Steps */}
          <div>
            <div className="text-[10px] uppercase tracking-wider text-fg-subtle mb-1.5 font-medium">Шаги</div>
            <ol className="space-y-1 pl-0 list-none">
              {quest.steps.map((step, i) => (
                <li key={i} className="flex items-start gap-2 text-[11px] text-fg-muted">
                  <span className="text-[10px] text-fg-subtle w-4 shrink-0 text-right">{i + 1}.</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          {/* Tips */}
          {quest.tips.length > 0 && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-fg-subtle mb-1.5 font-medium">Советы</div>
              <div className="space-y-1">
                {quest.tips.map((tip, i) => (
                  <div key={i} className="flex items-start gap-2 text-[10.5px] text-fg-subtle">
                    <span className="text-amber-400/70 shrink-0">💡</span>
                    <span>{tip}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Dismiss button */}
          {!done && onDismiss && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onDismiss() }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] text-fg-subtle hover:text-fg-muted border border-border-subtle hover:bg-bg-subtle transition-colors"
            >
              <EyeOff size={10} />
              Скрыть квест
            </button>
          )}
        </div>
      )}
    </div>
  )
}
