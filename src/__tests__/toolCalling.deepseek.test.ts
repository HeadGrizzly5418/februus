import { describe, expect, it } from 'vitest'
import { modelRejectsRequiredToolChoice } from '../toolCalling'

describe('modelRejectsRequiredToolChoice', () => {
  it('blocks required tool_choice for DeepSeek thinking models', () => {
    expect(modelRejectsRequiredToolChoice('deepseek-v4-flash-free')).toBe(true)
    expect(modelRejectsRequiredToolChoice('deepseek-r1')).toBe(true)
    expect(modelRejectsRequiredToolChoice('deepseek-reasoner')).toBe(true)
  })

  it('allows required tool_choice for other models', () => {
    expect(modelRejectsRequiredToolChoice('gpt-4o')).toBe(false)
    expect(modelRejectsRequiredToolChoice('deepseek-coder')).toBe(false)
    expect(modelRejectsRequiredToolChoice('qwen2.5-coder:7b')).toBe(false)
  })
})
