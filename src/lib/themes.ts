/**
 * Theme runtime: built-in palettes + user custom themes.
 *
 * - `default` and `sakura` are built-in (cannot be deleted, but can be
 *   inspected from the editor as starting points for clones).
 * - Custom themes are stored in `localStorage` under `februus-themes-v1`.
 * - Switching themes flips `<html data-theme="...">`.
 * - Custom themes are injected as a `<style id="februus-custom-themes">`
 *   block whose contents are regenerated on every save.
 */

export interface ThemePalette {
  /** Background levels. */
  bg: string
  bgElevated: string
  bgSubtle: string
  /** Borders. */
  border: string
  borderSubtle: string
  /** Foreground levels. */
  fg: string
  fgMuted: string
  fgSubtle: string
  /** Accent — primary action colour. */
  accent: string
  accentHover: string
  /** Code block background (chat). */
  codeBg: string
}

export interface Theme {
  id: string
  name: string
  builtin: boolean
  palette: ThemePalette
}

// ---------------------------------------------------------------------------
// Built-in themes
// ---------------------------------------------------------------------------

export const BUILTIN_THEMES: Theme[] = [
  {
    id: 'default',
    name: 'Стандартная',
    builtin: true,
    palette: {
      bg: '#0b0b0d',
      bgElevated: '#131316',
      bgSubtle: '#1a1a1f',
      border: '#26262c',
      borderSubtle: '#1e1e23',
      fg: '#e8e8ea',
      fgMuted: '#9a9aa3',
      fgSubtle: '#6b6b75',
      accent: '#7c5cff',
      accentHover: '#8a6cff',
      codeBg: '#0f0f12',
    },
  },
  {
    id: 'sakura',
    name: 'Сакура (Katana Style)',
    builtin: true,
    palette: {
      bg: '#190d16',
      bgElevated: '#21111e',
      bgSubtle: '#2c1729',
      border: '#4c2747',
      borderSubtle: '#381c33',
      fg: '#ffebf0',
      fgMuted: '#d9b2c6',
      fgSubtle: '#9e7a91',
      accent: '#ff8aaf',
      accentHover: '#ffa5c4',
      codeBg: '#160b13',
    },
  },
  {
    // KSLV Noh — мрачная тема в эстетике японского театра Но: чёрно-серый
    // фон, охристые/латунные ребра, кровавый красный акцент. Сопровождается
    // VHS-glitch overlay со SVG-маской хання и рандомными «creepy laugh»
    // звуками (см. NohOverlay.tsx).
    id: 'kslv-noh',
    name: 'KSLV Noh',
    builtin: true,
    palette: {
      bg: '#0a0808',
      bgElevated: '#141010',
      bgSubtle: '#1c1614',
      border: '#3a2a20',
      borderSubtle: '#251c17',
      fg: '#ece2d4',
      fgMuted: '#b89a7d',
      fgSubtle: '#7a6650',
      accent: '#c8362a',
      accentHover: '#e0473a',
      codeBg: '#0d0a09',
    },
  },
  {
    // KUMO NO SAMURAI (M.B. — Морская Волна) — спокойная глубокая
    // палитра в стиле обложек KSLV NOH: тёмно-бирюзовый фон, морская
    // вода с лёгким cyan-glow, светлый серо-голубой текст. Сопровождается
    // декоративным `MbSamuraiOverlay`: дрейфующие облака, парящие
    // силуэты самураев в углу, мягкое свечение «луны». Всё максимально
    // ненавязчиво — opacity ≤ 0.18, никакого звука без явного согласия
    // пользователя (см. MusicWelcomePrompt → MiniPlayer).
    id: 'mb-samurai',
    name: 'Кумо но Самурай (M.B.)',
    builtin: true,
    palette: {
      bg: '#0e1f25',
      bgElevated: '#142832',
      bgSubtle: '#1a3340',
      border: '#3a6573',
      borderSubtle: '#2a4f5b',
      fg: '#f4fafb',
      fgMuted: '#c2d6dc',
      fgSubtle: '#8aa9b1',
      accent: '#9adde0',
      accentHover: '#b8eaec',
      codeBg: '#0f242b',
    },
  },
  {
    // OpenCode — точная копия темы из opencode.ai (TUI + Desktop).
    // Тёмный фон #0a0a0a, тёплый янтарный акцент #fab283,
    // фиолетовый secondary #9d7cd8, холодный серый текст #eeeeee.
    id: 'opencode',
    name: 'OpenCode',
    builtin: true,
    palette: {
      bg: '#0a0a0a',
      bgElevated: '#141414',
      bgSubtle: '#1e1e1e',
      border: '#484848',
      borderSubtle: '#3c3c3c',
      fg: '#eeeeee',
      fgMuted: '#808080',
      fgSubtle: '#606060',
      accent: '#fab283',
      accentHover: '#ffc09f',
      codeBg: '#111111',
    },
  },
]

// ---------------------------------------------------------------------------
// localStorage keys
// ---------------------------------------------------------------------------

const LS_THEMES = 'februus-themes-v1'
const LS_ACTIVE = 'februus-theme-active-v1'

// ---------------------------------------------------------------------------
// Custom theme storage
// ---------------------------------------------------------------------------

export function loadCustomThemes(): Theme[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(LS_THEMES)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Theme[]
    if (!Array.isArray(parsed)) return []
    return parsed.filter((t) => t && t.id && t.palette).map((t) => ({ ...t, builtin: false }))
  } catch {
    return []
  }
}

export function saveCustomThemes(themes: Theme[]): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(LS_THEMES, JSON.stringify(themes.filter((t) => !t.builtin)))
  } catch {
    /* quota / disabled — ignore */
  }
}

export function loadActiveThemeId(): string {
  if (typeof localStorage === 'undefined') return 'default'
  try {
    return localStorage.getItem(LS_ACTIVE) || 'default'
  } catch {
    return 'default'
  }
}

export function saveActiveThemeId(id: string): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(LS_ACTIVE, id)
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Combined API
// ---------------------------------------------------------------------------

export function listAllThemes(): Theme[] {
  return [...BUILTIN_THEMES, ...loadCustomThemes()]
}

export function getThemeById(id: string): Theme | null {
  return listAllThemes().find((t) => t.id === id) ?? null
}

// ---------------------------------------------------------------------------
// Apply theme to <html>
// ---------------------------------------------------------------------------

const STYLE_TAG_ID = 'februus-custom-themes'

/**
 * Convert "#rrggbb" or "rgb(r,g,b)" → "r g b" (space-separated decimals,
 * suitable for CSS variable consumed by `rgb(var(--xxx) / <alpha>)`).
 */
function toRgbTriplet(color: string): string {
  const c = color.trim()
  if (c.startsWith('#')) {
    const hex = c.slice(1)
    const full = hex.length === 3
      ? hex.split('').map((ch) => ch + ch).join('')
      : hex.padEnd(6, '0').slice(0, 6)
    const r = parseInt(full.slice(0, 2), 16)
    const g = parseInt(full.slice(2, 4), 16)
    const b = parseInt(full.slice(4, 6), 16)
    return `${r} ${g} ${b}`
  }
  const m = c.match(/rgba?\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (m) return `${m[1]} ${m[2]} ${m[3]}`
  return '0 0 0'
}

function paletteToCss(p: ThemePalette): string {
  // Convert hex to direct hex for OD tokens
  const hex = (color: string): string => {
    if (color.startsWith('#')) return color
    const m = color.match(/rgba?\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
    if (m) {
      const r = parseInt(m[1]).toString(16).padStart(2, '0')
      const g = parseInt(m[2]).toString(16).padStart(2, '0')
      const b = parseInt(m[3]).toString(16).padStart(2, '0')
      return `#${r}${g}${b}`
    }
    return '#000000'
  }
  const rgb = (color: string): string => toRgbTriplet(color)

  // Generate muted variants (approximate)
  const mutedHex = (color: string): string => {
    const h = color.replace('#', '')
    const r = Math.round(parseInt(h.slice(0, 2), 16) * 0.65 + 40)
    const g = Math.round(parseInt(h.slice(2, 4), 16) * 0.65 + 40)
    const b = Math.round(parseInt(h.slice(4, 6), 16) * 0.65 + 40)
    return `#${Math.min(r, 255).toString(16).padStart(2, '0')}${Math.min(g, 255).toString(16).padStart(2, '0')}${Math.min(b, 255).toString(16).padStart(2, '0')}`
  }
  const subtleHex = (color: string): string => {
    const h = color.replace('#', '')
    const r = Math.round(parseInt(h.slice(0, 2), 16) * 0.45 + 50)
    const g = Math.round(parseInt(h.slice(2, 4), 16) * 0.45 + 50)
    const b = Math.round(parseInt(h.slice(4, 6), 16) * 0.45 + 50)
    return `#${Math.min(r, 255).toString(16).padStart(2, '0')}${Math.min(g, 255).toString(16).padStart(2, '0')}${Math.min(b, 255).toString(16).padStart(2, '0')}`
  }
  const faintHex = (color: string): string => {
    const h = color.replace('#', '')
    const r = Math.round(parseInt(h.slice(0, 2), 16) * 0.3 + 60)
    const g = Math.round(parseInt(h.slice(2, 4), 16) * 0.3 + 60)
    const b = Math.round(parseInt(h.slice(4, 6), 16) * 0.3 + 60)
    return `#${Math.min(r, 255).toString(16).padStart(2, '0')}${Math.min(g, 255).toString(16).padStart(2, '0')}${Math.min(b, 255).toString(16).padStart(2, '0')}`
  }

  return [
    // Base februus tokens
    `--bg: ${rgb(p.bg)};`,
    `--bg-elevated: ${rgb(p.bgElevated)};`,
    `--bg-subtle: ${rgb(p.bgSubtle)};`,
    `--border: ${rgb(p.border)};`,
    `--border-subtle: ${rgb(p.borderSubtle)};`,
    `--fg: ${rgb(p.fg)};`,
    `--fg-muted: ${rgb(p.fgMuted)};`,
    `--fg-subtle: ${rgb(p.fgSubtle)};`,
    `--accent: ${rgb(p.accent)};`,
    `--accent-hover: ${rgb(p.accentHover)};`,
    `--code-bg: ${rgb(p.codeBg)};`,
    // Open Design compatible tokens
    `--od-bg: ${hex(p.bg)};`,
    `--od-bg-app: ${hex(p.bg)};`,
    `--od-bg-panel: ${hex(p.bgElevated)};`,
    `--od-bg-subtle: ${hex(p.bgSubtle)};`,
    `--od-bg-elevated: ${hex(p.bgElevated)};`,
    `--od-surface: ${hex(p.bgElevated)};`,
    `--od-surface-warm: ${hex(p.bgElevated)};`,
    `--od-border: ${hex(p.border)};`,
    `--od-border-strong: ${hex(p.border)};`,
    `--od-border-soft: ${hex(p.borderSubtle)};`,
    `--od-fg: ${hex(p.fg)};`,
    `--od-fg-2: ${hex(p.fg)};`,
    `--od-fg-strong: ${hex(p.fg)};`,
    `--od-fg-muted: ${hex(p.fgMuted)};`,
    `--od-fg-subtle: ${hex(p.fgSubtle)};`,
    `--od-fg-faint: ${faintHex(p.fg)};`,
    `--od-accent: ${hex(p.accent)};`,
    `--od-accent-on: #ffffff;`,
    `--od-accent-hover: ${hex(p.accentHover)};`,
    `--od-accent-active: ${hex(p.accentHover)};`,
    `--od-accent-soft: ${hex(p.accent)}26;`,
    `--od-accent-tint: ${hex(p.accent)}14;`,
  ].join(' ')
}

function ensureStyleTag(): HTMLStyleElement {
  let el = document.getElementById(STYLE_TAG_ID) as HTMLStyleElement | null
  if (!el) {
    el = document.createElement('style')
    el.id = STYLE_TAG_ID
    document.head.appendChild(el)
  }
  return el
}

/** Re-emit CSS for all custom themes. Call after any save / delete. */
export function emitCustomThemesCss(): void {
  const customs = loadCustomThemes()
  const tag = ensureStyleTag()
  tag.textContent = customs
    .map((t) => `:root[data-theme='${t.id}'] { ${paletteToCss(t.palette)} color-scheme: dark; }`)
    .join('\n')
}

/** Set the active theme (built-in id or custom id). Persists choice. */
export function applyTheme(id: string): void {
  // For custom themes, ensure CSS is emitted before flipping data-theme.
  if (!BUILTIN_THEMES.find((t) => t.id === id)) emitCustomThemesCss()
  document.documentElement.dataset.theme = id
  saveActiveThemeId(id)
}

/**
 * Initialize the theme system on app start. Reads saved active theme,
 * applies it, and emits CSS for any custom themes.
 */
export function initThemes(): void {
  emitCustomThemesCss()
  const id = loadActiveThemeId()
  document.documentElement.dataset.theme = getThemeById(id) ? id : 'default'
}

// ---------------------------------------------------------------------------
// Custom theme CRUD
// ---------------------------------------------------------------------------

export function createCustomTheme(name: string, palette: ThemePalette): Theme {
  const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const theme: Theme = { id, name: name.trim() || 'Без названия', builtin: false, palette }
  const all = loadCustomThemes()
  all.push(theme)
  saveCustomThemes(all)
  emitCustomThemesCss()
  return theme
}

export function updateCustomTheme(id: string, patch: Partial<Pick<Theme, 'name' | 'palette'>>): boolean {
  const all = loadCustomThemes()
  const idx = all.findIndex((t) => t.id === id)
  if (idx === -1) return false
  all[idx] = { ...all[idx], ...patch }
  saveCustomThemes(all)
  emitCustomThemesCss()
  return true
}

export function deleteCustomTheme(id: string): boolean {
  if (BUILTIN_THEMES.find((t) => t.id === id)) return false
  const all = loadCustomThemes().filter((t) => t.id !== id)
  saveCustomThemes(all)
  emitCustomThemesCss()
  return true
}
