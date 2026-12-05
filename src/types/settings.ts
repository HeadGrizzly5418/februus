/**
 * Settings types — subsystem flags, auto-confirm gates, orchestrator config and
 * the future v2 persist shape.
 *
 * These types are introduced in task 2.1 of the AI-IDE Platform Upgrade spec
 * and are consumed by Settings_Store (`src/store.ts`). The v1→v2 migration that
 * actually rewrites localStorage under a new key lands later (task 12.x); for
 * now `PersistStateV2` is the design-level reference shape.
 */

import type { ProviderConfig, AgentMode, Conversation } from '../types'

/**
 * Per-subsystem on/off switches (Requirement 10.4).
 *
 * Default: `diff` and `agent_tools` are ON; `rag`, `lsp` and `orchestrator` are
 * OFF until the user opts in.
 */
export interface SubsystemFlags {
  diff: boolean
  agent_tools: boolean
  rag: boolean
  lsp: boolean
  orchestrator: boolean
  /** Mini-player widget for system media keys (play/pause, next, prev, volume). */
  miniPlayer: boolean
  /** Show the "split editor" toggle button in the editor header. */
  splitEditor: boolean
  /** Smart break reminder — periodic notifications based on real activity. */
  breakReminder: boolean
  /**
   * v0.7.0: показывать `RetryConfirmModal` после 3 silent retry для одного и
   * того же `ErrorClass`. По умолчанию `false` — поведение Retry_Loop остаётся
   * полностью автоматическим, как в v0.6.x.
   *
   * Validates: februus-v0-7-stability REQ 6.2, 6.9.
   */
  retry_modal: boolean
  /**
   * v0.9.0: Memory layer — три markdown-файла в `<projectRoot>/.februus/memory/`
   * (`user.md`, `project.md`, `notes.md`), читаются на старте agent loop и
   * инжектятся в системный промпт под секцией `[Память]` с бюджетом ≤ 25%
   * контекста. По умолчанию `false` — при выключенном флаге Memory_Reader не
   * выполняет IPC и не модифицирует промпт.
   *
   * Validates: februus-v0-9-memory-skills REQ 19.1, 19.2, 19.3, 21.5.
   */
  memory: boolean
  /**
   * v0.9.0: Skills library — markdown-файлы с YAML frontmatter в
   * `<projectRoot>/.februus/skills/<category>/<name>.md`, индексируемые на
   * старте чата и fuzzy-матчащиеся под каждый user message с инжектом top-3
   * skills (≤ 1500 токенов) в системный промпт. Также гейтит self-learning
   * XML-тулы (`<skill_save>`, `<skill_update>`, `<skill_list>`) и UI-панель.
   * По умолчанию `false`.
   *
   * Validates: februus-v0-9-memory-skills REQ 19.1, 19.2, 19.3, 21.5.
   */
  skills: boolean
  /**
   * v0.9.4: Семантический матчинг skills через Ollama-эмбеддинги.
   * Когда `skills === true` И `skillsSemantic === true` — Skills_Library
   * считает cosine similarity между user-message и skill-вектором,
   * комбинирует его с substring-score и применяет stack-bonus.
   *
   * Требует Ollama + embed-модель (`nomic-embed-text` по умолчанию).
   * Если Ollama недоступна или embed-модель не установлена — graceful
   * fallback на старый substring-матчер; флаг можно держать включённым
   * без вреда.
   *
   * По умолчанию `false` — поведение v0.9.3 сохраняется byte-for-byte.
   */
  /**
   * v0.10.2: По умолчанию запускать оба плеера (системный MiniPlayer и
   * KSLV NOH плеер темы Кумо но Самурай) в свёрнутом состоянии — в виде
   * маленького круглого chip'а. Юзер раскрывает кликом, при следующем
   * запуске плеер снова свёрнут. По умолчанию `true` — плееры
   * не загораживают FileTree сразу после включения.
   *
   * При `false` плееры стартуют сразу expanded — старое поведение.
   */
  playersCollapsedByDefault: boolean
  skillsSemantic: boolean
  /**
   * v0.11: Rules — always-follow markdown guidelines в
   * `<projectRoot>/.februus/rules/<category>/*.md`, инжектятся целиком в
   * системный промпт (релевантные стеку проекта + common). Адаптация
   * `instructions` из opencode. По умолчанию `false`.
   */
  rules: boolean
  /**
   * v0.11: Commands — markdown slash-команды-шаблоны в
   * `<projectRoot>/.februus/commands/*.md` с YAML frontmatter
   * (description/agent/model). При вводе `/<name>` тело шаблона
   * (с подстановкой `$ARGUMENTS`/`$1..$N`) отправляется как prompt.
   * Адаптация `ConfigCommand` из opencode. По умолчанию `false`.
   */
  commands: boolean
}

/**
 * Auto-confirm flags for Agent_Tool_Runtime (Requirement 2.10).
 *
 * When a flag is `true`, the corresponding tool category is executed without an
 * explicit user confirmation dialog. Defaults are all `false` — the user must
 * opt in.
 */
export interface AutoConfirm {
  read: boolean
  write: boolean
  run: boolean
}

/** Оболочка для Terminal_Bridge (Windows: cmd / PowerShell / pwsh). */
export type TerminalShell = 'auto' | 'cmd' | 'powershell' | 'pwsh'

export interface TerminalSettings {
  /** auto → PowerShell на Windows, cmd на остальных ОС. */
  shell: TerminalShell
  /** Запуск через elevated helper (один UAC, дальше команды от админа). */
  elevated: boolean
}

export type ResolvedTerminalShell = 'cmd' | 'powershell' | 'pwsh'

/**
 * Orchestrator role identifiers. Mirrors the union that will live in
 * `src/types/orchestrator.ts` once task 10.1 lands; defined here so settings
 * shape can be referenced without a circular import.
 */
export type Role = 'classifier' | 'planner' | 'coder' | 'reviewer'

/**
 * Binding from a role (or a language route) to a concrete provider+model.
 */
export interface RoleBinding {
  providerConfigId: string
  model: string
}

/**
 * Orchestrator-related user settings (Requirements 5.5, 5.6, 5.12, 10.3).
 *
 * - `singleModel`: when true, Orchestrator bypasses Classifier/Planner/Coder/
 *   Reviewer and dispatches directly to the active provider (Requirement 5.12).
 * - `parallelism`: max concurrent Coder calls in Dispatcher (default 3, Req 5.6).
 * - `roles`: per-role provider+model binding.
 * - `languageRoutes`: optional language → coder binding override (Req 5.5).
 */
export interface OrchestratorSettings {
  singleModel: boolean
  parallelism: number
  roles: Record<Role, RoleBinding>
  languageRoutes: Record<string, RoleBinding>
}

/**
 * Layout slice persisted alongside chat state.
 */
export interface PersistedLayout {
  leftWidth: number
  rightWidth: number
  leftCollapsed: boolean
  rightCollapsed: boolean
}

/**
 * Target persistence shape for the v2 state migration (Requirement 10.1).
 *
 * Notes:
 * - `providers` no longer carries `apiKey`. API keys move to the secrets store
 *   and are looked up at request time via `window.februus.secrets.get(...)`.
 * - `flags`, `autoConfirm` and `orchestrator` are the new top-level slices
 *   added in this task.
 */
export interface PersistStateV2 {
  version: 2
  providers: ProviderConfig[]
  activeProviderId: string | null
  conversations: Conversation[]
  activeConversationId: string | null
  agentMode: AgentMode
  layout: PersistedLayout
  lastProjectRoot: string | null
  flags: SubsystemFlags
  autoConfirm: AutoConfirm
  orchestrator: OrchestratorSettings
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export const DEFAULT_SUBSYSTEM_FLAGS: SubsystemFlags = {
  diff: true,
  agent_tools: true,
  rag: false,
  lsp: false,
  orchestrator: false,
  miniPlayer: false,
  splitEditor: false,
  breakReminder: false,
  retry_modal: false,
  memory: true,
  skills: true,
  skillsSemantic: false,
  playersCollapsedByDefault: true,
  rules: true,
  commands: false,
}

export const DEFAULT_AUTO_CONFIRM: AutoConfirm = {
  read: false,
  write: false,
  run: false,
}

export const DEFAULT_TERMINAL_SETTINGS: TerminalSettings = {
  shell: 'auto',
  elevated: false,
}

export const DEFAULT_ROLE_BINDING: RoleBinding = {
  providerConfigId: '',
  model: '',
}

export const DEFAULT_ORCHESTRATOR_SETTINGS: OrchestratorSettings = {
  singleModel: true,
  parallelism: 3,
  roles: {
    classifier: { ...DEFAULT_ROLE_BINDING },
    planner: { ...DEFAULT_ROLE_BINDING },
    coder: { ...DEFAULT_ROLE_BINDING },
    reviewer: { ...DEFAULT_ROLE_BINDING },
  },
  languageRoutes: {},
}
