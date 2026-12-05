/**
 * Property 25: Router_Config round-trip
 *
 * Validates: Requirements 6.7, 6.8, 6.9
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { parseRoutingConfig, printRoutingConfig } from '../configCodec'
import { arbRoutingConfig } from '../../../test/arbitraries/router'
import type { RoutingConfig } from '../../../types/router'

describe('Router_Config_Codec — Property 25', () => {
  it('P25-a: round-trip parse(print(c)) ≡ c', () => {
    fc.assert(
      fc.property(arbRoutingConfig(), (c: RoutingConfig) => {
        const printed = printRoutingConfig(c)
        const parsed = parseRoutingConfig(printed)
        expect(parsed).toEqual(c)
      }),
    )
  })

  it('P25-b: printRoutingConfig is deterministic', () => {
    fc.assert(
      fc.property(arbRoutingConfig(), (c: RoutingConfig) => {
        const first = printRoutingConfig(c)
        const second = printRoutingConfig(c)
        expect(first).toBe(second)
      }),
    )
  })

  it('P25-c: printed YAML contains mode field', () => {
    fc.assert(
      fc.property(arbRoutingConfig(), (c: RoutingConfig) => {
        const printed = printRoutingConfig(c)
        expect(printed).toContain('mode:')
      }),
    )
  })

  it('P25-d: round-trip preserves daily_limit when present', () => {
    fc.assert(
      fc.property(arbRoutingConfig(), (c: RoutingConfig) => {
        const parsed = parseRoutingConfig(printRoutingConfig(c))
        for (const [field, arr] of [
          ['free_models', parsed.free_models],
          ['paid_models', parsed.paid_models],
          ['local_fallback', parsed.local_fallback],
        ] as const) {
          const orig = c[field as keyof RoutingConfig] as typeof arr
          for (let i = 0; i < arr.length; i++) {
            expect(arr[i].daily_limit).toBe(orig[i].daily_limit)
          }
        }
      }),
    )
  })
})
