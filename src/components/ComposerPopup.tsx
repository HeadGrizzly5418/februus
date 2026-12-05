/**
 * Composer_Popup — общий popup-пикер для текстарии композера.
 *
 * Используется и `@`-mention'ом (поиск файлов), и slash-командами
 * (`/new`, `/skills`, …). Обе фичи имеют одинаковый UX-контракт:
 *   - вертикальный список с активной строкой,
 *   - стрелки ↑/↓ навигация, Enter/Tab выбирает, Esc закрывает,
 *   - mouse hover выделяет элемент.
 *
 * Контракт `Item`:
 *   - `key`     — стабильный ключ React;
 *   - `label`   — основная подпись (filename, /command);
 *   - `hint`    — необязательная серая подпись справа;
 *   - `data`    — произвольное значение, которое получает caller'ский
 *                 `onPick(data)` обработчик.
 *
 * Никаких сетевых вызовов, fs, store — чистая презентация.
 */

import { useEffect } from 'react'
import { cn } from '../utils'

export interface PopupItem<T = unknown> {
  key: string
  label: string
  hint?: string
  data: T
}

interface Props<T> {
  items: PopupItem<T>[]
  selectedIndex: number
  onSelect: (index: number) => void
  onPick: (item: PopupItem<T>) => void
  /** Куда позиционировать. По умолчанию — над инпутом. */
  position?: 'above' | 'below'
}

export function ComposerPopup<T>({
  items,
  selectedIndex,
  onSelect,
  onPick,
  position = 'above',
}: Props<T>) {
  // Авто-скролл к активному элементу. Без этого после нескольких ↓
  // активная строка убегает за viewport popup'а.
  useEffect(() => {
    const root = document.getElementById('composer-popup-list')
    const active = root?.querySelector<HTMLElement>('[data-active="true"]')
    if (active && root) {
      const aTop = active.offsetTop
      const aBottom = aTop + active.offsetHeight
      if (aTop < root.scrollTop) root.scrollTop = aTop
      else if (aBottom > root.scrollTop + root.clientHeight) {
        root.scrollTop = aBottom - root.clientHeight
      }
    }
  }, [selectedIndex])

  if (items.length === 0) return null
  return (
    <div
      role="listbox"
      className={cn(
        'absolute left-1.5 right-1.5 z-20 max-h-48 overflow-y-auto',
        'rounded-md border border-border-subtle bg-bg-elevated shadow-lg',
        position === 'above' ? 'bottom-[calc(100%+4px)]' : 'top-[calc(100%+4px)]',
      )}
      id="composer-popup-list"
      onMouseDown={(e) => e.preventDefault()} // не отнимаем фокус у textarea
    >
      {items.map((item, i) => {
        const active = i === selectedIndex
        return (
          <div
            key={item.key}
            role="option"
            aria-selected={active}
            data-active={active}
            onMouseEnter={() => onSelect(i)}
            onMouseDown={(e) => {
              e.preventDefault()
              onPick(item)
            }}
            className={cn(
              'flex items-baseline justify-between gap-2 px-2.5 py-1 text-[12px] cursor-pointer',
              active ? 'bg-accent/15 text-accent' : 'text-fg hover:bg-bg-subtle',
            )}
          >
            <span className="truncate">{item.label}</span>
            {item.hint && (
              <span
                className={cn(
                  'shrink-0 text-[10.5px] truncate',
                  active ? 'text-accent/80' : 'text-fg-subtle',
                )}
              >
                {item.hint}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
