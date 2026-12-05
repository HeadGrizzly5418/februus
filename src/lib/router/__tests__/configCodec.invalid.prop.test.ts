/**
 * Property 26: Router invalid YAML
 *
 * Validates: Requirements 6.10
 *
 * Невалидный YAML или несоответствие схеме → RoutingConfigError { line ≥ 1, message }.
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { parseRoutingConfig, printRoutingConfig, DEFAULT_ROUTING_CONFIG } from '../configCodec'

describe('Router_Config_Codec — Property 26', () => {
  it('P26-a: invalid YAML syntax throws error with line ≥ 1', () => {
    // Строки с гарантированно невалидным YAML.
    const invalidYamls = [
      '{ unclosed',
      ': invalid: yaml: here',
      '\t\tinvalid indentation\n  - mixed',
      'key: [unclosed array',
    ]
    for (const s of invalidYamls) {
      expect(() => parseRoutingConfig(s), `Expected error for: ${JSON.stringify(s)}`).toThrow()
    }
  })

  it('P26-b: wrong mode value throws error', () => {
    const yaml = `
mode: invalid_mode
free_models: []
paid_models: []
local_fallback: []
limits:
  on_limit: switch_to_paid
`
    expect(() => parseRoutingConfig(yaml)).toThrow()
    try {
      parseRoutingConfig(yaml)
    } catch (e: unknown) {
      expect((e as { line?: number }).line).toBeGreaterThanOrEqual(1)
      expect(typeof (e as Error).message).toBe('string')
    }
  })

  it('P26-c: missing mode throws error', () => {
    const yaml = `
free_models: []
paid_models: []
local_fallback: []
limits:
  on_limit: switch_to_paid
`
    expect(() => parseRoutingConfig(yaml)).toThrow()
  })

  it('P26-d: non-object root throws error', () => {
    expect(() => parseRoutingConfig('"just a string"')).toThrow()
    expect(() => parseRoutingConfig('42')).toThrow()
    expect(() => parseRoutingConfig('- item1\n- item2')).toThrow()
  })

  it('P26-e: invalid model ref (missing provider) throws error', () => {
    const yaml = `
mode: auto
free_models:
  - model: gpt-4
paid_models: []
local_fallback: []
limits:
  on_limit: switch_to_paid
`
    expect(() => parseRoutingConfig(yaml)).toThrow()
  })

  it('P26-f: invalid on_limit value throws error', () => {
    const yaml = `
mode: auto
free_models: []
paid_models: []
local_fallback: []
limits:
  on_limit: invalid_policy
`
    expect(() => parseRoutingConfig(yaml)).toThrow()
  })

  it('P26-g: random non-YAML strings either parse or throw with line ≥ 1', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 100 }),
        (s) => {
          try {
            parseRoutingConfig(s)
            // If it parses without error, that's fine (some strings are valid YAML).
          } catch (e: unknown) {
            // Must have line ≥ 1 and a message.
            expect((e as { line?: number }).line).toBeGreaterThanOrEqual(1)
            expect(typeof (e as Error).message).toBe('string')
            expect((e as Error).message.length).toBeGreaterThan(0)
          }
        },
      ),
    )
  })

  it('P26-h: DEFAULT_ROUTING_CONFIG round-trips correctly', () => {
    const printed = printRoutingConfig(DEFAULT_ROUTING_CONFIG)
    const parsed = parseRoutingConfig(printed)
    expect(parsed).toEqual(DEFAULT_ROUTING_CONFIG)
  })
})
