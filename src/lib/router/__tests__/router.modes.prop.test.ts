/**
 * Property 24: Router mode constraints
 *
 * Validates: Requirements 6.2, 6.3, 6.4, 6.5, 9.3
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { pickModel, candidatesForMode, isLocalModel } from '../router'
import { arbRoutingConfig, arbModelRef } from '../../../test/arbitraries/router'
import type { RoutingConfig } from '../../../types/router'

describe('Router — Property 24', () => {
  it('P24-a: free_only mode picks only from free_models', () => {
    fc.assert(
      fc.property(arbRoutingConfig(), (cfg: RoutingConfig) => {
        const c = { ...cfg, mode: 'free_only' as const }
        const result = pickModel({ config: c })
        if (result.picked === null) return // no candidates — ok
        expect(c.free_models.some(
          (m) => m.provider === result.picked!.provider && m.model === result.picked!.model,
        )).toBe(true)
      }),
    )
  })

  it('P24-b: paid_only mode picks only from paid_models', () => {
    fc.assert(
      fc.property(arbRoutingConfig(), (cfg: RoutingConfig) => {
        const c = { ...cfg, mode: 'paid_only' as const }
        const result = pickModel({ config: c })
        if (result.picked === null) return
        expect(c.paid_models.some(
          (m) => m.provider === result.picked!.provider && m.model === result.picked!.model,
        )).toBe(true)
      }),
    )
  })

  it('P24-c: local_only mode picks only local models', () => {
    fc.assert(
      fc.property(arbRoutingConfig(), (cfg: RoutingConfig) => {
        const c = { ...cfg, mode: 'local_only' as const }
        const result = pickModel({ config: c })
        if (result.picked === null) return
        expect(isLocalModel(result.picked)).toBe(true)
      }),
    )
  })

  it('P24-d: auto mode picks from combined pool (free → paid → local)', () => {
    fc.assert(
      fc.property(arbRoutingConfig(), (cfg: RoutingConfig) => {
        const c = { ...cfg, mode: 'auto' as const }
        const result = pickModel({ config: c })
        if (result.picked === null) return
        const allModels = [...c.free_models, ...c.paid_models, ...c.local_fallback]
        expect(allModels.some(
          (m) => m.provider === result.picked!.provider && m.model === result.picked!.model,
        )).toBe(true)
      }),
    )
  })

  it('P24-e: returns null when no candidates exist', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<RoutingConfig['mode']>('free_only', 'paid_only', 'local_only', 'auto'),
        (mode) => {
          const cfg: RoutingConfig = {
            mode,
            free_models: [],
            paid_models: [],
            local_fallback: [],
            limits: { on_limit: 'switch_to_paid' },
          }
          const result = pickModel({ config: cfg })
          expect(result.picked).toBeNull()
        },
      ),
    )
  })

  it('P24-f: returns null when all candidates are exhausted', () => {
    fc.assert(
      fc.property(arbRoutingConfig(), (cfg: RoutingConfig) => {
        const allExhausted = () => true
        const result = pickModel({ config: cfg, isExhausted: allExhausted })
        // With all exhausted and empty fallback pools, should return null.
        const fallbackPool =
          cfg.limits.on_limit === 'switch_to_local' ? cfg.local_fallback : cfg.paid_models
        if (fallbackPool.length === 0) {
          expect(result.picked).toBeNull()
        }
      }),
    )
  })

  it('P24-g: candidatesForMode returns correct pool per mode', () => {
    fc.assert(
      fc.property(arbRoutingConfig(), (cfg: RoutingConfig) => {
        const free = candidatesForMode({ ...cfg, mode: 'free_only' })
        const paid = candidatesForMode({ ...cfg, mode: 'paid_only' })
        const local = candidatesForMode({ ...cfg, mode: 'local_only' })
        const auto = candidatesForMode({ ...cfg, mode: 'auto' })

        expect(free).toEqual(cfg.free_models)
        expect(paid).toEqual(cfg.paid_models)
        expect(local).toEqual(cfg.local_fallback)
        expect(auto.length).toBe(
          cfg.free_models.length + cfg.paid_models.length + cfg.local_fallback.length,
        )
      }),
    )
  })

  it('P24-h: ollama provider is always considered local', () => {
    fc.assert(
      fc.property(arbModelRef(), (ref) => {
        const ollamaRef = { ...ref, provider: 'ollama' as const }
        expect(isLocalModel(ollamaRef)).toBe(true)
      }),
    )
  })
})
