/**
 * Живой лог Build для локальных моделей (Gemma 4) — пользователь видит раунды и стрим.
 */
import {
  extractGemma4CallLine,
  looksLikeGemma4ToolMarkup,
  looksLikeProseCodeDump,
} from './gemma4ToolFormat'

export const BUILD_TRACE_PREFIX = '[build]'

export function isBuildLiveTraceContent(text: string): boolean {
  return text.includes(BUILD_TRACE_PREFIX)
}

export function formatBuildRoundStart(round: number, maxRounds: number): string {
  return `${BUILD_TRACE_PREFIX} ▶ раунд ${round}/${maxRounds} — запрос Ollama…`
}

export interface BuildRoundEndInfo {
  finishReason: string
  toolCallsInRound: number
  text: string
}

export function summarizeBuildOutputPreview(text: string, maxLen = 72): string {
  const t = text.trim()
  if (!t) return 'пустой ответ'

  const toolLine = extractGemma4CallLine(t)
  if (toolLine) {
    const short = toolLine.replace(/\s+/g, ' ')
    return short.length <= maxLen ? short : `${short.slice(0, maxLen - 1)}…`
  }

  if (looksLikeGemma4ToolMarkup(t)) return 'tool_call (незавершён)'
  if (looksLikeProseCodeDump(t)) return 'HTML/код в чате (не tool)'
  if (/<\|think\|>/i.test(t)) return 'think…'

  const oneLine = t.replace(/\s+/g, ' ').slice(0, maxLen)
  return oneLine.length < t.length ? `${oneLine}…` : oneLine
}

export function formatBuildRoundEnd(round: number, info: BuildRoundEndInfo): string {
  const reason =
    info.finishReason === 'tool-calls' && info.toolCallsInRound === 0
      ? 'prose (без tools)'
      : info.finishReason
  const preview =
    info.text.trim().length > 0 ? summarizeBuildOutputPreview(info.text) : 'пустой ответ'
  const tools =
    info.toolCallsInRound > 0
      ? `tools=${info.toolCallsInRound} ✓`
      : 'tools=0'
  const textPart = info.text.length > 0 ? `, ${info.text.length} симв` : ', без текста'
  const tail = preview !== 'пустой ответ' ? ` · ${preview}` : ''
  return `${BUILD_TRACE_PREFIX} ◀ раунд ${round} — ${reason}, ${tools}${textPart}${tail}`
}

export function formatBuildStreamStatus(round: number, streamedText: string): string {
  const len = streamedText.length
  const preview = summarizeBuildOutputPreview(streamedText, 64)
  return `${BUILD_TRACE_PREFIX} stream · раунд ${round} · ${len} симв · ${preview}`
}

export function formatBuildRoundEndHint(round: number, info: BuildRoundEndInfo): string {
  if (info.toolCallsInRound > 0) {
    return `раунд ${round}: tool ✓`
  }
  if (info.finishReason === 'length') {
    return `раунд ${round}: лимит вывода, без tools`
  }
  if (info.text.trim().length === 0) {
    return `раунд ${round}: пусто (${info.finishReason})`
  }
  return `раунд ${round}: ${info.finishReason}`
}

/** Обновляет лог в assistant: убирает предыдущую stream-строку, добавляет новую. */
export function mergeBuildTraceLines(prev: string, line: string, maxLines = 14): string {
  const isStream = (l: string) => l.includes(`${BUILD_TRACE_PREFIX} stream ·`)
  const lines = prev.split('\n').filter((l) => l.trim().length > 0)
  const kept = isStream(line) ? lines.filter((l) => !isStream(l)) : lines
  kept.push(line)
  return kept.slice(-maxLines).join('\n')
}
