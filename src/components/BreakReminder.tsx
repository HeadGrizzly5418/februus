/**
 * BreakReminder — пара компонентов:
 *  - <BreakReminderHost/> монтируется один раз; стартует/останавливает движок
 *    по флагу `flags.breakReminder`, показывает уведомление-карточку поверх
 *    приложения когда engine эмитит событие break.
 *  - <BreakReminderSection/> — раздел в Settings: тоггл, параметры (длительность
 *    рабочего цикла, перерыва, idle-порог), 7-дневный график и кнопка
 *    «Сделать перерыв сейчас».
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Coffee, X, Clock, BarChart3, Volume2, VolumeX, Bell } from 'lucide-react'
import { useStore } from '../store'
import {
  breakEngine,
  loadBreakSettings,
  saveBreakSettings,
  getLast7Days,
  getTodaySeconds,
  showBreakNotification,
  ensureBreakNotificationPermission,
  type BreakSettings,
} from '../lib/breakReminder'
import { cn } from '../utils'

// ---------------------------------------------------------------------------
// Host — runs the engine and renders pop-up notifications.
// ---------------------------------------------------------------------------

export function BreakReminderHost() {
  const enabled = useStore((s) => s.flags.breakReminder)
  const [activeNotice, setActiveNotice] = useState(false)
  const settingsRef = useRef(loadBreakSettings())

  useEffect(() => {
    const onTick = () => {
      settingsRef.current = breakEngine.getSettings()
    }
    return breakEngine.onTick(onTick)
  }, [])

  useEffect(() => {
    if (!enabled) return
    void ensureBreakNotificationPermission()
  }, [enabled])

  useEffect(() => {
    if (enabled) breakEngine.start()
    else breakEngine.stop()
    return () => breakEngine.stop()
  }, [enabled])

  const onBreak = useCallback(() => {
    const settings = settingsRef.current
    setActiveNotice(true)
    if (settings.soundEnabled) void import('../lib/notificationSounds').then((m) => m.playBreakChime())
    void showBreakNotification(
      'Februus · Время отдохнуть',
      `Ты работал ${settings.workIntervalMin} минут. Сделай ${settings.breakDurationMin}-минутный перерыв.`,
    )
  }, [])

  useEffect(() => {
    if (!enabled) return
    return breakEngine.onBreak(onBreak)
  }, [enabled, onBreak])

  if (!enabled || !activeNotice) return null

  const settings = settingsRef.current

  return (
    <div className="fixed bottom-4 right-4 z-[9998] w-[340px] animate-fade-in">
      <div className="rounded-xl border border-accent/40 bg-bg-elevated/98 backdrop-blur shadow-2xl overflow-hidden">
        <div
          className="px-4 py-3 flex items-center gap-2"
          style={{ background: 'linear-gradient(90deg, rgb(var(--accent) / 0.18), transparent)' }}
        >
          <div className="h-9 w-9 rounded-full bg-accent/20 inline-flex items-center justify-center text-accent">
            <Coffee size={18} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold text-fg">Время отдохнуть</div>
            <div className="text-[11px] text-fg-muted">
              Ты работал {settings.workIntervalMin} мин. без длительной паузы.
            </div>
          </div>
          <button
            onClick={() => setActiveNotice(false)}
            className="text-fg-subtle hover:text-fg p-1 rounded hover:bg-bg-subtle"
            title="Закрыть"
          >
            <X size={14} />
          </button>
        </div>
        <div className="px-4 py-3 space-y-2 text-[12px] text-fg-muted">
          <div>
            Сделай {settings.breakDurationMin}-минутный перерыв: встань,
            попей воды, посмотри в окно. Глаза и спина скажут спасибо.
          </div>
          <div className="flex gap-2 pt-1">
            <button
              onClick={() => {
                breakEngine.resetCumulative()
                setActiveNotice(false)
              }}
              className="flex-1 px-3 py-1.5 rounded-md bg-accent text-white text-[12px] hover:bg-accent-hover"
            >
              Хорошо, отдыхаю
            </button>
            <button
              onClick={() => {
                breakEngine.snooze(5)
                setActiveNotice(false)
              }}
              className="px-3 py-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-bg-subtle text-[12px]"
            >
              Через 5 мин
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Settings — toggle + parameters + 7-day chart.
// ---------------------------------------------------------------------------

export function BreakReminderSection() {
  const enabled = useStore((s) => s.flags.breakReminder)
  const setSubsystemFlag = useStore((s) => s.setSubsystemFlag)
  const [settings, setSettings] = useState<BreakSettings>(() => loadBreakSettings())
  const [, force] = useState(0)

  useEffect(() => {
    if (!enabled) return
    void ensureBreakNotificationPermission()
    return breakEngine.onTick(() => force((n) => n + 1))
  }, [enabled])

  function update(patch: Partial<BreakSettings>) {
    const next = { ...settings, ...patch }
    setSettings(next)
    saveBreakSettings(next)
    breakEngine.refreshSettings()
  }

  const days = useMemo(() => getLast7Days(), [enabled, settings])
  const max = Math.max(60 * 60, ...days.map((d) => d.seconds))
  const todaySec = getTodaySeconds()
  const workSec = breakEngine.getCumulativeSec()
  const snoozeSec = breakEngine.getSnoozeRemainingSec()

  return (
    <div className="rounded-md border border-border-subtle bg-bg-elevated/40 p-3 space-y-3">
      <label className="flex items-start gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            const on = e.target.checked
            setSubsystemFlag('breakReminder', on)
            if (on) void ensureBreakNotificationPermission()
          }}
          className="mt-1"
        />
        <div className="flex-1">
          <div className="text-[12.5px] text-fg flex items-center gap-2">
            <Coffee size={13} className="text-accent" />
            Умные напоминания об отдыхе
          </div>
          <div className="text-[11px] text-fg-muted">
            Отслеживает активность в окне Februus (мышь, клавиатура). Если отходишь
            дольше idle-порога — счётчик паузится. После N минут активной работы —
            карточка в углу и системное уведомление.
          </div>
        </div>
      </label>

      {enabled && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <NumField
              label="Работа"
              suffix="мин"
              value={settings.workIntervalMin}
              min={5}
              max={180}
              onChange={(v) => update({ workIntervalMin: v })}
            />
            <NumField
              label="Перерыв"
              suffix="мин"
              value={settings.breakDurationMin}
              min={1}
              max={60}
              onChange={(v) => update({ breakDurationMin: v })}
            />
            <NumField
              label="Idle"
              suffix="сек"
              value={settings.idleThresholdSec}
              min={15}
              max={300}
              onChange={(v) => update({ idleThresholdSec: v })}
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer text-[12px] text-fg-muted">
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => update({ soundEnabled: e.target.checked })}
            />
            {settings.soundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
            Звук уведомления
          </label>

          <div className="text-[11px] text-fg-subtle">
            {snoozeSec > 0
              ? `Отложено: напоминание через ${formatHm(snoozeSec)}`
              : `До напоминания: ~${formatHm(Math.max(0, settings.workIntervalMin * 60 - workSec))} активной работы`}
          </div>

          <div className="rounded-md border border-border-subtle bg-bg p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-[11px] uppercase tracking-wider text-fg-subtle inline-flex items-center gap-1.5">
                <BarChart3 size={11} />
                Активность за 7 дней
              </div>
              <div className="text-[11px] text-fg-muted inline-flex items-center gap-1">
                <Clock size={11} />
                сегодня {formatHm(todaySec)}
              </div>
            </div>
            <div className="flex items-end gap-1.5 h-20">
              {days.map((d, i) => {
                const pct = d.seconds / max
                const isToday = i === days.length - 1
                return (
                  <div key={d.date} className="flex-1 flex flex-col items-center gap-1">
                    <div
                      className={cn(
                        'w-full rounded-t transition-all',
                        isToday ? 'bg-accent' : 'bg-accent/40',
                      )}
                      style={{ height: `${Math.max(2, pct * 100)}%` }}
                      title={`${d.date}: ${formatHm(d.seconds)}`}
                    />
                    <span
                      className={cn(
                        'text-[10px] font-mono',
                        isToday ? 'text-accent font-bold' : 'text-fg-subtle',
                      )}
                    >
                      {d.label}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => breakEngine.resetCumulative()}
              className="flex-1 min-w-[120px] px-2.5 py-1.5 rounded text-[11.5px] text-fg-muted hover:text-fg hover:bg-bg-subtle border border-border-subtle"
            >
              Сбросить таймер
            </button>
            <button
              type="button"
              onClick={() => {
                breakEngine.triggerTestBreak()
              }}
              className="flex-1 min-w-[120px] px-2.5 py-1.5 rounded text-[11.5px] text-accent hover:bg-accent/10 border border-accent/30 inline-flex items-center justify-center gap-1"
            >
              <Bell size={11} />
              Проверить уведомление
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function NumField({
  label,
  value,
  min,
  max,
  suffix,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  suffix: string
  onChange: (v: number) => void
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10.5px] text-fg-subtle uppercase tracking-wider">{label}</span>
      <div className="relative">
        <input
          type="number"
          value={value}
          min={min}
          max={max}
          onChange={(e) => {
            const v = Math.max(min, Math.min(max, Number(e.target.value) || min))
            onChange(v)
          }}
          className="w-full pl-2 pr-9 py-1 text-[12px] bg-bg-elevated border border-border-subtle rounded outline-none focus:border-accent/50 text-fg"
        />
        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10.5px] text-fg-subtle pointer-events-none">
          {suffix}
        </span>
      </div>
    </label>
  )
}

function formatHm(sec: number): string {
  if (sec < 60) return `${sec} с`
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (h === 0) return `${m} мин`
  return `${h} ч ${m} мин`
}

