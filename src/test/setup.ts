/**
 * Vitest setup for the `ui` project (happy-dom environment).
 *
 * - Registers `@testing-library/jest-dom` matchers on Vitest's `expect`.
 * - Installs a default `window.februus` mock so renderer code that touches the
 *   IPC bridge does not crash in unit tests. Individual tests can override
 *   parts of the mock via `vi.spyOn(window.februus, ...)` or by reassigning
 *   methods directly.
 * - Wires up the shared fast-check seed logger from `src/test/fcConfig.ts`.
 */

import '@testing-library/jest-dom/vitest'
import { afterEach, beforeAll, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import './fcConfig'

// React Testing Library DOM cleanup between tests.
afterEach(() => {
  cleanup()
})

// ---------------------------------------------------------------------------
// Default `window.februus` mock
// ---------------------------------------------------------------------------

type FebruusMock = NonNullable<typeof window extends { februus: infer F } ? F : never>

function makeFebruusMock(): FebruusMock {
  const ok = async () => ({ ok: true as const })
  const okContent = async () => ({ ok: true as const, content: '' })
  const emptyArr = async () => []

  const mock = {
    openDirectory: vi.fn(async () => null),
    refreshTree: vi.fn(emptyArr),
    readFile: vi.fn(okContent),
    writeFile: vi.fn(ok),
    deleteFile: vi.fn(ok),
    readFiles: vi.fn(emptyArr),
    searchWorkspace: vi.fn(emptyArr),
    listFiles: vi.fn(emptyArr),
    rag: {
      ensureIndex: vi.fn(async () => ({ ok: true as const, indexed: 0, skipped: 0 })),
    },
    secrets: {
      available: vi.fn(async () => ({ ok: true as const, available: true })),
      set: vi.fn(ok),
      get: vi.fn(async () => ({ ok: true as const, value: null })),
      remove: vi.fn(ok),
      list: vi.fn(async () => ({ ok: true as const, keys: [] as string[] })),
    },
    net: {
      fetch: vi.fn(async () => ({
        ok: true as const,
        status: 200,
        statusText: 'OK',
        headers: {} as Record<string, string>,
        body: '',
      })),
    },
    window: {
      minimize: vi.fn(async () => undefined),
      maximize: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      isActive: vi.fn(async () => true),
    },
    notify: {
      show: vi.fn(async () => ({ ok: true as const })),
    },
    platform: 'win32' as NodeJS.Platform,
  }

  return mock as unknown as FebruusMock
}

beforeAll(() => {
  // happy-dom provides `window`; attach a fresh mock once per process.
  if (typeof window !== 'undefined' && !(window as unknown as { februus?: unknown }).februus) {
    Object.defineProperty(window, 'februus', {
      configurable: true,
      writable: true,
      value: makeFebruusMock(),
    })
  }
})

// Re-export for tests that want to reset the mock manually.
export { makeFebruusMock }
