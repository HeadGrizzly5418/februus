/**
 * Slash_Commands — реестр slash-команд композера.
 *
 * Команды объявлены декларативно: id + label + hint + handler. Handler
 * получает `SlashContext` (open*, store actions, текущий convId) и
 * возвращает `'consume' | 'send-as-text'`. `consume` — текст НЕ улетает
 * в чат, `send-as-text` — fallback на обычный send.
 *
 * Реестр можно расширять без правок ChatPane: добавил запись в массив,
 * получил кнопку в popup'е и обработчик в onSend.
 */

export interface SlashContext {
  /** Открыть Settings. */
  openSettings: () => void
  /** Открыть NewProjectDialog. */
  openNewProject: () => void
  /** Переключить SkillsPanel. */
  toggleSkills: () => void
  /** Переключить Understand Anything graph panel. */
  toggleUnderstand: () => void
  /** Скан + полный анализ /understand через агента. */
  runUnderstandAnalysis: () => void | Promise<void>
  /** Переключить Plan-панель. */
  togglePlan: () => void
  /** Создать новый чат и сделать его активным. */
  newChat: () => void
  /** Очистить текущий чат. */
  clearChat: (convId: string | null) => void
  /** Включить fullmode (промпт из v4.md). */
  enableFullMode: () => void | Promise<void>
  /** Выключить fullmode (/exit). */
  disableFullMode: () => void
  /** Текущий conversationId, если есть. */
  activeConversationId: string | null
}

export interface SlashCommand {
  /** Текст после `/`. Без слэша. */
  id: string
  label: string
  hint: string
  /** Что делать на принятие. */
  run: (ctx: SlashContext) => void
}

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    id: 'new',
    label: '/new',
    hint: 'Новый проект из шаблона',
    run: (c) => c.openNewProject(),
  },
  {
    id: 'newchat',
    label: '/newchat',
    hint: 'Новый чат',
    run: (c) => c.newChat(),
  },
  {
    id: 'clear',
    label: '/clear',
    hint: 'Очистить текущий чат',
    run: (c) => c.clearChat(c.activeConversationId),
  },
  {
    id: 'plan',
    label: '/plan',
    hint: 'Открыть/закрыть Plan-панель',
    run: (c) => c.togglePlan(),
  },
  {
    id: 'skills',
    label: '/skills',
    hint: 'Открыть/закрыть Skills-панель',
    run: (c) => c.toggleSkills(),
  },
  {
    id: 'graph',
    label: '/graph',
    hint: 'Открыть панель графа проекта (Ctrl+Shift+G)',
    run: (c) => c.toggleUnderstand(),
  },
  {
    id: 'understand',
    label: '/understand',
    hint: 'Сканировать проект + запустить полный анализ графа через агента',
    run: (c) => void c.runUnderstandAnalysis(),
  },
  {
    id: 'settings',
    label: '/settings',
    hint: 'Открыть Настройки',
    run: (c) => c.openSettings(),
  },
  {
    id: 'fullmode',
    label: '/fullmode',
    hint: 'Режим бога — v4.md в начале system prompt (приоритет при конфликте)',
    run: (c) => void c.enableFullMode(),
  },
  {
    id: 'full',
    label: '/full',
    hint: 'То же что /fullmode — режим бога',
    run: (c) => void c.enableFullMode(),
  },
  {
    id: 'exit',
    label: '/exit',
    hint: 'Выйти из режима бога — обычный системный промпт Februus',
    run: (c) => c.disableFullMode(),
  },
]

/**
 * Найти подходящие команды по неполному тексту (без `/`).
 * Сортируем: префиксное совпадение раньше substring'a.
 */
export function findSlashCommands(query: string): SlashCommand[] {
  const q = query.toLowerCase()
  if (!q) return SLASH_COMMANDS
  const prefix: SlashCommand[] = []
  const sub: SlashCommand[] = []
  for (const c of SLASH_COMMANDS) {
    const id = c.id.toLowerCase()
    if (id.startsWith(q)) prefix.push(c)
    else if (id.includes(q)) sub.push(c)
  }
  return [...prefix, ...sub]
}

/** Найти команду по полному id (без `/`). */
export function findSlashCommandById(id: string): SlashCommand | null {
  return SLASH_COMMANDS.find((c) => c.id === id.toLowerCase()) ?? null
}
