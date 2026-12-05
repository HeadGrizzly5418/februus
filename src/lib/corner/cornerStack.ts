/**
 * Corner_Stack — координация floating-плееров в нижнем-левом углу.
 *
 * Сейчас в углу могут одновременно стоять:
 *   - `MiniPlayer` (системный медиа-плеер, flags.miniPlayer);
 *   - `MbAudioPlayerCard` (встроенный KSLV NOH плейлист в теме mb-samurai).
 *
 * Чтобы они не перекрывали друг друга, оба сообщают своё состояние и
 * ширину сюда. Каждый компонент:
 *
 *   1. при mount — `register(slotId, { width, collapsed })`;
 *   2. при unmount — `unregister(slotId)`;
 *   3. при collapse/expand — `update(slotId, { width, collapsed })`;
 *   4. через `useCornerOffset(slotId)` получает свой `left` оффсет —
 *      сумму ширин всех слотов левее его в декларативном порядке
 *      `SLOT_ORDER`.
 *
 * Хранилище — простое in-memory с подписчиками. Никакого React-context
 * (модули должны работать в любом из экранов lifecycle).
 */

import { useEffect, useState } from 'react'

export type CornerSlotId = 'media' | 'mb-audio'

interface SlotState {
  /** Ширина DOM-элемента в текущем состоянии (с учётом collapsed). */
  width: number
  /** True — плеер свёрнут в маленький chip. */
  collapsed: boolean
}

/** Порядок слева направо. Системный плеер всегда первый. */
const SLOT_ORDER: CornerSlotId[] = ['media', 'mb-audio']

const slots = new Map<CornerSlotId, SlotState>()
const listeners = new Set<() => void>()

function notify() {
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** Зарегистрировать слот. Идемпотентно — пере-`register` обновляет state. */
export function registerSlot(id: CornerSlotId, state: SlotState): void {
  slots.set(id, state)
  notify()
}

export function updateSlot(id: CornerSlotId, patch: Partial<SlotState>): void {
  const cur = slots.get(id)
  if (!cur) {
    slots.set(id, { width: 240, collapsed: false, ...patch })
  } else {
    slots.set(id, { ...cur, ...patch })
  }
  notify()
}

export function unregisterSlot(id: CornerSlotId): void {
  if (!slots.has(id)) return
  slots.delete(id)
  notify()
}

/**
 * Получить горизонтальный offset слота (в px) от левой кромки окна.
 *
 *   left(slot) = базовый_отступ + Σ ширин слотов левее по SLOT_ORDER + gap × N.
 *
 * Если слот свёрнут или ещё не зарегистрирован — функция возвращает
 * базовый отступ (12px).
 */
export function useCornerOffset(id: CornerSlotId, baseLeft = 12, gap = 8): number {
  const [, force] = useState(0)
  useEffect(() => {
    return subscribe(() => force((n) => n + 1))
  }, [])

  let offset = baseLeft
  for (const sid of SLOT_ORDER) {
    if (sid === id) break
    const s = slots.get(sid)
    if (!s) continue
    offset += s.width + gap
  }
  return offset
}


/**
 * Стандартная формула расчёта ширины плеера в нижнем-левом углу.
 *
 * Используется и системным `MiniPlayer`, и `MbAudioPlayerCard`, чтобы
 * оба плеера имели одинаковый адаптивный размер при ресайзе FileTree-
 * панели. Функции плееров не зависят от ширины — это только визуал.
 *
 * Логика:
 *   - При свёрнутом FileTree — фиксированные 240 px (компактно).
 *   - При раскрытом — `sidebarWidth - 16` (8 px полей слева+справа,
 *     плеер визуально заканчивается ровно по правой границе дерева).
 *   - Жёстко зажимаем в [min, max] и дополнительно cap по 45 %
 *     окна — чтобы на узких окнах плееры не съедали editor.
 */
export function computePlayerWidth(opts: {
  sidebarCollapsed: boolean
  sidebarWidth: number
  /** Нижняя граница (текстовая часть header'а). По умолчанию 220. */
  min?: number
  /** Верхняя граница расширения. По умолчанию 320. */
  max?: number
}): number {
  const { sidebarCollapsed, sidebarWidth, min = 220, max = 320 } = opts
  const winWidth = typeof window !== 'undefined' ? window.innerWidth : 1280
  const base = sidebarCollapsed
    ? 240
    : Math.max(min, Math.min(sidebarWidth - 16, max))
  return Math.min(base, Math.round(winWidth * 0.45))
}

/** Стандартная ширина для свёрнутого chip'а. Один и тот же для обоих плееров. */
export const COLLAPSED_CHIP_WIDTH = 44
