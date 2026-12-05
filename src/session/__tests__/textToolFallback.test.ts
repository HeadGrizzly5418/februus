import { describe, expect, it, vi } from 'vitest'
import { executeTextToolFallback } from '../textToolFallback'
import type { ToolSet } from 'ai'

describe('executeTextToolFallback', () => {
  it('runs read_file from legacy XML markup', async () => {
    const execute = vi.fn(async () => 'ok')
    const tools = {
      read_file: { execute },
    } as unknown as ToolSet

    const result = await executeTextToolFallback(
      'Проверю\n<path>start.bat</path></read_file>',
      tools,
    )

    expect(result.executed).toBe(true)
    expect(result.toolCallsInRound).toBe(1)
    expect(execute).toHaveBeenCalledWith(
      { path: 'start.bat' },
      expect.objectContaining({ toolCallId: expect.stringMatching(/^text_fallback_/) }),
    )
    expect(result.strippedText).not.toContain('<path>')
  })
})
