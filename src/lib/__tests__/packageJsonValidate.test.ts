import { describe, expect, it } from 'vitest'
import { validatePackageJsonContent } from '../packageJsonValidate'

describe('validatePackageJsonContent', () => {
  it('rejects truncated JSON from weak models', () => {
    const bad = '{"name":"vk","scripts":{"start":"electron ."}'
    const r = validatePackageJsonContent(bad)
    expect(r.ok).toBe(false)
  })

  it('formats valid JSON with newlines', () => {
    const good =
      '{"name":"vk-app","main":"main.js","dependencies":{"electron":"^30.0.0"}}'
    const r = validatePackageJsonContent(good)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.formatted).toContain('\n')
      expect(JSON.parse(r.formatted)).toMatchObject({ name: 'vk-app' })
    }
  })
})
