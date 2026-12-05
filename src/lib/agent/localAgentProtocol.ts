/**
 * Единый протокол для локальных моделей (Ollama / LM Studio) в Build.
 * Короткие описания tools + чёткая инструкция — без 80KB rules и 15 tools.
 */
import type { ProviderConfig } from '../../types'
import {
  GEMMA4_MAX_OUTPUT_TOKENS,
  usesGemma4NativeOllamaTools,
  usesGemma4TextToolProtocol,
  isGemma4Model,
} from '../gemma4ToolFormat'
import { buildProtocol, VERBOSE_DESC, type ToolCallFormat } from './buildProtocol'

/** @deprecated use VERBOSE_DESC from buildProtocol directly */
export const LOCAL_TOOL_DESCRIPTIONS = VERBOSE_DESC
import {
  looksLikeChatPlanSaveHandoff,
  looksLikeChatPlanStepHandoff,
} from '../chatBuildHandoff'
import { isLocalProvider, shouldUseLocalLean, type LocalLeanInput } from './localLean'

/** Gemma 4 create — без read/list (только token protocol). */
export const GEMMA4_CREATE_TOOL_NAMES = [
  'write_file',
  'str_replace',
  'run_command',
  'finish_task',
] as const

/** Gemma 4 edit — read без list/find. */
export const GEMMA4_EDIT_TOOL_NAMES = [
  ...GEMMA4_CREATE_TOOL_NAMES,
  'read_file',
] as const

/** Новый / пустой проект — только писать файлы, без обхода. */
export const LOCAL_CREATE_TOOL_NAMES = [
  'write_file',
  'str_replace',
  'read_file',
  'run_command',
  'finish_task',
] as const

/** Проект с файлами — минимальный набор для правок. */
export const LOCAL_EDIT_TOOL_NAMES = [
  'write_file',
  'str_replace',
  'read_file',
  'list_files',
  'find_files',
  'run_command',
  'finish_task',
] as const

export type LocalToolProfile = 'create' | 'edit'

export function resolveLocalToolProfile(emptyProjectCreate: boolean): LocalToolProfile {
  return emptyProjectCreate ? 'create' : 'edit'
}

export function localToolAllowlist(profile: LocalToolProfile, gemma4 = false): Set<string> {
  if (gemma4) {
    const names = profile === 'create' ? GEMMA4_CREATE_TOOL_NAMES : GEMMA4_EDIT_TOOL_NAMES
    return new Set(names)
  }
  const names = profile === 'create' ? LOCAL_CREATE_TOOL_NAMES : LOCAL_EDIT_TOOL_NAMES
  return new Set(names)
}

/**
 * Расширенное определение фазы для Gemma4 в Build mode.
 * В отличие от Chat→Build handoff, здесь пользователь уже в Build
 * и пишет "составь план" или "выполни шаг 1".
 */
function resolveGemma4Phase(taskSummary: string, mode: string, model: string): 'save_plan' | 'run_step' | 'full' {
  if (mode !== 'build' || !isGemma4Model(model)) return 'full'
  if (!taskSummary?.trim()) return 'full'
  const t = taskSummary.trim().toLowerCase()

  // Составить план / чеклист
  if (
    /(?:состав[иь]|создай|напиши|спланируй|распиши)\s+(?:план|tasks\.md|чеклист)/i.test(t) ||
    /план\s+разработк/i.test(t) ||
    /фаза\s*1|save\s+plan|только\s+план/i.test(t)
  ) {
    return 'save_plan'
  }

  // Выполнить шаг / приступить
  if (
    /(?:выполни|сделай|реализуй|запусти)\s+(?:шаг|пункт|задачу|step)/i.test(t) ||
    /(?:приступаем|начинаем|погнали|go\s+ahead|start\s+execut)/i.test(t) ||
    /шаг\s*\d+|step\s*\d+/i.test(t) ||
    /run\s+(?:шаг|step|plan)/i.test(t)
  ) {
    return 'run_step'
  }

  return 'full'
}

export interface LocalAgentProtocolInput {
  profile: LocalToolProfile
  taskSummary: string
  projectRoot: string | null
  mode: 'build' | 'plan' | 'pentest' | 'chat'
  phase?: 'save_plan' | 'run_step' | 'full'
}

/**
 * Обёртка над универсальным buildProtocol для обычных локальных моделей.
 */
export function buildLocalAgentProtocol(input: LocalAgentProtocolInput): string {
  return buildProtocol({
    profile: input.profile,
    taskSummary: input.taskSummary,
    projectRoot: input.projectRoot,
    phase: input.phase ?? 'full',
    toolFormat: 'plain-text',
    tools: input.profile === 'create' ? [...LOCAL_CREATE_TOOL_NAMES] : [...LOCAL_EDIT_TOOL_NAMES],
    verboseDescriptions: true,
  })
}

export interface ResolveLocalSessionInput extends LocalLeanInput {
  emptyProjectCreate: boolean
  taskSummary: string
  projectRoot: string | null
  mode: 'build' | 'plan' | 'pentest' | 'chat'
}

export function resolveLocalSession(input: ResolveLocalSessionInput): {
  lean: boolean
  profile: LocalToolProfile
  allowlist: Set<string>
  protocol: string
  /** Native JSON tools off — parse <|tool_call|> from text instead. */
  textToolProtocol: boolean
  /** Gemma 4 on Ollama — native tools API + text fallback rescue. */
  gemma4NativeTools: boolean
  maxOutputTokens?: number
  handoffPhase?: 'save_plan' | 'run_step'
} | null {
  const lean = shouldUseLocalLean(input)
  if (!lean) return null
  const profile = resolveLocalToolProfile(input.emptyProjectCreate)
  const gemma4Native = usesGemma4NativeOllamaTools(input.provider.model, input.provider.providerId)
  const gemma4Text = usesGemma4TextToolProtocol(input.provider.model, input.provider.providerId)
  const gemma4Phase = resolveGemma4Phase(input.taskSummary, input.mode, input.provider.model)
  const savePlan = gemma4Phase === 'save_plan' || looksLikeChatPlanSaveHandoff(input.taskSummary)
  const runStep = gemma4Phase === 'run_step' || looksLikeChatPlanStepHandoff(input.taskSummary)
  const phase: 'save_plan' | 'run_step' | 'full' = savePlan ? 'save_plan' : runStep ? 'run_step' : 'full'
  const toolFormat: ToolCallFormat = gemma4Native ? 'native' : gemma4Text ? 'text-token' : 'plain-text'
  let allowlist = localToolAllowlist(profile, gemma4Native || gemma4Text)
  if ((gemma4Native || gemma4Text) && savePlan) {
    allowlist = new Set(['write_file', 'finish_task'])
  }
  return {
    lean: true,
    profile,
    allowlist,
    protocol: buildProtocol({
      profile,
      taskSummary: input.taskSummary,
      projectRoot: input.projectRoot,
      phase,
      toolFormat,
      tools: [...allowlist],
      verboseDescriptions: toolFormat === 'plain-text',
    }),
    textToolProtocol: gemma4Text,
    gemma4NativeTools: gemma4Native,
    maxOutputTokens: gemma4Native
      ? 4096
      : gemma4Text
        ? GEMMA4_MAX_OUTPUT_TOKENS
        : undefined,
    handoffPhase: phase === 'save_plan' ? 'save_plan' : phase === 'run_step' ? 'run_step' : undefined,
  }
}

export function shouldUseLocalToolDescriptions(provider: ProviderConfig, lean: boolean): boolean {
  return lean && isLocalProvider(provider)
}
