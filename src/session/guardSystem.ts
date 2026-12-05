/**
 * GuardSystem — multi-level loop guard detection.
 *
 * Replaces scattered guard logic in runAiSession.ts with a unified
 * state machine. All guards are pure functions — no store access.
 */

import type { AgentMode } from '../types'
import { looksLikeBrokenToolXml } from '../lib/xmlToolFallback'

// ── Constants ──────────────────────────────────────────────────────────

export const MAX_EMPTY_ROUNDS = 3 // was 5 — too permissive for Build mode
export const MAX_SAME_FILE_READS = 2 // triggers at 3rd read
export const MAX_CONSECUTIVE_EXPLORE = 6

const EXPLORE_TOOLS = new Set([
  'list_files', 'list', 'read_file', 'read',
  'find_files', 'search_workspace', 'search',
  'find_symbol', 'graph_query',
])

const MUTATE_TOOLS = new Set([
  'write_file', 'create', 'str_replace', 'edit',
  'delete_path', 'delete', 'run_command', 'shell',
  'open_url', 'finish_task', 'finish',
])

// ── State ──────────────────────────────────────────────────────────────

export interface GuardState {
  emptyRounds: number
  consecutiveExplore: number
  fileReads: Map<string, number>
  /** Tool names from the most recent round (for doom loop detection). */
  lastRoundTools: string[]
  /** Set of tool calls from the current session for pattern detection. */
  sessionToolCalls: Array<{ name: string; args: Record<string, unknown> }>
}

export function createGuardState(): GuardState {
  return {
    emptyRounds: 0,
    consecutiveExplore: 0,
    fileReads: new Map(),
    lastRoundTools: [],
    sessionToolCalls: [],
  }
}

// ── Round Result (from processor) ─────────────────────────────────────

export interface RoundSnapshot {
  toolCallsInRound: number
  toolNames: string[]
  toolArgs: Array<{ name: string; args: Record<string, unknown> }>
  textOutput: string
}

// ── Guard Result ───────────────────────────────────────────────────────

export interface GuardResult {
  /** true = stop the loop immediately */
  stop: boolean
  /** Human-readable reason for stopping (for UI feedback) */
  reason?: string
  /** Updated guard state (caller must apply) */
  state: GuardState
}

// ── Guard Evaluators ───────────────────────────────────────────────────

/**
 * Evaluate ALL guards against the current state + latest round.
 * Returns first violation found (priority order).
 */
export function evaluateGuards(
  mode: AgentMode,
  state: GuardState,
  round: RoundSnapshot,
  roundNumber: number,
  maxRounds: number,
  toolFinished: boolean,
): GuardResult {
  // Check 1: Agent finished — allow stop
  if (toolFinished) {
    return { stop: true, reason: 'Agent called finish_task', state }
  }

  // Check 2: Plan mode — always continue (no mutations expected)
  if (mode === 'plan') {
    return { stop: false, state }
  }

  // Check 3: Max rounds exhausted
  if (roundNumber >= maxRounds) {
    return { stop: true, reason: `Max rounds (${maxRounds}) reached`, state }
  }

  // Check 4: Empty round guard
  const emptyCheck = checkEmptyRounds(mode, state, round)
  if (emptyCheck.stop) return emptyCheck

  // Check 5: Read loop guard
  const readCheck = checkReadLoop(state, round)
  if (readCheck.stop) return readCheck

  // Check 6: Explore loop guard
  const exploreCheck = checkExploreLoop(state, round)
  if (exploreCheck.stop) return exploreCheck

  // Check 7: Doom loop guard
  const doomCheck = checkDoomLoop(state, round)
  if (doomCheck.stop) return doomCheck

  // All clear — continue
  return {
    stop: false,
    state: {
      ...state,
      lastRoundTools: round.toolNames,
      sessionToolCalls: [...state.sessionToolCalls, ...round.toolArgs],
    },
  }
}

// ── Individual Guards ──────────────────────────────────────────────────

function checkEmptyRounds(
  mode: AgentMode,
  state: GuardState,
  round: RoundSnapshot,
): GuardResult {
  if (mode !== 'build' && mode !== 'pentest') {
    return { stop: false, state }
  }

  const hadToolWork = round.toolCallsInRound > 0
  const brokenXml = round.textOutput.trim().length > 0 &&
    looksLikeBrokenToolXml(round.textOutput)

  if (hadToolWork && !brokenXml) {
    return {
      stop: false,
      state: { ...state, emptyRounds: 0 },
    }
  }

  const newEmpty = state.emptyRounds + 1
  const stop = newEmpty >= MAX_EMPTY_ROUNDS

  return {
    stop,
    reason: stop
      ? `Agent produced ${newEmpty} empty rounds without tool calls`
      : undefined,
    state: { ...state, emptyRounds: newEmpty },
  }
}

function checkReadLoop(
  state: GuardState,
  round: RoundSnapshot,
): GuardResult {
  // Only check if this round had reads
  const reads = round.toolArgs.filter((t) =>
    t.name === 'read_file' || t.name === 'read',
  )
  if (reads.length === 0) {
    return { stop: false, state }
  }

  const newReads = new Map(state.fileReads)
  for (const read of reads) {
    const path = (read.args.path as string) ?? ''
    const prev = newReads.get(path) ?? 0
    newReads.set(path, prev + 1)
  }

  const maxRepeats = Math.max(0, ...newReads.values())
  if (maxRepeats > MAX_SAME_FILE_READS) {
    const overread = [...newReads.entries()]
      .filter(([, c]) => c > MAX_SAME_FILE_READS)
      .map(([p]) => p)
      .slice(0, 3)
      .join(', ')
    return {
      stop: true,
      reason: `Same file(s) read > ${MAX_SAME_FILE_READS} times: ${overread}`,
      state: { ...state, fileReads: newReads },
    }
  }

  return {
    stop: false,
    state: { ...state, fileReads: newReads },
  }
}

function checkExploreLoop(
  state: GuardState,
  round: RoundSnapshot,
): GuardResult {
  const { toolNames } = round
  if (toolNames.length === 0) {
    return { stop: false, state: { ...state, consecutiveExplore: 0 } }
  }

  const hasFinish = toolNames.some((n) =>
    n === 'finish_task' || n === 'finish',
  )
  if (hasFinish) {
    return { stop: false, state: { ...state, consecutiveExplore: 0 } }
  }

  const onlyExplore = toolNames.every((n) => EXPLORE_TOOLS.has(n))
  const hasMutate = toolNames.some((n) => MUTATE_TOOLS.has(n))

  if (onlyExplore && !hasMutate) {
    const next = state.consecutiveExplore + 1
    const stop = next >= MAX_CONSECUTIVE_EXPLORE
    return {
      stop,
      reason: stop
        ? `Agent explored for ${next} consecutive rounds without mutation`
        : undefined,
      state: { ...state, consecutiveExplore: next },
    }
  }

  // Mutation in this round — reset counter
  return {
    stop: false,
    state: { ...state, consecutiveExplore: 0 },
  }
}

function checkDoomLoop(
  state: GuardState,
  round: RoundSnapshot,
): GuardResult {
  const { toolNames, toolArgs } = round
  if (toolNames.length === 0) {
    return { stop: false, state }
  }

  // Check if this round's tools are identical to last round's
  const lastNames = state.lastRoundTools
  if (lastNames.length === 0 || lastNames.length !== toolNames.length) {
    return { stop: false, state }
  }

  // Build a key from tool names + key args (path/command)
  const roundKey = buildDoomKey(toolArgs)
  const lastKey = buildDoomKey(
    state.sessionToolCalls.slice(-toolNames.length),
  )

  if (roundKey === lastKey && roundKey !== '') {
    return {
      stop: true,
      reason: `Doom loop detected: identical tool calls ${roundKey}`,
      state,
    }
  }

  return { stop: false, state }
}

function buildDoomKey(
  calls: Array<{ name: string; args: Record<string, unknown> }>,
): string {
  return calls
    .map((c) => {
      const norm = c.name === 'create' ? 'write_file'
        : c.name === 'edit' ? 'str_replace'
        : c.name === 'read' ? 'read_file'
        : c.name === 'terminal' ? 'run_command'
        : c.name === 'list' ? 'list_files'
        : c.name === 'search' ? 'search_workspace'
        : c.name === 'symbol' ? 'find_symbol'
        : c.name
      const path = c.args.path ?? c.args.command ?? ''
      return `${norm}:${path}`
    })
    .join('|')
}
