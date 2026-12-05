import { describe, it, expect } from 'vitest'
import {
  matchesEvent,
  formatBinding,
  DEFAULT_HOTKEYS,
  type HotkeyBinding,
} from '../hotkeys'

function ev(init: Partial<KeyboardEventInit> & { key: string }): KeyboardEvent {
  // jsdom KeyboardEvent constructor поддерживает все поля через init.
  return new KeyboardEvent('keydown', {
    key: init.key,
    ctrlKey: init.ctrlKey ?? false,
    shiftKey: init.shiftKey ?? false,
    altKey: init.altKey ?? false,
    metaKey: init.metaKey ?? false,
  })
}

function bind(partial: Partial<HotkeyBinding> & { key: string }): HotkeyBinding {
  return {
    ctrl: false,
    shift: false,
    alt: false,
    meta: false,
    ...partial,
    key: partial.key.toLowerCase(),
  }
}

describe('matchesEvent', () => {
  it('matches plain function keys (F11, F8, F9)', () => {
    expect(matchesEvent(bind({ key: 'F11' }), ev({ key: 'F11' }))).toBe(true)
    expect(matchesEvent(bind({ key: 'F8' }), ev({ key: 'F8' }))).toBe(true)
    // Without modifiers required, modifiers should be off.
    expect(matchesEvent(bind({ key: 'F11' }), ev({ key: 'F11', ctrlKey: true }))).toBe(false)
  })

  it('matches Ctrl+letter combos', () => {
    const b = bind({ key: 'b', ctrl: true })
    expect(matchesEvent(b, ev({ key: 'b', ctrlKey: true }))).toBe(true)
    expect(matchesEvent(b, ev({ key: 'B', ctrlKey: true }))).toBe(true)
    expect(matchesEvent(b, ev({ key: 'b' }))).toBe(false)
    expect(matchesEvent(b, ev({ key: 'b', ctrlKey: true, shiftKey: true }))).toBe(false)
  })

  it('matches Ctrl+, (settings)', () => {
    const b = bind({ key: ',', ctrl: true })
    expect(matchesEvent(b, ev({ key: ',', ctrlKey: true }))).toBe(true)
    expect(matchesEvent(b, ev({ key: ',' }))).toBe(false)
  })

  it('matches Ctrl+F-key combos (F7/F9 prev/next)', () => {
    expect(matchesEvent(bind({ key: 'F9', ctrl: true }), ev({ key: 'F9', ctrlKey: true })))
      .toBe(true)
    expect(matchesEvent(bind({ key: 'F7', ctrl: true }), ev({ key: 'F7', ctrlKey: true })))
      .toBe(true)
    expect(matchesEvent(bind({ key: 'F9', ctrl: true }), ev({ key: 'F9' }))).toBe(false)
  })

  it('respects shift modifier', () => {
    const b = bind({ key: 'k', ctrl: true, shift: true })
    expect(matchesEvent(b, ev({ key: 'k', ctrlKey: true, shiftKey: true }))).toBe(true)
    expect(matchesEvent(b, ev({ key: 'k', ctrlKey: true }))).toBe(false)
  })

  it('respects alt modifier', () => {
    const b = bind({ key: 'p', alt: true })
    expect(matchesEvent(b, ev({ key: 'p', altKey: true }))).toBe(true)
    expect(matchesEvent(b, ev({ key: 'p' }))).toBe(false)
  })

  it('cmd-or-ctrl: when both ctrl and meta are required, either one matches', () => {
    const b = bind({ key: 's', ctrl: true, meta: true })
    expect(matchesEvent(b, ev({ key: 's', ctrlKey: true }))).toBe(true) // Win
    expect(matchesEvent(b, ev({ key: 's', metaKey: true }))).toBe(true) // Mac
    expect(matchesEvent(b, ev({ key: 's' }))).toBe(false) // ничего не нажато
  })

  it('rejects on different key', () => {
    const b = bind({ key: 'b', ctrl: true })
    expect(matchesEvent(b, ev({ key: 'a', ctrlKey: true }))).toBe(false)
  })

  it('all DEFAULT_HOTKEYS bindings are valid and unique', () => {
    const seen = new Map<string, string>()
    for (const [action, entry] of Object.entries(DEFAULT_HOTKEYS)) {
      const sig = formatBinding(entry.binding)
      const prev = seen.get(sig)
      if (prev) {
        throw new Error(`Conflicting default binding "${sig}" for ${action} and ${prev}`)
      }
      seen.set(sig, action)
      // key should be non-empty
      expect(entry.binding.key.length).toBeGreaterThan(0)
    }
  })

  it('formatBinding produces stable strings', () => {
    expect(formatBinding(bind({ key: 'b', ctrl: true }))).toBe('Ctrl + B')
    expect(formatBinding(bind({ key: ',', ctrl: true }))).toBe('Ctrl + ,')
    expect(formatBinding(bind({ key: 'k', ctrl: true, shift: true }))).toBe('Ctrl + Shift + K')
  })

  it('formatBinding plain F-key has no modifiers', () => {
    expect(formatBinding(bind({ key: 'F11' }))).toBe('F11')
    expect(formatBinding(bind({ key: 'F8' }))).toBe('F8')
  })
})
