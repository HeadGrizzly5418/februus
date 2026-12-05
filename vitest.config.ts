import { defineConfig } from 'vitest/config'
import path from 'node:path'

/**
 * Root Vitest config for Februus.
 *
 * Project definitions (separate `ui` / `node` environments) live in
 * `vitest.workspace.ts`, which Vitest auto-detects. This file holds shared
 * defaults: Vite-style `@/` alias matching `vite.config.ts`, mock cleanup
 * between tests, and the default coverage provider.
 *
 * Setup files (jest-dom matchers, `window.februus` mock, fast-check seed
 * logging) live in `src/test/setup.ts` (UI) and `src/test/setup.node.ts`
 * (main-process); they are wired up per-project in `vitest.workspace.ts`.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  test: {
    globals: false,
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.{ts,tsx}', 'electron/**/*.ts'],
      exclude: [
        'src/test/**',
        'src/**/__tests__/**',
        '**/*.{test,spec,prop.test}.{ts,tsx}',
        'dist/**',
        'dist-electron/**',
      ],
    },
  },
})
