import { create } from 'zustand'
import type { AgentMode, ChatMessage, Conversation, FileNode, OpenTab, ProviderConfig, Checkpoint } from './types'
import { normalizeAgentMode } from './modes'
import { setProviderApiKey, clearProviderApiKey } from './types'
import {
  DEFAULT_AUTO_CONFIRM,
  DEFAULT_ORCHESTRATOR_SETTINGS,
  DEFAULT_SUBSYSTEM_FLAGS,
  DEFAULT_TERMINAL_SETTINGS,
  type AutoConfirm,
  type OrchestratorSettings,
  type SubsystemFlags,
  type TerminalSettings,
} from './types/settings'
import type { ErrorClass } from './lib/errors'
import { listOllamaModels, normalizeProviderConfig } from './providers'
import { pickBestOllamaModel, isVisionModel } from './utils'
import { migrateLocalProviderContext } from './lib/agent/localLean'
import { recommendModels } from './lib/modelRecommender'
// v0.9 — Skills library state. Импорты лежат тут, а не в lazy-import — это
// pure-typescript модули без heavy зависимостей; импорт ничего не запускает,
// пока пользователь не вызовет соответствующие методы.
import type { SkillIndex } from './lib/skills/skillMatcher'
import type { SkillsSemanticContext } from './lib/skills/skillsLibrary'
import { skillsLibrary } from './lib/skills/skillsLibrary'
import { loadCommands, type ProjectCommand } from './lib/assets/commands'
import {
  pushRecentProject,
  removeRecentProject as dropRecentProject,
} from './lib/recentProjects'
import { markWelcomeWindowFromUrl } from './lib/welcomeWindow'
import {
  defaultPentestLabSlice,
  labTitleFrom,
  sanitizeMainLabChatIsolation,
} from './lib/pentest/pentestLabConversation'
import type { PentestLabPersistSlice } from './lib/pentest/pentestLabTypes'

const LS_KEY = 'februus-state-v1'

/**
 * Корень проекта, известный СИНХРОННО на старте (до первого рендера).
 *
 * Без этого `project.root` стартовал как `null`, успевал отрисовать
 * WelcomeScreen один кадр, и только потом `restoreProject` (async IPC за
 * деревом файлов) подставлял реальный проект — отсюда «мелькание»
 * приветственного экрана при запуске с уже открытым проектом.
 *
 * Читаем `lastProjectRoot` прямо из localStorage. Дерево файлов всё ещё
 * грузится асинхронно в `restoreProject`, но корень уже выставлен — поэтому
 * сразу рисуется рабочая область, а не welcome. Для welcome-окна
 * (`?welcome=1`) корень намеренно остаётся null.
 */
function initialProjectRoot(): string | null {
  if (typeof window === 'undefined') return null
  try {
    // Помечаем welcome-окно синхронно, чтобы `?welcome=1` уважался ещё до
    // первого рендера (App вызовет это повторно — функция идемпотентна).
    if (markWelcomeWindowFromUrl()) return null
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { lastProjectRoot?: string | null }
    return typeof parsed.lastProjectRoot === 'string' ? parsed.lastProjectRoot : null
  } catch {
    return null
  }
}

/**
 * Initial zeros for the session-scoped Error_Stats_Store slice. Counters are
 * NEVER persisted (REQ 4.6, 8.4) — they reset on every app restart.
 */
const INITIAL_ERROR_STATS: Record<ErrorClass, number> = {
  rate_limit: 0,
  quota_exceeded: 0,
  overloaded: 0,
  server: 0,
  network: 0,
  auth: 0,
  pool_exhausted: 0,
  model_not_found: 0,
  unknown: 0,
}

/**
 * Single record of a model usage event (one streamChat call).
 * Cost is computed from the OpenRouter model price metadata or 0 for local
 * providers / unknown models.
 */
export interface UsageEntry {
  id: string
  ts: number
  providerId: string
  providerKind: string
  model: string
  promptTokens: number
  completionTokens: number
  costUsd: number
  /** Optional role label when this came from the orchestrator. */
  role?: string
}

interface PersistState {
  providers: ProviderConfig[]
  activeProviderId: string | null
  conversations: Conversation[]
  activeConversationId: string | null
  agentMode: AgentMode
  layout: {
    leftWidth: number
    rightWidth: number
    leftCollapsed: boolean
    rightCollapsed: boolean
    /**
     * Plan-панель — узкая колонка между Editor и Chat, рендерит активный
     * `.februus/specs/<id>/tasks.md`. По дефолту скрыта (нулевая регрессия
     * для существующих пользователей). Управляется кнопкой в TitleBar
     * и `togglePlan()` в store.
     */
    planVisible: boolean
    planWidth: number
  }
  /** Last opened project root, used to auto-restore on startup. */
  lastProjectRoot: string | null
  /** Recent folders for welcome screen (Cursor-style). */
  recentProjectRoots: string[]
  /** Per-subsystem on/off switches (Requirement 10.4). */
  flags: SubsystemFlags
  /** Auto-confirm flags for Agent_Tool_Runtime (Requirement 2.10). */
  autoConfirm: AutoConfirm
  /** Terminal shell + elevated admin mode. */
  terminal: TerminalSettings
  /** Orchestrator-related settings (Requirements 5.5, 5.6, 5.12). */
  orchestrator: OrchestratorSettings
  /**
   * Persisted usage / cost tracking. Keeps spent USD across reloads so
   * users don't lose visibility into their session spend after restart.
   * Only zeroed by the explicit "Сбросить" button in CostMeter.
   */
  usage: { totalUsd: number; totalTokens: number; entries: UsageEntry[] }
  /**
   * Авто-выбор модели. Когда `true`, активный провайдер автоматически
   * переключается на лучшую рекомендацию при смене `agentMode` или при
   * изменении списка провайдеров. См. `lib/modelRecommender.ts`.
   *
   * По умолчанию `false` — сохраняется поведение, в котором пользователь
   * сам выбирает модель в `ProviderPicker`. В UI флаг переключается
   * кнопкой «Авто» в picker-е.
   */
  autoModel: boolean
  /** Isolated Pentest Lab chats + model selection. */
  pentestLabState: PentestLabPersistSlice
}

interface AppState extends PersistState {
  project: { root: string | null; tree: FileNode[] }
  attachedPaths: string[]
  openTabs: OpenTab[]
  activeTabPath: string | null

  // providers
  setProviders: (p: ProviderConfig[]) => void
  upsertProvider: (p: ProviderConfig) => void
  removeProvider: (id: string) => void
  setActiveProviderId: (id: string | null) => void

  // chat
  newConversation: () => string
  selectConversation: (id: string) => void
  deleteConversation: (id: string) => void
  clearAllConversations: () => void
  renameConversation: (id: string, title: string) => void
  setConversationSummary: (id: string, summary: string, upTo: number) => void
  setCapyThreadId: (id: string, threadId: string) => void
  addCheckpoint: (convId: string, cp: Checkpoint) => void
  markCheckpointRestored: (convId: string, cpId: string) => void
  appendMessage: (convId: string, msg: ChatMessage) => void
  clearMessages: (convId: string) => void
  updateMessage: (convId: string, msgId: string, patch: Partial<ChatMessage>) => void
  removeMessage: (convId: string, msgId: string) => void
  setAgentMode: (m: AgentMode, opts?: { skipAutoModel?: boolean }) => void

  // project
  setProject: (root: string | null, tree: FileNode[]) => void
  openProjectFromDisk: () => Promise<void>
  openRecentProject: (root: string) => Promise<void>
  removeRecentProject: (root: string) => void
  closeProject: () => void
  restoreProject: () => Promise<void>
  refreshTree: () => Promise<void>
  toggleAttached: (path: string) => void
  clearAttached: () => void

  // editor tabs
  openFile: (path: string, name: string) => Promise<void>
  closeTab: (path: string) => void
  setActiveTab: (path: string) => void
  updateTabContent: (path: string, content: string) => void
  saveTab: (path: string) => Promise<void>

  // layout
  setLeftWidth: (w: number) => void
  setRightWidth: (w: number) => void
  toggleLeft: () => void
  toggleRight: () => void
  /** Показать/скрыть Plan-панель. Идемпотентно. */
  togglePlan: () => void
  /** Ширина Plan-панели. Зажимается в [220, 480] чтобы не ломать layout. */
  setPlanWidth: (w: number) => void

  // subsystem flags / auto-confirm / orchestrator
  setSubsystemFlag: <K extends keyof SubsystemFlags>(key: K, value: SubsystemFlags[K]) => void
  setAutoConfirm: <K extends keyof AutoConfirm>(key: K, value: AutoConfirm[K]) => void
  setTerminalSettings: (patch: Partial<TerminalSettings>) => void
  setOrchestratorSettings: (patch: Partial<OrchestratorSettings>) => void

  // pipeline state (transient, not persisted) — Requirements 8.1, 8.2, 8.3
  pipeline: import('./types/orchestrator').PipelineState | null
  setPipeline: (p: import('./types/orchestrator').PipelineState | null) => void

  /** После ручного «Запустить» shell-команды — больше не спрашивать в этой сессии. */
  shellAutoApproved: boolean
  approveShellRuns: () => void

  // usage / cost tracking — counts spent USD across all model calls.
  usage: { totalUsd: number; totalTokens: number; entries: UsageEntry[] }
  addUsage: (e: UsageEntry) => void
  clearUsage: () => void

  // Error stats — session-scoped counters per ErrorClass (REQ 4.x, 5.x).
  // Not persisted (REQ 4.6, 8.4).
  errorStats: Record<ErrorClass, number>
  recordError: (cls: ErrorClass) => void
  clearErrorStats: () => void

  // Retry confirmation modal — transient state (REQ 6.x). Not persisted.
  retryModalRequest: {
    errorClass: ErrorClass
    attemptsSoFar: number
    errorMessage: string
    /** Resolver вызывается из onAbort/onContinue/onSwitchProvider в App.tsx. */
    resolve: (decision: 'abort' | 'continue' | 'switch') => void
  } | null
  setRetryModalRequest: (req: AppState['retryModalRequest']) => void

  // ──────────────────────────────────────────────────────────────────
  // Composer prefill — transient bridge from PlanSidebar / любой другой
  // панели в textarea ChatPane. PlanSidebar.runStep() пишет сюда строку
  // вида «выполни шаг N из плана `<id>`», ChatPane.tsx через useEffect
  // на `composerPrefill.requestId` подхватывает и заполняет textarea
  // (НЕ отправляет — пользователь сам жмёт Enter, чтобы видеть полный
  // текст и иметь возможность подправить).
  //
  // `requestId` — uuid каждого вызова, чтобы повтор того же текста всё
  // равно перезаливал input. Не персистится (REQ 8.4 — никакого мусора
  // в localStorage между запусками).
  // ──────────────────────────────────────────────────────────────────
  composerPrefill: {
    text: string
    requestId: string
    autoSend?: boolean
    /** Short label shown in the chat bubble instead of `text` (model still gets full `text`). */
    displayText?: string
  } | null
  setComposerPrefill: (text: string, autoSend?: boolean, displayText?: string) => void
  clearComposerPrefill: () => void

  // ──────────────────────────────────────────────────────────────────
  // Active ECC command — шаблон команды инжектируется в system prompt,
  // а не в user message (решает конфликт с tool-hints).
  // ──────────────────────────────────────────────────────────────────
  activeCommand: { name: string; template: string } | null
  setActiveCommand: (cmd: { name: string; template: string } | null) => void

  /** Режим бога — v4.md вместо промпта режима; pref в localStorage, /exit отключает. */
  fullModeActive: boolean
  setFullModeActive: (active: boolean) => void

  // ──────────────────────────────────────────────────────────────────
  // v0.9 — Skills library state (transient, NOT persisted, REQ 21.5).
  //
  // `skillIndex` пересобирается при первом открытии проекта (если
  // `flags.skills === true`), при включении флага в Settings и после
  // каждого <skill_save>/<skill_update>/delete-через-панель.
  //
  // `skillsPanelOpen` управляется hotkey-action `'open-skills'`
  // (default `Ctrl+K`) и крестиком в самой панели.
  // ──────────────────────────────────────────────────────────────────

  /** Индекс skills, загруженных с диска. `null` — не построен (флаг off или ещё не открыт проект). */
  skillIndex: SkillIndex | null
  /** Перестроить индекс с диска. Вызывается store-дествиями save/update/delete. */
  rebuildSkillIndex: () => Promise<void>
  /**
   * Семантический контекст: embeddings всех skills + detected стеки.
   * `null` — семантика выключена / Ollama недоступна / не построен.
   * Перестраивается при включении `flags.skillsSemantic` и после
   * `rebuildSkillIndex`.
   */
  skillSemanticContext: SkillsSemanticContext | null
  /** Перестроить семантический контекст. */
  rebuildSemanticContext: () => Promise<void>
  /** Видимость SkillsPanel. */
  skillsPanelOpen: boolean
  setSkillsPanelOpen: (open: boolean) => void
  /** v0.11 — Terminal panel visibility. */
  terminalOpen: boolean
  setTerminalOpen: (open: boolean) => void
  /** Understand Anything knowledge graph panel. */
  understandPanelOpen: boolean
  setUnderstandPanelOpen: (open: boolean) => void
  /** Full-screen Pentest Lab (external targets, on-demand tools). */
  pentestLabOpen: boolean
  setPentestLabOpen: (open: boolean) => void
  pentestLabNewChat: () => string
  pentestLabSelectChat: (id: string) => void
  pentestLabDeleteChat: (id: string) => void
  pentestLabClearCurrentChat: () => void
  pentestLabClearAllChats: () => void
  setPentestLabProviderId: (id: string | null) => void
  setPentestLabMode: (mode: import('./lib/pentest/pentestLabMode').PentestLabMode) => void
  setPentestLabFullModeActive: (active: boolean) => void
  setPentestLabWorkspace: (dir: string | null) => void
  ensurePentestLabConversation: () => string
  findConversationById: (id: string) => Conversation | undefined
  understandPanelKey: number
  setUnderstandPanelKey: (key: number) => void

  // ──────────────────────────────────────────────────────────────────
  // v0.11 — Project commands (ECC-style markdown slash-command templates).
  //
  // Загружаются из `<projectRoot>/.februus/commands/*.md` при открытии
  // проекта если `flags.commands === true`. Сливаются с встроенными
  // slash-командами в композере. Transient, НЕ персистится.
  // ──────────────────────────────────────────────────────────────────

  /** Список загруженных проектных команд. `[]` — флаг off или нет проекта. */
  projectCommands: ProjectCommand[]
  /** Перезагрузить проектные команды с диска (bootstrap + list + parse). */
  reloadProjectCommands: () => Promise<void>

  // auto-config
  autoConfigureOllama: () => Promise<void>

  // ──────────────────────────────────────────────────────────────────
  // Auto-model selection — Recommendation_Engine integration.
  //
  // `autoModel` — пользовательский флаг (персистится). Когда `true`,
  // при `setAgentMode` или `applyAutoModelPick` store сам выберет лучшего
  // провайдера через `lib/modelRecommender.ts` и переключит
  // `activeProviderId`. Когда `false`, выбор полностью ручной.
  // ──────────────────────────────────────────────────────────────────

  /** Включить/выключить авто-выбор. При включении сразу применяется. */
  setAutoModel: (enabled: boolean) => void
  /**
   * Применить рекомендацию прямо сейчас. Выбирает best-recommendation
   * для текущего режима и доступных провайдеров. `cause` — отладочный
   * хвостик для логов (например `'mode-changed'`, `'manual'`).
   *
   * Возвращает результат для UI feedback:
   *   - `'switched'` — переключились на другую модель
   *   - `'already-best'` — лучшая = текущая, ничего не делали
   *   - `'no-candidates'` — нет рекомендаций (нет настроенных/ключей)
   */
  applyAutoModelPick: (cause?: string) => 'switched' | 'already-best' | 'no-candidates'
}

function defaultState(): PersistState {
  const defaultProviders: ProviderConfig[] = [
    {
      id: 'ollama-default',
      providerId: 'ollama',
      name: 'Ollama (локально)',
      baseUrl: 'http://localhost:11434',
      model: '',
      contextSize: 32_768,
      enabled: true,
    },
    {
      id: 'februus-default',
      providerId: 'februus',
      name: 'Februus',
      baseUrl: 'https://februus.pro/api/proxy/v1',
      model: 'februus-pro',
      enabled: true,
    },
    {
      id: 'zen-default',
      providerId: 'zen',
      name: 'OpenCode Zen',
      baseUrl: 'https://opencode.ai/zen/v1',
      model: 'mimo-v2.5-free',
      enabled: false,
    },
    {
      id: 'go-default',
      providerId: 'go',
      name: 'OpenCode Go',
      baseUrl: 'https://opencode.ai/zen/go/v1',
      model: 'deepseek-v4-pro',
      enabled: false,
    },
  ]
  return {
    providers: defaultProviders,
    activeProviderId: defaultProviders[1].id,
    conversations: [],
    activeConversationId: null,
    agentMode: 'chat',
    layout: {
      leftWidth: 260,
      rightWidth: 400,
      leftCollapsed: false,
      rightCollapsed: false,
      planVisible: false,
      planWidth: 280,
    },
    lastProjectRoot: null,
    recentProjectRoots: [],
    flags: { ...DEFAULT_SUBSYSTEM_FLAGS },
    autoConfirm: { ...DEFAULT_AUTO_CONFIRM },
    terminal: { ...DEFAULT_TERMINAL_SETTINGS },
    orchestrator: {
      ...DEFAULT_ORCHESTRATOR_SETTINGS,
      roles: { ...DEFAULT_ORCHESTRATOR_SETTINGS.roles },
      languageRoutes: { ...DEFAULT_ORCHESTRATOR_SETTINGS.languageRoutes },
    },
    usage: { totalUsd: 0, totalTokens: 0, entries: [] },
    autoModel: false,
    pentestLabState: defaultPentestLabSlice(),
  }
}

/**
 * Migrate any `apiKey` fields embedded in legacy v1 provider configs into the
 * in-memory secrets shim and strip them from the returned providers.
 *
 * The full v1→v2 migration (with userData backup and `safeStorage`) lands in
 * task 12.x; this helper is the renderer-side bridge that lets the rest of the
 * codebase stop relying on `ProviderConfig.apiKey` immediately.
 */
function liftApiKeysIntoSecrets(providers: ProviderConfig[] | undefined): ProviderConfig[] {
  if (!Array.isArray(providers)) return []
  return providers.map((p) => {
    const legacy = (p as unknown as { apiKey?: unknown }).apiKey
    if (typeof legacy === 'string' && legacy.length > 0) {
      setProviderApiKey(p.id, legacy)
    }
    // Drop the legacy field from the persisted shape so it never round-trips
    // back into localStorage.
    const { apiKey: _drop, ...rest } = p as ProviderConfig & { apiKey?: string }
    void _drop
    // Migrate zen base URL: api.opencode.ai → opencode.ai/zen/v1
    if (rest.providerId === 'zen' && rest.baseUrl) {
      const url = rest.baseUrl.toLowerCase()
      if (url.includes('api.opencode.ai') || (url.includes('opencode.ai') && !url.includes('/zen/'))) {
        rest.baseUrl = 'https://opencode.ai/zen/v1'
      }
    }
    // Migrate go base URL: ensure it points to /zen/go/v1
    if (rest.providerId === 'go' && rest.baseUrl) {
      const url = rest.baseUrl.toLowerCase()
      if (url.includes('opencode.ai') && !url.includes('/go/')) {
        rest.baseUrl = 'https://opencode.ai/zen/go/v1'
      }
    }
    return rest as ProviderConfig
  })
}

function load(): PersistState {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return defaultState()
    const parsed = JSON.parse(raw) as Partial<PersistState> & {
      providers?: (ProviderConfig & { apiKey?: string })[]
    }
    const base = defaultState()
    const pentestLabState = (() => {
      if (parsed.pentestLabState?.conversations) {
        const labMode =
          parsed.pentestLabState.labMode === 'run' ? ('run' as const) : ('chat' as const)
        return {
          conversations: parsed.pentestLabState.conversations,
          activeConversationId: parsed.pentestLabState.activeConversationId ?? null,
          providerId: parsed.pentestLabState.providerId ?? null,
          labMode,
          fullLabActive: parsed.pentestLabState.fullLabActive === true,
          workspaceDir:
            typeof parsed.pentestLabState.workspaceDir === 'string'
              ? parsed.pentestLabState.workspaceDir
              : null,
        }
      }
      const legacyLab = (Array.isArray(parsed.conversations) ? parsed.conversations : []).filter(
        (c) => c.kind === 'pentest-lab',
      )
      if (legacyLab.length > 0) {
        return {
          conversations: legacyLab,
          activeConversationId: legacyLab[0]?.id ?? null,
          providerId: null,
          labMode: 'chat' as const,
          fullLabActive: false,
          workspaceDir: null,
        }
      }
      return base.pentestLabState
    })()
    const conversations = (Array.isArray(parsed.conversations) ? parsed.conversations : base.conversations).filter(
      (c) => c.kind !== 'pentest-lab',
    )
    const chatIsolation = sanitizeMainLabChatIsolation({
      conversations,
      activeConversationId:
        typeof parsed.activeConversationId === 'string'
          ? parsed.activeConversationId
          : base.activeConversationId,
      pentestLabState,
    })
    return {
      ...base,
      ...parsed,
      agentMode: normalizeAgentMode(parsed.agentMode),
      providers: migrateLocalProviderContext(
        liftApiKeysIntoSecrets(parsed.providers ?? base.providers),
      ),
      layout: { ...base.layout, ...(parsed.layout ?? {}) },
      flags: { ...base.flags, ...(parsed.flags ?? {}) },
      autoConfirm: { ...base.autoConfirm, ...(parsed.autoConfirm ?? {}) },
      terminal: { ...base.terminal, ...(parsed.terminal ?? {}) },
      orchestrator: {
        ...base.orchestrator,
        ...(parsed.orchestrator ?? {}),
        roles: {
          ...base.orchestrator.roles,
          ...(parsed.orchestrator?.roles ?? {}),
        },
        languageRoutes: {
          ...base.orchestrator.languageRoutes,
          ...(parsed.orchestrator?.languageRoutes ?? {}),
        },
      },
      usage: parsed.usage ?? base.usage,
      autoModel: typeof parsed.autoModel === 'boolean' ? parsed.autoModel : base.autoModel,
      recentProjectRoots: Array.isArray(parsed.recentProjectRoots)
        ? parsed.recentProjectRoots.filter((p): p is string => typeof p === 'string')
        : parsed.lastProjectRoot
          ? [parsed.lastProjectRoot]
          : base.recentProjectRoots,
      conversations: chatIsolation.conversations,
      activeConversationId: chatIsolation.activeConversationId,
      pentestLabState: chatIsolation.pentestLabState,
    }
  } catch {
    return defaultState()
  }
}

/**
 * Сериализация state в localStorage. До v0.9.1 этот вызов делался
 * синхронно после КАЖДОГО `set()` — даже после dragа-resizer'а 60 раз/сек.
 * `JSON.stringify` всех conversations + providers — крупный аллокатор;
 * на больших чатах это давало заметные лаги при наборе текста и resize
 * панелей.
 *
 * v0.9.1: debounce-версия `persist` собирает изменения и пишет в
 * localStorage не чаще раза в 250 ms. Когда нужен немедленный flush
 * (закрытие окна, ручной save) — можно вызвать `persistImmediate`.
 *
 * `flushPersist` гарантированно сбрасывает буфер; вешаем на `pagehide` и
 * `beforeunload`, чтобы не потерять последнее состояние.
 */
const PERSIST_DEBOUNCE_MS = 250
let persistTimer: ReturnType<typeof setTimeout> | null = null
let persistPending = false

function writeStateToStorage(s: AppState) {
  const data: PersistState = {
    providers: s.providers,
    activeProviderId: s.activeProviderId,
    conversations: s.conversations,
    activeConversationId: s.activeConversationId,
    agentMode: s.agentMode,
    layout: s.layout,
    lastProjectRoot: s.project.root,
    flags: s.flags,
    autoConfirm: s.autoConfirm,
    terminal: s.terminal,
    orchestrator: s.orchestrator,
    usage: s.usage,
    autoModel: s.autoModel,
    recentProjectRoots: s.recentProjectRoots,
    pentestLabState: s.pentestLabState,
  }
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(data))
  } catch {
    /* quota exceeded — silent; пользователь увидит просадку только при
       перезапуске, что лучше чем падение во время работы */
  }
}

function persist(_s: AppState) {
  // Schedule debounced write. Внутри таймера `get()` всегда отдаст
  // актуальное состояние, поэтому буферизация значений не нужна.
  persistPending = true
  if (persistTimer) return
  persistTimer = setTimeout(() => {
    persistTimer = null
    if (!persistPending) return
    persistPending = false
    writeStateToStorage(useStore.getState())
  }, PERSIST_DEBOUNCE_MS)
}

/** Сбрасывает persist немедленно. Вызывается из beforeunload/pagehide. */
function flushPersist() {
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
  if (persistPending) {
    persistPending = false
    writeStateToStorage(useStore.getState())
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPersist)
  window.addEventListener('beforeunload', flushPersist)
}

export const useStore = create<AppState>((set, get) => ({
  ...load(),
  project: { root: initialProjectRoot(), tree: [] },
  attachedPaths: [],
  openTabs: [],
  activeTabPath: null,

  // providers
  setProviders: (providers) => {
    set({ providers })
    persist(get())
  },
  upsertProvider: (p) => {
    const normalized = normalizeProviderConfig(p)
    const cur = get().providers
    const idx = cur.findIndex((x) => x.id === normalized.id)
    const next = idx >= 0 ? cur.map((x) => (x.id === normalized.id ? normalized : x)) : [...cur, normalized]
    set({ providers: next })
    if (!get().activeProviderId) set({ activeProviderId: normalized.id })
    persist(get())
  },
  removeProvider: (id) => {
    const next = get().providers.filter((p) => p.id !== id)
    const active = get().activeProviderId === id ? next[0]?.id ?? null : get().activeProviderId
    set({ providers: next, activeProviderId: active })
    clearProviderApiKey(id)
    persist(get())
  },
  setActiveProviderId: (id) => {
    set({ activeProviderId: id })
    persist(get())
    // Progression: квест «Подключи Februus-провайдер»
    if (id) {
      void import('./lib/progression/progressionStore').then(({ checkQuestCompletion }) => {
        checkQuestCompletion({ kind: 'provider-configured' })
      })
    }
  },

  // chat
  newConversation: () => {
    const id = crypto.randomUUID()
    const now = Date.now()
    const conv: Conversation = {
      id,
      title: 'Новый чат',
      messages: [],
      providerId: get().activeProviderId ?? '',
      createdAt: now,
      updatedAt: now,
    }
    set({
      conversations: [conv, ...get().conversations],
      activeConversationId: id,
    })
    persist(get())
    return id
  },
  selectConversation: (id) => {
    if (!get().conversations.some((c) => c.id === id)) return
    set({ activeConversationId: id })
    persist(get())
  },
  deleteConversation: (id) => {
    const next = get().conversations.filter((c) => c.id !== id)
    const active =
      get().activeConversationId === id ? next[0]?.id ?? null : get().activeConversationId
    set({ conversations: next, activeConversationId: active })
    persist(get())
  },
  clearAllConversations: () => {
    set({ conversations: [], activeConversationId: null })
    persist(get())
  },
  renameConversation: (id, title) => {
    set({
      conversations: get().conversations.map((c) =>
        c.id === id ? { ...c, title, updatedAt: Date.now() } : c,
      ),
    })
    persist(get())
  },
  setConversationSummary: (id, summary, upTo) => {
    set({
      conversations: get().conversations.map((c) =>
        c.id === id ? { ...c, summary, summarizedUpTo: upTo, updatedAt: Date.now() } : c,
      ),
    })
    persist(get())
  },
  setCapyThreadId: (id, threadId) => {
    set({
      conversations: get().conversations.map((c) =>
        c.id === id ? { ...c, capyThreadId: threadId, updatedAt: Date.now() } : c,
      ),
    })
    persist(get())
  },
  addCheckpoint: (convId, cp) => {
    set({
      conversations: get().conversations.map((c) =>
        c.id === convId
          ? { ...c, checkpoints: [...(c.checkpoints ?? []), cp], updatedAt: Date.now() }
          : c,
      ),
    })
    persist(get())
  },
  markCheckpointRestored: (convId, cpId) => {
    set({
      conversations: get().conversations.map((c) =>
        c.id === convId
          ? {
              ...c,
              checkpoints: (c.checkpoints ?? []).map((cp) =>
                cp.id === cpId ? { ...cp, restored: true } : cp,
              ),
              updatedAt: Date.now(),
            }
          : c,
      ),
    })
    persist(get())
  },
  appendMessage: (convId, msg) => {
    const s = get()
    const inLab = s.pentestLabState.conversations.some((c) => c.id === convId)
    if (inLab) {
      set({
        pentestLabState: {
          ...s.pentestLabState,
          conversations: s.pentestLabState.conversations.map((c) => {
            if (c.id !== convId) return c
            const title =
              c.messages.length === 0 && msg.role === 'user' && c.title === 'Pentest Lab'
                ? labTitleFrom(msg.content ?? '')
                : c.title
            return {
              ...c,
              title,
              messages: [...c.messages, msg],
              updatedAt: Date.now(),
            }
          }),
        },
      })
    } else {
      set({
        conversations: s.conversations.map((c) =>
          c.id === convId
            ? { ...c, messages: [...c.messages, msg], updatedAt: Date.now() }
            : c,
        ),
      })
    }
    persist(get())
  },
  clearMessages: (convId) => {
    const s = get()
    const inLab = s.pentestLabState.conversations.some((c) => c.id === convId)
    if (inLab) {
      set({
        pentestLabState: {
          ...s.pentestLabState,
          conversations: s.pentestLabState.conversations.map((c) =>
            c.id === convId
              ? { ...c, messages: [], title: 'Pentest Lab', updatedAt: Date.now() }
              : c,
          ),
        },
      })
    } else {
      set({
        conversations: s.conversations.map((c) =>
          c.id === convId
            ? { ...c, messages: [], title: 'Новый чат', updatedAt: Date.now() }
            : c,
        ),
      })
    }
    persist(get())
  },
  updateMessage: (convId, msgId, patch) => {
    const s = get()
    const inLab = s.pentestLabState.conversations.some((c) => c.id === convId)
    const mapConv = (c: Conversation) =>
      c.id === convId
        ? {
            ...c,
            messages: c.messages.map((m) => (m.id === msgId ? { ...m, ...patch } : m)),
            updatedAt: Date.now(),
          }
        : c
    if (inLab) {
      set({
        pentestLabState: {
          ...s.pentestLabState,
          conversations: s.pentestLabState.conversations.map(mapConv),
        },
      })
    } else {
      set({ conversations: s.conversations.map(mapConv) })
    }
    persist(get())
  },
  removeMessage: (convId, msgId) => {
    const s = get()
    const inLab = s.pentestLabState.conversations.some((c) => c.id === convId)
    const mapConv = (c: Conversation) =>
      c.id === convId
        ? {
            ...c,
            messages: c.messages.filter((m) => m.id !== msgId),
            updatedAt: Date.now(),
          }
        : c
    if (inLab) {
      set({
        pentestLabState: {
          ...s.pentestLabState,
          conversations: s.pentestLabState.conversations.map(mapConv),
        },
      })
    } else {
      set({ conversations: s.conversations.map(mapConv) })
    }
    persist(get())
  },
  setAgentMode: (m, opts?: { skipAutoModel?: boolean }) => {
    set({ agentMode: normalizeAgentMode(m) })
    if (!opts?.skipAutoModel && get().autoModel) get().applyAutoModelPick('mode-changed')
    persist(get())
    // Progression: квест «Испытай все 4 режима» + «Первый Chat»
    void import('./lib/progression/progressionStore').then(({ checkQuestCompletion }) => {
      checkQuestCompletion({ kind: 'mode-used', mode: normalizeAgentMode(m) })
    })
  },

  // project
  setProject: (root, tree) => {
    const recent = root
      ? pushRecentProject(get().recentProjectRoots, root)
      : get().recentProjectRoots
    set({ project: { root, tree }, attachedPaths: [], recentProjectRoots: recent })
    persist(get())
    void get().reloadProjectCommands()
    if (root) {
      void import('./lib/projectOnboard').then(({ onboardProjectIfNeeded, ensureProjectGraph }) => {
        void onboardProjectIfNeeded(root)
        // Повторное открытие уже onboarded-проекта — всё равно проверить граф
        void ensureProjectGraph(root)
      })
    }
  },
  openProjectFromDisk: async () => {
    const res = await window.februus.openDirectory()
    if (!res) return
    get().setProject(res.root, res.tree)
    // Progression: квест «Открой первый проект»
    void import('./lib/progression/progressionStore').then(({ checkQuestCompletion }) => {
      checkQuestCompletion({ kind: 'project-opened' })
    })
  },
  openRecentProject: async (root) => {
    try {
      const tree = await window.februus.refreshTree(root)
      get().setProject(root, tree)
      void import('./lib/progression/progressionStore').then(({ checkQuestCompletion }) => {
        checkQuestCompletion({ kind: 'project-opened' })
      })
    } catch {
      set({
        recentProjectRoots: dropRecentProject(get().recentProjectRoots, root),
      })
      persist(get())
    }
  },
  removeRecentProject: (root) => {
    set({
      recentProjectRoots: dropRecentProject(get().recentProjectRoots, root),
    })
    persist(get())
  },
  closeProject: () => {
    set({
      project: { root: null, tree: [] },
      openTabs: [],
      activeTabPath: null,
      attachedPaths: [],
    })
    persist(get())
  },
  restoreProject: async () => {
    // Read persisted root and try to load a fresh tree
    try {
      const raw = localStorage.getItem(LS_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<PersistState>
      const root = parsed.lastProjectRoot
      if (!root) return
      const tree = await window.februus.refreshTree(root)
      set({ project: { root, tree }, attachedPaths: [] })
      void get().reloadProjectCommands()
    } catch {
      // ignore
    }
  },
  refreshTree: async () => {
    const root = get().project.root
    if (!root) return
    const tree = await window.februus.refreshTree(root)
    set({ project: { root, tree } })
  },
  toggleAttached: (p) => {
    const cur = get().attachedPaths
    set({
      attachedPaths: cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p],
    })
  },
  clearAttached: () => set({ attachedPaths: [] }),

  // tabs
  openFile: async (filePath, name) => {
    const tabs = get().openTabs
    const existing = tabs.find((t) => t.path === filePath)
    if (existing) {
      set({ activeTabPath: filePath })
      return
    }
    const res = await window.februus.readFile(filePath)
    if (!res.ok || res.content === undefined) {
      // open empty placeholder if binary/error
      const tab: OpenTab = {
        path: filePath,
        name,
        content: `// ${res.error ?? 'Не удалось открыть файл'}`,
        originalContent: '',
        dirty: false,
      }
      set({ openTabs: [...tabs, tab], activeTabPath: filePath })
      return
    }
    const tab: OpenTab = {
      path: filePath,
      name,
      content: res.content,
      originalContent: res.content,
      dirty: false,
    }
    set({ openTabs: [...tabs, tab], activeTabPath: filePath })
  },
  closeTab: (filePath) => {
    const tabs = get().openTabs.filter((t) => t.path !== filePath)
    let active = get().activeTabPath
    if (active === filePath) active = tabs[tabs.length - 1]?.path ?? null
    set({ openTabs: tabs, activeTabPath: active })
  },
  setActiveTab: (filePath) => set({ activeTabPath: filePath }),
  updateTabContent: (filePath, content) => {
    set({
      openTabs: get().openTabs.map((t) =>
        t.path === filePath
          ? { ...t, content, dirty: content !== t.originalContent }
          : t,
      ),
    })
  },
  saveTab: async (filePath) => {
    const tab = get().openTabs.find((t) => t.path === filePath)
    if (!tab) return
    const res = await window.februus.writeFile(filePath, tab.content)
    if (res.ok) {
      set({
        openTabs: get().openTabs.map((t) =>
          t.path === filePath ? { ...t, originalContent: tab.content, dirty: false } : t,
        ),
      })
    }
  },

  // layout
  setLeftWidth: (w) => {
    set({ layout: { ...get().layout, leftWidth: Math.max(180, Math.min(560, w)) } })
    persist(get())
  },
  setRightWidth: (w) => {
    set({ layout: { ...get().layout, rightWidth: Math.max(280, Math.min(720, w)) } })
    persist(get())
  },
  toggleLeft: () => {
    set({ layout: { ...get().layout, leftCollapsed: !get().layout.leftCollapsed } })
    persist(get())
  },
  toggleRight: () => {
    set({ layout: { ...get().layout, rightCollapsed: !get().layout.rightCollapsed } })
    persist(get())
  },
  togglePlan: () => {
    set({ layout: { ...get().layout, planVisible: !get().layout.planVisible } })
    persist(get())
  },
  setPlanWidth: (w) => {
    set({ layout: { ...get().layout, planWidth: Math.max(220, Math.min(480, w)) } })
    persist(get())
  },

  // subsystem flags / auto-confirm / orchestrator
  setSubsystemFlag: (key, value) => {
    set({ flags: { ...get().flags, [key]: value } })
    persist(get())
  },
  setAutoConfirm: (key, value) => {
    set({ autoConfirm: { ...get().autoConfirm, [key]: value } })
    persist(get())
  },
  setTerminalSettings: (patch) => {
    set({ terminal: { ...get().terminal, ...patch } })
    persist(get())
  },
  setOrchestratorSettings: (patch) => {
    const cur = get().orchestrator
    set({
      orchestrator: {
        ...cur,
        ...patch,
        roles: { ...cur.roles, ...(patch.roles ?? {}) },
        languageRoutes: { ...cur.languageRoutes, ...(patch.languageRoutes ?? {}) },
      },
    })
    persist(get())
  },

  // Pipeline (Orchestrator state machine) — transient, not persisted.
  pipeline: null,
  setPipeline: (p) => set({ pipeline: p }),

  shellAutoApproved: false,
  approveShellRuns: () => set({ shellAutoApproved: true }),

  // Usage tracking — persisted across reloads (until user clicks "Сбросить").
  addUsage: (e) => {
    const cur = get().usage
    // Cap entries to last 200 to avoid unbounded growth.
    const entries = [...cur.entries, e].slice(-200)
    set({
      usage: {
        totalUsd: cur.totalUsd + e.costUsd,
        totalTokens: cur.totalTokens + e.promptTokens + e.completionTokens,
        entries,
      },
    })
    persist(get())
  },
  clearUsage: () => {
    set({
      usage: { totalUsd: 0, totalTokens: 0, entries: [] },
      errorStats: { ...INITIAL_ERROR_STATS },
    })
    persist(get())
  },

  // Error_Stats_Store slice (REQ 4.x, 5.x). Session-scoped.
  errorStats: { ...INITIAL_ERROR_STATS },
  recordError: (cls) => {
    // Functional set() — atomic by Zustand semantics; safe under concurrent
    // calls from multiple Retry_Loop instances (REQ 4.7).
    set((s) => ({
      errorStats: { ...s.errorStats, [cls]: s.errorStats[cls] + 1 },
    }))
  },
  clearErrorStats: () => set({ errorStats: { ...INITIAL_ERROR_STATS } }),

  // RetryConfirmModal transient state (REQ 6.x). Not persisted.
  retryModalRequest: null,
  setRetryModalRequest: (req) => set({ retryModalRequest: req }),

  // Composer prefill (transient — НЕ персистится, REQ 8.4).
  composerPrefill: null,
  setComposerPrefill: (text: string, autoSend = false, displayText?: string) =>
    set({
      composerPrefill: {
        text,
        autoSend,
        displayText,
        requestId:
          typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      },
    }),
  clearComposerPrefill: () => set({ composerPrefill: null }),

  activeCommand: null,
  setActiveCommand: (cmd) => set({ activeCommand: cmd }),

  fullModeActive: false,
  setFullModeActive: (active) => set({ fullModeActive: active }),

  // ──────────────────────────────────────────────────────────────────
  // v0.9 — Skills library state (transient, REQ 21.5 — НЕ упомянуто в
  // persist()/load(), так что v0.8.x persisted state читается без миграции).
  // ──────────────────────────────────────────────────────────────────
  skillIndex: null,
  rebuildSkillIndex: async () => {
    const root = get().project.root
    if (!root) {
      set({ skillIndex: null, skillSemanticContext: null })
      return
    }
    if (!get().flags.skills) {
      set({ skillIndex: null, skillSemanticContext: null })
      return
    }
    try {
      const next = await skillsLibrary.rebuild(root)
      set({ skillIndex: next })
      // Если семантика включена — пересобрать и контекст. Это асинхронно
      // и не должно блокировать ответ пользователя.
      if (get().flags.skillsSemantic) {
        void get().rebuildSemanticContext()
      }
    } catch (e) {
      console.warn(
        '[skills] rebuildSkillIndex failed:',
        e instanceof Error ? e.message : e,
      )
      set({ skillIndex: null, skillSemanticContext: null })
    }
  },
  skillSemanticContext: null,
  rebuildSemanticContext: async () => {
    const root = get().project.root
    const index = get().skillIndex
    if (!root || !index || !get().flags.skills || !get().flags.skillsSemantic) {
      set({ skillSemanticContext: null })
      return
    }
    try {
      const ctx = await skillsLibrary.buildSemanticContext(root, index)
      if (ctx === null) {
        // No connection to Ollama, automatically turn off the skillsSemantic flag
        set({
          flags: { ...get().flags, skillsSemantic: false },
          skillSemanticContext: null,
        })
      } else {
        set({ skillSemanticContext: ctx })
      }
    } catch (e) {
      console.warn(
        '[skills] rebuildSemanticContext failed:',
        e instanceof Error ? e.message : e,
      )
      set({
        flags: { ...get().flags, skillsSemantic: false },
        skillSemanticContext: null,
      })
    }
  },
  skillsPanelOpen: false,
  setSkillsPanelOpen: (open) => set({ skillsPanelOpen: open }),
  terminalOpen: false,
  setTerminalOpen: (open) => set({ terminalOpen: open }),
  understandPanelOpen: false,
  setUnderstandPanelOpen: (open) => set({ understandPanelOpen: open }),
  pentestLabOpen: false,
  setPentestLabOpen: (open) => set({ pentestLabOpen: open }),
  setPentestLabProviderId: (id) => {
    set({
      pentestLabState: { ...get().pentestLabState, providerId: id },
    })
    persist(get())
  },
  setPentestLabMode: (mode) => {
    set({
      pentestLabState: { ...get().pentestLabState, labMode: mode },
    })
    persist(get())
  },
  setPentestLabFullModeActive: (active) => {
    set({
      pentestLabState: { ...get().pentestLabState, fullLabActive: active },
    })
    persist(get())
  },
  setPentestLabWorkspace: (dir) => {
    const normalized = dir?.trim() || null
    set({
      pentestLabState: { ...get().pentestLabState, workspaceDir: normalized },
    })
    persist(get())
    if (normalized) {
      void window.februus?.pentestLab?.setWorkspace?.(normalized).catch(() => {})
    }
  },
  pentestLabNewChat: () => {
    const id = crypto.randomUUID()
    const now = Date.now()
    const conv: Conversation = {
      id,
      title: 'Pentest Lab',
      messages: [],
      providerId: get().pentestLabState.providerId ?? get().activeProviderId ?? '',
      createdAt: now,
      updatedAt: now,
    }
    set({
      pentestLabState: {
        ...get().pentestLabState,
        conversations: [conv, ...get().pentestLabState.conversations],
        activeConversationId: id,
      },
    })
    persist(get())
    return id
  },
  pentestLabSelectChat: (id) => {
    if (!get().pentestLabState.conversations.some((c) => c.id === id)) return
    set({
      pentestLabState: { ...get().pentestLabState, activeConversationId: id },
    })
    persist(get())
  },
  pentestLabDeleteChat: (id) => {
    const lab = get().pentestLabState
    const next = lab.conversations.filter((c) => c.id !== id)
    const active =
      lab.activeConversationId === id ? (next[0]?.id ?? null) : lab.activeConversationId
    set({
      pentestLabState: {
        ...lab,
        conversations: next,
        activeConversationId: active,
      },
    })
    persist(get())
  },
  pentestLabClearCurrentChat: () => {
    const id = get().pentestLabState.activeConversationId
    if (id) get().clearMessages(id)
  },
  pentestLabClearAllChats: () => {
    set({
      pentestLabState: {
        ...get().pentestLabState,
        conversations: [],
        activeConversationId: null,
      },
    })
    persist(get())
  },
  findConversationById: (id) => {
    const s = get()
    return (
      s.conversations.find((c) => c.id === id) ??
      s.pentestLabState.conversations.find((c) => c.id === id)
    )
  },
  ensurePentestLabConversation: () => {
    const lab = get().pentestLabState
    const existing = lab.activeConversationId
    if (existing && lab.conversations.some((c) => c.id === existing)) return existing
    if (lab.conversations.length > 0) {
      const id = lab.conversations[0].id
      set({
        pentestLabState: { ...lab, activeConversationId: id },
      })
      persist(get())
      return id
    }
    return get().pentestLabNewChat()
  },
  understandPanelKey: 0,
  setUnderstandPanelKey: (key) => set({ understandPanelKey: key }),

  projectCommands: [],
  reloadProjectCommands: async () => {
    const root = get().project.root
    if (!root || !get().flags.commands) {
      set({ projectCommands: [] })
      return
    }
    try {
      const cmds = await loadCommands(root)
      set({ projectCommands: cmds })
    } catch (e) {
      console.warn(
        '[commands] reloadProjectCommands failed:',
        e instanceof Error ? e.message : e,
      )
      set({ projectCommands: [] })
    }
  },

  // Detect installed Ollama models and pick a sensible default if needed.
  autoConfigureOllama: async () => {
    const state = get()
    // Find or seed Ollama provider
    let ollama = state.providers.find((p) => p.providerId === 'ollama')
    if (!ollama) {
      ollama = {
        id: 'ollama-default',
        providerId: 'ollama',
        name: 'Ollama (локально)',
        baseUrl: 'http://localhost:11434',
        model: '',
        contextSize: 32_768,
        enabled: true,
      }
      get().upsertProvider(ollama)
    }

    let installed: { name: string }[] = []
    try {
      installed = await listOllamaModels(ollama.baseUrl ?? 'http://localhost:11434')
    } catch {
      return // Ollama unavailable, leave as-is
    }
    const names = installed.map((m) => m.name)
    if (names.length === 0) return

    const current = get().providers.find((p) => p.id === ollama!.id)
    if (!current) return

    // Decide if we need to (re)pick:
    //   - model empty
    //   - model not installed anymore
    //   - currently a vision model (very likely to OOM on consumer GPUs)
    //     AND there is a text alternative installed
    const hasTextAlt = names.some((n) => !isVisionModel(n))
    const needsPick =
      !current.model ||
      !names.includes(current.model) ||
      (isVisionModel(current.model) && hasTextAlt)

    if (!needsPick) return

    const pick = pickBestOllamaModel(names) ?? names[0]
    if (pick === current.model) return

    get().upsertProvider({
      ...current,
      model: pick,
      contextSize:
        current.contextSize != null && current.contextSize >= 8192
          ? current.contextSize
          : 32_768,
    })
    if (!get().activeProviderId) {
      set({ activeProviderId: current.id })
      persist(get())
    }
  },

  // ──────────────────────────────────────────────────────────────────
  // Auto-model selection
  // ──────────────────────────────────────────────────────────────────
  setAutoModel: (enabled) => {
    set({ autoModel: enabled })
    if (enabled) get().applyAutoModelPick('toggled-on')
    persist(get())
  },
  applyAutoModelPick: (cause) => {
    const logModel = (reason: string, provider?: ProviderConfig) => {
      void import('./lib/agent/agentAudit').then(({ auditModelDecision }) =>
        auditModelDecision({ mode: get().agentMode, provider, reason }),
      )
    }
    const list = recommendModels({
      providers: get().providers,
      mode: get().agentMode,
    })
    const top = list[0]
    if (!top) {
      logModel(`auto-model (${cause ?? 'manual'}): нет кандидатов`)
      return 'no-candidates'
    }
    const sameProvider = top.provider.id === get().activeProviderId
    const sameModel = top.model === top.provider.model
    if (sameProvider && sameModel) {
      logModel(`auto-model (${cause ?? 'manual'}): уже лучшая «${top.model}»`, top.provider)
      return 'already-best'
    }

    // Если recommender предложил другую модель внутри того же провайдера —
    // обновляем `provider.model`. Иначе просто переключаем активный
    // провайдер (когда у пользователя несколько настроенных).
    if (top.model !== top.provider.model) {
      get().upsertProvider({ ...top.provider, model: top.model })
    }
    if (top.provider.id !== get().activeProviderId) {
      set({ activeProviderId: top.provider.id })
    }
    logModel(
      `auto-model (${cause ?? 'manual'}): → ${top.provider.providerId}/${top.model}`,
      { ...top.provider, model: top.model },
    )
    persist(get())
    return 'switched'
  },
}))
