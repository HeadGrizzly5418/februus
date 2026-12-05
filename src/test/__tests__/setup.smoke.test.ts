/**
 * Smoke tests for the shared Vitest setup.
 *
 * These do NOT cover product behaviour — they only assert that
 *   1. `@testing-library/jest-dom` matchers are registered on `expect`,
 *   2. the default `window.februus` mock is installed and callable,
 *   3. `src/test/fcConfig.ts` has applied `numRuns: 100` to fast-check global
 *      parameters.
 *
 * If any of these break, every other test will fail with cryptic errors, so
 * keeping a focused check here makes regressions obvious.
 */

import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { FC_NUM_RUNS } from '../fcConfig'

describe('test setup (ui project)', () => {
  it('registers jest-dom matchers on expect', () => {
    const div = document.createElement('div')
    div.textContent = 'hello'
    document.body.appendChild(div)

    // `toBeInTheDocument` only exists if jest-dom matchers were merged in.
    expect(div).toBeInTheDocument()

    document.body.removeChild(div)
  })

  it('exposes a default window.februus mock', async () => {
    expect(window.februus).toBeDefined()
    expect(typeof window.februus.readFile).toBe('function')

    const res = await window.februus.readFile('/some/path')
    expect(res.ok).toBe(true)
  })

  it('configures fast-check with numRuns = 100', () => {
    const cfg = fc.readConfigureGlobal()
    expect(FC_NUM_RUNS).toBe(100)
    expect(cfg.numRuns).toBe(100)
  })
})
