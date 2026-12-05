/**
 * Hotkeys infrastructure: action registry, persistence, key-event matcher.
 *
 * Usage:
 *  - HOTKEY_ACTIONS lists every action with default binding and a label.
 *  - Settings UI lets the user override bindings, which are saved to
 *    localStorage under HOTKEYS_LS_KEY.
 *  - At runtime, App.tsx wires a single `keydown` listener that walks the
 *    bindings and dispatches matching actions.
 */

export type HotkeyAction =
  | 'toggle-left'
  | 'toggle-right'
  | 'open-settings'
  | 'open-skills'
  | 'open-understand'
  | 'new-chat'
  | 'save-file'
  | 'toggle-fullscreen'
  | 'media-play-pause'
  | 'media-next'
  | 'media-prev'

export interface HotkeyBinding {
  /** Modifier flags. */
  ctrl: boolean
  shift: boolean
  alt: boolean
  meta: boolean
  /** Logical key (KeyboardEvent.key normalized to lower-case). */
  key: string
}

export interface HotkeyEntry {
  action: HotkeyAction
  label: string
  /** When true, the action requires a project to be open. */
  needsProject?: boolean
  binding: HotkeyBinding
}

const k = (key: string, mods: Partial<HotkeyBinding> = {}): HotkeyBinding => ({
  ctrl: false, shift: false, alt: false, meta: false,
  ...mods,
  key: key.toLowerCase(),
})

export const DEFAULT_HOTKEYS: Record<HotkeyAction, HotkeyEntry> = {
  'toggle-left': {
    action: 'toggle-left',
    label: 'Файлы / проводник',
    binding: k('b', { ctrl: true }),
  },
  'toggle-right': {
    action: 'toggle-right',
    label: 'Чат',
    binding: k('j', { ctrl: true }),
  },
  'open-settings': {
    action: 'open-settings',
    label: 'Настройки',
    binding: k(',', { ctrl: true }),
  },
  'open-skills': {
    action: 'open-skills',
    label: 'Skills',
    binding: k('k', { ctrl: true }),
  },
  'open-understand': {
    action: 'open-understand',
    label: 'Knowledge Graph',
    needsProject: true,
    binding: k('g', { ctrl: true, shift: true }),
  },
  'new-chat': {
    action: 'new-chat',
    label: 'Новый чат',
    binding: k('n', { ctrl: true }),
  },
  'save-file': {
    action: 'save-file',
    label: 'Сохранить файл',
    binding: k('s', { ctrl: true }),
  },
  'toggle-fullscreen': {
    action: 'toggle-fullscreen',
    label: 'Полный экран',
    binding: k('F11'),
  },
  'media-play-pause': {
    action: 'media-play-pause',
    label: 'Воспроизведение / пауза',
    binding: k('F8'),
  },
  'media-next': {
    action: 'media-next',
    label: 'Следующий трек',
    binding: k('F9', { ctrl: true }),
  },
  'media-prev': {
    action: 'media-prev',
    label: 'Предыдущий трек',
    binding: k('F7', { ctrl: true }),
  },
}

const HOTKEYS_LS_KEY = 'februus-hotkeys-v1'

/** Loads user bindings; falls back to defaults for any missing action. */
export function loadHotkeys(): Record<HotkeyAction, HotkeyEntry> {
  if (typeof localStorage === 'undefined') return cloneDefaults()
  try {
    const raw = localStorage.getItem(HOTKEYS_LS_KEY)
    if (!raw) return cloneDefaults()
    const parsed = JSON.parse(raw) as Record<string, HotkeyBinding>
    const out = cloneDefaults()
    for (const [a, b] of Object.entries(parsed)) {
      if (a in out && b && typeof b.key === 'string') {
        out[a as HotkeyAction] = { ...out[a as HotkeyAction], binding: { ...b, key: b.key.toLowerCase() } }
      }
    }
    return out
  } catch {
    return cloneDefaults()
  }
}

/** Persists bindings (only the binding field, not labels). */
export function saveHotkeys(map: Record<HotkeyAction, HotkeyEntry>): void {
  if (typeof localStorage === 'undefined') return
  try {
    const obj: Record<string, HotkeyBinding> = {}
    for (const [a, e] of Object.entries(map)) obj[a] = e.binding
    localStorage.setItem(HOTKEYS_LS_KEY, JSON.stringify(obj))
  } catch {
    /* ignore quota / disabled storage */
  }
}

function cloneDefaults(): Record<HotkeyAction, HotkeyEntry> {
  const out = {} as Record<HotkeyAction, HotkeyEntry>
  for (const [k, v] of Object.entries(DEFAULT_HOTKEYS)) {
    out[k as HotkeyAction] = { ...v, binding: { ...v.binding } }
  }
  return out
}

/**
 * Returns true if `event` matches `binding`.
 *
 * Поведение модификаторов:
 *   - `binding.ctrl` — требует e.ctrlKey === true
 *   - `binding.meta` — требует e.metaKey === true
 *   - Если включены ОБА (`ctrl=true, meta=true`) — это «Cmd-or-Ctrl»:
 *     любой из них активный считается совпадением. Удобно для
 *     cross-platform хоткеев (Win: Ctrl, Mac: Cmd).
 *   - shift / alt — точное равенство.
 */
export function matchesEvent(binding: HotkeyBinding, e: KeyboardEvent): boolean {
  // Cmd-or-Ctrl helper.
  const ctrlOrMeta = binding.ctrl && binding.meta
  if (ctrlOrMeta) {
    if (!e.ctrlKey && !e.metaKey) return false
  } else {
    if (e.ctrlKey !== binding.ctrl) return false
    if (e.metaKey !== binding.meta) return false
  }
  if (e.shiftKey !== binding.shift) return false
  if (e.altKey !== binding.alt) return false
  // Function keys: KeyboardEvent.key is "F8"; normalize.
  const got = e.key.length === 1 ? e.key.toLowerCase() : e.key
  return got.toLowerCase() === binding.key.toLowerCase()
}

/** Pretty label like "Ctrl + Shift + L". */
export function formatBinding(b: HotkeyBinding): string {
  const parts: string[] = []
  if (b.ctrl) parts.push('Ctrl')
  if (b.alt) parts.push('Alt')
  if (b.shift) parts.push('Shift')
  if (b.meta) parts.push('Meta')
  parts.push(prettyKey(b.key))
  return parts.join(' + ')
}

function prettyKey(k: string): string {
  if (k.length === 1) return k.toUpperCase()
  // Function keys / named keys: показываем в верхнем регистре первой буквы.
  // F11 → "F11", arrowleft → "ArrowLeft", escape → "Escape".
  if (/^f\d{1,2}$/i.test(k)) return k.toUpperCase()
  return k.charAt(0).toUpperCase() + k.slice(1)
}

/**
 * Capture the next keydown into a binding. Resolves with `null` on Escape.
 */
export function captureNextBinding(): Promise<HotkeyBinding | null> {
  return new Promise((resolve) => {
    const handler = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        cleanup()
        resolve(null)
        return
      }
      // Ignore lone modifier presses.
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return
      const binding: HotkeyBinding = {
        ctrl: e.ctrlKey,
        shift: e.shiftKey,
        alt: e.altKey,
        meta: e.metaKey,
        key: (e.key.length === 1 ? e.key.toLowerCase() : e.key).toLowerCase(),
      }
      cleanup()
      resolve(binding)
    }
    const cleanup = () => window.removeEventListener('keydown', handler, true)
    window.addEventListener('keydown', handler, true)
  })
}
