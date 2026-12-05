/**
 * Execute tool calls parsed from plain-text markup (DSML, function=, Gemma4, etc.)
 * when the model skipped native API tool_calls.
 */
import type { ToolSet } from 'ai'
import type { AgentMode } from '../types'
import { extractGemma4CallLine, extractHtmlBootstrap } from '../lib/gemma4ToolFormat'
import { extractPlanMarkdownBootstrap, extractLandingOutlineBootstrap } from '../lib/planNonCodeStep'
import { parseTextToolCalls, stripAllToolMarkup } from '../lib/xmlToolFallback'
import { useStore } from '../store'

export interface PlainToolHistoryOpts {
  conversationId: string
  mode: AgentMode
}

export interface TextToolFallbackResult {
  executed: boolean
  toolCallsInRound: number
  strippedText: string
}

export async function executeTextToolFallback(
  text: string,
  tools: ToolSet,
  opts?: { plainHistory?: PlainToolHistoryOpts },
): Promise<TextToolFallbackResult> {
  const calls = parseTextToolCalls(text)
  if (calls.length === 0) {
    return { executed: false, toolCallsInRound: 0, strippedText: text }
  }

  const call = calls[0]

  if (opts?.plainHistory) {
    const line =
      extractGemma4CallLine(text) ||
      stripAllToolMarkup(text).trim().slice(0, 800)
    if (line) {
      useStore.getState().appendMessage(opts.plainHistory.conversationId, {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: line,
        createdAt: Date.now(),
        mode: opts.plainHistory.mode,
        hidden: true,
      })
    }
  }

  const tool = tools[call.name]
  if (!tool || typeof tool.execute !== 'function') {
    return { executed: false, toolCallsInRound: 0, strippedText: text }
  }

  const toolCallId = `text_fallback_${crypto.randomUUID()}`
  try {
    await tool.execute(call.args, {
      toolCallId,
      messages: [],
      abortSignal: undefined,
    })
    return {
      executed: true,
      toolCallsInRound: 1,
      strippedText: stripAllToolMarkup(text),
    }
  } catch {
    return { executed: false, toolCallsInRound: 0, strippedText: text }
  }
}

/** Gemma wrote HTML in chat — bootstrap write_file without waiting for token format. */
export async function tryBootstrapHtmlWrite(
  text: string,
  tools: ToolSet,
  opts?: { plainHistory?: PlainToolHistoryOpts },
): Promise<TextToolFallbackResult> {
  const boot = extractHtmlBootstrap(text)
  if (!boot) return { executed: false, toolCallsInRound: 0, strippedText: text }

  const tool = tools.write_file
  if (!tool || typeof tool.execute !== 'function') {
    return { executed: false, toolCallsInRound: 0, strippedText: text }
  }

  if (opts?.plainHistory) {
    useStore.getState().appendMessage(opts.plainHistory.conversationId, {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: `[bootstrap write_file ${boot.path} from chat HTML]`,
      createdAt: Date.now(),
      mode: opts.plainHistory.mode,
      hidden: true,
    })
  }

  const toolCallId = `html_bootstrap_${crypto.randomUUID()}`
  try {
    await tool.execute(
      { path: boot.path, content: boot.content },
      { toolCallId, messages: [], abortSignal: undefined },
    )
    return {
      executed: true,
      toolCallsInRound: 1,
      strippedText: `[HTML extracted → ${boot.path}]`,
    }
  } catch {
    return { executed: false, toolCallsInRound: 0, strippedText: text }
  }
}

/** Russian landing prose → landing/content-outline.md */
export async function tryBootstrapLandingOutlineWrite(
  text: string,
  tools: ToolSet,
  opts?: { plainHistory?: PlainToolHistoryOpts },
): Promise<TextToolFallbackResult> {
  const boot = extractLandingOutlineBootstrap(text)
  if (!boot) return { executed: false, toolCallsInRound: 0, strippedText: text }

  const tool = tools.write_file
  if (!tool || typeof tool.execute !== 'function') {
    return { executed: false, toolCallsInRound: 0, strippedText: text }
  }

  if (opts?.plainHistory) {
    useStore.getState().appendMessage(opts.plainHistory.conversationId, {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: `[bootstrap write_file ${boot.path} from landing prose]`,
      createdAt: Date.now(),
      mode: opts.plainHistory.mode,
      hidden: true,
    })
  }

  const toolCallId = `landing_bootstrap_${crypto.randomUUID()}`
  try {
    await tool.execute(
      { path: boot.path, content: boot.content },
      { toolCallId, messages: [], abortSignal: undefined },
    )
    return {
      executed: true,
      toolCallsInRound: 1,
      strippedText: `[Landing outline → ${boot.path}]`,
    }
  } catch {
    return { executed: false, toolCallsInRound: 0, strippedText: text }
  }
}

/** Gemma wrote plan markdown in chat — bootstrap write_file. */
export async function tryBootstrapPlanMarkdownWrite(
  text: string,
  tools: ToolSet,
  stepId: number,
  opts?: { plainHistory?: PlainToolHistoryOpts },
): Promise<TextToolFallbackResult> {
  const boot = extractPlanMarkdownBootstrap(text, stepId)
  if (!boot) return { executed: false, toolCallsInRound: 0, strippedText: text }

  const tool = tools.write_file
  if (!tool || typeof tool.execute !== 'function') {
    return { executed: false, toolCallsInRound: 0, strippedText: text }
  }

  if (opts?.plainHistory) {
    useStore.getState().appendMessage(opts.plainHistory.conversationId, {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: `[bootstrap write_file ${boot.path} from plan prose]`,
      createdAt: Date.now(),
      mode: opts.plainHistory.mode,
      hidden: true,
    })
  }

  const toolCallId = `plan_bootstrap_${crypto.randomUUID()}`
  try {
    await tool.execute(
      { path: boot.path, content: boot.content },
      { toolCallId, messages: [], abortSignal: undefined },
    )
    return {
      executed: true,
      toolCallsInRound: 1,
      strippedText: `[Plan markdown → ${boot.path}]`,
    }
  } catch {
    return { executed: false, toolCallsInRound: 0, strippedText: text }
  }
}
