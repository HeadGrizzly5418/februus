/**
 * Unified Februus agent session for Build + Plan.
 *
 * Model-driven (OpenCode-style): the model gets a system prompt (mode +
 * rules/ECC/memory/skills), the project context (tasks.md as read-only
 * context) and the native tool set — then it thinks for itself and drives
 * the whole task through tools in an outer loop until finish_task.
 *
 * No deterministic scaffolding, no kickstart, no code-only "Plan Run"
 * steps and no weak-model hard-block: everything goes through the LLM.
 */
import type { CoreMessage } from 'ai'
import type { AgentLoopOptions } from '../agentLoop'
import { systemPromptForMode, providerHintForModel, resolveSystemPrompt } from '../modes'
import { runPrePromptHooks, runPostPromptHooks } from '../lib/pluginHooks'
import { useStore } from '../store'
import { preflightProvider } from '../lib/agent/providerPreflight'
import { hydrateSecretsFromSafeStorage } from '../lib/secretsShim'
import { normalizeProviderConfig } from '../providers'
import { resolveInjectionPolicy } from '../lib/agent/subsystemCoordinator'
import { buildSystemContextSections } from '../lib/agent/systemContext'
import { buildTermRequestOpts } from '../lib/terminal/termRequestOpts'
import { isWeakModel } from '../toolCalling'
import {
  shouldPlanFirst,
  resolveBuildWorkflowSnippet,
  isTasksMdPath,
  buildConversationalSnippet,
  buildArchitectureChoiceSnippet,
} from '../lib/buildPlan'
import {
  looksLikeCreationRequest,
  looksLikePlanExecutionRequest,
  looksLikeAdjustmentRequest,
  looksLikeStackSpecified,
  looksLikePlanOnlyRequest,
  looksLikeNewPlanRequest,
  looksLikeConversationalTurn,
  needsArchitectureChoiceFirst,
  looksLikeRuntimeErrorReport,
  looksLikeFixContinuation,
  looksLikeShortFixCommand,
  looksLikeChatExecuteHandoff,
  looksLikeCreationFromChatContext,
  resolveEffectiveBuildTask,
  isReadOnlyStudyRequest,
  stripAttachedContext,
} from '../lib/buildIntent'
import { resolveChatHandoffBuildTask } from '../lib/chatBuildHandoff'
import {
  buildStudySnippet,
  ensureGraphForStudy,
  loadExistingProjectStudySnippet,
  STUDY_TOOL_ALLOWLIST,
} from '../lib/agent/studyMode'
import { buildPentestSkillsContext } from '../lib/pentest/pentestSkills'
import {
  buildPentestLabContext,
  buildPentestLabCasualToolHint,
  buildPentestLabSystemPrompt,
} from '../lib/pentest/pentestLabPrompt'
import { resolvePentestLabCasual } from '../lib/pentest/pentestLabMode'
import {
  buildFullLabHeadSection,
  buildPentestLabFullModeStub,
  loadFullLabPrompt,
  resolvePentestLabDir,
} from '../lib/pentest/pentestLabFullMode'
import { resolvePentestLabToolContext } from '../lib/pentest/pentestLabWorkspace'
import { buildFebruusIdentityPrompt } from '../lib/februusIdentity'
import {
  buildCompactIdentityPrompt,
  capSystemPrompt,
  compactNudgeForLocal,
  localContextPreflightWarning,
  localLeanInjectionFlags,
  LOCAL_AGENT_MAX_TOKENS,
  resolveForceTools,
  shouldUseLocalLean,
  shouldUseCloudLean,
  withEffectiveLocalContext,
  ollamaStreamProviderOptions,
} from '../lib/agent/localLean'
import { resolveLocalSession } from '../lib/agent/localAgentProtocol'
import { shouldApplyGodMode } from '../lib/fullMode'
import { buildFullModeHeadSection, loadV4Prompt } from '../lib/fullMode'
import { scheduleGraphRescan } from '../lib/understand/graphMaintenance'
import {
  analyzeWorkspaceProfile,
  buildWorkspaceProfileSnippet,
} from '../lib/workspaceProfile'
import {
  buildCreationScaffoldSnippet,
  projectLacksAppScaffold,
  buildEmptyProjectWriteSnippet,
} from '../lib/buildFinishGate'
import {
  auditAgentEvent,
  auditPreflight,
  auditPromptComposition,
  auditRound,
} from '../lib/agent/agentAudit'
import { createFebruusLanguageModel } from './modelProvider'
import { toCoreMessages } from './messages'
import { buildContextWindow, summarizeMessages, trimMessagesForCasualChat, trimMessagesForFocusedTask } from '../contextBuilder'
import { buildFebruusToolSet, type ToolSessionState } from './februusTools'
import {
  runSessionLoop,
  runSessionProcessor,
  MAX_ROUNDS_BUILD,
  MAX_ROUNDS_PLAN,
  MAX_ROUNDS_PENTEST_LAB,
} from './processor'
import { evaluateContinueAfterStop } from './agentLoopPolicy'
import {
  MAX_RECOVERY_PASSES,
  MAX_RECOVERY_ROUNDS,
  RECOVERY_CONTINUE_NUDGE,
  EXPLORATION_STALL_NUDGE,
  countSessionToolSteps,
  detectExplorationStall,
  lastUserMessageIndex,
  sessionHadFileEdits,
  shouldAttemptAgentRecovery,
} from './agentLoopRecovery'
import { buildRuntimeFixSnippet } from '../lib/runtimeFixPrompt'

import { buildPlanRunCompletionNudge, buildPlanRunWriteFirstNudge, buildPlanRunForceFinishNudge, parsePlanRunArtifactPath } from '../lib/planRunGuard'
import { looksLikeSinglePlanRunStep, looksLikeLaunchScriptTask, parsePlanRunStepId, parsePlanRunStepTitle } from '../lib/buildIntent'
import { persistNonCodePlanStep } from '../lib/planNonCodeStep'
import { replaceTasksMdCheckbox } from '../lib/tasksMdReplace'
import {
  createGuardState,
  evaluateGuards,
  type RoundSnapshot,
} from './guardSystem'
import { selectNudge } from './nudgeEngine'
import {
  formatBuildRoundEnd,
  formatBuildRoundEndHint,
  formatBuildRoundStart,
  formatBuildStreamStatus,
  mergeBuildTraceLines,
} from '../lib/buildLiveTrace'
import { looksLikeProseCodeDump, gemma4StopSequences, isGemma4Model } from '../lib/gemma4ToolFormat'
import { looksLikeBrokenToolXml } from '../lib/xmlToolFallback'

import {
  BUILD_LENGTH_NUDGE,
  BUILD_CONTINUE_NUDGE,
  DOOM_LOOP_NUDGE,
  EMPTY_PROJECT_WRITE_NUDGE,
  EMPTY_ROUND_NUDGE,
  GEMMA4_EMPTY_PROJECT_NUDGE,
  GEMMA4_LENGTH_NUDGE,
  GEMMA4_NATIVE_EMPTY_NUDGE,
  GEMMA4_NATIVE_LENGTH_NUDGE,
  GEMMA4_NATIVE_REPEAT_NUDGE,
  GEMMA4_NATIVE_FINISH_NUDGE,
  GEMMA4_FINISH_NUDGE,
  GEMMA4_NATIVE_TOOL_NUDGE,
  GEMMA4_REPEAT_NUDGE,
  GEMMA4_TOOL_NUDGE,
  BUILD_ERROR_RECOVERY_NUDGE,
  BUILD_EXECUTE_CODE_NUDGE,
  GEMMA4_BUILD_EXECUTE_CODE_NUDGE,
  REPEATED_READ_NUDGE,
  REPEATED_LIST_NUDGE,
  LAUNCH_SCRIPT_FINISH_NUDGE,
  LAUNCH_SCRIPT_PIPE_FALLBACK_NUDGE,
  LAUNCH_SCRIPT_VERIFY_NUDGE,
  PENTEST_EXECUTE_NUDGE,
  PENTEST_GO_INSTALL_NUDGE,
  PENTEST_LIST_LOOP_NUDGE,
  TOOL_MARKUP_NUDGE,
  buildTasksMdCheckboxNudge,
  februusRuntimePrompt,
  formatAgentError,
  formatRoundHint,
  formatSessionIncomplete,
  formatStepHint,
  synthesizeSessionToolSummary,
} from './agentProgress'
import { humanizeProviderError } from '../lib/errors'
import { notifyAgentFinished } from '../lib/agentNotify'
import { ensureNotificationPermission } from '../lib/osNotification'
import type { ChatMessage, ProviderConfig } from '../types'
import type { AgentStep } from '../types'

/** Явное напоминание задачи — модель часто теряется в 20–45K system prompt. */
function buildUserTaskSection(userText: string): string {
  const t = userText.trim()
  if (!t) return ''
  const ru = /[а-яё]/i.test(t)
  const langLine = ru
    ? 'Язык ответа и планов (tasks.md): русский, как у пользователя.'
    : ''
  return [
    '=== ТЕКУЩАЯ ЗАДАЧА ПОЛЬЗОВАТЕЛЯ (главный приоритет — делай именно это) ===',
    t.length > 12000 ? `${t.slice(0, 12000)}\n…[обрезано]` : t,
    langLine,
    '=== КОНЕЦ ЗАДАЧИ — не меняй цель, не уходи в другой проект/стек без явной просьбы ===',
  ]
    .filter(Boolean)
    .join('\n')
}

function recentConversationContext(
  conversationId: string,
  excludeMessageId?: string,
): string {
  const conv = useStore.getState().findConversationById(conversationId)
  if (!conv) return ''
  const parts: string[] = []
  for (let i = conv.messages.length - 1; i >= 0 && parts.length < 4; i--) {
    const m = conv.messages[i]
    if (m.id === excludeMessageId) continue
    if (m.role !== 'user' && m.role !== 'assistant') continue
    if (!m.content?.trim()) continue
    parts.unshift(m.content.slice(0, 6000))
  }
  return parts.join('\n\n')
}

function buildLoopCoreMessages(
  conversationId: string,
  assistantId: string,
  userMessage: ChatMessage,
  system: string,
  provider: ProviderConfig,
  casual = false,
  focusedTask = false,
): CoreMessage[] {
  const conv = useStore.getState().findConversationById(conversationId)
  if (!conv) return toCoreMessages([userMessage])

  let prior = conv.messages.filter(
    (m) => m.id !== assistantId && m.id !== userMessage.id,
  )
  if (casual) prior = trimMessagesForCasualChat(prior)
  else if (focusedTask) prior = trimMessagesForFocusedTask(prior)

  const convForBuild = {
    ...conv,
    messages: prior,
    ...(casual || focusedTask ? { summary: undefined, summarizedUpTo: undefined } : {}),
  }
  const built = buildContextWindow(system, convForBuild, userMessage, provider)

  // Auto-compaction (OpenCode-style): если контекст переполнен и сообщения
  // отброшены — суммиризируем их асинхронно, чтобы не потерять контекст.
  if (built.shouldSummarize && !casual && !focusedTask) {
    const { older } = built.shouldSummarize
    const storeNow = useStore.getState()
    const liveConv = storeNow.findConversationById(conversationId)
    if (liveConv) {
      summarizeMessages(provider, liveConv.summary, older).then((summary) => {
        if (summary) {
          const droppedCount = older.length
          const currentUpTo = liveConv.summarizedUpTo ?? 0
          useStore.getState().setConversationSummary(conversationId, summary, currentUpTo + droppedCount)
        }
      })
    }
  }

  // buildContextWindow кладёт system в messages[0] — streamText получает system отдельно.
  return toCoreMessages(built.messages.slice(1))
}

function collectSessionToolSummary(conversationId: string): {
  userTask: string
  tasksMdOps: number
  nonTasksMdPaths: string[]
  checkboxDone: boolean
} {
  const conv = useStore.getState().findConversationById(conversationId)
  if (!conv) {
    return { userTask: '', tasksMdOps: 0, nonTasksMdPaths: [], checkboxDone: false }
  }

  let startIdx = 0
  let userTask = ''
  for (let i = conv.messages.length - 1; i >= 0; i--) {
    const m = conv.messages[i]
    if (m.role === 'user' && !m.hidden) {
      startIdx = i
      userTask = m.content ?? ''
      break
    }
  }

  let tasksMdOps = 0
  const nonTasksMdPaths: string[] = []
  let checkboxDone = false

  for (let i = startIdx + 1; i < conv.messages.length; i++) {
    const m = conv.messages[i]
    if (m.role !== 'tool') continue
    const step = m.step
    if (!step || !('path' in step) || !step.path) continue
    if (isTasksMdPath(step.path)) {
      if (step.kind === 'read' || step.kind === 'edit') tasksMdOps++
      if (step.kind === 'edit' && /чекбокс задачи обновлён|УЖЕ \[x\]/i.test(m.content ?? '')) {
        checkboxDone = true
      }
    } else if (step.kind === 'create' || step.kind === 'edit') {
      if (!nonTasksMdPaths.includes(step.path)) nonTasksMdPaths.push(step.path)
    }
  }

  return { userTask, tasksMdOps, nonTasksMdPaths, checkboxDone }
}

function detectRepeatedReadLoop(
  messages: Array<{ role: string; step?: { kind?: string; path?: string } }>,
): string | null {
  const counts = new Map<string, number>()
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role === 'user') break
    if (m.role !== 'tool' || m.step?.kind !== 'read' || !m.step.path) continue
    const p = m.step.path.replace(/\\/g, '/')
    const n = (counts.get(p) ?? 0) + 1
    counts.set(p, n)
    if (n >= 4) return p
  }
  return null
}

function detectRepeatedListLoop(
  messages: Array<{ role: string; step?: { kind?: string } }>,
): boolean {
  let listCount = 0
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role === 'user') break
    if (m.role !== 'tool') continue
    if (m.step?.kind === 'list') {
      listCount++
      if (listCount >= 5) return true
    } else if (m.step?.kind === 'write' || m.step?.kind === 'create' || m.step?.kind === 'edit') {
      break
    }
  }
  return false
}

function toolResultSaysEmptyProject(content: string): boolean {
  return /проект пуст|файлов не найдено|нет файлов \(или/i.test(content)
}

function resolveNudgeGoalFromChat(messages: ChatMessage[]): string {
  const userIdx = lastUserMessageIndex(messages)
  if (userIdx < 0) return ''
  const handoff = messages[userIdx]?.content ?? ''
  if (!looksLikeChatExecuteHandoff(handoff)) return handoff
  for (let i = userIdx - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role === 'user' && !m.hidden && m.content && m.content.trim().length > 40) {
      return `${handoff}\n\n${m.content.slice(0, 3000)}`
    }
  }
  return handoff
}

function detectEmptyProjectProbe(
  messages: Array<{ role: string; content?: string; step?: { kind?: string } }>,
): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role === 'user') break
    if (m.role !== 'tool') continue
    if (toolResultSaysEmptyProject(m.content ?? '')) return true
    if (m.step?.kind === 'list' || m.step?.kind === 'search') {
      if (/не найдено|пуст|0 файлов/i.test(m.content ?? '')) return true
    }
  }
  return false
}

function pickContinueNudge(conversationId: string, gemma4 = false): string {
  const store = useStore.getState()
  const conv = store.findConversationById(conversationId)
  if (!conv) return BUILD_CONTINUE_NUDGE

  const doomLoop = detectDoomLoop(conv.messages)
  if (doomLoop) {
    return gemma4 ? GEMMA4_REPEAT_NUDGE : DOOM_LOOP_NUDGE
  }

  if (gemma4 && detectRepeatedPlainWriteLoop(conv.messages)) {
    return GEMMA4_REPEAT_NUDGE
  }

  if (store.pentestLabState.conversations.some((c) => c.id === conversationId)) {
    if (detectRepeatedListLoop(conv.messages)) {
      return PENTEST_LIST_LOOP_NUDGE
    }
    for (let i = conv.messages.length - 1; i >= 0; i--) {
      const m = conv.messages[i]
      if (m.role === 'user') break
      if (m.role !== 'tool' || m.step?.kind !== 'terminal') continue
      const step = m.step as Extract<typeof m.step, { kind: 'terminal' }>
      const out = `${step.command ?? ''}\n${step.output ?? ''}`
      if (
        /\bgo\s+install\b/i.test(step.command ?? '') &&
        (/CommandNotFoundException/i.test(out) || /not recognized/i.test(out) || /не распознана/i.test(out))
      ) {
        return PENTEST_GO_INSTALL_NUDGE
      }
      break
    }
    return PENTEST_EXECUTE_NUDGE
  }

  const repeatedRead = detectRepeatedReadLoop(conv.messages)
  if (repeatedRead) {
    return `${REPEATED_READ_NUDGE} Файл: ${repeatedRead}.`
  }

  const nudgeGoal = resolveNudgeGoalFromChat(conv.messages)
  if (
    detectEmptyProjectProbe(conv.messages) &&
    looksLikeCreationFromChatContext(nudgeGoal.split('\n')[0] ?? '', nudgeGoal)
  ) {
    return EMPTY_PROJECT_WRITE_NUDGE
  }

  if (detectRepeatedListLoop(conv.messages)) {
    return REPEATED_LIST_NUDGE
  }
  const userIdx = lastUserMessageIndex(conv.messages)
  if (userIdx >= 0 && detectExplorationStall(conv.messages, userIdx)) {
    return EXPLORATION_STALL_NUDGE
  }

  const summary = collectSessionToolSummary(conversationId)
  const stepId = parsePlanRunStepId(summary.userTask)
  const { tasksMdOps, nonTasksMdPaths, checkboxDone } = summary

  if (
    looksLikeSinglePlanRunStep(summary.userTask) &&
    (checkboxDone || (stepId != null && nonTasksMdPaths.length > 0))
  ) {
    const nudge = buildPlanRunCompletionNudge(summary.userTask, nonTasksMdPaths, checkboxDone)
    if (nudge) return nudge
  }

  // Plan Run write-stall: файл создан, но модель перезаписывает его снова
  if (
    looksLikeSinglePlanRunStep(summary.userTask) &&
    !checkboxDone &&
    nonTasksMdPaths.length > 0 &&
    detectRepeatedPlainWriteLoop(conv.messages)
  ) {
    return buildPlanRunForceFinishNudge(summary.userTask, nonTasksMdPaths)
  }

  const nonTasksMdWrite = nonTasksMdPaths.length > 0
  if (looksLikeSinglePlanRunStep(summary.userTask) && !nonTasksMdWrite) {
    const writeFirst = buildPlanRunWriteFirstNudge(summary.userTask)
    if (writeFirst) return writeFirst
  }
  if (tasksMdOps >= 1 && !nonTasksMdWrite) return BUILD_EXECUTE_CODE_NUDGE
  if (tasksMdOps >= 3 && nonTasksMdWrite && looksLikeSinglePlanRunStep(summary.userTask)) {
    return buildPlanRunCompletionNudge(summary.userTask, nonTasksMdPaths, false) ?? BUILD_EXECUTE_CODE_NUDGE
  }

  for (let i = conv.messages.length - 1; i >= 0; i--) {
    const m = conv.messages[i]
    if (m.role === 'assistant' && m.content && looksLikeBrokenToolXml(m.content)) {
      return TOOL_MARKUP_NUDGE
    }
    if (m.role !== 'tool' || !m.content?.trim()) continue
    const c = m.content
    if (/februus-elev|ENOENT.*pipe|elevated worker/i.test(c) && /\.bat|start\.bat/i.test(c)) {
      return LAUNCH_SCRIPT_PIPE_FALLBACK_NUDGE
    }
    if (/УЖЕ \[x\]|finish_task/i.test(c)) {
      return 'Шаг уже [x]. Вызови finish_task — больше не трогай tasks.md.'
    }
    if (/План уже на диске/i.test(c)) {
      return (
        'tasks.md уже сохранён. НЕ write_file/read_file tasks.md. ' +
        'Правь исходники (backend/, frontend/) или вызови finish_task, если всё готово.'
      )
    }
    if (/\[finish_task\]\s*Отклонено/i.test(c)) {
      return BUILD_ERROR_RECOVERY_NUDGE
    }
    if (/tasks\.md.*(?:не найден|old_string|строка задачи)/i.test(c) || /\[str_replace .+tasks\.md\].*ОШИБКА/i.test(c)) {
      return buildTasksMdCheckboxNudge(summary.userTask)
    }
    if (/сначала создай исходник|PLAN RUN — сначала исходники/i.test(c)) {
      const writeFirst = buildPlanRunWriteFirstNudge(summary.userTask)
      if (writeFirst) return writeFirst
    }
    if (/Не перезаписывай tasks\.md|Plan Run:|ЗАБЛОКИРОВАН.*tasks\.md/i.test(c)) {
      if (looksLikeSinglePlanRunStep(summary.userTask) && nonTasksMdPaths.length === 0) {
        const writeFirst = buildPlanRunWriteFirstNudge(summary.userTask)
        if (writeFirst) return writeFirst
      }
      return BUILD_EXECUTE_CODE_NUDGE
    }
    if (
      /(?:ошибка|error|failed|ОШИБКА|ЗАБЛОКИРОВАН|traceback|exception|exit code [1-9])/i.test(c)
    ) {
      return BUILD_ERROR_RECOVERY_NUDGE
    }
    break
  }

  if (looksLikeLaunchScriptTask(summary.userTask)) {
    let wroteBat = false
    let verifyOk = false
    let readBatCount = 0
    for (const m of conv.messages) {
      if (m.role !== 'tool') continue
      if (m.step?.kind === 'read' && m.step.path && /start\.bat$/i.test(m.step.path)) {
        readBatCount++
      }
      if (m.step?.kind === 'create' && m.step.path && /\.bat$/i.test(m.step.path)) wroteBat = true
      if (m.step?.kind === 'edit' && m.step.path && /\.bat$/i.test(m.step.path)) wroteBat = true
      const term = m.step?.kind === 'terminal' ? m.step : null
      const isTerminal = term != null || m.toolName === 'run_command'
      if (!isTerminal) continue
      const content = m.content ?? ''
      const failed =
        term?.status === 'error' ||
        term?.status === 'timeout' ||
        term?.status === 'blocked' ||
        (typeof term?.exitCode === 'number' && term.exitCode !== 0) ||
        /exit code [1-9]|✗|ОШИБКА запуска|ENOENT.*pipe/i.test(content)
      const ok =
        !failed &&
        (term?.status === 'done' ||
          /✓|→ exit 0|exit 0/i.test(content))
      if (ok) verifyOk = true
    }
    if ((wroteBat && verifyOk) || (verifyOk && readBatCount >= 1)) {
      return LAUNCH_SCRIPT_FINISH_NUDGE
    }
    if (readBatCount >= 2 && wroteBat) {
      return LAUNCH_SCRIPT_FINISH_NUDGE
    }
    if (wroteBat) return LAUNCH_SCRIPT_VERIFY_NUDGE
  }

  return BUILD_CONTINUE_NUDGE
}

/**
 * OpenCode-style doom loop detection:
 * 3+ consecutive identical tool calls (same tool + same key args).
 */
function detectDoomLoop(
  messages: ChatMessage[],
): { toolName: string; key: string; count: number } | null {
  const toKey = (m: ChatMessage): { toolName: string; key: string } | null => {
    const step = m.step as AgentStep | undefined
    if (!step) return null
    const name = m.toolName ?? step.kind ?? ''
    const norm = name === 'create' ? 'write_file'
      : name === 'edit' ? 'str_replace'
      : name === 'read' ? 'read_file'
      : name === 'terminal' ? 'run_command'
      : name === 'list' ? 'list_files'
      : name === 'search' ? 'search_workspace'
      : name === 'symbol' ? 'find_symbol'
      : name
    const path = 'path' in step ? (step as { path?: string }).path : undefined
    const command = 'command' in step ? (step as { command?: string }).command : undefined
    const key = command ?? path ?? norm
    return { toolName: norm, key }
  }

  let consecutive = 0
  let last = null as { toolName: string; key: string } | null
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role === 'user' && !m.hidden) break
    if (m.role !== 'tool') continue
    const entry = toKey(m)
    if (!entry) continue
    if (last && entry.toolName === last.toolName && entry.key === last.key) {
      consecutive++
      if (consecutive >= 2) {
        return { toolName: entry.toolName, key: entry.key, count: consecutive + 1 }
      }
    } else {
      consecutive = 0
    }
    last = entry
  }
  return null
}

function detectRepeatedPlainWriteLoop(
  messages: Array<{ role: string; content?: string; step?: { kind?: string; path?: string }; toolName?: string }>,
): boolean {
  const counts = new Map<string, number>()
  let consecutiveSamePath = 0
  let lastPath = ''
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role === 'user' && !(m as { hidden?: boolean }).hidden) break
    if (m.role !== 'tool') continue
    const isWrite =
      m.toolName === 'write_file' ||
      m.step?.kind === 'create'
    if (!isWrite) continue
    const path = m.step?.path ? m.step.path.replace(/\\/g, '/') : 'unknown'
    // Detect 2+ consecutive write_file to same path (aggressive)
    if (path === lastPath) {
      consecutiveSamePath++
      if (consecutiveSamePath >= 1) return true
    } else {
      consecutiveSamePath = 0
    }
    lastPath = path
    // Detect 3+ total write_file to same path
    const n = (counts.get(path) ?? 0) + 1
    counts.set(path, n)
    if (n >= 3) return true
  }
  return false
}

function nudgeForGemma4Protocol(nudge: string, gemma4: boolean, nativeTools = false): string {
  if (!gemma4) return nudge
  if (nativeTools) {
    if (nudge === EMPTY_PROJECT_WRITE_NUDGE) return GEMMA4_NATIVE_EMPTY_NUDGE
    if (nudge === TOOL_MARKUP_NUDGE) return GEMMA4_NATIVE_TOOL_NUDGE
    if (nudge === BUILD_LENGTH_NUDGE) return GEMMA4_NATIVE_LENGTH_NUDGE
    if (nudge === GEMMA4_REPEAT_NUDGE) return GEMMA4_NATIVE_REPEAT_NUDGE
    if (nudge === BUILD_EXECUTE_CODE_NUDGE) return GEMMA4_BUILD_EXECUTE_CODE_NUDGE
    return nudge
  }
  if (nudge === EMPTY_PROJECT_WRITE_NUDGE) return GEMMA4_EMPTY_PROJECT_NUDGE
  if (nudge === TOOL_MARKUP_NUDGE) return GEMMA4_TOOL_NUDGE
  if (nudge === BUILD_LENGTH_NUDGE) return GEMMA4_LENGTH_NUDGE
  if (nudge === BUILD_EXECUTE_CODE_NUDGE) return GEMMA4_BUILD_EXECUTE_CODE_NUDGE
  return nudge
}

export async function runAiSession(opts: AgentLoopOptions): Promise<void> {
  const { conversationId, userMessage, signal } = opts
  let ctx = opts.ctx
  if (opts.pentestLab) {
    ctx = await resolvePentestLabToolContext(opts.pentestLabDir, ctx)
  }
  const provider = withEffectiveLocalContext(normalizeProviderConfig(opts.provider))
  const currentMode = opts.mode ?? 'build'

  if (!useStore.getState().findConversationById(conversationId)) return

  await hydrateSecretsFromSafeStorage()

  const preflight = await preflightProvider(provider)
  void auditPreflight({
    conversationId,
    mode: currentMode,
    provider,
    ok: preflight.ok,
    message: preflight.ok ? undefined : preflight.message,
    warning: preflight.ok ? preflight.warning : undefined,
  })
  if (!preflight.ok) {
    useStore.getState().appendMessage(conversationId, {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: `⚠️ ${preflight.message}`,
      createdAt: Date.now(),
      mode: currentMode,
    })
    opts.onError(preflight.message)
    return
  }

  if (preflight.warning) {
    useStore.getState().appendMessage(conversationId, {
      id: crypto.randomUUID(),
      role: 'tool',
      content: `⚠️ ${preflight.warning}`,
      createdAt: Date.now(),
      mode: currentMode,
      step: { kind: 'note', text: 'Model warning' },
    })
  }

  const toolState: ToolSessionState = { finished: false, finishSummary: '' }
  void ensureNotificationPermission()
  const changedFiles = new Set<string>()
  const toolsUsed: string[] = []
  const model = createFebruusLanguageModel(provider, { sessionId: conversationId })

  const assistantId = crypto.randomUUID()
  useStore.getState().appendMessage(conversationId, {
    id: assistantId,
    role: 'assistant',
    content: '',
    createdAt: Date.now(),
    mode: currentMode,
  })

  // tasks.md is given to the model as read-only context only (like opencode
  // injecting AGENTS.md). The model decides what to do with it — we never
  // execute steps deterministically.
  let tasksSnippet = ''
  let planWorkflowSnippet = ''
  let creationSnippet = ''
  let studySnippet = ''
  let pentestSnippet = ''
  let runtimeFixSnippet = ''
  let emptyProjectCreate = false
  const fullModeActive = useStore.getState().fullModeActive
  const applyGodMode = shouldApplyGodMode({ fullModeActive, pentestLab: opts.pentestLab })
  const userTextEarly = stripAttachedContext(userMessage.content ?? '')
  const recentCtx = recentConversationContext(conversationId, userMessage.id)
  const effectiveBuildTask = resolveChatHandoffBuildTask(userTextEarly, recentCtx)
  const creationFromChat = looksLikeCreationFromChatContext(userTextEarly, recentCtx)
  const fixContinuation = looksLikeFixContinuation(userTextEarly, recentCtx)
  const launchScriptTask = looksLikeLaunchScriptTask(userTextEarly)
  const runtimeFixTask =
    looksLikeRuntimeErrorReport(userTextEarly) ||
    looksLikeShortFixCommand(userTextEarly) ||
    fixContinuation ||
    (looksLikeAdjustmentRequest(userTextEarly) && !looksLikePlanOnlyRequest(userTextEarly))
  if (runtimeFixTask) {
    runtimeFixSnippet = buildRuntimeFixSnippet(userTextEarly)
  }
  const architectureProposalTurn =
    currentMode === 'build' && needsArchitectureChoiceFirst(userTextEarly)
  const planConversationalTurn =
    currentMode === 'plan' &&
    (looksLikeConversationalTurn(userTextEarly) || architectureProposalTurn) &&
    !looksLikePlanExecutionRequest(userTextEarly) &&
    !fixContinuation &&
    !looksLikeShortFixCommand(userTextEarly)
  const pentestLabMode = opts.pentestLabMode ?? useStore.getState().pentestLabState.labMode
  const pentestLabCasual = resolvePentestLabCasual(
    opts.pentestLab === true,
    pentestLabMode,
    userTextEarly,
    recentCtx,
  )
  /** Chat = always text. Build = always tools (except architecture pick). Plan = tools or Q&A. */
  const casualChat: boolean =
    currentMode === 'chat' ||
    (opts.pentestLab === true && pentestLabCasual) ||
    (currentMode === 'build' && architectureProposalTurn) ||
    planConversationalTurn
  const agenticLoop =
    (currentMode === 'build' || currentMode === 'pentest' || currentMode === 'plan') &&
    !casualChat
  const localLean = shouldUseLocalLean({
    provider,
    agenticLoop,
    casualChat,
    applyGodMode,
  })
  const cloudLean = shouldUseCloudLean(provider)
  if (localLean) {
    const sessionCtxWarn = localContextPreflightWarning(provider, true)
    if (sessionCtxWarn && sessionCtxWarn !== preflight.warning) {
      useStore.getState().appendMessage(conversationId, {
        id: crypto.randomUUID(),
        role: 'tool',
        content: `⚠️ ${sessionCtxWarn}`,
        createdAt: Date.now(),
        mode: currentMode,
        step: { kind: 'note', text: 'Local lean context' },
      })
    }
  }
  const studyMode =
    currentMode === 'build' && !casualChat && isReadOnlyStudyRequest(userTextEarly)
  const studyHint = studyMode
  const pentestFullLabActive =
    opts.pentestLab === true && useStore.getState().pentestLabState.fullLabActive
  if (opts.pentestLab) {
    if (pentestLabCasual) {
      pentestSnippet = await buildPentestLabCasualToolHint(userMessage.content ?? '')
    } else {
      pentestSnippet = await buildPentestLabContext(
        userMessage.content ?? '',
        opts.pentestLabDir ?? '',
        recentCtx,
      )
    }
  } else if (currentMode === 'pentest' && ctx.projectRoot) {
    // Аудит безопасности: подгружаем граф проекта + релевантные скиллы из
    // Anthropic Cybersecurity Skills, чтобы агент знал методику.
    await ensureGraphForStudy(ctx.projectRoot)
    pentestSnippet = await buildPentestSkillsContext(userMessage.content ?? '')
  } else if (studyHint && ctx.projectRoot) {
    await ensureGraphForStudy(ctx.projectRoot)
    studySnippet =
      buildStudySnippet(userMessage.content ?? '') +
      (await loadExistingProjectStudySnippet(ctx.projectRoot))
  } else if (currentMode === 'build' && ctx.projectRoot && !casualChat) {
    try {
      const list = await window.februus.listFiles(ctx.projectRoot)
      const matched = list.find((p) => /(?:^|[\\/])tasks\.md$/i.test(p))
      const userText = userMessage.content ?? ''
      const taskForBuild = effectiveBuildTask
      let tasksPath: string | undefined
      let tasksContent: string | undefined

      if (matched) {
        const res = await window.februus.readFile(matched)
        if (res.ok && res.content?.trim()) {
          tasksPath = matched
          tasksContent = res.content
          tasksSnippet = `\n\n[CURRENT PLAN — tasks.md — УЖЕ В КОНТЕКСТЕ]\n` +
            `Не read_file и не write_file этот файл целиком. Пиши исходники проекта; чекбоксы — str_replace task_id.\n` +
            `${res.content.slice(0, 3000)}`
        }
      }

      planWorkflowSnippet = resolveBuildWorkflowSnippet({
        userText: taskForBuild,
        projectRoot: ctx.projectRoot,
        tasksPath,
        tasksContent,
      })

      const wantsCreate =
        looksLikeCreationRequest(taskForBuild) ||
        looksLikePlanExecutionRequest(taskForBuild) ||
        creationFromChat
      if (wantsCreate && !architectureProposalTurn) {
        const lacks = await projectLacksAppScaffold(ctx.projectRoot)
        if (lacks) {
          emptyProjectCreate = true
          if (!localLean) {
            if (creationFromChat && !looksLikeCreationRequest(userText)) {
              creationSnippet = buildEmptyProjectWriteSnippet(taskForBuild)
            } else {
              const stackHint = looksLikeStackSpecified(taskForBuild)
                ? taskForBuild.trim().slice(0, 200)
                : undefined
              creationSnippet = buildCreationScaffoldSnippet(taskForBuild, stackHint)
            }
          }
        }
      }
    } catch {
      /* ignore */
    }
  } else if (casualChat) {
    planWorkflowSnippet = architectureProposalTurn
      ? buildArchitectureChoiceSnippet(userTextEarly)
      : buildConversationalSnippet()
  }

  let projectStudyContext = ''
  if (
    ctx.projectRoot &&
    agenticLoop &&
    !studyMode &&
    !opts.pentestLab &&
    currentMode === 'build'
  ) {
    projectStudyContext = await loadExistingProjectStudySnippet(ctx.projectRoot)
  }

  const userText = userMessage.content ?? ''
  const taskForAgent = effectiveBuildTask

  const localSession = resolveLocalSession({
    provider,
    agenticLoop,
    casualChat,
    applyGodMode,
    emptyProjectCreate,
    taskSummary: taskForAgent,
    projectRoot: ctx.projectRoot ?? null,
    mode: currentMode,
  })

  const gemma4Build = !!(localSession && isGemma4Model(provider.model))
  const gemma4NativeTools = localSession?.gemma4NativeTools ?? false

  const injectionPolicyRaw = resolveInjectionPolicy(
    useStore.getState().flags,
    useStore.getState().flags.commands ? useStore.getState().activeCommand : null,
  )
  // Политика инъекции = флаги пользователя (memory/skills/rules/commands) как
  // источник истины. Гасим rules/skills ТОЛЬКО там, где они шум:
  //  - чистое обсуждение (Chat / casual Q&A) — 80KB rules ни к чему;
  //  - режим бога без активной команды (v4.md сам себе промпт);
  //  - Pentest Lab (свой промпт).
  // Память (memory) и ECC commands уважаем по флагу ВЕЗДЕ, включая Chat и
  // «пофикси» — пользователь явно этого хочет. Для сфокусированных фиксов
  // (runtime/launch) rules+skills остаются, но размер rules ограничиваем.
  const discussionOnly =
    currentMode === 'chat' ||
    casualChat ||
    (opts.pentestLab === true && pentestLabCasual)
  const godModeNoCommand = applyGodMode && !injectionPolicyRaw.hasActiveCommand
  const dropRulesSkills =
    discussionOnly || godModeNoCommand || opts.pentestLab === true || localLean
  // slimContext управляет только тяжёлым graph-сканом (не политикой флагов).
  const slimContext =
    discussionOnly || godModeNoCommand || opts.pentestLab === true ||
    launchScriptTask || runtimeFixTask || localLean
  let injectionPolicy = dropRulesSkills
    ? {
        ...injectionPolicyRaw,
        rules: false,
        skills: false,
        skillsSemantic: false,
      }
    : injectionPolicyRaw
  const leanActive = localLean || cloudLean
  if (leanActive) {
    injectionPolicy = {
      ...injectionPolicy,
      ...localLeanInjectionFlags(injectionPolicy, true),
      commands: false,
    }
  }
  const focusedFix = launchScriptTask || runtimeFixTask
  const rulesCap =
    leanActive
      ? undefined
      : applyGodMode
        ? undefined
        : currentMode === 'pentest'
            ? 8000
            : focusedFix
              ? 6000
              : provider.providerId === 'ollama' &&
                  (looksLikeCreationRequest(userText) || looksLikePlanExecutionRequest(userText))
                ? 6000
                : 16000
  const contextSections = await buildSystemContextSections({
    projectRoot: opts.pentestLab ? null : ctx.projectRoot,
    userMessage: userText,
    provider,
    policy: injectionPolicy,
    activeCommand: injectionPolicy.hasActiveCommand ? useStore.getState().activeCommand : null,
    maxRulesChars: rulesCap,
    skipGraph: slimContext && (launchScriptTask || runtimeFixTask),
  })
  if (injectionPolicyRaw.hasActiveCommand) {
    useStore.getState().setActiveCommand(null)
  }

  const maxRounds = casualChat
    ? 1
    : opts.pentestLab
      ? MAX_ROUNDS_PENTEST_LAB
      : currentMode === 'build' || currentMode === 'pentest'
        ? MAX_ROUNDS_BUILD
        : MAX_ROUNDS_PLAN
  const forceTools = resolveForceTools({
    casualChat,
    provider,
    userText: taskForAgent,
    runtimeFixTask,
    pentestLabRun: opts.pentestLab === true && pentestLabMode === 'run',
  })

  const resolvedLabDir =
    opts.pentestLabDir?.trim() || (opts.pentestLab ? await resolvePentestLabDir() : '')
  const mainModePrompt = opts.pentestLab
    ? pentestFullLabActive
      ? buildPentestLabFullModeStub(resolvedLabDir)
      : buildPentestLabSystemPrompt(resolvedLabDir)
    : await resolveSystemPrompt(currentMode, provider.providerId, provider.model, ctx.projectRoot, {
        fullMode: fullModeActive,
      })
  let fullModeHead = ''
  if (applyGodMode) {
    if (ctx.projectRoot) {
      const { ensureV4InProject } = await import('../lib/fullMode')
      await ensureV4InProject(ctx.projectRoot)
    }
    const v4 = await loadV4Prompt(ctx.projectRoot)
    if (!v4.ok) {
      useStore.getState().setFullModeActive(false)
      useStore.getState().updateMessage(conversationId, assistantId, {
        content: `⚠️ Режим бога: ${v4.error}`,
      })
      opts.onError(v4.error)
      return
    }
    fullModeHead = buildFullModeHeadSection(v4.content, v4.path)
  }

  if (pentestFullLabActive) {
    const fulllab = await loadFullLabPrompt(resolvedLabDir)
    if (!fulllab.ok) {
      useStore.getState().setPentestLabFullModeActive(false)
      useStore.getState().updateMessage(conversationId, assistantId, {
        content: `⚠️ Full Lab: ${fulllab.error}`,
      })
      opts.onError(fulllab.error)
      return
    }
    fullModeHead = buildFullLabHeadSection(fulllab.content, fulllab.path)
  }

  let workspaceSnippet = ''
  if (ctx.projectRoot && !opts.pentestLab && !casualChat && !localLean) {
    const ws = await analyzeWorkspaceProfile(ctx.projectRoot)
    if (ws) workspaceSnippet = buildWorkspaceProfileSnippet(ws, ctx.projectRoot)
  }

  // Tell the model which shell run_command uses — without this it emits cmd
  // syntax (`&&`, `2>nul`, `cd /d`) that fails in PowerShell with
  // «ParserError: InvalidEndOfLine». (cmd-isms are also auto-routed to cmd.exe
  // as a safety net, but the hint keeps commands clean.)
  let envSnippet = ''
  if (!casualChat && currentMode !== 'chat') {
    const platform =
      typeof window !== 'undefined' ? (window.februus?.platform ?? 'win32') : 'win32'
    let runShell = 'powershell'
    try {
      runShell = buildTermRequestOpts().shell
    } catch {
      /* keep default */
    }
    if (platform === 'win32') {
      envSnippet =
        runShell === 'cmd'
          ? '=== ENVIRONMENT ===\nOS: Windows. run_command runs in cmd.exe — use cmd syntax.'
          : '=== ENVIRONMENT ===\n' +
            'OS: Windows. run_command runs in PowerShell. Chain steps with ";" (NOT "&&"/"||"), ' +
            'use "2>$null" (NOT "2>nul"), no "cd /d". Prefer ONE command per call.'
    } else {
      envSnippet = `=== ENVIRONMENT ===\nOS: ${platform}. run_command runs in a POSIX shell (bash-like).`
    }
  }

  // `contextSections.prefix` already contains memory + skills + instructions
  // + rules + command (deduped). Inject it ONCE — do not also add the
  // individual sections, or the prompt doubles in size (the old bug:
  // rules=21733 appeared twice → 45KB prompt).
  const systemJoined = [
      localSession || localLean
        ? buildCompactIdentityPrompt()
        : buildFebruusIdentityPrompt(),
      fullModeHead,
      localSession
        ? localSession.protocol
        : mainModePrompt,
      !localSession ? providerHintForModel(provider.providerId, provider.model) : '',
      opts.pentestLab && pentestLabCasual
        ? '=== PENTEST LAB — CHAT MODE ===\nUser selected Chat in UI. Reply in plain text only. No tools, no finish_task. Complete your full answer in one message.'
        : opts.pentestLab
          ? `=== PENTEST LAB — РАБОТА (RUN) ===\nLab workspace: ${ctx.projectRoot ?? resolvedLabDir}\n` +
            'User selected Работа in UI — ALWAYS use tools (run_command, write_file, finish_task).\n' +
            'run_command cwd = workspace. Windows: curl.exe -sI URL ; nslookup domain.\n' +
            'FIRST: list missing tools from install plan with winget/go Install lines. Do NOT only explain — execute.'
          : currentMode === 'chat'
            ? '=== CHAT ===\nОтветь текстом. Инструментов нет. Для правок пользователь переключится в Build.'
            : localSession
              ? ''
              : februusRuntimePrompt(maxRounds),
      !localSession ? contextSections.prefix : contextSections.instructions,
      envSnippet,
      !localSession ? workspaceSnippet : '',
      tasksSnippet,
      !localSession ? creationSnippet : '',
      studySnippet,
      projectStudyContext,
      pentestSnippet,
      !localSession ? planWorkflowSnippet : '',
      runtimeFixSnippet,
      opts.pentestLab && pentestLabCasual || localSession
        ? ''
        : buildUserTaskSection(taskForAgent),
    ]
      .filter((s) => s?.trim())
      .join('\n\n')
  let system = localSession || leanActive ? capSystemPrompt(systemJoined) : systemJoined

  // Plugins: prePrompt hook
  const prePromptResult = await runPrePromptHooks({
    systemPrompt: system,
    messages: [{ role: 'user', content: taskForAgent }],
    mode: currentMode,
  })
  system = prePromptResult.systemPrompt

  // Если модель не поддерживает toolChoice:'required' (например DeepSeek v4),
  // добавляем явную инструкцию использовать инструменты — иначе модель
  // предпочитает писать текст вместо write_file / finish_task.
  if (!forceTools && (currentMode === 'build' || currentMode === 'pentest')) {
    system +=
      '\n\n' +
      '⚠️ CRITICAL TOOL INSTRUCTION: Your API does not support `tool_choice:"required"`,\n' +
      'so YOU must CHOOSE to call tools. NEVER just describe what to do — always\n' +
      'use the tools (write_file / str_replace / run_command / finish_task).\n' +
      'If the task is clear, jump straight to the first tool call. Do NOT announce "I will…" — just act.'
  }

  const progress = { stepInRound: 1 }
  /** Новая система guard'ов — единый объект состояния. */
  const guardState = createGuardState()
  // Keep old vars for backward compat during transition
  let emptyRounds = 0
  let consecutiveExplore = 0

  const executeTools = buildFebruusToolSet({
    ctx,
    conversationId,
    mode: currentMode,
    provider,
    userTask: taskForAgent,
    signal,
    state: toolState,
    changedFiles,
    toolsUsed,
    casualChat,
    toolAllowlist: studyMode ? STUDY_TOOL_ALLOWLIST : localSession?.allowlist,
    localToolDescriptions: !!localSession,
    toolHistoryFormat: localSession?.textToolProtocol ? 'plain' : 'openai',
    getStepInRound: () => progress.stepInRound,
    onProgress: opts.onProgress,
  })
  const tools = localSession?.textToolProtocol ? {} : executeTools

  void auditPromptComposition({
    conversationId,
    mode: currentMode,
    provider,
    sections: {
      modePrompt: fullModeHead
        ? `[god-mode head prepended]\n\n${mainModePrompt}`
        : mainModePrompt,
      eccPrefix: contextSections.prefix,
      rules: contextSections.rules,
      memory: contextSections.memory,
      skills: contextSections.skills,
      command: contextSections.command,
      instructions: contextSections.instructions,
      tasks: tasksSnippet,
      creation: creationSnippet,
    },
    totalChars: system.length,
    maxRounds,
    forceTools,
    toolNames: Object.keys(tools),
  })

  // Throttle Chat-mode streaming writes to the store. Writing the full
  // accumulated text to the store on every token re-renders the entire
  // markdown each tick (O(n²)) and freezes long answers. Coalesce to ~30fps;
  // the final authoritative text is written once the loop completes.
  let pendingDeltaText: string | null = null
  let deltaTimer: ReturnType<typeof setTimeout> | null = null
  let buildTraceRound = 0
  let buildStreamAcc = ''

  const appendBuildTrace = (line: string) => {
    const conv = useStore.getState().findConversationById(conversationId)
    const prev = conv?.messages.find((m) => m.id === assistantId)?.content ?? ''
    useStore.getState().updateMessage(conversationId, assistantId, {
      content: mergeBuildTraceLines(prev, line),
    })
  }

  const flushDelta = () => {
    if (deltaTimer) {
      clearTimeout(deltaTimer)
      deltaTimer = null
    }
    if (pendingDeltaText == null) return
    const text = pendingDeltaText
    pendingDeltaText = null
    useStore.getState().updateMessage(conversationId, assistantId, { content: text })
  }

  const flushBuildStreamTrace = () => {
    if (deltaTimer) {
      clearTimeout(deltaTimer)
      deltaTimer = null
    }
    if (buildStreamAcc.length === 0 || !gemma4Build) return
    appendBuildTrace(formatBuildStreamStatus(buildTraceRound, buildStreamAcc))
    buildStreamAcc = ''
  }

  const gemmaBuildTrace = agenticLoop && !opts.pentestLab && gemma4Build

  try {
    // Plan Run + контентный шаг (аналитика/UX): Gemma пишет prose → auto artifact + [x]
    if (
      currentMode === 'build' &&
      agenticLoop &&
      !opts.pentestLab &&
      localSession &&
      (localSession.textToolProtocol || localSession.gemma4NativeTools) &&
      looksLikeSinglePlanRunStep(userTextEarly) &&
      ctx.projectRoot
    ) {
      const saved = await persistNonCodePlanStep({
        projectRoot: ctx.projectRoot,
        userText: userTextEarly,
      })
      if (saved.ok && saved.docPath) {
        useStore.getState().appendMessage(conversationId, {
          id: crypto.randomUUID(),
          role: 'tool',
          content: `✓ ${saved.docPath}`,
          createdAt: Date.now(),
          mode: currentMode,
          step: {
            kind: 'create',
            path: saved.docPath,
            content: '',
            status: 'accepted',
          },
        })
        useStore.getState().updateMessage(conversationId, assistantId, {
          content:
            `✓ Контентный шаг выполнен без LLM (Gemma 4).\n\n` +
            `- Файл: \`${saved.docPath}\`\n` +
            `- tasks.md: шаг отмечен [x]\n\n` +
            'Нажмите **Run** у **шага 2** в Plan. Для кода (HTML) — с **шага 6** или модель **qwen2.5-coder:7b**.',
        })
        opts.onProgress?.(null)
        return
      }
    }

    const planRunStepId = looksLikeSinglePlanRunStep(userTextEarly)
      ? parsePlanRunStepId(userTextEarly)
      : null

    const runProcessor = () =>
      runSessionProcessor({
        model,
        system,
        messages: buildLoopCoreMessages(
          conversationId,
          assistantId,
          userMessage,
          system,
          provider,
          casualChat,
          launchScriptTask ||
            runtimeFixTask ||
            (localSession?.textToolProtocol === true &&
              looksLikeChatExecuteHandoff(taskForAgent)),
        ),
        tools,
        executeTools,
        forceTools,
        abortSignal: signal,
        maxTokens: casualChat || opts.pentestLab
          ? 8192
          : localSession?.maxOutputTokens ??
            (localLean && agenticLoop
              ? isWeakModel(provider.model, provider.providerId)
                ? LOCAL_AGENT_MAX_TOKENS
                : 8192
              : 8192),
        mode: currentMode,
        providerMeta: { providerId: provider.providerId, model: provider.model },
        plainToolHistory: localSession?.textToolProtocol
          ? { conversationId, mode: currentMode }
          : undefined,
        allowHtmlBootstrap: gemma4Build,
        planRunStepId,
        providerOptions: ollamaStreamProviderOptions(provider),
        stopSequences: localSession?.textToolProtocol ? gemma4StopSequences() : undefined,
        onTextDelta: (text: string) => {
          if (gemmaBuildTrace) {
            buildStreamAcc = text
            if (!deltaTimer) {
              deltaTimer = setTimeout(flushBuildStreamTrace, 250)
            }
            return
          }
          if (!casualChat && !opts.pentestLab) return
          pendingDeltaText = text
          if (!deltaTimer) deltaTimer = setTimeout(flushDelta, 33)
        },
        onStepFinish: ({ toolCalls, stepNumber }: { toolCalls: unknown[]; stepNumber: number }) => {
          progress.stepInRound = stepNumber
          if (!agenticLoop) {
            opts.onProgress?.(formatStepHint(stepNumber, stepNumber))
          }
        },
        onProgress: agenticLoop && !opts.pentestLab ? undefined : opts.onProgress,
        onDoomLoop: (toolName: string) => {
          useStore.getState().appendMessage(conversationId, {
            id: crypto.randomUUID(),
            role: 'tool',
            content: `⚠️ Doom loop: 3 одинаковых вызова ${toolName}. Остановка.`,
            createdAt: Date.now(),
            mode: currentMode,
            step: { kind: 'note', text: 'Doom loop guard' },
          })
        },
      })

    // Progress hint before start
    opts.onProgress?.(agenticLoop
      ? formatRoundHint(currentMode, 1, 1)
      : null
    )

    void auditRound({
      conversationId,
      mode: currentMode,
      provider,
      round: 1,
      maxRounds: 1,
      phase: 'start',
    })

    let result: Awaited<ReturnType<typeof runProcessor>>
    try {
      result = await runProcessor()
    } catch (e) {
      const raw = e instanceof Error ? e.message : String(e)
      if (agenticLoop && !toolState.finished && /SSE timeout/i.test(raw)) {
        result = {
          text: '',
          finishReason: 'error',
          steps: 0,
          toolCallsInRound: 0,
          doomLoopDetected: false,
        }
      } else {
        throw e
      }
    }

    void auditRound({
      conversationId,
      mode: currentMode,
      provider,
      round: 1,
      maxRounds: 1,
      phase: 'end',
      finishReason: result.finishReason,
      steps: result.steps,
      toolCallsInRound: result.toolCallsInRound,
    })

    void runPostPromptHooks({
      systemPrompt: system,
      messages: [{ role: 'user', content: taskForAgent }],
      response: result.text,
      mode: currentMode,
    })

    // Auto-finish: модель застряла, но артефакт шага уже на диске (пред. попытка)
    if (!toolState.finished && agenticLoop && !signal.aborted && !casualChat && !opts.pentestLab && ctx.projectRoot) {
      const conv = useStore.getState().findConversationById(conversationId)
      if (conv) {
        const lastUser = conv.messages.slice().reverse().find(m => m.role === 'user' && !m.hidden)
        const userTask = lastUser?.content ?? ''
        if (looksLikeSinglePlanRunStep(userTask)) {
          const stepTitle = parsePlanRunStepTitle(userTask)
          const expectedArtifact = stepTitle ? parsePlanRunArtifactPath(stepTitle) : null
          // Проверяем, что именно ЭТОТ шаг уже создал свой артефакт
          // (а не какой-то другой шаг из истории)
          const artifactCreated = expectedArtifact
            ? conv.messages.some(m =>
                m.role === 'tool' && m.step && 'path' in m.step && m.step.path &&
                m.step.kind === 'create' &&
                (m.step.path === expectedArtifact || m.step.path.endsWith('/' + expectedArtifact))
              )
            : conv.messages.some(m =>
                m.role === 'tool' && m.step && 'path' in m.step && m.step.path &&
                !isTasksMdPath(m.step.path) && (m.step.kind === 'create' || m.step.kind === 'edit')
              )
          if (artifactCreated) {
            const planMatch = /из плана\s+`([^`]+)`/i.exec(userTask)
            const stepId = parsePlanRunStepId(userTask)
            if (planMatch && stepId != null && !Number.isNaN(stepId)) {
              const tasksMdAbs = ctx.projectRoot.replace(/\\/g, '/').replace(/\/+$/, '') +
                '/.februus/specs/' + planMatch[1] + '/tasks.md'
              try {
                const r = await window.februus.readFile(tasksMdAbs)
                if (r.ok && r.content) {
                  const patched = replaceTasksMdCheckbox(r.content, { old: '[ ]', new: '[x]', taskId: stepId })
                  if (patched && patched !== r.content) {
                    const w = await window.februus.writeFile(tasksMdAbs, patched)
                    if (w.ok) {
                      toolState.finished = true
                      toolState.finishSummary = 'Чекбокс [x] — артефакт шага уже на диске'
                    }
                  } else if (patched === r.content) {
                    toolState.finished = true
                    toolState.finishSummary = 'Уже [x] — артефакт шага на диске'
                  }
                }
              } catch {
                // Файл не найден — не авто-завершаем
              }
            }
          }
        }
      }
    }

    if (toolState.finished && !casualChat && !opts.pentestLab) {
      useStore.getState().updateMessage(conversationId, assistantId, {
        content: `✓ ${toolState.finishSummary}`,
      })
      if (!signal.aborted) {
        void notifyAgentFinished({
          summary: toolState.finishSummary,
          mode: currentMode,
        })
        // Авто-обновление графа знаний: агент что-то изменил → освежаем уже
        // существующий граф, чтобы graph_query/explain были актуальны.
        if (agenticLoop && changedFiles.size > 0) {
          scheduleGraphRescan(ctx.projectRoot)
        }
      }
    } else if ((casualChat || opts.pentestLab) && !signal.aborted) {
      // Authoritative final text (throttled deltas may lag the last tokens).
      pendingDeltaText = result.text
      flushDelta()
      let finalText = result.text.trim()
      if (result.finishReason === 'length' && finalText) {
        finalText += '\n\n_[Ответ обрезан лимитом модели — напишите «продолжи»]_'
      }
      const conv = useStore.getState().findConversationById(conversationId)
      const existing = conv?.messages.find((m) => m.id === assistantId)?.content?.trim() ?? ''
      const summary = toolState.finishSummary.trim()

      if (finalText && finalText.length >= existing.length) {
        useStore.getState().updateMessage(conversationId, assistantId, { content: finalText })
      } else if (existing) {
        // Сохраняем уже показанный отчёт (не затираем finish_task summary).
        if (summary && toolState.finished && !existing.includes(summary)) {
          useStore.getState().updateMessage(conversationId, assistantId, {
            content: `${existing}\n\n---\n\n✓ ${summary}`,
          })
        }
      } else if (summary && toolState.finished) {
        useStore.getState().updateMessage(conversationId, assistantId, {
          content: summary.startsWith('✓') ? summary : `✓ ${summary}`,
        })
      } else if (finalText) {
        useStore.getState().updateMessage(conversationId, assistantId, { content: finalText })
      } else {
        useStore.getState().updateMessage(conversationId, assistantId, {
          content: 'Модель не вернула текст. Попробуй ещё раз или другую модель.',
        })
      }

      if (toolState.finished && !signal.aborted) {
        void notifyAgentFinished({
          summary: toolState.finishSummary || finalText || existing,
          mode: currentMode,
        })
      }
    } else if (!agenticLoop && result.text.trim()) {
      const conv = useStore.getState().findConversationById(conversationId)
      const existing = conv?.messages.find((m) => m.id === assistantId)?.content ?? ''
      if (!existing.trim()) {
        useStore.getState().updateMessage(conversationId, assistantId, { content: result.text })
      }
    } else if (!signal.aborted) {
      const conv = useStore.getState().findConversationById(conversationId)
      const existing = conv?.messages.find((m) => m.id === assistantId)?.content?.trim()
      const synth = !existing ? synthesizeSessionToolSummary(conversationId) : null
      const userIdx = conv ? lastUserMessageIndex(conv.messages) : -1
      const hadEdits =
        changedFiles.size > 0 ||
        (conv != null && userIdx >= 0 && sessionHadFileEdits(conv.messages, userIdx))
      let content: string
      if (synth && hadEdits) {
        content =
          `✓ ${synth.replace(/^Сделано в этой сессии:\n/, '')}\n\n` +
          'Правки применены. Модель не вызвала finish_task — проверьте результат (start.bat / npm run build).'
      } else {
        content = synth ?? formatSessionIncomplete(result.finishReason)
      }
      useStore.getState().updateMessage(conversationId, assistantId, { content })
    }
  } catch (e: unknown) {
    const raw = e instanceof Error ? e.message : String(e)
    const msg = humanizeProviderError(raw, 'ru', provider.providerId)
    void auditAgentEvent({
      phase: 'provider_error',
      conversationId,
      mode: currentMode,
      providerId: provider.providerId,
      model: provider.model,
      message: raw,
    })
    opts.onError(msg)
    useStore.getState().updateMessage(conversationId, assistantId, {
      content: formatAgentError(msg),
    })
  } finally {
    if (deltaTimer) {
      clearTimeout(deltaTimer)
      deltaTimer = null
    }
    flushBuildStreamTrace()
    pendingDeltaText = null
    opts.onProgress?.(null)
  }
}
