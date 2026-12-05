import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  Send,
  Square,
  Plus,
  Trash2,
  MessageSquarePlus,
  ChevronDown,
  Paperclip,
  X,
  AlertTriangle,
  RefreshCw,
  Cpu,
  Eraser,
  Undo2,
  History,
  Hammer,
  Loader2,
  Copy,
  Check,
  Sparkles,
  Wand2,
  FileDiff,
  Image as ImageIcon,
} from 'lucide-react'
import { useStore } from '../store'
import { listOllamaModels, listOpenRouterModels, type OllamaModelInfo, type OpenRouterModel, ZEN_MODELS, type ZenModel, MODEL_CATALOG, type CatalogModel, PROVIDER_TEMPLATES, normalizeProviderConfig } from '../providers'
import { systemPromptForMode, MODE_META, modeMeta, resolveSystemPrompt } from '../modes'
import { buildFebruusIdentityPrompt } from '../lib/februusIdentity'
import {
  buildFullModeHeadSection,
  ensureV4InProject,
  loadV4Prompt,
  saveGodModePref,
} from '../lib/fullMode'
import { capFileContentForAttach } from '../lib/composer/attachBudget'
import { isReadOnlyStudyRequest } from '../lib/buildIntent'
import type { ChatMessage, AgentMode } from '../types'
import { Markdown, stripAgentToolTags } from './Markdown'
import { PacedMarkdown } from './PacedMarkdown'
import { ModeSwitcher } from './ModeSwitcher'
import { PlanCodeChip } from './PlanCodeChip'
import { IconButton } from './IconButton'
import { NoTextModelHelp } from './NoTextModelHelp'
import { AgentStepCard } from './AgentStepCard'
import { ChatImageThumb, openChatImage, type ChatImageItem } from './ChatImageLightbox'
import { PendingActions } from './PendingActions'
import { PipelineView } from './PipelineView'
import { runAgentLoop } from '../agentLoop'
import { AGENT_IDLE_HINT, parseAgentHint } from '../session/agentProgress'
import { checkBuildModelGate } from '../lib/agent/buildModelGate'
import { auditAgentLoopEnd, auditAgentLoopStart, auditRouting, auditUserSend } from '../lib/agent/agentAudit'
import { cn, basename, relativePath, isVisionModel, pickBestOllamaModel } from '../utils'
import {
  recommendModels,
  BADGE_META,
  TIER_LABEL,
  type Recommendation,
} from '../lib/modelRecommender'
import { useT } from '../lib/i18n'
import {
  buildContextWindow,
  summarizeMessages,
} from '../contextBuilder'
import { ContextMeter } from './ContextMeter'
import { CostMeter } from './CostMeter'
import { ComposerPopup, type PopupItem } from './ComposerPopup'
import { detectMention, replaceMention, type MentionMatch } from '../lib/composer/mentionScanner'
import { findSlashCommands, findSlashCommandById, type SlashCommand } from '../lib/composer/slashCommands'
import { substituteCommand, type ProjectCommand } from '../lib/assets/commands'
import {
  resolveAgentSendPath,
  resolveInjectionPolicy,
} from '../lib/agent/subsystemCoordinator'
import { buildSystemContextSections, invalidateSystemContextCache } from '../lib/agent/systemContext'
import { scanUnderstand } from '../understand/dataProvider'
import { scoreFileMatches } from '../lib/composer/fuzzyFiles'
import { ChangesSummary } from './ChangesSummary'
import { LiveAgentTurn, groupMessagesIntoTurns } from './LiveAgentTurn'

export function ChatPane({
  onOpenSettings,
  onNewProject,
}: {
  onOpenSettings?: () => void
  onNewProject?: () => void
} = {}) {
  const t = useT()
  // v0.9.1 — узкие селекторы вместо `useStore()`. Раньше любое изменение
  // store (drag-resize, set draft input, debounced persist) перерендеривало
  // весь чат. Теперь каждое поле подписано отдельно и React обновляет
  // компонент только когда нужная часть state реально поменялась.
  const providers = useStore((s) => s.providers)
  const activeProviderId = useStore((s) => s.activeProviderId)
  const setActiveProviderId = useStore((s) => s.setActiveProviderId)
  const conversations = useStore((s) => s.conversations)
  const activeConversationId = useStore((s) => s.activeConversationId)
  const newConversation = useStore((s) => s.newConversation)
  const selectConversation = useStore((s) => s.selectConversation)
  const deleteConversation = useStore((s) => s.deleteConversation)
  const appendMessage = useStore((s) => s.appendMessage)
  const updateMessage = useStore((s) => s.updateMessage)
  const agentMode = useStore((s) => s.agentMode)
  const setAgentMode = useStore((s) => s.setAgentMode)
  const setComposerPrefill = useStore((s) => s.setComposerPrefill)
  const fullModeActive = useStore((s) => s.fullModeActive)
  const attachedPaths = useStore((s) => s.attachedPaths)
  const toggleAttached = useStore((s) => s.toggleAttached)
  const project = useStore((s) => s.project)
  const openTabs = useStore((s) => s.openTabs)
  const activeTabPath = useStore((s) => s.activeTabPath)

  const [input, setInput] = useState('')
  const [pendingImages, setPendingImages] = useState<ChatImageItem[]>([])
  const [streaming, setStreaming] = useState(false)
  const [agentHint, setAgentHint] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [queued, setQueued] = useState<string[]>([])
  const [changesOpen, setChangesOpen] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  // Used for reliable autoSend from PlanSidebar Run All
  const pendingAutoSendTextRef = useRef<string | null>(null)
  /** Short label shown in the bubble for the next send (model still gets full text). */
  const pendingDisplayTextRef = useRef<string | null>(null)
  const lastAutoSendRequestIdRef = useRef<string | null>(null)
  // Dedup guard: ignore identical payload sent to same conversation within a short window.
  const lastSendRef = useRef<{ convId: string | null; text: string; ts: number } | null>(null)
  const sendInFlightRef = useRef(false)

  const conv = conversations.find((c) => c.id === activeConversationId)
  const provider = providers.find((p) => p.id === activeProviderId)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [conv?.messages.length, conv?.messages[conv.messages.length - 1]?.content])

  // Auto-grow textarea
  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = 'auto'
    // Compact: 32px base, grow up to 220px (~12 lines), then scroll inside.
    // Раньше потолок был 140 — на больших промптах текст «убегал» наверх
    // (видимо, скроллился внутри маленького окна). Подняли до 220 чтобы
    // полный prompt про desktop-приложение на 30 строк помещался.
    ta.style.height = Math.min(220, Math.max(32, ta.scrollHeight)) + 'px'
  }, [input])

  // ──────────────────────────────────────────────────────────────────
  // Composer popup — общий движок для @-mention и slash-команд.
  //
  // Подход:
  //   - на каждое изменение `input` или каретки пересчитываем что показать;
  //   - поиск файлов идёт через существующий IPC `listFiles` → fuzzy
  //     scoring (см. `scoreMatch`); кэш на текущий projectRoot;
  //   - slash-команды живут в `lib/composer/slashCommands.ts`;
  //   - выбор из popup'а либо вставляет токен в textarea (mention),
  //     либо триггерит side-effect (slash → openSettings, …).
  //
  // Всё это слой ВНУТРИ компонента: ничего не персистится, никаких
  // изменений в loop/store/providers.
  // ──────────────────────────────────────────────────────────────────
  const [popupKind, setPopupKind] = useState<'mention' | 'slash' | null>(null)
  const [popupSel, setPopupSel] = useState(0)
  const [mention, setMention] = useState<MentionMatch | null>(null)
  const [slashQuery, setSlashQuery] = useState<string>('')
  // Lazy кэш файлов на текущий projectRoot (не пересоздавать на каждый ↓).
  const fileIndexRef = useRef<{ root: string; files: string[] } | null>(null)
  const togglePlan = useStore((s) => s.togglePlan)
  const setSkillsPanelOpen = useStore((s) => s.setSkillsPanelOpen)
  const skillsPanelOpen = useStore((s) => s.skillsPanelOpen)
  const setUnderstandPanelOpen = useStore((s) => s.setUnderstandPanelOpen)
  const setUnderstandPanelKey = useStore((s) => s.setUnderstandPanelKey)
  const understandPanelOpen = useStore((s) => s.understandPanelOpen)
  const projectCommands = useStore((s) => s.projectCommands)
  const newConversationFn = newConversation
  const clearMessages = useStore((s) => s.clearMessages)

  // Перечитываем индекс файлов один раз на смену projectRoot. Walker в main
  // у нас уже фильтрует node_modules / .git / dist, так что хорошо подходит
  // для @-mention поиска.
  useEffect(() => {
    fileIndexRef.current = null
    if (!project.root) return
    let cancelled = false
    void (async () => {
      try {
        const files = await window.februus.listFiles(project.root!)
        if (cancelled) return
        fileIndexRef.current = { root: project.root!, files }
      } catch {
        /* проект мог быть отозван — fail silently */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [project.root])

  /**
   * Scan текстарии в каждый момент: либо обнаруживаем `@…`-mention,
   * либо `/…`-slash в начале строки. Stately store обновляем только
   * если режим/запрос реально поменялись — иначе ловим лишние
   * перерендеры на каждое нажатие стрелки.
   */
  function refreshComposerPopup(text: string, caret: number) {
    // Slash — только если в самом начале (ноль whitespace перед).
    if (/^\/\S*$/.test(text) && caret <= text.length) {
      const q = text.slice(1)
      if (popupKind !== 'slash' || slashQuery !== q) {
        setPopupKind('slash')
        setSlashQuery(q)
        setPopupSel(0)
        setMention(null)
      }
      return
    }
    // Mention.
    const m = detectMention(text, caret)
    if (m) {
      // Ререндерим только если изменился query или старт.
      if (popupKind !== 'mention' || mention?.start !== m.start || mention.end !== m.end || mention.query !== m.query) {
        setPopupKind('mention')
        setMention(m)
        setPopupSel(0)
      }
      return
    }
    if (popupKind !== null) {
      setPopupKind(null)
      setMention(null)
      setSlashQuery('')
    }
  }

  // Пересчёт при изменении input.
  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    refreshComposerPopup(input, ta.selectionStart ?? input.length)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input])

  /**
   * Items для popup'а. Mention режим — fuzzy-поиск по индексу проекта
   * с лимитом 10. Slash режим — реестр команд, фильтр по query.
   */
  const popupItems: PopupItem<unknown>[] = useMemo(() => {
    if (popupKind === 'slash') {
      const builtin = findSlashCommands(slashQuery).slice(0, 10).map((c) => ({
        key: `builtin:${c.id}`,
        label: c.label,
        hint: c.hint,
        data: { kind: 'builtin' as const, cmd: c },
      }))
      const q = slashQuery.toLowerCase()
      const proj = projectCommands
        .filter((c) => !q || c.name.toLowerCase().includes(q))
        .slice(0, 10)
        .map((c) => ({
          key: `project:${c.name}`,
          label: `/${c.name}`,
          hint: c.argumentHint
            ? `${c.description || 'ECC command'} — ${c.argumentHint}`
            : c.description || 'ECC command',
          data: { kind: 'project' as const, cmd: c },
        }))
      return [...builtin, ...proj]
    }
    if (popupKind === 'mention') {
      const idx = fileIndexRef.current
      if (!idx) return []
      const root = idx.root
      const files = idx.files
      const q = (mention?.query ?? '').toLowerCase()
      const ranked = scoreFileMatches(files, root, q, 10)
      return ranked.map((f) => ({
        key: f.relPath,
        label: f.relPath,
        hint: f.basename,
        data: f,
      }))
    }
    return []
  }, [popupKind, slashQuery, mention, projectCommands])

  /** Принять выбранный элемент. Меняем input и attachedPaths. */
  function pickFromPopup(item: PopupItem<unknown>) {
    if (popupKind === 'slash') {
      const data = item.data as
        | { kind: 'builtin'; cmd: SlashCommand }
        | { kind: 'project'; cmd: ProjectCommand }
      if (data.kind === 'builtin') {
        runSlashCommand(data.cmd)
      } else {
        runProjectCommand(data.cmd)
      }
      return
    }
    if (popupKind === 'mention' && mention) {
      const f = item.data as { absPath: string; relPath: string }
      // Вставляем `@<rel> ` в текстарию вместо текущего `@query`.
      const next = replaceMention(input, mention, `@${f.relPath} `)
      setInput(next.text)
      // Прикрепляем файл к контексту (как через скрепку).
      if (!attachedPaths.includes(f.absPath)) toggleAttached(f.absPath)
      // Возвращаем каретку после вставленного токена в next render'е.
      requestAnimationFrame(() => {
        const ta = taRef.current
        if (!ta) return
        try {
          ta.setSelectionRange(next.caret, next.caret)
        } catch {
          /* ignore */
        }
      })
      setPopupKind(null)
      setMention(null)
    }
  }

  async function runUnderstandAnalysis() {
    const root = useStore.getState().project.root
    if (!root) {
      setError('Откройте папку проекта в проводнике слева.')
      return
    }
    setUnderstandPanelOpen(true)
    setError(null)

    const scan = await scanUnderstand(root)
    if (scan.ok) {
      setUnderstandPanelKey(Date.now())
      invalidateSystemContextCache(root)
    }

    const understandCmd = projectCommands.find((c) => c.name === 'understand')
    const flags = useStore.getState().flags
    if (flags.commands && understandCmd) {
      useStore.getState().setActiveCommand({
        name: understandCmd.name,
        template: understandCmd.template,
      })
    }

    const scanLine = scan.ok
      ? `Структурный граф построен: ${scan.nodes} файлов, ${scan.edges} связей.`
      : `Структурный скан не удался: ${scan.error}.`

    const prompt = [
      scanLine,
      'Выполни полный /understand для этого проекта:',
      '- дополни `.understand-anything/knowledge-graph.json` summaries на русском,',
      '- при необходимости обнови слои и tour;',
      '- skill: `src/understand/skills/understand/SKILL.md`.',
      'После завершения скажи открыть граф: Ctrl+Shift+G.',
    ].join('\n')

    pendingAutoSendTextRef.current = prompt
    setInput('')
    setPopupKind(null)
    setSlashQuery('')
    void send()
  }

  async function enableFullModeChat() {
    let convId = activeConversationId
    if (!convId) convId = newConversation()
    if (!project.root) {
      appendMessage(convId, {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '⚠️ Режим бога: сначала откройте проект.',
        createdAt: Date.now(),
        mode: agentMode,
      })
      return
    }
    const ensured = await ensureV4InProject(project.root)
    if (!ensured.ok) {
      appendMessage(convId, {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `⚠️ Режим бога: ${ensured.error}`,
        createdAt: Date.now(),
        mode: agentMode,
      })
      return
    }
    const loaded = await loadV4Prompt(project.root)
    if (!loaded.ok) {
      appendMessage(convId, {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `⚠️ Режим бога: ${loaded.error}`,
        createdAt: Date.now(),
        mode: agentMode,
      })
      return
    }
    saveGodModePref(true)
    useStore.getState().setFullModeActive(true)
    appendMessage(convId, {
      id: crypto.randomUUID(),
      role: 'assistant',
      content:
        `✓ **Режим бога** включён.\n\n` +
        `v4.md вставляется **в начало** system prompt: \`${loaded.path}\`\n` +
        `При конфликте с rules/skills — приоритет у v4. Режим и инструменты без изменений.\n\n` +
        `Редактируй **v4.md** — подхватится при следующем сообщении. **/exit** — выход.`,
      createdAt: Date.now(),
      mode: agentMode,
    })
  }

  function disableFullModeChat() {
    let convId = activeConversationId
    if (!convId) convId = newConversation()
    saveGodModePref(false)
    useStore.getState().setFullModeActive(false)
    appendMessage(convId, {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: '✓ Режим бога выключен. Обычный системный промпт Februus.',
      createdAt: Date.now(),
      mode: agentMode,
    })
  }

  function runSlashCommand(cmd: SlashCommand) {
    cmd.run({
      openSettings: () => onOpenSettings?.(),
      openNewProject: () => onNewProject?.(),
      toggleSkills: () => setSkillsPanelOpen(!skillsPanelOpen),
      toggleUnderstand: () => setUnderstandPanelOpen(!understandPanelOpen),
      runUnderstandAnalysis,
      togglePlan,
      newChat: () => newConversationFn(),
      clearChat: (id) => {
        if (id) clearMessages(id)
      },
      enableFullMode: () => void enableFullModeChat(),
      disableFullMode: () => disableFullModeChat(),
      activeConversationId,
    })
    if (cmd.id !== 'understand') {
      setInput('')
      setPopupKind(null)
      setSlashQuery('')
    }
  }

  /**
   * Выполнить проектную ECC-команду: сохраняем шаблон в store.activeCommand
   * для инжекта в system prompt, а в user message оставляем только аргументы.
   * Это устраняет конфликт длинного шаблона с tool-hints.
   */
  function runProjectCommand(cmd: ProjectCommand) {
    if (!useStore.getState().flags.commands) {
      setError('ECC Commands выключены. Включите: Settings → Подсистемы → Commands.')
      return
    }
    const trimmed = input.trim()
    let args = ''
    if (trimmed.startsWith('/')) {
      const rest = trimmed.slice(1)
      const sp = rest.indexOf(' ')
      args = sp >= 0 ? rest.slice(sp + 1) : ''
    }
    const prompt = substituteCommand(cmd.template, args)
    setPopupKind(null)
    setSlashQuery('')
    useStore.getState().setActiveCommand({ name: cmd.name, template: prompt })
    setInput(args || `Выполни команду /${cmd.name}`)
    requestAnimationFrame(() => {
      void send()
    })
  }

  // Image upload support (vision)
  function addImagesFromFiles(files: FileList | File[]) {
    Array.from(files).forEach(file => {
      if (!file.type.startsWith('image/')) return
      const reader = new FileReader()
      reader.onload = () => {
        const dataUrl = reader.result as string
        setPendingImages(prev => [...prev, {
          id: crypto.randomUUID(),
          dataUrl,
          name: file.name
        }])
      }
      reader.readAsDataURL(file)
    })
  }

  function removePendingImage(id: string) {
    setPendingImages(prev => prev.filter(img => img.id !== id))
  }

  function triggerImageUpload() {
    imageInputRef.current?.click()
  }

  // Composer_Prefill subscription — PlanSidebar (и любой другой panel в
  // будущем) пишет текст в `store.composerPrefill`, мы подхватываем,
  // прокидыва ем в textarea. Если autoSend === true (Run All), то
  // сразу запускаем отправку без участия пользователя.
  const composerPrefill = useStore((s) => s.composerPrefill)
  const clearComposerPrefill = useStore((s) => s.clearComposerPrefill)
  useEffect(() => {
    if (!composerPrefill) return
    const { text, autoSend, requestId, displayText } = composerPrefill

    if (autoSend && requestId && lastAutoSendRequestIdRef.current === requestId) {
      clearComposerPrefill()
      return
    }

    setInput(text)
    clearComposerPrefill()

    if (autoSend && text.trim()) {
      if (requestId) lastAutoSendRequestIdRef.current = requestId
      pendingAutoSendTextRef.current = text.trim()
      pendingDisplayTextRef.current = displayText?.trim() || null

      setTimeout(() => {
        // @ts-ignore - send is defined in component scope
        send()
      }, 0)
    }

    // Autofocus (for manual prefill case)
    requestAnimationFrame(() => {
      const ta = taRef.current
      if (!ta) return
      ta.focus()
      const len = ta.value.length
      try {
        ta.setSelectionRange(len, len)
      } catch {}
    })
  }, [composerPrefill?.requestId, clearComposerPrefill])

  // Auto clear images when switching conversations
  useEffect(() => {
    setPendingImages([])
  }, [activeConversationId])

  // Paste images from clipboard
  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    const handler = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items
      if (!items) return
      let hadImage = false
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) {
            addImagesFromFiles([file])
            hadImage = true
          }
        }
      }
      if (hadImage) e.preventDefault()
    }
    ta.addEventListener('paste', handler as any)
    return () => ta.removeEventListener('paste', handler as any)
  }, [])

  async function send() {
    // Support for auto-send from Run All (prefill with autoSend:true)
    let effectiveInput = input.trim()
    let displayLabel: string | null = null
    if (pendingAutoSendTextRef.current) {
      effectiveInput = pendingAutoSendTextRef.current
      pendingAutoSendTextRef.current = null
      displayLabel = pendingDisplayTextRef.current
      pendingDisplayTextRef.current = null
    }

    if (!effectiveInput) return

    // Slash-команды при клике Send (не только Enter).
    if (effectiveInput.startsWith('/')) {
      const id = effectiveInput.slice(1).split(/\s/)[0].toLowerCase()
      const cmd = findSlashCommandById(id)
      if (cmd) {
        runSlashCommand(cmd)
        setInput('')
        return
      }
    }

    if (streaming) {
      setQueued((q) => [...q, effectiveInput])
      setInput('')
      return
    }

    // Dedup: ignore identical payload re-sent to the same chat within 1.5s.
    // Prevents duplicate bubbles from double Enter / autoSend race / prefill.
    const dedupConvId = activeConversationId
    const lastSend = lastSendRef.current
    if (
      lastSend &&
      lastSend.convId === dedupConvId &&
      lastSend.text === effectiveInput &&
      Date.now() - lastSend.ts < 1500
    ) {
      setInput('')
      return
    }
    lastSendRef.current = { convId: dedupConvId, text: effectiveInput, ts: Date.now() }

    if (sendInFlightRef.current) {
      setInput('')
      return
    }

    const storeNow = useStore.getState()
    const mode = storeNow.agentMode
    const activeProviderRaw = storeNow.providers.find((p) => p.id === storeNow.activeProviderId)
    if (!activeProviderRaw) {
      // OpenCode-style: не "молчим" — показываем явную карточку в чате.
      const msg = '⚠️ Сначала выберите модель в Settings → Модели.'
      setError(msg)
      let convId = activeConversationId
      if (!convId) convId = newConversation()
      useStore.getState().appendMessage(convId, {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: msg,
        createdAt: Date.now(),
        mode: mode,
      })
      return
    }
    const activeProvider = normalizeProviderConfig(activeProviderRaw)
    setError(null)

    let convId = activeConversationId
    if (!convId) convId = newConversation()

    const messageText = effectiveInput
    if (!messageText) return

    // Блокируем параллельные send() до appendMessage (streaming ставится позже — race → дубль).
    sendInFlightRef.current = true
    setStreaming(true)

    // Build attachments context
    const attachments: { path: string; name: string }[] = []
    let contextBlock = ''
    const studyRequest = mode === 'build' && isReadOnlyStudyRequest(messageText)
    const filesToAttach = [...attachedPaths]
    if (activeTabPath && !filesToAttach.includes(activeTabPath)) {
      // Build: активный файл в контекст — чтобы править, а не переписывать с нуля.
      // «Изучи проект»: НЕ прикрепляем открытую вкладку целиком (6000+ строк = 100k+ токенов).
      const needsActiveFile =
        !studyRequest && (mode === 'build' || filesToAttach.length === 0)
      if (needsActiveFile) filesToAttach.push(activeTabPath)
    }
    if (filesToAttach.length > 0) {
      // Prefer in-memory edited content for open tabs
      const fromTabs = openTabs
        .filter((t) => filesToAttach.includes(t.path))
        .map((t) => ({ path: t.path, content: t.content }))
      const remaining = filesToAttach.filter((p) => !fromTabs.find((t) => t.path === p))
      const fromDisk = remaining.length ? await window.februus.readFiles(remaining) : []
      const all = [...fromTabs, ...fromDisk]
      for (const f of all) {
        attachments.push({ path: f.path, name: basename(f.path) })
        const rel = relativePath(project.root, f.path)
        const capped = capFileContentForAttach(f.content, rel)
        contextBlock += `\n\n--- file: ${rel} ---\n\`\`\`\n${capped.text}\n\`\`\``
      }
    }

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: messageText + (contextBlock ? `\n\n[Контекст проекта]${contextBlock}` : ''),
      createdAt: Date.now(),
      attachments,
      images: pendingImages.length > 0 ? pendingImages : undefined,
      mode: mode,
      ...(displayLabel ? { displayContent: displayLabel } : {}),
    }

    const convBeforeSend = useStore.getState().conversations.find((c) => c.id === convId)
    const lastStored = convBeforeSend?.messages[convBeforeSend.messages.length - 1]
    if (
      lastStored?.role === 'user' &&
      lastStored.content?.split('\n\n[Контекст проекта]')[0] === messageText &&
      Date.now() - lastStored.createdAt < 3000
    ) {
      sendInFlightRef.current = false
      setStreaming(false)
      setInput('')
      return
    }

    appendMessage(convId, userMsg)
    setInput('')
    setPendingImages([])
    void auditUserSend({
      conversationId: convId,
      mode,
      provider: activeProvider,
      text: messageText,
    })

    // Auto-title from first user message
    const conversation = useStore.getState().conversations.find((c) => c.id === convId)
    if (conversation && conversation.title === 'Новый чат' && conversation.messages.length === 1) {
      const firstLine = userMsg.content.split('\n').find((l) => l.trim())?.slice(0, 60) ?? 'Новый чат'
      useStore.getState().renameConversation(convId, firstLine)
    }

    const storeSnap = storeNow
    const sendPath = resolveAgentSendPath({
      agentMode: mode,
      flags: storeSnap.flags,
      orchestrator: storeSnap.orchestrator,
      providerCount: providers.length,
    })
    const usesAgentLoop = sendPath === 'agent_loop'

    void auditRouting({
      conversationId: convId,
      mode,
      provider: activeProvider,
      sendPath,
      detail:
        `orchestrator=${storeSnap.flags.orchestrator} singleModel=${storeSnap.orchestrator.singleModel} ` +
        `providers=${providers.length}`,
    })

    // Orchestrator pre-creates assistant bubble; agent loop manages its own.
    let assistantMsg: ChatMessage | null = null
    if (!usesAgentLoop) {
      assistantMsg = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        mode: mode,
      }
      appendMessage(convId, assistantMsg)
    }

    // Build context with budget-aware truncation + summary memory
    const liveConv = useStore.getState().conversations.find((c) => c.id === convId)!
    const convForBuild = {
      ...liveConv,
      messages: liveConv.messages.filter(
        (m) =>
          m.id !== userMsg.id && (assistantMsg ? m.id !== assistantMsg.id : true),
      ),
    }

    const injectionPolicy = resolveInjectionPolicy(
      storeSnap.flags,
      storeSnap.flags.commands ? storeSnap.activeCommand : null,
    )

    let fullModeHead = ''
    if (storeSnap.fullModeActive) {
      const v4 = await loadV4Prompt(project.root)
      if (!v4.ok) {
        useStore.getState().setFullModeActive(false)
        setError(v4.error)
        sendInFlightRef.current = false
        setStreaming(false)
        return
      }
      fullModeHead = buildFullModeHeadSection(v4.content, v4.path)
    }

    let fullSystemPrompt = [
      buildFebruusIdentityPrompt(),
      fullModeHead,
      await resolveSystemPrompt(mode, activeProvider.providerId, activeProvider.model, project.root, {
        fullMode: storeSnap.fullModeActive,
      }),
    ]
      .filter((s) => s.trim().length > 0)
      .join('\n\n')

    // ECC/memory/skills/rules: Plan stream only — Build uses runAgentLoop's own injector
    if (sendPath !== 'agent_loop') {
      const eccPrefix = await buildSystemContextSections({
        projectRoot: project.root,
        userMessage: userMsg.content ?? '',
        provider: activeProvider,
        policy: injectionPolicy,
        activeCommand: injectionPolicy.hasActiveCommand ? storeSnap.activeCommand : null,
      })
      fullSystemPrompt = [fullSystemPrompt, eccPrefix.prefix]
        .filter((s) => s.trim().length > 0)
        .join('\n\n')
      if (injectionPolicy.hasActiveCommand) {
        useStore.getState().setActiveCommand(null)
      }
    }

    const built = buildContextWindow(fullSystemPrompt, convForBuild, userMsg, activeProvider)

    // Async memory compaction: collapse older messages into the summary
    if (built.shouldSummarize) {
      const { older } = built.shouldSummarize
      const startIdx = liveConv.summarizedUpTo ?? 0
      const newUpTo = startIdx + older.length
      // Fire-and-forget — runs after current request
      ;(async () => {
        const summary = await summarizeMessages(activeProvider, liveConv.summary, older)
        if (summary) {
          useStore.getState().setConversationSummary(convId!, summary, newUpTo)
        }
      })()
    }

    const controller = new AbortController()
    abortRef.current = controller

    // Build + Plan → Februus agent loop
    if (sendPath === 'agent_loop') {
      void auditAgentLoopStart({ conversationId: convId, mode, provider: activeProvider })
      if (mode === 'build') {
        const buildGate = checkBuildModelGate(activeProvider)
        if (buildGate.message && !buildGate.blocked) {
          appendMessage(convId, {
            id: crypto.randomUUID(),
            role: 'tool',
            content: `ℹ️ ${buildGate.message}`,
            createdAt: Date.now(),
            mode: 'build',
            step: { kind: 'note', text: buildGate.message },
          })
        }
        if (buildGate.blocked) {
          appendMessage(convId, {
            id: crypto.randomUUID(),
            role: 'assistant',
            content: buildGate.message,
            createdAt: Date.now(),
            mode: 'build',
          })
          setStreaming(false)
          sendInFlightRef.current = false
          abortRef.current = null
          return
        }

        if (activeProvider.providerId === 'capy') {
          const errMsg: ChatMessage = {
            id: crypto.randomUUID(),
            role: 'assistant',
            content:
              '⚠️ Режим Build несовместим с Capy.\n\n' +
              'Capy сам является агентом и работает по собственному протоколу — ' +
              'просто отправьте задачу в режиме Plan, и Capy выполнит её в своей VM.\n\n' +
              'Для режима Build в Februus используйте OpenAI, Anthropic, OpenRouter или Ollama.',
            createdAt: Date.now(),
            mode: 'build',
          }
          appendMessage(convId, errMsg)
          setStreaming(false)
          sendInFlightRef.current = false
          abortRef.current = null
          return
        }
      }

      try {
        await runAgentLoop({
          conversationId: convId,
          userMessage: userMsg,
          provider: activeProvider,
          mode: mode,
          ctx: {
            projectRoot: project.root,
            tree: project.tree,
            tabs: openTabs.map((t) => ({
              path: t.path,
              content: t.content,
              originalContent: t.originalContent,
            })),
          },
          signal: controller.signal,
          onError: (msg) => setError(msg),
          onProgress: (hint) => setAgentHint(hint),
        })
        void auditAgentLoopEnd({
          conversationId: convId,
          mode,
          provider: activeProvider,
          outcome: 'ok',
        })
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e)
        setError(msg)
        appendMessage(convId!, {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: `⚠️ Агент остановлен: ${msg}`,
          createdAt: Date.now(),
          mode: mode,
        })
        void auditAgentLoopEnd({
          conversationId: convId,
          mode,
          provider: activeProvider,
          outcome: `error: ${msg}`,
        })
      } finally {
        setStreaming(false)
        sendInFlightRef.current = false
        setAgentHint(null)
        abortRef.current = null
      }
      return
    }

    // Plan mode + orchestrator ON + multi-model → Classifier/Planner/Coder pipeline
    if (sendPath === 'orchestrator') {
      if (!assistantMsg) {
        assistantMsg = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: '',
          createdAt: Date.now(),
          mode: agentMode,
        }
        appendMessage(convId, assistantMsg)
      }
      const { runOrchestrator } = await import('../lib/orchestrator/orchestrator')
      const setPipeline = useStore.getState().setPipeline
      const orch = storeSnap.orchestrator
      try {
        const result = await runOrchestrator(
          userMsg.content,
          {
            providers,
            activeProvider: activeProvider,
            settings: orch,
            readFile: async (path) => {
              const tab = openTabs.find((t) => t.path.endsWith(path) || t.path === path)
              if (tab) return tab.content
              if (project.root) {
                const r = await window.februus.readFile(`${project.root}/${path}`)
                return r.ok ? r.content ?? null : null
              }
              return null
            },
          },
          {
            onPipelineUpdate: (p) => setPipeline(p),
            onError: (msg) => setError(msg),
          },
          controller.signal,
        )

        // Render result: short summary in the assistant message + one
        // MutationCard per file in tool messages.
        if (result.bypassAnswer) {
          updateMessage(convId, assistantMsg.id, { content: result.bypassAnswer })
        } else if (result.plan) {
          let summary = `## ✓ План оркестратора готов\n\n**Цель:** ${result.plan.goal}\n\n`
          summary += result.plan.subtasks
            .map(
              (s, i) =>
                `${i + 1}. **${s.title}** — \`${s.files.join('`, `')}\``,
            )
            .join('\n')
          summary += '\n\nНиже карточки с предложениями файлов. Нажми «Применить» чтобы записать.'
          updateMessage(convId, assistantMsg.id, { content: summary })

          // Append one MutationCard per produced file as a tool message.
          let totalFiles = 0
          for (const e of result.edits) {
            for (const f of e.files) {
              const path = f.path
              const existingTab = openTabs.find((t) => t.path === path || t.path.endsWith('/' + path))
              const before =
                existingTab?.originalContent ??
                (project.root
                  ? (await window.februus.readFile(`${project.root}/${path}`)).content ?? null
                  : null)
              useStore.getState().appendMessage(convId, {
                id: crypto.randomUUID(),
                role: 'tool',
                content: '',
                createdAt: Date.now(),
                mode: agentMode,
                step: before === null
                  ? { kind: 'create', path, content: f.content, status: 'pending' }
                  : { kind: 'edit', path, before, after: f.content, status: 'pending' },
              })
              totalFiles += 1
            }
          }
          if (totalFiles === 0) {
            // Build a diagnostic with the actual reason from each failed subtask.
            const reasons = result.edits
              .map((e) => result.plan?.subtasks.find((s) => s.id === e.subtaskId))
              .filter(Boolean)
              .map((s) => `• ${s!.title}: 0 файлов`)
              .join('\n')
            useStore.getState().appendMessage(convId, {
              id: crypto.randomUUID(),
              role: 'tool',
              content: '',
              createdAt: Date.now(),
              mode: agentMode,
              step: {
                kind: 'note',
                text:
                  '⚠️ Coder не вернул ни одного файла.\n\n' +
                  (reasons ? reasons + '\n\n' : '') +
                  'Что попробовать:\n' +
                  '• Сменить coder-модель (qwen3-coder-plus, deepseek-chat-v3-0324, gpt-4o-mini).\n' +
                  '• Выключить «Оркестратор» и решать в обычном агентском режиме.\n' +
                  '• Если используешь локальную Ollama — поднять контекст до 8192+.',
              },
            })
          }
        } else {
          updateMessage(convId, assistantMsg.id, {
            content: '⚠️ Оркестратор завершился без результата.',
          })
        }
      } catch (e: any) {
        updateMessage(convId, assistantMsg.id, {
          content: `⚠️ Ошибка оркестратора: ${e?.message ?? String(e)}`,
        })
        setError(e?.message ?? 'Orchestrator error')
      } finally {
        setPipeline(null)
        setStreaming(false)
        sendInFlightRef.current = false
        abortRef.current = null
      }
      return
    }

    setStreaming(false)
    sendInFlightRef.current = false
    abortRef.current = null
  }

  function stop() {
    abortRef.current?.abort()
    setStreaming(false)
    sendInFlightRef.current = false
  }

  // Esc — остановить активный streaming. Хоткей зарегистрирован глобально
  // здесь (а не через `lib/hotkeys.ts`), потому что Esc — нешаблонная
  // клавиша: пользователю не нужна возможность переназначить её, и она
  // должна работать ВСЕГДА (включая когда textarea в фокусе) — это
  // главный «Stop» инстинкт.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (!streaming) return
      // Не вмешиваемся в Esc внутри модалок — они сами его перехватывают
      // и обработают раньше нас (capture vs bubble). Этот листенер
      // навешен в bubble, поэтому модалки выиграют.
      e.preventDefault()
      stop()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [streaming])

  const messages = conv?.messages ?? []

  return (
    <div className="flex flex-col h-full bg-bg" data-tutorial="chat-pane">
      {/* Header */}
      <div className="h-9 flex items-center justify-between gap-2 px-3 border-b border-border-subtle">
        <div className="flex items-center gap-2 min-w-0">
          <div className="text-[11px] uppercase tracking-wider text-fg-subtle font-medium">Чат</div>
          <button
            onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[12px] text-fg-muted hover:text-fg hover:bg-bg-subtle transition-colors min-w-0"
          >
            <span className="truncate max-w-[180px]">{conv?.title ?? 'Без чата'}</span>
            <ChevronDown size={12} />
          </button>
        </div>
        <div className="flex items-center">
          {conv && conv.messages.length > 0 && (
            <IconButton
              size="sm"
              onClick={() => setChangesOpen(true)}
              title="Send (Enter)"
            >
              <FileDiff size={13} />
            </IconButton>
          )}
          {conv && conv.messages.length > 0 && (
            <IconButton
              size="sm"
              onClick={() => {
                if (window.confirm('Очистить сообщения текущего чата?')) {
                  useStore.getState().clearMessages(conv.id)
                }
              }}
              title="Send (Enter)"
            >
              <Eraser size={13} />
            </IconButton>
          )}
          <IconButton size="sm" onClick={newConversation} title="Send (Enter)">
            <MessageSquarePlus size={14} />
          </IconButton>
          <IconButton
            size="sm"
            onClick={() => setSkillsPanelOpen(!skillsPanelOpen)}
            active={skillsPanelOpen}
            title="Skills (Ctrl+K)"
            data-tutorial="skills-btn"
          >
            <Sparkles size={14} />
          </IconButton>
        </div>
      </div>

      {showHistory && (
        <HistoryPanel
          onClose={() => setShowHistory(false)}
        />
      )}

      {conv && (
        <ChangesSummaryHost
          conversationId={conv.id}
          open={changesOpen}
          onClose={() => setChangesOpen(false)}
        />
      )}

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-auto px-4 py-4 space-y-3">
        {messages.length === 0 ? (
          <EmptyState />
        ) : agentMode === 'build' || agentMode === 'pentest' ? (
          groupMessagesIntoTurns(messages).map((item) =>
            item.kind === 'user' ? (
              <MessageBubble
                key={item.message.id}
                m={item.message}
                streaming={false}
                conversationId={conv!.id}
                onOpenImage={openChatImage}
              />
            ) : (
              <LiveAgentTurn
                key={item.turnKey}
                assistant={item.assistant}
                toolMessages={item.tools}
                streaming={
                  streaming &&
                  item.assistant === messages.filter((m) => m.role === 'assistant').at(-1)
                }
                conversationId={conv!.id}
              />
            ),
          )
        ) : (
          messages.map((m) => (
            <MessageBubble
              key={m.id}
              m={m}
              streaming={streaming && m === messages[messages.length - 1] && m.role === 'assistant'}
              conversationId={conv!.id}
              onOpenImage={openChatImage}
            />
          ))
        )}
        {streaming && (agentMode === 'plan' || agentMode === 'chat' || agentMode === 'build' || agentMode === 'pentest') && (() => {
          const { text } = parseAgentHint(agentHint ?? AGENT_IDLE_HINT)
          if (!text) {
            return (
              <div className="flex items-center gap-1.5 text-[11.5px] text-fg-muted px-1">
                <Loader2 size={12} className="animate-spin text-accent shrink-0" />
              </div>
            )
          }
          return (
            <div className="flex items-center gap-1.5 text-[11.5px] text-fg-muted px-1 tabular-nums">
              <Loader2 size={12} className="animate-spin text-accent shrink-0" />
              <span className="font-mono">{text}</span>
            </div>
          )
        })()}
        <OrchestratorPipelineSlot />
        {error && agentMode !== 'build' && (
          <div className="flex items-start gap-2 text-[12px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-md p-2">
            <AlertTriangle size={14} />
            {error}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="border-t border-border-subtle p-2.5 space-y-2 bg-bg">
        {conv && <PendingActions conversationId={conv.id} />}
        {/* Attachments + active editor file */}
{(attachedPaths.length > 0 || activeTabPath) && (
              <div className="px-3 flex flex-wrap gap-1.5 mb-1">
                {activeTabPath && !attachedPaths.includes(activeTabPath) && (
                  <div className="text-[11px] bg-bg-elevated text-fg-muted px-1.5 py-0.5 rounded inline-flex items-center gap-1 border border-border-subtle/70">
                    <Paperclip size={10} />
                    <span className="font-mono truncate max-w-[140px]">{basename(activeTabPath)}</span>
                  </div>
                )}
                {attachedPaths.map((p) => (
                  <div
                    key={p}
                    className="text-[11px] bg-accent/10 px-1.5 py-0.5 rounded inline-flex items-center gap-1"
                  >
                    <Paperclip  size={10} />
                    <span className="font-mono truncate max-w-[160px]">{basename(p)}</span>
                    <button
                      className="hover:text-red-400"
                      onClick={() => {
                        toggleAttached(p)
                      }}
                    >
                      <X size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Vision image previews */}
            {pendingImages.length > 0 && (
              <div className="px-3 flex flex-wrap gap-1.5 mb-1 items-center">
                {pendingImages.map((img) => (
                  <div key={img.id} className="relative shrink-0 group">
                    <ChatImageThumb image={img} size="sm" onOpen={openChatImage} />
                    <button
                      type="button"
                      onClick={() => removePendingImage(img.id)}
                      className="absolute -top-0.5 -right-0.5 bg-black/70 text-white rounded-full p-0.5 opacity-70 group-hover:opacity-100 z-10"
                    >
                      <X size={9} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Hidden image file input */}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length) addImagesFromFiles(e.target.files)
                e.target.value = ''
              }}
            />

            {/* Controls */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="min-w-0 flex items-center gap-1.5">
            <ModeSwitcher />
            {agentMode === 'chat' ? (
              <button
                type="button"
                title={t('chat.executeInBuild.hint')}
                disabled={streaming}
                onClick={async () => {
                  setAgentMode('build', { skipAutoModel: true })
                  const recentCtx = (conv?.messages ?? [])
                    .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.hidden)
                    .slice(-4)
                    .map((m) => m.content ?? '')
                    .join('\n\n')
                  const { resolveChatBuildHandoff } = await import('../lib/chatBuildHandoff')
                  const handoff = await resolveChatBuildHandoff({
                    projectRoot: project.root ?? null,
                    recentContext: recentCtx,
                  })
                  setComposerPrefill(handoff.prefill, true, handoff.displayLabel)
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-emerald-500/35 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-40"
              >
                <Hammer size={11} />
                {t('chat.executeInBuild')}
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-2 min-w-0 flex-wrap justify-end">
            <PlanCodeChip onOpenSettings={() => onOpenSettings?.()} />
            <CostMeter />
            <ContextMeter />
          </div>
        </div>
        <div className="flex items-center gap-2 min-w-0">
          <ProviderPicker />
        </div>

        {/* Input */}
        <div
          className="flex items-end gap-1.5 relative"
          onDragOver={(e) => {
            e.preventDefault()
            e.currentTarget.classList.add('ring-2', 'ring-accent/50')
          }}
          onDragLeave={(e) => {
            e.currentTarget.classList.remove('ring-2', 'ring-accent/50')
          }}
          onDrop={(e) => {
            e.preventDefault()
            e.currentTarget.classList.remove('ring-2', 'ring-accent/50')
            const files = e.dataTransfer.files
            if (files && files.length) addImagesFromFiles(files)
          }}
        >
          <ComposerPopup
            items={popupItems}
            selectedIndex={popupSel}
            onSelect={setPopupSel}
            onPick={pickFromPopup}
            position="above"
          />
          <textarea
            ref={taRef}
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                const trimmed = input.trim()
                if (trimmed.startsWith('/')) {
                  const id = trimmed.slice(1).split(/\s/)[0]
                  const cmd = findSlashCommandById(id)
                  if (cmd) {
                    runSlashCommand(cmd)
                    return
                  }
                  const proj = projectCommands.find((c) => c.name === id)
                  if (proj) {
                    runProjectCommand(proj)
                    return
                  }
                }
                send()
              }
            }}
            placeholder={
              fullModeActive
                ? 'Режим бога · промпт из v4.md. /exit — выход.'
                : placeholderForMode(agentMode)
            }
            className="flex-1 resize-none px-3 py-1.5 text-[12.5px] bg-bg-elevated border border-border-subtle rounded-md outline-none focus:border-accent/50 placeholder:text-fg-subtle leading-snug min-h-[32px] max-h-[220px]"
          />
          {streaming ? (
            <button
              onClick={stop}
              title="Send (Enter)"
              className={cn(
                'h-8 w-8 inline-flex items-center justify-center shrink-0 rounded-md',
                'border-2 border-red-500/70 bg-red-500/10 text-red-400',
                'hover:bg-red-500/25 hover:border-red-400 hover:text-red-200',
                'shadow-[0_0_10px_rgba(239,68,68,0.35)]',
                'transition-all',
              )}
            >
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <>
              <button
                onClick={triggerImageUpload}
                title="Прикрепить изображение"
                className="h-8 w-8 inline-flex items-center justify-center shrink-0 rounded-md transition-all text-fg-subtle hover:text-fg-default hover:bg-bg-elevated border border-transparent hover:border-border-subtle"
              >
                <Paperclip size={14} />
              </button>
              <button
                onClick={send}
                disabled={!input.trim() && pendingImages.length === 0}
                title="Send (Enter)"
                className={cn(
                  'h-8 w-8 inline-flex items-center justify-center shrink-0 rounded-md transition-all',
                  'bg-accent text-white hover:bg-accent-hover',
                  'disabled:bg-bg-elevated disabled:border disabled:border-border-subtle',
                  'disabled:text-fg-subtle disabled:cursor-not-allowed',
                  (input.trim() || pendingImages.length > 0) && 'shadow-[0_0_12px_rgb(var(--accent)/0.35)]',
                )}
              >
                <Send size={13} />
              </button>
            </>
          )}
        </div>
      </div>

    </div>
  )
}

function placeholderForMode(m: AgentMode) {
  switch (m) {
    case 'chat':
      return 'Обсудите задачу, ошибку или план — без правок. Для кода нажмите → Build…'
    case 'plan':
      return 'Опишите задачу — исследую код и составлю план...'
    case 'build':
      return 'Опишите задачу — выполню сам, спросив подтверждение на правки...'
    case 'pentest':
      return 'Попросите проверить проект на уязвимости — проведу аудит безопасности...'
    default:
      return 'Сообщение…'
  }
}

async function tryPickTextModel(baseUrl: string | undefined): Promise<string | null> {
  try {
    const list = await listOllamaModels(baseUrl ?? 'http://localhost:11434')
    return pickBestOllamaModel(list.map((m) => m.name)) ?? null
  } catch {
    return null
  }
}

function humanizeError(message: string): { short: string; long: string } {
  const m = message.toLowerCase()
  if (
    m.includes('out of memory') ||
    m.includes('cudamalloc') ||
    m.includes('kv cache') ||
    m.includes('failed to allocate buffer') ||
    m.includes('memory layout cannot be allocated') ||
    m.includes('model failed to load')
  ) {
    return {
      short: 'Не удалось загрузить модель',
      long:
        'Модель не помещается в видеопамять и/или ОЗУ.\n\n' +
        'Скорее всего, у вас установлена только vision-модель (qwen2.5-vl, gemma3, llava, llama3.2-vision). ' +
        'Они слишком тяжёлые из-за визуального энкодера.\n\n' +
        'Что сделать (выберите одно):\n' +
        '- Установите текстовую модель: `ollama pull qwen2.5-coder:7b` — Februus подхватит её автоматически.\n' +
        '- Или возьмите более лёгкую: `ollama pull qwen2.5-coder:3b` (~2 GB).\n' +
        '- Закройте другие приложения, использующие GPU/RAM.',
    }
  }
  if (m.includes('failed to fetch') || m.includes('econnrefused') || m.includes('networkerror')) {
    return {
      short: 'Не удалось подключиться к серверу модели',
      long:
        'Сервер не отвечает. Если используете Ollama — запустите её командой `ollama serve`. Проверьте Base URL в настройках.',
    }
  }
  if (m.includes('401') || m.includes('unauthorized')) {
    return { short: 'Неверный API-ключ', long: 'Проверьте API-ключ в настройках провайдера.' }
  }
  if (m.includes('429')) {
    return { short: 'Превышен лимит запросов', long: 'API вернул 429. Подождите и попробуйте снова.' }
  }
  return { short: message, long: `Ошибка: ${message}` }
}

function EmptyState() {
  const agentMode = useStore((s) => s.agentMode)
  const fullModeActive = useStore((s) => s.fullModeActive)
  const project = useStore((s) => s.project)
  const providers = useStore((s) => s.providers)
  const activeProviderId = useStore((s) => s.activeProviderId)
  const setComposerPrefill = useStore((s) => s.setComposerPrefill)
  const active = providers.find((p) => p.id === activeProviderId)
  const noModel = !active || !active.model
  const onlyVision = active?.providerId === 'ollama' && !!active.model && isVisionModel(active.model)
  const agentNeedsProject =
    (agentMode === 'build' || agentMode === 'pentest' || fullModeActive) && !project.root
  const mode = modeMeta(agentMode)

  // Quick-start prompts — клик заполняет поле ввода, юзер дописывает/жмёт Enter.
  // v0.12.5: 4 чипа на режим, чтобы новичку было с чего начать.
  const starters: { label: string; prompt: string }[] = (() => {
    if (noModel || onlyVision) return []
    if (agentMode === 'build') {
      if (!project.root) {
        return [
          { label: '📁 Открыть проект', prompt: 'Открой папку моего проекта (использую диалог)' },
          { label: '➕ Создать проект', prompt: 'Создай новый проект: Node.js CLI утилита для подсчёта слов в файле' },
          { label: '🐛 Объяснить ошибку', prompt: 'Помоги разобраться с ошибкой (вставлю трейсбек следующим сообщением)' },
        ]
      }
      return [
        { label: '🔍 Объясни проект', prompt: 'Кратко объясни структуру проекта и чем он занимается' },
        { label: '✨ Новая фича', prompt: 'Добавь в проект новую фичу: (опиши какую)' },
        { label: '🐛 Фикс бага', prompt: 'Найди и исправь баг: (опиши проблему)' },
        { label: '♻️ Рефакторинг', prompt: 'Отрефактори: (какой файл/модуль улучшить)' },
      ]
    }
    if (agentMode === 'plan') {
      if (!project.root) {
        return [
          { label: '📁 Открыть проект', prompt: 'Открой папку моего проекта' },
          { label: '📝 Новый план', prompt: 'Составь план: (опиши задачу)' },
        ]
      }
      return [
        { label: '🗺️ Изучить код', prompt: 'Изучи структуру проекта и опиши основные модули' },
        { label: '📝 План фичи', prompt: 'Составь план для добавления: (опиши фичу)' },
        { label: '⚠️ План миграции', prompt: 'Составь план миграции: (с чего на что)' },
      ]
    }
    if (agentMode === 'pentest') {
      return [
        { label: '🔒 Аудит зависимостей', prompt: 'Проверь зависимости в package.json на известные уязвимости' },
        { label: '🕵️ Секреты в коде', prompt: 'Найди хардкод-секреты, ключи API и токены в проекте' },
        { label: '🛡️ OWASP top-10', prompt: 'Проведи аудит по OWASP Top 10 для текущего проекта' },
      ]
    }
    // chat
    return [
      { label: '💡 Что умеешь?', prompt: 'Расскажи кратко, что ты умеешь и чем отличаешься от других AI-IDE' },
      { label: '🆚 Сравни режимы', prompt: 'Объясни разницу между режимами Chat, Plan, Build, Pentest — когда что использовать?' },
      { label: '🚀 С чего начать?', prompt: 'Я новичок в Februus. С чего мне начать работу с моим проектом?' },
    ]
  })()

  return (
    <div className="h-full flex items-start justify-center p-3 overflow-auto">
      <div className="w-full max-w-md space-y-3 mt-6">
        <div className="text-center">
          <div
            className="mx-auto mb-3 inline-flex h-9 w-9 items-center justify-center rounded-full"
            style={{ background: mode.color + '22', color: mode.color }}
          >
            ✦
          </div>
          <div className="text-[13px] text-fg">
            Режим: <span style={{ color: mode.color }}>{mode.label}</span>
          </div>
          <div className="text-[12px] text-fg-muted mt-1">{mode.hint}</div>
        </div>
        {noModel && (
          <div className="px-3 py-2 rounded-md border border-amber-500/20 bg-amber-500/5 text-[11.5px] text-amber-200/90">
            <div className="font-medium mb-1">⚠️ Модель не выбрана</div>
            {active?.providerId === 'ollama' ? (
              <>
                Запустите Ollama (<code className="font-mono">ollama serve</code>) и установите
                модель: <code className="font-mono">ollama pull qwen2.5-coder:7b</code>.
                Februus подхватит её автоматически.
              </>
            ) : active?.providerId === 'februus' ? (
              <>
                Провайдер <b>Februus</b> требует настройку OpenAI-ключа. Или выберите{' '}
                <b>OpenCode Zen</b> / <b>OpenCode Go</b> — они бесплатные.
              </>
            ) : (
              <>
                Откройте <b>Настройки</b> (Ctrl+,) → <b>Провайдеры ИИ</b> и выберите модель.
                Для теста без ключа подойдут <b>OpenCode Zen</b> или <b>OpenCode Go</b>.
              </>
            )}
          </div>
        )}
        {onlyVision && <NoTextModelHelp />}
        {agentNeedsProject && (
          <div className="px-3 py-2 rounded-md border border-amber-500/20 bg-amber-500/5 text-[11.5px] text-amber-200/90">
            В режиме <span style={{ color: MODE_META.build.color }}>Build</span> нужен открытый проект.
            Откройте папку слева — агент сможет искать, читать и править файлы с вашим подтверждением.
          </div>
        )}
        {!project.root && !noModel && !onlyVision && !agentNeedsProject && (
          <div className="text-[11.5px] text-fg-subtle text-center">
            Подсказка: откройте папку слева, чтобы ИИ видел код.
          </div>
        )}

        {/* Quick-start chips: клик → заполняет input, не отправляет */}
        {starters.length > 0 && (
          <div className="pt-1">
            <div className="text-[10.5px] uppercase tracking-wider text-fg-subtle text-center mb-2">
              С чего начать
            </div>
            <div className="flex flex-col gap-1.5">
              {starters.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => setComposerPrefill(s.prompt)}
                  className={cn(
                    'w-full text-left px-3 py-2 rounded-lg text-[12px]',
                    'border border-border-subtle bg-bg-elevated/50',
                    'hover:border-accent/40 hover:bg-accent/5 transition-colors text-fg-muted hover:text-fg',
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// v0.9.1: memo чтобы баблы не перерендеривались при наборе текста в
// textarea и других обновлениях ChatPane. Сравнение по reference props
// (m, conversationId, streaming) — все 3 стабильны между рендерами.
const MessageBubble = memo(function MessageBubble({
  m,
  streaming,
  conversationId,
  onOpenImage,
}: {
  m: ChatMessage
  streaming: boolean
  conversationId: string
  onOpenImage?: (image: ChatImageItem) => void
}) {
  // v0.9.1 — каждый bubble подписывается узко; бабблы не должны
  // ре-рендериться от ввода в textarea / drag-resize.
  const project = useStore((s) => s.project)
  const conversations = useStore((s) => s.conversations)
  const updateMessage = useStore((s) => s.updateMessage)
  const addCheckpoint = useStore((s) => s.addCheckpoint)
  const openFile = useStore((s) => s.openFile)
  const refreshTree = useStore((s) => s.refreshTree)
  if (m.role === 'system') return null
  // Hidden messages (e.g. orchestrator plan directives) are sent to the model
  // but never rendered in the UI.
  if (m.hidden) return null
  const isUser = m.role === 'user'
  const isTool = m.role === 'tool'

  // Tool messages without a step are internal-only nudges (anti-loop hints,
  // confirmation observations sent to the model). They must NEVER be shown
  // as bubbles — пользователь не должен видеть «[empty finish blocked] …».
  if (isTool && !m.step) return null

  // Tool steps render as AgentStepCard
  if (isTool && m.step) {
    const onAccept = async (path: string, before: string | null, _after: string | null) => {
      // Update step status, add checkpoint, sync editor tab
      updateMessage(conversationId, m.id, {
        step: { ...m.step!, status: 'accepted' } as any,
      })
      addCheckpoint(conversationId, {
        id: crypto.randomUUID(),
        messageId: m.id,
        conversationId,
        createdAt: Date.now(),
        label: m.step!.kind === 'delete' ? `delete ${path}` : path,
        files: [{ path, before }],
      })
      // Sync editor
      if (m.step!.kind !== 'delete') {
        const tab = useStore.getState().openTabs.find((t) => t.path === path)
        if (tab) {
          useStore.setState((s) => ({
            openTabs: s.openTabs.map((t) =>
              t.path === path
                ? { ...t, content: _after ?? '', originalContent: _after ?? '', dirty: false }
                : t,
            ),
          }))
        } else {
          await openFile(path, path.split(/[\\/]/).pop() ?? path)
        }
      }
      await refreshTree()
    }
    const onReject = () => {
      updateMessage(conversationId, m.id, {
        step: { ...m.step!, status: 'rejected' } as any,
      })
    }
    return (
      <div className="animate-fade-in w-full">
        <AgentStepCard
          step={m.step}
          conversationId={conversationId}
          messageId={m.id}
          onAccept={onAccept}
          onReject={onReject}
        />
      </div>
    )
  }

  // For user messages with attached context — show only the user-typed prefix.
  // `displayContent` override (e.g. «→ Build» bubble shows «Продолжаем» while
  // the model receives the full instruction in `content`).
  let displayContent = m.displayContent ?? m.content
  if (isUser && !m.displayContent && m.attachments?.length) {
    const idx = displayContent.indexOf('\n\n[Контекст проекта]')
    if (idx > -1) displayContent = displayContent.slice(0, idx)
  }

  const conv = conversations.find((c) => c.id === conversationId)
  const messageCheckpoint = conv?.checkpoints?.find((cp) => cp.messageId === m.id)

  // Hide empty assistant bubbles entirely. In agent mode, the assistant often
  // produces a tool-call only (e.g. <create>...</create>) which we strip from
  // the visible message — the result lives in the next tool message card.
  // Showing an empty bubble looks like a stray rectangle (or "...") to the user.
  // Hide while streaming too: if a chunk arrives without any human-readable
  // preface, the bubble would otherwise render as a blank placeholder.
  const isAssistant = m.role === 'assistant'
  // Скрываем баббл, если после удаления служебных тегов (<tool_call>,
  // <create>/<edit> и т.п.) не остаётся видимого текста — иначе на месте
  // вырезанного `<tool_call>` оставалась пустая стилизованная плашка.
  const visibleContent = stripAgentToolTags(m.content ?? '').trim()
  if (isAssistant && !visibleContent) return null
  // OpenCode-style build UI: не показываем "прозу" вообще, только tool-cards и итог ✓/⚠️.
  if (isAssistant && m.mode === 'build' && !/^[✓⚠️]/.test(visibleContent)) return null

  return (
    <div className={cn('group/msg animate-fade-in flex flex-col gap-1', isUser ? 'items-end' : 'items-start')}>
      <div
        className={cn(
          'relative max-w-[92%] px-3 py-2 rounded-lg',
          isUser
            ? 'bg-accent/15 border border-accent/25 text-fg'
            : 'bg-bg-elevated border border-border-subtle text-fg',
        )}
      >
        <MessageCopyButton text={displayContent || m.content} isUser={isUser} />
        {isUser ? (
          <div className="whitespace-pre-wrap text-[13px] leading-relaxed">{displayContent}</div>
        ) : streaming && m.mode !== 'build' ? (
          <PacedMarkdown
            content={m.content}
            messageId={m.id}
            conversationId={conversationId}
            streaming={true}
            mode={m.mode}
          />
        ) : (
          <Markdown
            content={m.content}
            messageId={m.id}
            conversationId={conversationId}
            streaming={false}
            mode={m.mode}
          />
        )}
      </div>
      {isUser && m.attachments && m.attachments.length > 0 && (
        <div className="flex flex-wrap gap-1 justify-end">
          {m.attachments.map((a) => (
            <span
              key={a.path}
              className="text-[10.5px] px-1.5 py-0.5 rounded bg-bg-subtle text-fg-muted border border-border-subtle"
              title={a.path}
            >
              {relativePath(project.root, a.path)}
            </span>
          ))}
        </div>
      )}
      {isUser && m.images && m.images.length > 0 && (
        <div className="flex flex-wrap gap-1.5 justify-end mt-1">
          {m.images.map((img) => (
            <ChatImageThumb
              key={img.id}
              image={img}
              size="md"
              onOpen={onOpenImage ?? openChatImage}
            />
          ))}
        </div>
      )}
      {messageCheckpoint && (
        <CheckpointBanner conversationId={conversationId} checkpointId={messageCheckpoint.id} />
      )}
    </div>
  )
})

function ProviderPicker() {
  const providers = useStore((s) => s.providers)
  const activeProviderId = useStore((s) => s.activeProviderId)
  const setActiveProviderId = useStore((s) => s.setActiveProviderId)
  const upsertProvider = useStore((s) => s.upsertProvider)
  const agentMode = useStore((s) => s.agentMode)
  const autoModel = useStore((s) => s.autoModel)
  const setAutoModel = useStore((s) => s.setAutoModel)
  const applyAutoModelPick = useStore((s) => s.applyAutoModelPick)
  const t = useT()
  const [open, setOpen] = useState(false)
  const [ollama, setOllama] = useState<OllamaModelInfo[] | null>(null)
  const [ollamaErr, setOllamaErr] = useState<string | null>(null)
  // Кратковременный feedback после клика «применить лучшую» —
  // пользователь должен видеть, что произошло, даже если активная модель
  // и так уже была лучшая (раньше «ничего не происходило»).
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  function showToast(text: string) {
    setToast(text)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2400)
  }
  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
    }
  }, [])
  const [loading, setLoading] = useState(false)
  const [openRouterModels, setOpenRouterModels] = useState<OpenRouterModel[] | null>(null)
  const [openRouterErr, setOpenRouterErr] = useState<string | null>(null)
  const [openRouterLoading, setOpenRouterLoading] = useState(false)
  const [search, setSearch] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const active = providers.find((p) => p.id === activeProviderId)

  // Recommendations — пересчитываются при смене providers/режима. Это
  // pure-функция, дешёвая, поэтому считаем на каждом рендере без useMemo.
  const recs: Recommendation[] = recommendModels({ providers, mode: agentMode })
  const top = recs[0]
  const isAutoActive = autoModel && top && top.provider.id === activeProviderId

  // Determine an Ollama base URL (existing config or default)
  const ollamaProvider = providers.find((p) => p.providerId === 'ollama')
  const ollamaBase = ollamaProvider?.baseUrl ?? 'http://localhost:11434'

  async function loadOllama() {
    setLoading(true)
    setOllamaErr(null)
    try {
      const list = await listOllamaModels(ollamaBase)
      setOllama(list)
    } catch (e: any) {
      setOllama([])
      setOllamaErr(e?.message ?? 'Ollama недоступна')
    } finally {
      setLoading(false)
    }
  }

  async function loadOpenRouter() {
    setOpenRouterLoading(true)
    setOpenRouterErr(null)
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 20_000)
    try {
      const list = await listOpenRouterModels(undefined, ctl.signal)
      setOpenRouterModels(list.filter((m) => m.available))
    } catch (e: unknown) {
      setOpenRouterModels(null)
      const msg = e instanceof Error ? e.message : String(e)
      setOpenRouterErr(
        e instanceof DOMException && e.name === 'AbortError'
          ? 'Таймаут: openrouter.ai не ответил за 20 сек.'
          : msg,
      )
    } finally {
      clearTimeout(timer)
      setOpenRouterLoading(false)
    }
  }

  useEffect(() => {
    if (open) {
      loadOllama()
      loadOpenRouter()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    if (open) document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open])

  function selectOllamaModel(modelName: string) {
    // Update existing ollama provider or create one
    if (ollamaProvider) {
      const updated = { ...ollamaProvider, model: modelName }
      upsertProvider(updated)
      setActiveProviderId(updated.id)
    } else {
      const created = {
        id: crypto.randomUUID(),
        providerId: 'ollama' as const,
        name: 'Ollama (локально)',
        baseUrl: ollamaBase,
        model: modelName,
        enabled: true,
      }
      upsertProvider(created)
      setActiveProviderId(created.id)
    }
    setOpen(false)
  }

  function selectZenModel(z: ZenModel) {
    const zenProvider = providers.find((p) => p.providerId === 'zen')
    if (zenProvider) {
      const updated = { ...zenProvider, model: z.id, name: 'OpenCode Zen' }
      upsertProvider(updated)
      setActiveProviderId(updated.id)
    } else {
      const created = {
        id: crypto.randomUUID(),
        providerId: 'zen' as const,
        name: 'OpenCode Zen',
        baseUrl: 'https://opencode.ai/zen/v1',
        model: z.id,
        enabled: true,
      }
      upsertProvider(created)
      setActiveProviderId(created.id)
    }
    setOpen(false)
  }

  function selectCatalogModel(m: CatalogModel, providerId: string) {
    const existing = providers.find((p) => p.providerId === providerId)
    if (existing) {
      const updated = { ...existing, model: m.id }
      upsertProvider(updated)
      setActiveProviderId(updated.id)
    } else {
      const tpl = PROVIDER_TEMPLATES.find((t) => t.id === providerId)
      const created = {
        id: crypto.randomUUID(),
        providerId: providerId as any,
        name: tpl?.label || MODEL_CATALOG.find((g) => g.providerId === providerId)?.providerLabel || providerId,
        baseUrl: tpl?.defaultBaseUrl,
        model: m.id,
        enabled: true,
      }
      upsertProvider(created)
      setActiveProviderId(created.id)
    }
    setOpen(false)
  }

  return (
    <div className="relative w-full min-w-0 flex items-center gap-1" ref={ref}>
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="absolute z-40 -top-9 left-0 right-0 mx-auto w-fit max-w-full px-2.5 py-1 rounded-md text-[11px] bg-accent/15 border border-accent/40 text-accent shadow-lg pointer-events-none animate-fade-in truncate"
        >
          {toast}
        </div>
      )}
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex-1 min-w-0 inline-flex items-center gap-1 pl-2 pr-1.5 py-1 text-[11.5px] border rounded-md text-fg',
          isAutoActive
            ? 'bg-accent/10 border-accent/40'
            : 'bg-bg-elevated border-border-subtle hover:border-accent/40',
        )}
        title={
          isAutoActive
            ? `${t('chat.providerPicker.autoOn')}: ${active?.name} · ${active?.model}\n${top?.reasons.join('. ') ?? ''}`
            : undefined
        }
      >
        {isAutoActive && (
          <Sparkles size={11} className="text-accent shrink-0" aria-hidden />
        )}
        <span className="truncate flex-1 text-left">
          {active ? `${active.name} · ${active.model}` : t('chat.providerPicker.placeholder')}
        </span>
        <ChevronDown size={12} className="text-fg-subtle shrink-0" />
      </button>
      {/* Toggle авто-выбора. Без выпадающего меню — мгновенный отклик. */}
      <button
        onClick={() => setAutoModel(!autoModel)}
        title={autoModel ? t('chat.providerPicker.autoOn') : t('chat.providerPicker.autoOff')}
        className={cn(
          'shrink-0 inline-flex items-center gap-1 px-1.5 py-1 text-[11px] rounded-md border transition-colors',
          autoModel
            ? 'bg-accent/15 border-accent/40 text-accent'
            : 'bg-bg-elevated border-border-subtle text-fg-muted hover:text-fg hover:border-accent/30',
        )}
      >
        <Wand2 size={11} aria-hidden />
        {t('chat.providerPicker.autoLabel')}
      </button>

      {open && (
        <div data-solid="true" className="absolute z-50 bottom-full mb-1 left-0 right-0 rounded-lg border border-border-subtle bg-bg-elevated shadow-2xl overflow-hidden animate-fade-in">
          {/* Search */}
          <div className="p-2 border-b border-border-subtle bg-bg">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск моделей и провайдеров (как в OpenCode)…"
              className="w-full bg-bg-elevated border border-border-subtle rounded px-2 py-1 text-[12px] focus:outline-none focus:ring-1 focus:ring-accent/40"
              autoFocus
            />
          </div>

          {/* Full searchable model catalog — static providers + live OpenRouter */}
          <div className="max-h-[320px] overflow-auto border-b border-border-subtle">
            {MODEL_CATALOG
              .filter((group) => group.models.length > 0)
              .map((group) => {
                const visible = group.models.filter(m =>
                  !search ||
                  `${m.name} ${m.id} ${group.providerLabel}`.toLowerCase().includes(search.toLowerCase())
                )
                if (visible.length === 0) return null
                return (
                  <div key={group.providerId}>
                    <div className="sticky top-0 z-10 bg-bg-elevated/95 backdrop-blur px-3 py-1 text-[9px] uppercase tracking-[0.5px] text-fg-subtle flex items-center justify-between border-b border-border-subtle">
                      <span>{group.providerLabel}</span>
                      {group.providerId === 'zen' && <span className="text-emerald-400 text-[8px]">FREE MODELS INCLUDED</span>}
                    </div>
                    {visible.map((m) => {
                      const isActive = !!active && active.providerId === group.providerId && active.model === m.id
                      return (
                        <button
                          key={`${group.providerId}:${m.id}`}
                          onClick={() => {
                            // Zen has special handler to keep our nice "OpenCode Zen" name
                            if (group.providerId === 'zen') {
                              const zen = ZEN_MODELS.find(z => z.id === m.id)
                              if (zen) return selectZenModel(zen)
                            }
                            selectCatalogModel(m, group.providerId)
                          }}
                          className={cn(
                            'w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] hover:bg-bg-subtle',
                            isActive ? 'bg-accent/10 text-fg' : 'text-fg-muted'
                          )}
                          title={m.description ? `${m.name} — ${m.description}` : undefined}
                        >
                          <span className="truncate flex-1">{m.name}</span>
                          {m.description && (
                            <span className="text-[10px] text-fg-subtle truncate max-w-[40%] hidden sm:inline">{m.description}</span>
                          )}
                          <span className="font-mono text-fg-subtle text-[10px] truncate max-w-[30%]">{m.id}</span>
                          {m.free && (
                            <span className="text-[9px] px-1.5 py-px rounded bg-emerald-500/15 text-emerald-300 shrink-0">БЕСПЛАТНО</span>
                          )}
                          {isActive && <span className="text-accent text-[11px] ml-1">●</span>}
                        </button>
                      )
                    })}
                  </div>
                )
              })}

            {/* OpenRouter — live catalog from API (only available models) */}
            <div>
              <div className="sticky top-0 z-10 bg-bg-elevated/95 backdrop-blur px-3 py-1 text-[9px] uppercase tracking-[0.5px] text-fg-subtle flex items-center justify-between border-b border-border-subtle">
                <span>OpenRouter</span>
                <button
                  type="button"
                  onClick={loadOpenRouter}
                  className="text-fg-subtle hover:text-fg p-0.5 normal-case tracking-normal"
                  title="Обновить список OpenRouter"
                >
                  <RefreshCw size={10} className={openRouterLoading ? 'animate-spin' : ''} />
                </button>
              </div>
              {openRouterLoading && !openRouterModels ? (
                <div className="px-3 py-2 text-[12px] text-fg-muted">Загрузка моделей OpenRouter…</div>
              ) : openRouterErr ? (
                <div className="px-3 py-2 text-[11.5px] text-amber-300/90">{openRouterErr}</div>
              ) : (
                (openRouterModels ?? [])
                  .filter((m) =>
                    !search ||
                    `${m.name} ${m.id} openrouter`.toLowerCase().includes(search.toLowerCase())
                  )
                  .map((m) => {
                    const isActive = !!active && active.providerId === 'openrouter' && active.model === m.id
                    return (
                      <button
                        key={`openrouter:${m.id}`}
                        onClick={() => selectCatalogModel({ id: m.id, name: m.name, free: m.isFree }, 'openrouter')}
                        className={cn(
                          'w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] hover:bg-bg-subtle',
                          isActive ? 'bg-accent/10 text-fg' : 'text-fg-muted',
                        )}
                        title={m.description}
                      >
                        <span className="truncate flex-1">{m.name}</span>
                        <span className="font-mono text-fg-subtle text-[10px] truncate max-w-[45%]">{m.id}</span>
                        {m.isFree && (
                          <span className="text-[9px] px-1.5 py-px rounded bg-emerald-500/15 text-emerald-300 shrink-0">БЕСПЛАТНО</span>
                        )}
                        {isActive && <span className="text-accent text-[11px] ml-1">●</span>}
                      </button>
                    )
                  })
              )}
              {!openRouterLoading && !openRouterErr && openRouterModels && openRouterModels.filter((m) =>
                !search || `${m.name} ${m.id} openrouter`.toLowerCase().includes(search.toLowerCase())
              ).length === 0 && (
                <div className="px-3 py-2 text-[12px] text-fg-muted">Нет моделей OpenRouter по запросу</div>
              )}
            </div>

            {(() => {
              const q = search.toLowerCase()
              const staticHit = MODEL_CATALOG.some((g) =>
                g.models.some((m) => !q || `${m.name} ${m.id} ${g.providerLabel}`.toLowerCase().includes(q))
              )
              const orHit = (openRouterModels ?? []).some(
                (m) => !q || `${m.name} ${m.id} openrouter`.toLowerCase().includes(q),
              )
              if (search && !staticHit && !orHit) {
                return (
                  <div className="px-3 py-2 text-[12px] text-fg-muted">Ничего не найдено по запросу «{search}»</div>
                )
              }
              return null
            })()}
          </div>

          {/* Recommendations */}
          {recs.length > 0 && (
            <div className="border-b border-border-subtle">
              <div className="px-3 py-1.5 flex items-center justify-between">
                <div className="text-[10px] uppercase tracking-wider text-fg-subtle inline-flex items-center gap-1">
                  <Sparkles size={10} className="text-accent" />
                  {t('chat.providerPicker.recommendations')} {agentMode.toUpperCase()}
                </div>
                <button
                  onClick={() => {
                    const result = applyAutoModelPick('manual')
                    if (result === 'switched') {
                      // Берём свежее активное состояние после set().
                      const next = useStore.getState()
                      const np = next.providers.find((p) => p.id === next.activeProviderId)
                      showToast(`✓ ${np?.name ?? 'Модель'} · ${np?.model ?? ''}`)
                      setOpen(false)
                    } else if (result === 'already-best') {
                      showToast('Уже на лучшей модели')
                    } else {
                      showToast('Нет доступных рекомендаций')
                    }
                  }}
                  className="text-[10.5px] text-accent hover:underline"
                  title={t('chat.providerPicker.applyBestHint')}
                >
                  {t('chat.providerPicker.applyBest')}
                </button>
              </div>
              <div className="max-h-48 overflow-auto pb-1">
                {recs.slice(0, 5).map((r, idx) => {
                  const isActive = r.provider.id === activeProviderId && r.model === r.provider.model
                  const isTop = idx === 0
                  return (
                    <button
                      key={`${r.provider.id}::${r.model}`}
                      onClick={() => {
                        // Поменяем модель внутри провайдера если кандидат
                        // отличается от текущей.
                        if (r.model !== r.provider.model) {
                          upsertProvider({ ...r.provider, model: r.model })
                        }
                        setActiveProviderId(r.provider.id)
                        setOpen(false)
                      }}
                      className={cn(
                        'w-full flex flex-col gap-0.5 px-3 py-1.5 text-left text-[12px]',
                        isActive ? 'bg-accent/10 text-fg' : 'hover:bg-bg-subtle text-fg-muted',
                      )}
                      title={r.reasons.join('. ')}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {isTop && (
                          <span
                            className="text-[9px] px-1 py-0.5 rounded bg-accent/20 text-accent shrink-0"
                            title={t('chat.providerPicker.bestPick')}
                          >
                            #1
                          </span>
                        )}
                        <span className="font-medium truncate">
                          {r.provider.name}
                        </span>
                        <span className="text-fg-subtle font-mono text-[11px] truncate">
                          · {r.model}
                        </span>
                        {isActive && (
                          <span className="ml-auto text-accent text-[10px] shrink-0">●</span>
                        )}
                      </span>
                      <span className="flex flex-wrap items-center gap-1">
                        {TIER_LABEL[r.tier] && (
                          <span className="text-[9.5px] px-1 py-0.5 rounded bg-bg-subtle text-fg-subtle">
                            {TIER_LABEL[r.tier]}
                          </span>
                        )}
                        {r.badges.slice(0, 4).map((b) => (
                          <span
                            key={b}
                            className={cn(
                              'text-[9.5px] px-1 py-0.5 rounded',
                              badgeClass(BADGE_META[b].tone),
                            )}
                          >
                            {t(`recommend.badge.${b}` as const)}
                          </span>
                        ))}
                        {r.reasons[0] && (
                          <span className="text-[10.5px] text-fg-subtle truncate ml-1">
                            {r.reasons[0]}
                          </span>
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Configured providers */}
          <div className="max-h-44 overflow-auto py-1">
            <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-fg-subtle">{t('chat.providerPicker.configured')}</div>
            {providers.length === 0 && (
              <div className="px-3 py-2 text-[12px] text-fg-muted">{t('chat.empty')}</div>
            )}
            {providers
              .filter((p) => !search || `${p.name} ${p.model}`.toLowerCase().includes(search.toLowerCase()))
              .map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  setActiveProviderId(p.id)
                  setOpen(false)
                }}
                className={cn(
                  'w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-[12.5px]',
                  p.id === activeProviderId ? 'bg-accent/10 text-fg' : 'hover:bg-bg-subtle text-fg-muted',
                )}
              >
                <span className="truncate">
                  {p.name} <span className="text-fg-subtle">· {p.model}</span>
                </span>
                {p.id === activeProviderId && <span className="text-accent text-[11px]">●</span>}
              </button>
            ))}
          </div>

          {/* Ollama installed models */}
          <div className="border-t border-border-subtle">
            <div className="px-3 py-1.5 flex items-center justify-between">
              <div className="text-[10px] uppercase tracking-wider text-fg-subtle">{t('chat.providerPicker.ollamaSection')}</div>
              <button
                onClick={loadOllama}
                className="text-fg-subtle hover:text-fg p-0.5"
                title={t('chat.providerPicker.refresh')}
              >
                <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
              </button>
            </div>
            <div className="max-h-44 overflow-auto pb-1">
              {loading ? (
                <div className="px-3 py-2 text-[12px] text-fg-muted">{t('chat.providerPicker.scanning')}</div>
              ) : ollamaErr ? (
                <div className="px-3 py-2 text-[11.5px] text-amber-300/90">
                  {t('chat.providerPicker.ollamaUnavailable')}{' '}
                  <code className="bg-bg px-1 py-0.5 rounded">{t('chat.providerPicker.runOllama')}</code>.
                </div>
              ) : !ollama || ollama.length === 0 ? (
                <div className="px-3 py-2 text-[11.5px] text-fg-muted">
                  {t('chat.providerPicker.noModelsInstalled')} <br />
                  <code className="bg-bg-subtle px-1 py-0.5 rounded">{t('chat.providerPicker.noModelsHint')}</code>
                </div>
              ) : (
                ollama
                  .filter((m) => !search || m.name.toLowerCase().includes(search.toLowerCase()))
                  .map((m) => {
                  const isActive =
                    active?.providerId === 'ollama' && active.model === m.name
                  const vision = isVisionModel(m.name)
                  return (
                    <button
                      key={m.name}
                      onClick={() => selectOllamaModel(m.name)}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 px-3 py-1.5 text-[12px]',
                        isActive ? 'bg-accent/10 text-fg' : 'hover:bg-bg-subtle text-fg-muted',
                      )}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Cpu size={11} className={isActive ? 'text-accent' : 'text-fg-subtle'} />
                        <span className="font-mono truncate">{m.name}</span>
                        {vision && (
                          <span
                            className="text-[9.5px] px-1 py-0.5 rounded bg-amber-500/15 text-amber-300"
                            title={t('chat.providerPicker.visionTooltip')}
                          >
                            vision
                          </span>
                        )}
                        {m.parameterSize && (
                          <span className="text-[10px] px-1 py-0.5 rounded bg-bg-subtle text-fg-subtle">
                            {m.parameterSize}
                          </span>
                        )}
                      </span>
                    </button>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Маппинг tone → tailwind-классы для бейджа в рекомендациях.
 */
function badgeClass(tone: string): string {
  switch (tone) {
    case 'green':  return 'bg-emerald-500/15 text-emerald-300'
    case 'amber':  return 'bg-amber-500/15 text-amber-300'
    case 'blue':   return 'bg-sky-500/15 text-sky-300'
    case 'cyan':   return 'bg-cyan-500/15 text-cyan-300'
    case 'purple': return 'bg-purple-500/15 text-purple-300'
    case 'gray':
    default:       return 'bg-bg-subtle text-fg-subtle'
  }
}

function HistoryPanel({ onClose }: { onClose: () => void }) {
  const conversations = useStore((s) => s.conversations)
  const activeConversationId = useStore((s) => s.activeConversationId)
  const selectConversation = useStore((s) => s.selectConversation)
  const deleteConversation = useStore((s) => s.deleteConversation)
  const newConversation = useStore((s) => s.newConversation)
  const clearAllConversations = useStore((s) => s.clearAllConversations)
  return (
    <div className="border-b border-border-subtle bg-bg-elevated max-h-[40vh] overflow-auto">
      <div className="flex items-center justify-between px-3 py-2 border-b border-border-subtle">
        <div className="text-[11px] uppercase tracking-wider text-fg-subtle">История</div>
        <div className="flex items-center gap-1">
          {conversations.length > 0 && (
            <button
              onClick={() => {
                if (window.confirm('Удалить ВСЮ историю чатов? Это действие нельзя отменить.')) {
                  clearAllConversations()
                }
              }}
              className="inline-flex items-center gap-1 text-[11.5px] text-fg-muted hover:text-red-400 px-1.5 py-0.5 rounded hover:bg-bg-subtle"
              title="Send (Enter)"
            >
              <Trash2 size={11} /> Очистить всё
            </button>
          )}
          <button
            onClick={() => {
              newConversation()
              onClose()
            }}
            className="inline-flex items-center gap-1 text-[11.5px] text-fg-muted hover:text-fg px-1.5 py-0.5 rounded hover:bg-bg-subtle"
          >
            <Plus size={12} /> Новый
          </button>
        </div>
      </div>
      {conversations.length === 0 ? (
        <div className="px-3 py-3 text-[12px] text-fg-subtle">Пока нет чатов</div>
      ) : (
        conversations.map((c) => (
          <div
            key={c.id}
            className={cn(
              'group flex items-center justify-between px-3 py-1.5 cursor-pointer text-[12.5px]',
              c.id === activeConversationId ? 'bg-bg-subtle text-fg' : 'text-fg-muted hover:bg-bg-subtle',
            )}
            onClick={() => {
              selectConversation(c.id)
              onClose()
            }}
          >
            <span className="truncate flex-1">{c.title}</span>
            <button
              onClick={(e) => {
                e.stopPropagation()
                if (window.confirm(`Удалить чат «${c.title}»?`)) {
                  deleteConversation(c.id)
                }
              }}
              className="opacity-0 group-hover:opacity-100 transition text-fg-subtle hover:text-red-400"
            >
              <Trash2 size={12} />
            </button>
          </div>
        ))
      )}
    </div>
  )
}


function CheckpointBanner({
  conversationId,
  checkpointId,
}: {
  conversationId: string
  checkpointId: string
}) {
  const conversations = useStore((s) => s.conversations)
  const markCheckpointRestored = useStore((s) => s.markCheckpointRestored)
  const openFile = useStore((s) => s.openFile)
  const refreshTree = useStore((s) => s.refreshTree)
  const project = useStore((s) => s.project)
  const conv = conversations.find((c) => c.id === conversationId)
  const cp = conv?.checkpoints?.find((c) => c.id === checkpointId)
  if (!cp) return null

  async function restore() {
    if (!cp || cp.restored) return
    if (!window.confirm(`Восстановить файлы (${cp.files.length}) до состояния перед правкой?`)) return
    for (const f of cp.files) {
      if (f.before === null) {
        // file did not exist before — we won't auto-delete; just leave a no-op note
        continue
      }
      await window.februus.writeFile(f.path, f.before)
      // sync open tab
      const tab = useStore.getState().openTabs.find((t) => t.path === f.path)
      if (tab) {
        useStore.setState((s) => ({
          openTabs: s.openTabs.map((t) =>
            t.path === f.path ? { ...t, content: f.before!, originalContent: f.before!, dirty: false } : t,
          ),
        }))
      } else {
        await openFile(f.path, f.path.split(/[\\/]/).pop() ?? f.path)
      }
    }
    await refreshTree()
    markCheckpointRestored(conversationId, checkpointId)
  }

  const fileNames = cp.files.map((f) => relativePath(project.root, f.path)).join(', ')

  return (
    <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-border-subtle bg-bg/50 text-[11px] text-fg-muted">
      <History size={11} className="text-accent shrink-0" />
      <span className="truncate flex-1" title={fileNames}>
        Чекпойнт: {fileNames}
      </span>
      {cp.restored ? (
        <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-bg-subtle text-fg-subtle border border-border-subtle">
          восстановлено
        </span>
      ) : (
        <button
          onClick={restore}
          className="inline-flex items-center gap-1 text-[10.5px] px-2 py-0.5 rounded bg-bg-elevated border border-border-subtle hover:border-accent/40 hover:text-fg transition-colors"
        >
          <Undo2 size={10} />
          Восстановить
        </button>
      )}
    </div>
  )
}


// ---------------------------------------------------------------------------
// Orchestrator pipeline indicator — рендерится в потоке сообщений когда
// активен Plan-and-Execute pipeline.
// ---------------------------------------------------------------------------
function OrchestratorPipelineSlot() {
  const pipeline = useStore((s) => s.pipeline)
  if (!pipeline) return null
  return <PipelineView state={pipeline} />
}


// ---------------------------------------------------------------------------
// Copy button shown on hover over any chat message bubble.
// ---------------------------------------------------------------------------
function MessageCopyButton({ text, isUser }: { text: string; isUser: boolean }) {
  const [copied, setCopied] = useState(false)
  const onCopy = async (e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      try {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      } catch { /* ignore */ }
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }
  return (
    <button
      onClick={onCopy}
      title="Send (Enter)"
      className={cn(
        'absolute -top-2 opacity-0 group-hover/msg:opacity-100 transition-opacity',
        'p-1 rounded border bg-bg-elevated text-fg-muted hover:text-fg hover:bg-bg-subtle border-border-subtle',
        isUser ? '-left-2' : '-right-2',
      )}
    >
      {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
    </button>
  )
}


/**
 * ChangesSummaryHost — обёртка над `ChangesSummary` с position:absolute,
 * чтобы сводка наезжала поверх messages-области, не ломая лейаут чата.
 *
 * Хранится отдельным компонентом (а не inline в ChatPane), чтобы render
 * `ChangesSummary` происходил только когда `open === true` — т.е. мы
 * не платим за collectMutations + LCS-diff пока пользователь не открыл
 * сводку.
 */
function ChangesSummaryHost({
  conversationId,
  open,
  onClose,
}: {
  conversationId: string
  open: boolean
  onClose: () => void
}) {
  // Esc закрывает сводку. На уровне ChatPane Esc уже занят остановкой
  // стрима, так что подписываемся ТОЛЬКО когда сводка открыта.
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true } as any)
  }, [open, onClose])

  if (!open) return null
  return (
    <ChangesSummary
      conversationId={conversationId}
      open={open}
      onClose={onClose}
    />
  )
}
