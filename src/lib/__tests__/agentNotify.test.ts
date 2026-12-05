import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  loadAgentNotifySettings,
  DEFAULT_AGENT_NOTIFY_SETTINGS,
  shouldShowAgentOsNotification,
  shouldPlayAgentSound,
  trimAgentNotifySummary,
  notifyAgentFinished,
  agentNotifyTitles,
} from '../agentNotify'
import * as osNotification from '../osNotification'
import * as notificationSounds from '../notificationSounds'

describe('agentNotify settings', () => {
  it('defaults enabled with unfocused-only and vk sound', () => {
    expect(DEFAULT_AGENT_NOTIFY_SETTINGS.enabled).toBe(true)
    expect(DEFAULT_AGENT_NOTIFY_SETTINGS.onlyWhenUnfocused).toBe(true)
    expect(DEFAULT_AGENT_NOTIFY_SETTINGS.soundEnabled).toBe(true)
  })

  it('load returns defaults when storage empty', () => {
    const s = loadAgentNotifySettings()
    expect(s.enabled).toBe(true)
  })
})

describe('agentNotify logic', () => {
  const base = { ...DEFAULT_AGENT_NOTIFY_SETTINGS }

  it('shows OS notification always when onlyWhenUnfocused is off', () => {
    expect(
      shouldShowAgentOsNotification({ ...base, onlyWhenUnfocused: false }, true),
    ).toBe(true)
  })

  it('hides OS notification when window active and onlyWhenUnfocused', () => {
    expect(shouldShowAgentOsNotification(base, true)).toBe(false)
    expect(shouldShowAgentOsNotification(base, false)).toBe(true)
  })

  it('plays sound whenever soundEnabled, even when window focused', () => {
    expect(shouldPlayAgentSound(base)).toBe(true)
    expect(shouldPlayAgentSound({ ...base, soundEnabled: false })).toBe(false)
  })

  it('trims finish_task prefix from summary', () => {
    expect(trimAgentNotifySummary('[finish_task] Готово: auth module')).toBe('Готово: auth module')
  })

  it('titles cover plan build pentest', () => {
    expect(agentNotifyTitles('plan').title).toMatch(/Plan|План/)
    expect(agentNotifyTitles('build').title).toMatch(/Build/)
    expect(agentNotifyTitles('pentest').title).toMatch(/Pentest/)
  })
})

describe('notifyAgentFinished', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('calls showOsNotification when window inactive', async () => {
    vi.spyOn(osNotification, 'showOsNotification').mockResolvedValue(true)
    vi.spyOn(notificationSounds, 'playVkMessageChime').mockResolvedValue(undefined)
    vi.spyOn(window.februus!.window, 'isActive' as never).mockResolvedValue(false as never)

    const ok = await notifyAgentFinished({
      summary: 'Создан модуль auth',
      mode: 'build',
    })

    expect(ok).toBe(true)
    expect(osNotification.showOsNotification).toHaveBeenCalledWith(
      expect.stringContaining('Februus'),
      'Создан модуль auth',
    )
    expect(notificationSounds.playVkMessageChime).toHaveBeenCalled()
  })

  it('skips OS notification when window active and onlyWhenUnfocused', async () => {
    vi.spyOn(osNotification, 'showOsNotification').mockResolvedValue(true)
    vi.spyOn(notificationSounds, 'playVkMessageChime').mockResolvedValue(undefined)
    vi.spyOn(window.februus!.window, 'isActive' as never).mockResolvedValue(true as never)

    const ok = await notifyAgentFinished({
      summary: 'Done',
      mode: 'build',
    })

    expect(ok).toBe(false)
    expect(osNotification.showOsNotification).not.toHaveBeenCalled()
    expect(notificationSounds.playVkMessageChime).toHaveBeenCalled()
  })
})
