/**
 * Экран приветствия (Cursor / Kiro style): первый запуск, нет открытого
 * проекта, или новое окно (`?welcome=1`).
 */

import { useMemo, type ReactNode } from 'react'
import {
  FolderOpen,
  FolderPlus,
  Sparkles,
  Settings,
  CopyPlus,
  Clock,
  X,
} from 'lucide-react'
import { useStore } from '../store'
import { useTr } from '../lib/i18n'
import { projectFolderLabel } from '../lib/recentProjects'
import { LegalPolicyWelcomeCard } from './LegalPolicyWelcomeCard'
import { cn } from '../utils'

interface Props {
  onOpenSettings: () => void
  onNewProject: () => void
}

export function WelcomeScreen({ onOpenSettings, onNewProject }: Props) {
  const tr = useTr()
  const recent = useStore((s) => s.recentProjectRoots)
  const openProjectFromDisk = useStore((s) => s.openProjectFromDisk)
  const openRecentProject = useStore((s) => s.openRecentProject)
  const removeRecentProject = useStore((s) => s.removeRecentProject)

  const recentRows = useMemo(
    () =>
      recent.map((root) => ({
        root,
        label: projectFolderLabel(root),
      })),
    [recent],
  )

  async function openNewWindow() {
    await window.februus.window.newWindow?.()
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center relative overflow-hidden bg-bg">
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          background:
            'radial-gradient(ellipse 80% 60% at 50% 0%, rgb(var(--accent) / 0.12), transparent 70%)',
        }}
      />

      <div className="relative z-10 w-full max-w-2xl px-6 py-10">
        <div className="flex items-center gap-3 mb-2">
          <div className="h-11 w-11 rounded-xl flex items-center justify-center bg-gradient-to-br from-accent/35 to-accent/10 border border-accent/30 shadow-[0_0_24px_rgb(var(--accent)/0.15)]">
            <Sparkles size={22} className="text-accent" strokeWidth={1.6} />
          </div>
          <div>
            <h1
              className="text-3xl font-bold tracking-[0.08em] text-fg leading-none"
              style={{ fontFamily: "'Bebas Neue', 'Oswald', sans-serif" }}
            >
              FEBRUUS
            </h1>
            <p className="text-[12px] text-fg-muted mt-1">{tr('welcome.tagline')}</p>
          </div>
        </div>

        <div className="mt-8 rounded-2xl border border-border-subtle bg-bg-elevated/80 backdrop-blur-sm shadow-xl overflow-hidden">
          <div className="p-5 flex flex-col sm:flex-row gap-3 border-b border-border-subtle">
            <button
              type="button"
              data-tutorial="welcome-open"
              onClick={() => void openProjectFromDisk()}
              className={cn(
                'flex-1 flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl',
                'bg-accent text-accent-fg font-medium text-[13px]',
                'hover:opacity-90 transition-opacity',
              )}
            >
              <FolderOpen size={18} strokeWidth={1.8} />
              {tr('welcome.openFolder')}
            </button>
            <button
              type="button"
              onClick={onNewProject}
              className={cn(
                'flex-1 flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl',
                'bg-bg border border-border-subtle text-fg font-medium text-[13px]',
                'hover:bg-bg-elevated transition-colors',
              )}
            >
              <FolderPlus size={18} strokeWidth={1.8} />
              {tr('welcome.newProject')}
            </button>
          </div>

          {recentRows.length > 0 && (
            <div className="p-4">
              <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-fg-subtle mb-3 px-1">
                <Clock size={12} />
                {tr('welcome.recent')}
              </div>
              <ul className="space-y-1 max-h-[220px] overflow-y-auto">
                {recentRows.map(({ root, label }) => (
                  <li key={root}>
                    <div className="group flex items-center gap-1 rounded-lg hover:bg-bg-elevated transition-colors">
                      <button
                        type="button"
                        onClick={() => void openRecentProject(root)}
                        className="flex-1 min-w-0 text-left px-3 py-2.5 flex flex-col gap-0.5"
                      >
                        <span className="text-[13px] font-medium text-fg truncate">
                          {label}
                        </span>
                        <span className="text-[11px] text-fg-subtle truncate" title={root}>
                          {root}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeRecentProject(root)}
                        className="shrink-0 p-2 mr-1 rounded-md opacity-0 group-hover:opacity-100 text-fg-subtle hover:text-fg hover:bg-bg transition-all"
                        title={tr('welcome.removeRecent')}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {recentRows.length === 0 && (
            <p className="px-5 py-4 text-[12px] text-fg-subtle border-t border-border-subtle">
              {tr('welcome.noRecent')}
            </p>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <WelcomeChip
            icon={<CopyPlus size={14} />}
            label={tr('welcome.newWindow')}
            onClick={() => void openNewWindow()}
          />
          <WelcomeChip
            icon={<Settings size={14} />}
            label={tr('welcome.settings')}
            onClick={onOpenSettings}
          />
        </div>

        <p className="mt-6 text-center text-[11px] text-fg-subtle max-w-md mx-auto">
          {tr('welcome.hint')}
        </p>

        <LegalPolicyWelcomeCard />
      </div>
    </div>
  )
}

function WelcomeChip({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px]',
        'border border-border-subtle text-fg-muted hover:text-fg hover:bg-bg-elevated transition-colors',
      )}
    >
      {icon}
      {label}
    </button>
  )
}
