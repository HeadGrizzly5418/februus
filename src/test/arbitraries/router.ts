/**
 * Arbitraries for `Router_Config_Parser/Printer` property tests
 * (Requirements 6.7, 6.8, 6.9).
 *
 * Mirrors `design.md § Data Models / src/types/router.ts`:
 *
 *   interface ModelRef {
 *     provider: ProviderId
 *     model: string
 *     daily_limit?: number
 *   }
 *   interface RoutingConfig {
 *     mode: 'auto' | 'free_only' | 'paid_only' | 'local_only'
 *     free_models: ModelRef[]
 *     paid_models: ModelRef[]
 *     local_fallback: ModelRef[]
 *     limits: { on_limit: 'switch_to_paid' | 'switch_to_local' }
 *   }
 *
 * Generated configs are in canonical form: array order is preserved (it
 * encodes fallback priority per design § 6.2), and `daily_limit` is either
 * present as a positive integer or absent (never `null`/`undefined`), so
 * round-trip equality stays well-defined.
 */

import * as fc from 'fast-check'

// ---------------------------------------------------------------------------
// Local type mirrors — kept loose so we don't depend on `src/types.ts`'s
// `ProviderId` union (which can drift independently).
// ---------------------------------------------------------------------------

export type RouterProviderId =
  | 'openai'
  | 'anthropic'
  | 'ollama'
  | 'openai-compatible'
  | 'openrouter'
  | 'capy'

export interface ModelRef {
  provider: RouterProviderId
  model: string
  daily_limit?: number
}

export interface RoutingConfig {
  mode: 'auto' | 'free_only' | 'paid_only' | 'local_only'
  free_models: ModelRef[]
  paid_models: ModelRef[]
  local_fallback: ModelRef[]
  limits: { on_limit: 'switch_to_paid' | 'switch_to_local' }
}

// ---------------------------------------------------------------------------
// arbModelRef
// ---------------------------------------------------------------------------

const arbProvider = (): fc.Arbitrary<RouterProviderId> =>
  fc.constantFrom<RouterProviderId>(
    'openai',
    'anthropic',
    'ollama',
    'openai-compatible',
    'openrouter',
    'capy',
  )

const MODEL_CHARS =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.:/-_'.split('')

const arbModelName = (): fc.Arbitrary<string> =>
  fc.string({
    unit: fc.constantFrom(...MODEL_CHARS),
    minLength: 1,
    maxLength: 32,
  })

/**
 * `daily_limit` is **optional**: present only ~50 % of the time, never set
 * to `undefined`/`null`. This matches the canonical YAML shape (`?`-fields
 * are simply omitted) so that `parseRoutingConfig(printRoutingConfig(c))`
 * yields the same JS object structure.
 */
export const arbModelRef = (): fc.Arbitrary<ModelRef> =>
  fc
    .record({
      provider: arbProvider(),
      model: arbModelName(),
      daily_limit: fc.option(fc.integer({ min: 1, max: 100_000 }), {
        nil: undefined,
      }),
    })
    .map(({ provider, model, daily_limit }) => {
      const ref: ModelRef = { provider, model }
      if (daily_limit !== undefined) ref.daily_limit = daily_limit
      return ref
    })

// ---------------------------------------------------------------------------
// arbRoutingConfig
// ---------------------------------------------------------------------------

export const arbRoutingConfig = (): fc.Arbitrary<RoutingConfig> =>
  fc.record({
    mode: fc.constantFrom<RoutingConfig['mode']>(
      'auto',
      'free_only',
      'paid_only',
      'local_only',
    ),
    free_models: fc.array(arbModelRef(), { minLength: 0, maxLength: 4 }),
    paid_models: fc.array(arbModelRef(), { minLength: 0, maxLength: 4 }),
    local_fallback: fc.array(arbModelRef(), { minLength: 0, maxLength: 4 }),
    limits: fc.record({
      on_limit: fc.constantFrom<'switch_to_paid' | 'switch_to_local'>(
        'switch_to_paid',
        'switch_to_local',
      ),
    }),
  })
