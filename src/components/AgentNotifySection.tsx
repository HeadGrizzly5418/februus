import { useState } from 'react'
import { Bell } from 'lucide-react'
import {
  loadAgentNotifySettings,
  saveAgentNotifySettings,
  type AgentNotifySettings,
} from '../lib/agentNotify'
import { ensureNotificationPermission, showOsNotification } from '../lib/osNotification'
import { useTr } from '../lib/i18n'

export function AgentNotifySection() {
  const tr = useTr()
  const [settings, setSettings] = useState<AgentNotifySettings>(() =>
    loadAgentNotifySettings(),
  )

  function update(patch: Partial<AgentNotifySettings>) {
    const next = { ...settings, ...patch }
    setSettings(next)
    saveAgentNotifySettings(next)
    if (next.enabled) void ensureNotificationPermission()
  }

  return (
    <div className="rounded-md border border-border-subtle bg-bg-elevated/40 p-3 space-y-2">
      <label className="flex items-start gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(e) => update({ enabled: e.target.checked })}
          className="mt-1"
        />
        <div className="flex-1">
          <div className="text-[12.5px] text-fg flex items-center gap-2">
            <Bell size={13} className="text-accent" />
            {tr('agentNotify.enabled')}
          </div>
          <div className="text-[11px] text-fg-muted">{tr('agentNotify.desc')}</div>
        </div>
      </label>

      {settings.enabled && (
        <div className="pl-6 space-y-2">
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => update({ soundEnabled: e.target.checked })}
              className="mt-0.5"
            />
            <span className="text-[11px] text-fg-muted">{tr('agentNotify.sound')}</span>
          </label>
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.onlyWhenUnfocused}
              onChange={(e) => update({ onlyWhenUnfocused: e.target.checked })}
              className="mt-0.5"
            />
            <span className="text-[11px] text-fg-muted">{tr('agentNotify.unfocusedOnly')}</span>
          </label>
          <button
            type="button"
            className="text-[11px] text-accent hover:underline"
            onClick={() => {
              void ensureNotificationPermission()
              void showOsNotification(
                'Februus · Тест',
                'Если видишь это — системные уведомления работают.',
              )
              void import('../lib/notificationSounds').then((m) => m.playVkMessageChime())
            }}
          >
            Проверить уведомление и звук
          </button>
        </div>
      )}
    </div>
  )
}
