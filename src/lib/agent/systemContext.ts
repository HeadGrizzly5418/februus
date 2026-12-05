/**
 * Shared system-prompt sections for Plan stream and Agent loop.
 * Single source of truth for Memory / Skills / Rules / ECC commands.
 */
import type { ProviderConfig } from '../../types'
import type { InjectionPolicy } from './subsystemCoordinator'
import type { ActiveCommand } from '../assets/commandInjector'
import { buildCommandSection } from '../assets/commandInjector'
import { loadInstructions } from '../instructions'
import { loadRules } from '../assets/rules'
import { loadMemorySection } from '../memory/memoryReader'
import { skillsLibrary } from '../skills/skillsLibrary'
import { deduplicateContextSections } from '../context/dedup'
import { useStore } from '../../store'
import {
  formatGraphContextSummary,
  loadProjectGraph,
} from '../understand/graphQuery'

export interface SystemContextInput {
  projectRoot: string | null
  userMessage: string
  provider: ProviderConfig
  policy: InjectionPolicy
  activeCommand: ActiveCommand | null
  /** Recall phase output — if set, skips loadMemorySection to avoid duplicate memory. */
  recallContext?: string
  /** Усечь rules для локальных моделей (символов). */
  maxRulesChars?: number
  /** Не подгружать graph summary (launch-script / slim context). */
  skipGraph?: boolean
}

export interface SystemContextSections {
  instructions: string
  rules: string
  command: string
  memory: string
  skills: string
  /** Joined, deduped prefix to prepend before mode system prompt */
  prefix: string
}

let rulesCache: string | null = null
let rulesCacheRoot: string | null = null
let memoryCache: string | null = null
let memoryCacheKey: string | null = null
let graphCache: string | null = null
let graphCacheRoot: string | null = null

export function invalidateSystemContextCache(projectRoot?: string | null): void {
  if (!projectRoot || rulesCacheRoot === projectRoot) {
    rulesCache = null
    rulesCacheRoot = null
  }
  if (!projectRoot || memoryCacheKey?.startsWith(projectRoot)) {
    memoryCache = null
    memoryCacheKey = null
  }
  if (!projectRoot || graphCacheRoot === projectRoot) {
    graphCache = null
    graphCacheRoot = null
  }
}

/**
 * Load ECC / memory / skills / rules sections respecting injection policy.
 */
export async function buildSystemContextSections(
  input: SystemContextInput,
): Promise<SystemContextSections> {
  const { projectRoot, userMessage, provider, policy, activeCommand, recallContext } = input

  let instructions = ''
  if (projectRoot) {
    try {
      instructions = await loadInstructions(projectRoot)
    } catch {
      /* ignore */
    }
  }

  let rules = ''
  if (projectRoot && policy.rules) {
    if (rulesCache !== null && rulesCacheRoot === projectRoot) {
      rules = rulesCache
    } else {
      try {
        rules = await loadRules(projectRoot)
        rulesCache = rules
        rulesCacheRoot = projectRoot
      } catch {
        /* ignore */
      }
    }
    const cap = input.maxRulesChars
    if (cap && cap > 0 && rules.length > cap) {
      rules =
        rules.slice(0, cap) +
        `\n\n[rules усечено для локальной модели: ${rules.length}→${cap} симв. — см. .cursor/rules в проекте]`
    }
  }

  const command =
    policy.hasActiveCommand && activeCommand
      ? buildCommandSection(activeCommand)
      : ''

  let memory = ''
  if (recallContext?.trim()) {
    memory = recallContext.trim()
  } else if (policy.memory && projectRoot) {
    const cacheKey = `${projectRoot}:${provider.contextSize ?? 8192}`
    if (memoryCache !== null && memoryCacheKey === cacheKey) {
      memory = memoryCache
    } else {
      try {
        memory = await loadMemorySection({
          projectRoot,
          flags: { memory: true },
          contextWindowTokens: provider.contextSize ?? 8192,
        })
        memoryCache = memory
        memoryCacheKey = cacheKey
      } catch {
        /* ignore */
      }
    }
  }

  let skills = ''
  if (policy.skills) {
    const skillIndex = useStore.getState().skillIndex
    if (skillIndex) {
      const flags = useStore.getState().flags
      const semCtx = useStore.getState().skillSemanticContext
      let userEmbedding: Float64Array | null = null
      if (policy.skillsSemantic && semCtx) {
        userEmbedding = await Promise.race([
          skillsLibrary.embedUserMessage(userMessage, {
            embedModel: semCtx.embedModel,
            timeoutMs: 800,
          }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 800)),
        ])
      }
      skills = skillsLibrary.matchAndInject({
        userMessage,
        index: skillIndex,
        flags: {
          skills: flags.skills,
          skillsSemantic: policy.skillsSemantic,
        },
        semantic:
          policy.skillsSemantic && semCtx
            ? { ctx: semCtx, userEmbedding }
            : undefined,
      })
    }
  }

  let graphSection = ''
  if (projectRoot && !input.skipGraph) {
    if (graphCache !== null && graphCacheRoot === projectRoot) {
      graphSection = graphCache
    } else {
      try {
        const graph = await loadProjectGraph(projectRoot)
        if (graph) {
          graphSection = formatGraphContextSummary(graph)
          graphCache = graphSection
          graphCacheRoot = projectRoot
        }
      } catch {
        /* ignore */
      }
    }
  }

  const deduped = deduplicateContextSections({
    memorySection: memory,
    skillSection: skills,
    rulesSection: rules,
    instructionsSection: instructions,
  })

  const prefix = [
    deduped.memorySection,
    deduped.skillSection,
    graphSection,
    deduped.instructionsSection,
    deduped.rulesSection,
    command,
  ]
    .filter((s) => s && s.trim().length > 0)
    .join('\n\n')

  return {
    instructions: deduped.instructionsSection,
    rules: deduped.rulesSection,
    command,
    memory: deduped.memorySection,
    skills: deduped.skillSection,
    prefix,
  }
}
