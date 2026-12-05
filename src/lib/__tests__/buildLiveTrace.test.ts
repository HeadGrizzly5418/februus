import { describe, expect, it } from 'vitest'
import {
  formatBuildRoundEnd,
  formatBuildStreamStatus,
  isBuildLiveTraceContent,
  mergeBuildTraceLines,
  summarizeBuildOutputPreview,
} from '../buildLiveTrace'

describe('buildLiveTrace', () => {
  it('detects trace content', () => {
    expect(isBuildLiveTraceContent('[build] ▶ раунд 1/200')).toBe(true)
  })

  it('summarizes gemma tool line', () => {
    const t =
      '<|tool_call>call:write_file{path:<|"|>a.html<|"|>,content:<|"|>x<|"|>}<|tool_call|>'
    expect(summarizeBuildOutputPreview(t)).toContain('write_file')
  })

  it('merges stream lines', () => {
    const prev = '[build] ▶ раунд 1/200\n[build] stream · раунд 1 · 10 симв · x'
    const next = mergeBuildTraceLines(prev, '[build] stream · раунд 1 · 20 симв · y')
    expect(next.split('\n').filter((l) => l.includes('stream')).length).toBe(1)
    expect(next).toContain('20 симв')
  })

  it('formats round end', () => {
    const line = formatBuildRoundEnd(2, {
      finishReason: 'unknown',
      toolCallsInRound: 0,
      text: '',
    })
    expect(line).toContain('раунд 2')
    expect(line).toContain('tools=0')
  })

  it('formats stream status', () => {
    expect(formatBuildStreamStatus(1, 'hello')).toContain('5 симв')
  })
})
