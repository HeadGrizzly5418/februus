import { defineWorkspace } from 'vitest/config'
import path from 'node:path'

/**
 * Vitest workspace projects.
 *
 *   - `ui`   — `happy-dom` environment for renderer / React component tests
 *              (`src/**`). Loads jest-dom matchers, the `window.februus` mock,
 *              and shared fast-check defaults.
 *   - `node` — `node` environment for Electron main-process logic
 *              (`electron/**`). Loads only fast-check defaults.
 *
 * `npm run test:integration` selects the `node` project via
 * `vitest --run --project node`, so these names must stay stable.
 *
 * Aliases must match `vite.config.ts` so dashboard tests can import
 * `@understand-anything/core/*` without pulling in the full store graph.
 */

const coreSrc = path.resolve(__dirname, 'packages/understand-anything/core/src')

const alias = {
  '@': path.resolve(__dirname, 'src'),
  '@understand-anything/core/schema': path.join(coreSrc, 'schema.ts'),
  '@understand-anything/core/search': path.join(coreSrc, 'search.ts'),
  '@understand-anything/core/types': path.join(coreSrc, 'types.ts'),
  '@understand-anything/core': coreSrc,
}

export default defineWorkspace([
  {
    resolve: { alias },
    test: {
      name: 'ui',
      environment: 'happy-dom',
      setupFiles: ['./src/test/setup.ts'],
      include: [
        'src/**/*.{test,spec}.{ts,tsx}',
        'src/**/*.prop.test.{ts,tsx}',
        'src/**/__tests__/**/*.{ts,tsx}',
      ],
      exclude: [
        'node_modules/**',
        'dist/**',
        'dist-electron/**',
        'electron/**',
      ],
    },
  },
  {
    resolve: { alias },
    test: {
      name: 'node',
      environment: 'node',
      setupFiles: ['./src/test/setup.node.ts'],
      include: [
        'electron/**/*.{test,spec}.{ts,tsx}',
        'electron/**/*.prop.test.{ts,tsx}',
        'electron/**/__tests__/**/*.{ts,tsx}',
      ],
      exclude: ['node_modules/**', 'dist/**', 'dist-electron/**'],
    },
  },
])
