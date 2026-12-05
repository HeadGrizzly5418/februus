/**
 * Vitest setup for the `node` project (Electron main-process logic).
 *
 * Loads only what is safe in a plain Node environment:
 *   - shared fast-check defaults / seed logging
 *
 * No DOM / jest-dom / `window.februus` here — main-process modules must not
 * depend on browser globals.
 */

import './fcConfig'
