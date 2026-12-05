import { useEffect, useRef, useState } from 'react'
import { TitleBar } from './components/TitleBar'
import { FileTree } from './components/FileTree'
import { EditorPane } from './components/EditorPane'
import { ChatPane } from './components/ChatPane'
import { PlanSidebar } from './components/PlanSidebar'
import { NewProjectDialog } from './components/NewProjectDialog'
import { SettingsModal } from './components/Settings'
import { Resizer } from './components/Resizer'
import { MiniPlayer } from './components/MiniPlayer'
import { SakuraOverlay } from './components/SakuraOverlay'
import { NohOverlay } from './components/NohOverlay'
import { MbSamuraiOverlay } from './components/MbSamuraiOverlay'
import { GodModeVideoBackground } from './components/GodModeVideoBackground'
import { MbAudioHost } from './components/MbAudioPlayer'
import { LockScreen } from './components/LockScreen'
import { AuthGate } from './components/AuthGate'
import { useAuthGate } from './lib/auth/useAuthGate'
import { setActiveAuthToken, setActiveDeviceId } from './lib/auth/authTokenStore'
import { fetchDeviceId } from './lib/auth/deviceId'
import { AuthProvider } from './lib/auth/AuthContext'
import { AuthHeartbeatBridge } from './components/AuthHeartbeatBridge'
import { BreakReminderHost } from './components/BreakReminder'
import { RetryConfirmModal } from './components/RetryConfirmModal'
import { SkillsPanel } from './components/SkillsPanel'
import { TerminalPanel } from './components/TerminalPanel'
import { UnderstandPanel } from './components/UnderstandPanel'
import { PentestLabPanel } from './components/PentestLabPanel'
import { isLockEnabled } from './lib/appLock'
import { useStore } from './store'
import { loadHotkeys, matchesEvent, type HotkeyAction } from './lib/hotkeys'
import { useLanguage } from './lib/i18n'
// v0.9 — bootstrap skills при первом открытии проекта (REQ 11.1, 11.2).
import { skillsLibrary } from './lib/skills/skillsLibrary'
import { WelcomeScreen } from './components/WelcomeScreen'
import { markWelcomeWindowFromUrl } from './lib/welcomeWindow'
import { LegalConsentModal } from './components/LegalConsentModal'
import { TutorialConsentModal } from './components/TutorialConsentModal'
import { TutorialHubModal, type TutorialStartOptions } from './components/TutorialHubModal'
import { TutorialOverlay } from './components/TutorialOverlay'
import { ProviderFirstPickModal } from './components/ProviderFirstPickModal'
import { BugReportModal } from './components/BugReportModal'
import { flushBugReportQueue } from './lib/bugReportQueue'
import { hasLegalConsent } from './lib/legalConsent'
import {
  getTutorialResumeStep,
  markTutorialHubOpened,
  shouldShowTutorialBadge,
  shouldShowTutorialConsent,
} from './lib/appTutorial'

/**
 * Cheat-code последовательность для разблокировки DevTools.
 *
 * Слово `februusdev`, набранное по буквам без модификаторов и НЕ внутри
 * input/textarea/contenteditable. Сравнение через `KeyboardEvent.code`,
 * так что раскладка клавиатуры (русская/английская) не имеет значения —
 * физическая клавиша `F` под пальцем = `KeyF` независимо от языка ввода.
 *
 * При совпадении renderer дёргает `window.februus.devtools.unlock()`, после
 * чего main-процесс перестаёт глотать Ctrl/Cmd+Shift+I/J/C и F12. Флаг живёт
 * только до перезапуска приложения — никакой персистентности (см.
 * `electron/main.ts::devtoolsUnlocked`).
 *
 * Фильтр «не во input» нужен, чтобы случайное «februusdev» в чат-сообщении
 * не разблокировало панель.
 */
const KONAMI_CODE: readonly string[] = [
  'KeyF',
  'KeyE',
  'KeyB',
  'KeyR',
  'KeyU',
  'KeyU',
  'KeyS',
  'KeyD',
  'KeyE',
  'KeyV',
] as const

export default function App() {
  // Узкие селекторы вместо `useStore()` без аргумента. Раньше App подписывался
  // на ВЕСЬ store и ре-рендерился на любое изменение состояния — каждый токен
  // стрима чата, каждое обновление провайдера, usage и т.д. перерисовывали всё
  // дерево (EditorPane/ChatPane/FileTree). Это и был микролаг при наборе,
  // переключении настроек и движении окна. Теперь App реагирует только на
  // `layout` (нужно для resize/collapse); экшены zustand стабильны по ссылке.
  const layout = useStore((s) => s.layout)
  const setLeftWidth = useStore((s) => s.setLeftWidth)
  const setRightWidth = useStore((s) => s.setRightWidth)
  const toggleLeft = useStore((s) => s.toggleLeft)
  const toggleRight = useStore((s) => s.toggleRight)
  const autoConfigureOllama = useStore((s) => s.autoConfigureOllama)
  const restoreProject = useStore((s) => s.restoreProject)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const terminalOpen = useStore((s) => s.terminalOpen)
  const setTerminalOpen = useStore((s) => s.setTerminalOpen)
  const pentestLabOpen = useStore((s) => s.pentestLabOpen)
  const setPentestLabOpen = useStore((s) => s.setPentestLabOpen)
  const [legalAccepted, setLegalAccepted] = useState(() => hasLegalConsent())
  const auth = useAuthGate(legalAccepted)
  // App lock — when a password is set, show LockScreen until unlocked.
  const [unlocked, setUnlocked] = useState(() => !isLockEnabled())
  const [tutorialConsentOpen, setTutorialConsentOpen] = useState(
    () => hasLegalConsent() && shouldShowTutorialConsent(),
  )
  const [tutorialHubOpen, setTutorialHubOpen] = useState(false)
  const [tutorialBadge, setTutorialBadge] = useState(() => shouldShowTutorialBadge())
  const [providerFirstPickOpen, setProviderFirstPickOpen] = useState(false)
  const [bugReportOpen, setBugReportOpen] = useState(false)
  const [showPickerAfterTutorial, setShowPickerAfterTutorial] = useState(false)
  const tutorialStartedRef = useRef(false)
  const [tutorialActive, setTutorialActive] = useState(false)
  const [tutorialStep, setTutorialStep] = useState(0)
  const [tutorialModuleOnly, setTutorialModuleOnly] = useState<string | undefined>()
  // DevTools cheat-code toast.
  const [devtoolsToast, setDevtoolsToast] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  // Подписка на язык на верхнем уровне — гарантирует, что все дочерние
  // компоненты перерисуются после `setLanguage`, даже если сами не
  // вызывают `useT`. Без этого подписки лежат точечно и часть UI
  // обновится, а часть (статически отрендеренные пузыри) — нет.
  useLanguage()

  function startTutorial(opts?: TutorialStartOptions) {
    setTutorialStep(opts?.fromStep ?? 0)
    setTutorialModuleOnly(opts?.moduleOnly)
    setTutorialActive(true)
  }

  function stopTutorial() {
    setTutorialActive(false)
    setTutorialModuleOnly(undefined)
  }

  function openTutorialHub() {
    markTutorialHubOpened()
    setTutorialBadge(false)
    setTutorialHubOpen(true)
  }

  // Запрос модуля тура из окна справки (IPC из другого BrowserWindow).
  useEffect(() => {
    const unsub = window.februus?.tutorial?.onModuleRequest?.((moduleId) => {
      startTutorial({ moduleOnly: moduleId })
    })
    return () => unsub?.()
  }, [])

  // После принятия политики — предложить обучение (если ещё не решали).
  useEffect(() => {
    if (legalAccepted && auth.phase === 'authenticated' && unlocked && shouldShowTutorialConsent()) {
      setTutorialConsentOpen(true)
    }
  }, [legalAccepted, auth.phase, unlocked])

  // Показать выбор провайдера после обучения (или если обучение пропущено).
  useEffect(() => {
    if (showPickerAfterTutorial && !tutorialActive) {
      setProviderFirstPickOpen(true)
      setShowPickerAfterTutorial(false)
    }
  }, [tutorialActive, showPickerAfterTutorial])

  // Автоматически синхронизируем URL провайдера Februus с текущим apiUrl из auth.config.json.
  // Это решает проблему, когда провайдер создан со старым или дефолтным (februus.ai) URL,
  // а сервер авторизации работает на februus.pro или localhost.
  useEffect(() => {
    if (auth.config?.apiUrl) {
      const targetBaseUrl = `${auth.config.apiUrl.replace(/\/+$/, '')}/api/proxy/v1`
      const { providers, upsertProvider } = useStore.getState()
      const februusProvider = providers.find((p) => p.providerId === 'februus')
      if (februusProvider && februusProvider.baseUrl !== targetBaseUrl) {
        upsertProvider({
          ...februusProvider,
          baseUrl: targetBaseUrl,
        })
      }
    }
  }, [auth.config?.apiUrl])

  // Сохраняем токен авторизации и Device ID в синхронную память для использования при запросах к прокси-провайдеру Februus.
  useEffect(() => {
    setActiveAuthToken(auth.session?.token || null)
  }, [auth.session?.token])

  // При старте и при восстановлении сессии — отправляем отложенные баг-репорты
  useEffect(() => {
    if (auth.config?.apiUrl) {
      void flushBugReportQueue(auth.config.apiUrl)
    }
  }, [auth.config?.apiUrl, auth.session?.token])

  useEffect(() => {
    void fetchDeviceId().then((id) => setActiveDeviceId(id))
  }, [])

  // On startup: auto-detect installed Ollama models only if user is on Ollama
  useEffect(() => {
    const { providers, activeProviderId, autoModel, applyAutoModelPick } = useStore.getState()
    const active = providers.find((p) => p.id === activeProviderId)
    // Only auto-pick if Ollama is actually the active provider, or no provider yet.
    if (!active || active.providerId === 'ollama') {
      autoConfigureOllama()
    }
    // Если включён авто-выбор — применяем рекомендацию сразу (после
    // autoConfigureOllama, чтобы Ollama-провайдер успел получить модель).
    if (autoModel) {
      // Микро-задержка чтобы autoConfigureOllama успел `upsertProvider`.
      setTimeout(() => applyAutoModelPick('startup'), 50)
    }
    const welcomeOnly = markWelcomeWindowFromUrl()
    if (!welcomeOnly) {
      restoreProject()
    }
    void import('./lib/secretsShim').then(({ hydrateSecretsFromSafeStorage }) =>
      hydrateSecretsFromSafeStorage(),
    )
    // Snapshot of default/active settings at startup for the agent log.
    setTimeout(() => {
      void import('./lib/agent/agentAudit').then(({ auditStartupSettings }) =>
        auditStartupSettings(),
      )
    }, 200)
    void import('./lib/pentest/applyInstallOptions').then(({ applyFebruusInstallOptionsOnce }) =>
      applyFebruusInstallOptionsOnce(),
    )
    void import('./lib/telemetry/appTelemetry').then(({ installTelemetryCapture }) =>
      installTelemetryCapture(),
    )
  }, [autoConfigureOllama, restoreProject])

  // v0.9 — Skills bootstrap при изменении projectRoot (REQ 11.1, 11.2, 11.3).
  // Подписка через useStore по селекторам, чтобы effect ловил ИЗМЕНЕНИЕ
  // project.root после restoreProject и любые открытия новой папки.
  const projectRoot = useStore((s) => s.project.root)
  const skillsFlag = useStore((s) => s.flags.skills)
  const skillsSemanticFlag = useStore((s) => s.flags.skillsSemantic)
  useEffect(() => {
    // REQ 11.3, 8.4: при выключенном флаге не делаем НИЧЕГО — никакого
    // bootstrap, никакого index. skillIndex остаётся null.
    if (!skillsFlag || !projectRoot) {
      useStore.setState({ skillIndex: null, skillSemanticContext: null })
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const index = await skillsLibrary.init(projectRoot)
        if (!cancelled) {
          useStore.setState({ skillIndex: index })
          // Если включён семантический матчинг — асинхронно строим
          // контекст. Без `await` — не блокируем UI; если Ollama
          // отвечает 5 сек, пользователь работает substring-ом.
          if (skillsSemanticFlag) {
            void useStore.getState().rebuildSemanticContext()
          }
        }
      } catch (e) {
        console.warn(
          '[skills] init on project change failed:',
          e instanceof Error ? e.message : e,
        )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [projectRoot, skillsFlag, skillsSemanticFlag])

  // Режим бога — восстановить после открытия/восстановления проекта.
  useEffect(() => {
    if (!projectRoot) {
      useStore.getState().setFullModeActive(false)
      return
    }
    let cancelled = false
    void (async () => {
      const { loadGodModePref, ensureV4InProject } = await import('./lib/fullMode')
      if (!loadGodModePref()) return
      const ensured = await ensureV4InProject(projectRoot)
      if (cancelled) return
      if (ensured.ok) {
        useStore.getState().setFullModeActive(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [projectRoot])

  // Global shortcuts — bindings come from localStorage, customizable in Settings.
  useEffect(() => {
    function dispatchAction(a: HotkeyAction): boolean {
      switch (a) {
        case 'toggle-left':       toggleLeft(); return true
        case 'toggle-right':      toggleRight(); return true
        case 'open-settings':     setSettingsOpen(true); return true
        case 'new-chat':          useStore.getState().newConversation(); return true
        case 'save-file': {
          const tab = useStore.getState().openTabs.find(
            (t) => t.path === useStore.getState().activeTabPath,
          )
          if (tab) useStore.getState().saveTab(tab.path)
          return true
        }
        case 'toggle-fullscreen':
          window.februus.window.toggleFullscreen?.()
          return true
        case 'media-play-pause':
          window.februus.media?.sendKey('play-pause')
          return true
        case 'media-next':
          window.februus.media?.sendKey('next')
          return true
        case 'media-prev':
          window.februus.media?.sendKey('prev')
          return true
        // v0.9 — Skills panel hotkey (REQ 18.3).
        case 'open-skills':
          useStore.getState().setSkillsPanelOpen(!useStore.getState().skillsPanelOpen)
          return true
        case 'open-understand':
          useStore.getState().setUnderstandPanelOpen(!useStore.getState().understandPanelOpen)
          return true
      }
      return false
    }

    function onKey(e: KeyboardEvent) {
      // Re-read bindings on every event so changes from Settings apply
      // without restart.
      const map = loadHotkeys()
      for (const entry of Object.values(map)) {
        if (matchesEvent(entry.binding, e)) {
          // Don't intercept while user is typing in inputs (text fields)
          // unless the binding uses Ctrl/Alt — then it's intentional.
          const tgt = e.target as HTMLElement | null
          const isEditing =
            tgt &&
            (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)
          const hasModifier = entry.binding.ctrl || entry.binding.alt || entry.binding.meta
          if (isEditing && !hasModifier && entry.binding.key.length === 1) return
          e.preventDefault()
          dispatchAction(entry.action)
          return
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleLeft, toggleRight])

  // ─── Konami / DevTools cheat-code ────────────────────────────────────────
  // Слушаем последние N нажатий и сравниваем с KONAMI_CODE. При совпадении
  // дёргаем `devtools.unlock` и показываем тост на 4 секунды. Слушатель
  // живёт всё время — в dev-режиме unlock уже true, повторный вызов
  // идемпотентен (см. `ipcMain.handle('devtools:unlock', ...)`).
  useEffect(() => {
    let buffer: string[] = []
    let cancelled = false

    async function tryUnlock() {
      const api = window.februus?.devtools
      if (!api) return
      try {
        const res = await api.unlock()
        if (cancelled) return
        if (res?.unlocked) {
          setDevtoolsToast('DevTools разблокированы и открыты в отдельном окне')
          window.setTimeout(() => {
            if (!cancelled) setDevtoolsToast(null)
          }, 4000)
        }
      } catch {
        /* ignore — preload может быть не подключен в редких случаях */
      }
    }

    function onKey(e: KeyboardEvent) {
      // Не реагируем на нажатия с модификаторами — это явно горячие клавиши,
      // а не часть кода. Также игнорируем повторы при удержании клавиши.
      if (e.ctrlKey || e.altKey || e.metaKey) return
      if (e.repeat) return
      // Не ловим набор внутри input / textarea / contenteditable — иначе
      // случайное слово «februusdev» в чате разблокирует панель.
      const t = e.target as HTMLElement | null
      if (t) {
        const tag = t.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
        if (t.isContentEditable) return
      }
      buffer.push(e.code)
      if (buffer.length > KONAMI_CODE.length) {
        buffer = buffer.slice(buffer.length - KONAMI_CODE.length)
      }
      if (buffer.length !== KONAMI_CODE.length) return
      for (let i = 0; i < KONAMI_CODE.length; i++) {
        if (buffer[i] !== KONAMI_CODE[i]) return
      }
      // Полное совпадение — сбрасываем буфер и разблокируем.
      buffer = []
      void tryUnlock()
    }

    window.addEventListener('keydown', onKey)
    return () => {
      cancelled = true
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  function onLeftResize(clientX: number) {
    if (!containerRef.current) return
    const left = containerRef.current.getBoundingClientRect().left
    setLeftWidth(clientX - left)
  }

  function onRightResize(clientX: number) {
    if (!containerRef.current) return
    const right = containerRef.current.getBoundingClientRect().right
    setRightWidth(right - clientX)
  }

  /**
   * Plan-панель сидит между Editor и Chat. Resizer слева от неё двигает
   * её ширину, при этом chat-панель остаётся неподвижной (шире за счёт
   * EditorPane, который flex-1). Поэтому считаем `planWidth` как
   * `(rightEdge - clientX) - layout.rightWidth` где `rightEdge` —
   * правая граница окна.
   */
  function onPlanResize(clientX: number) {
    if (!containerRef.current) return
    const right = containerRef.current.getBoundingClientRect().right
    const chatWidth = layout.rightCollapsed ? 0 : layout.rightWidth
    useStore.getState().setPlanWidth(right - chatWidth - clientX)
  }

  return (
    <>
      {!legalAccepted && (
        <LegalConsentModal
          mode="gate"
          open
          onAccept={() => setLegalAccepted(true)}
        />
      )}
      {legalAccepted && auth.phase === 'loading' && (
        <div className="fixed inset-0 z-[10001] bg-bg flex items-center justify-center text-fg-muted text-sm">
          Проверка ключа доступа…
        </div>
      )}
      {legalAccepted &&
        auth.config?.enabled &&
        (auth.phase === 'required' || (auth.phase === 'authenticated' && !auth.session)) &&
        auth.config && (
        <AuthGate
          config={auth.config}
          busy={auth.busy}
          error={auth.error}
          adminNotice={auth.adminNotice}
          onLogin={auth.login}
        />
      )}
      {legalAccepted &&
        auth.phase === 'authenticated' &&
        (!auth.config?.enabled || auth.session) &&
        !unlocked && (
        <LockScreen onUnlock={() => setUnlocked(true)} />
      )}
      {legalAccepted &&
        auth.phase === 'authenticated' &&
        (!auth.config?.enabled || auth.session) &&
        unlocked &&
        tutorialConsentOpen && (
        <TutorialConsentModal
          onStartTour={() => {
            tutorialStartedRef.current = true
            startTutorial({ fromStep: 0 })
          }}
          onDismiss={() => {
            setTutorialConsentOpen(false)
            setTutorialBadge(shouldShowTutorialBadge())
            if (tutorialStartedRef.current) {
              setShowPickerAfterTutorial(true)
            } else {
              setProviderFirstPickOpen(true)
            }
          }}
        />
      )}
      {legalAccepted &&
        auth.phase === 'authenticated' &&
        (!auth.config?.enabled || auth.session) &&
        unlocked &&
        providerFirstPickOpen && (
        <ProviderFirstPickModal
          authConfigApiUrl={auth.config?.apiUrl || undefined}
          onDismiss={() => setProviderFirstPickOpen(false)}
        />
      )}
      <BugReportModal
        open={bugReportOpen}
        onClose={() => setBugReportOpen(false)}
      />
      {legalAccepted &&
        auth.phase === 'authenticated' &&
        (!auth.config?.enabled || auth.session) && (
      <AuthProvider
        value={{
          enabled: auth.config?.enabled ?? false,
          session: auth.session,
          config: auth.config,
          logout: auth.logout,
        }}
      >
      <AuthHeartbeatBridge />
      <div className="h-screen w-screen flex flex-col bg-bg text-fg">
      <TitleBar
        onOpenSettings={() => setSettingsOpen(true)}
        onNewProject={() => setNewProjectOpen(true)}
        onOpenTutorial={openTutorialHub}
        showTutorialBadge={tutorialBadge}
        onBugReport={() => setBugReportOpen(true)}
      />
      {!projectRoot ? (
        <WelcomeScreen
          onOpenSettings={() => setSettingsOpen(true)}
          onNewProject={() => setNewProjectOpen(true)}
        />
      ) : (
        <div ref={containerRef} className="flex-1 min-h-0 flex">
          {!layout.leftCollapsed && (
            <>
              <div style={{ width: layout.leftWidth }} className="shrink-0 border-r border-border-subtle">
                <FileTree />
              </div>
              <Resizer side="left" onResize={onLeftResize} />
            </>
          )}

          <div className="flex-1 min-w-0 flex flex-col">
            <div className="flex-1 min-h-0">
              <EditorPane />
            </div>
            <TerminalPanel open={terminalOpen} onClose={() => setTerminalOpen(false)} />
          </div>

          {layout.planVisible && (
            <>
              <Resizer side="right" onResize={onPlanResize} />
              <div
                style={{ width: layout.planWidth }}
                className="shrink-0 border-l border-border-subtle"
              >
                <PlanSidebar />
              </div>
            </>
          )}

          {!layout.rightCollapsed && (
            <>
              <Resizer side="right" onResize={onRightResize} />
              <div
                style={{ width: layout.rightWidth }}
                className="shrink-0 border-l border-border-subtle"
              >
                <ChatPane
                  onOpenSettings={() => setSettingsOpen(true)}
                  onNewProject={() => setNewProjectOpen(true)}
                />
              </div>
            </>
          )}
        </div>
      )}

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <NewProjectDialog open={newProjectOpen} onClose={() => setNewProjectOpen(false)} />
      <RetryConfirmHost onSwitchProvider={() => setSettingsOpen(true)} />
      {/* v0.9 — Skills panel (REQ 17.7), z-index ниже RetryConfirmModal. */}
      <SkillsPanelHost onOpenSettings={() => setSettingsOpen(true)} />
      <UnderstandPanelHost />
      <PentestLabPanel open={pentestLabOpen} onClose={() => setPentestLabOpen(false)} />
      <MiniPlayer />
      <SakuraOverlay />
      <NohOverlay />
      <GodModeVideoBackground />
      <MbSamuraiOverlay />
      <MbAudioHost />
      <BreakReminderHost />
      <TutorialHubModal
        open={tutorialHubOpen}
        onClose={() => setTutorialHubOpen(false)}
        onStartTour={(opts) =>
          startTutorial({
            fromStep: opts?.fromStep ?? getTutorialResumeStep(),
            moduleOnly: opts?.moduleOnly,
          })
        }
      />
      {tutorialActive && (
        <TutorialOverlay
          initialStep={tutorialStep}
          moduleOnly={tutorialModuleOnly}
          onClose={stopTutorial}
        />
      )}
      {devtoolsToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 max-w-sm rounded-md border border-accent/40 bg-bg-elevated px-4 py-3 text-sm text-fg shadow-lg"
        >
          <div className="font-medium text-accent">Чит-код принят</div>
          <div className="mt-1 text-fg-muted">{devtoolsToast}</div>
        </div>
      )}
      </div>
      </AuthProvider>
      )}
    </>
  )
}

/**
 * Subscribes to `retryModalRequest` in store and renders RetryConfirmModal.
 * Колбэки разрезолвируют промис, который ждут agentLoop / ChatPane (REQ 6.x).
 */
function RetryConfirmHost({ onSwitchProvider }: { onSwitchProvider: () => void }) {
  const request = useStore((s) => s.retryModalRequest)
  const setRequest = useStore((s) => s.setRetryModalRequest)

  if (!request) return <RetryConfirmModal request={null} onAbort={() => {}} onContinue={() => {}} onSwitchProvider={() => {}} />

  return (
    <RetryConfirmModal
      request={{
        errorClass: request.errorClass,
        attemptsSoFar: request.attemptsSoFar,
        errorMessage: request.errorMessage,
      }}
      onAbort={() => {
        const r = request.resolve
        setRequest(null)
        r('abort')
      }}
      onContinue={() => {
        const r = request.resolve
        setRequest(null)
        r('continue')
      }}
      onSwitchProvider={() => {
        const r = request.resolve
        setRequest(null)
        r('switch')
        onSwitchProvider()
      }}
    />
  )
}

/**
 * v0.9 — host для SkillsPanel. Подписан на `skillsPanelOpen` из store
 * и пробрасывает onOpenSettings из родителя для плейсхолдера при
 * выключенном `flags.skills` (REQ 17.6).
 */
function SkillsPanelHost({ onOpenSettings }: { onOpenSettings: () => void }) {
  const open = useStore((s) => s.skillsPanelOpen)
  const setOpen = useStore((s) => s.setSkillsPanelOpen)
  return (
    <SkillsPanel
      open={open}
      onClose={() => setOpen(false)}
      onOpenSettings={onOpenSettings}
    />
  )
}

/** Изолирует подписку на граф — App не ре-рендерится при открытии панели. */
function UnderstandPanelHost() {
  const open = useStore((s) => s.understandPanelOpen)
  const setOpen = useStore((s) => s.setUnderstandPanelOpen)
  return <UnderstandPanel open={open} onClose={() => setOpen(false)} />
}
