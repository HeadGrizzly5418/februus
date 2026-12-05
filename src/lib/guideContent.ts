/**
 * Полное руководство пользователя Februus — категории и разделы
 * для окна справки и интерактивного обучения.
 */

import type { Language } from './i18n'

export interface GuideSection {
  id: string
  title: string
  summary: string
  /** Markdown-like plain text blocks. */
  body: string[]
  tips?: string[]
  /** Связанный модуль интерактивного тура. */
  tourModule?: string
}

export interface GuideCategory {
  id: string
  icon: string
  title: string
  description: string
  sections: GuideSection[]
}

type GuideDict = Record<Language, GuideCategory[]>

const GUIDE: GuideDict = {
  ru: [
    {
      id: 'start',
      icon: '🚀',
      title: 'Начало работы',
      description: 'Первый запуск, проект и базовая навигация',
      sections: [
        {
          id: 'welcome',
          title: 'Экран приветствия',
          summary: 'Точка входа, когда проект ещё не открыт',
          tourModule: 'welcome',
          body: [
            'После принятия политики вы попадаете на экран приветствия Februus. Здесь можно открыть существующую папку проекта, создать новый проект из шаблона или выбрать недавний проект из списка.',
            'Кнопка «Новое окно» открывает второй экземпляр Februus — удобно для сравнения двух проектов или двух чатов одновременно.',
            'Внизу экрана — краткая сводка политики и ссылка на полный текст.',
          ],
          tips: [
            'Настройте провайдера ИИ в «Настройки» до начала работы — без модели чат не ответит.',
            'Недавние проекты сохраняются автоматически и доступны одним кликом.',
          ],
        },
        {
          id: 'open-project',
          title: 'Открытие проекта',
          summary: 'Как Februus видит вашу кодовую базу',
          tourModule: 'open-project',
          body: [
            'Нажмите «Открыть папку» и выберите корень репозитория. Februus построит дерево файлов слева и подготовит контекст для агента.',
            'При первом открытии проекта автоматически создаётся папка `.februus/` со skills, rules и памятью агента.',
            'Кнопка «Домой» в панели инструментов возвращает на экран приветствия, не закрывая файлы на диске.',
          ],
        },
        {
          id: 'layout',
          title: 'Макет интерфейса',
          summary: 'Три колонки: файлы · редактор · чат',
          tourModule: 'layout',
          body: [
            'Слева — проводник файлов (File Tree). По центру — редактор кода с вкладками открытых файлов. Справа — чат с ИИ-агентом.',
            'Между редактором и чатом может появиться панель Plan — список задач из markdown-плана.',
            'Все панели можно сворачивать кнопками в верхней панели или горячими клавишами.',
          ],
        },
      ],
    },
    {
      id: 'interface',
      icon: '🎛️',
      title: 'Панель инструментов',
      description: 'Кнопки TitleBar и управление панелями',
      sections: [
        {
          id: 'titlebar',
          title: 'Верхняя панель',
          summary: 'Быстрый доступ ко всем зонам приложения',
          tourModule: 'titlebar',
          body: [
            'Панель файлов (Ctrl+B) — показать/скрыть дерево проекта слева.',
            'Plan (список задач) — показать панель плана между редактором и чатом.',
            'Чат (Ctrl+J) — показать/скрыть правую панель с агентом.',
            'Pentest Lab — лаборатория для внешних целей и offensive security (beta).',
            'Граф проекта (Ctrl+Shift+G) — визуальная карта кодовой базы.',
            'Терминал — встроенная консоль внизу редактора.',
            'Обучение — справка и интерактивный тур по функциям.',
          ],
        },
        {
          id: 'filetree',
          title: 'Проводник файлов',
          summary: 'Навигация, поиск и операции с файлами',
          tourModule: 'filetree',
          body: [
            'Дерево показывает структуру проекта. Клик открывает файл в редакторе. Правый клик — контекстное меню: переименовать, удалить, дублировать, копировать путь.',
            'Строка поиска ищет по именам файлов и содержимому внутри workspace.',
            'Кнопки «Новый файл» и «Новая папка» создают элементы в выбранной директории.',
          ],
          tips: ['Перетаскивание файлов в чат прикрепляет их как контекст для агента.'],
        },
        {
          id: 'editor',
          title: 'Редактор кода',
          summary: 'Monaco Editor с подсветкой и вкладками',
          tourModule: 'editor',
          body: [
            'Каждый открытый файл — отдельная вкладка. Несохранённые изменения отмечены точкой на вкладке.',
            'Ctrl+S сохраняет текущий файл. При закрытии несохранённого файла появится подтверждение.',
            'Когда файл не открыт, редактор показывает подсказки по горячим клавишам.',
          ],
        },
        {
          id: 'settings',
          title: 'Настройки',
          summary: 'Модели, инструменты, темы и хоткеи',
          tourModule: 'settings',
          body: [
            'Откройте «Настройки» кнопкой справа в TitleBar или Ctrl+,.',
            'Раздел «Модели» — провайдеры ИИ (OpenAI, Anthropic, Ollama, OpenRouter и др.), выбор модели, авто-рекомендации.',
            '«Инструменты» — мини-плеер, pentest, терминал, уведомления агента, напоминание о перерыве.',
            '«Темы» — визуальные стили: стандартный Februus, Sakura, KSLV NOH, Кумо но Самурай.',
            '«Хоткеи» — настройка сочетаний клавиш под себя.',
          ],
        },
      ],
    },
    {
      id: 'modes',
      icon: '💬',
      title: 'Режимы агента',
      description: 'Chat · Plan · Build · Pentest',
      sections: [
        {
          id: 'chat-mode',
          title: 'Chat — обсуждение',
          summary: 'Вопросы и идеи без правок файлов',
          tourModule: 'chat',
          body: [
            'Режим Chat предназначен для обсуждения, объяснений и планирования. Агент читает контекст проекта, но не изменяет файлы без переключения в Build.',
            'История чатов сохраняется — можно создавать несколько веток разговора.',
            'Кнопка «→ Build» в чате переключает в режим выполнения согласованного плана.',
          ],
        },
        {
          id: 'plan-mode',
          title: 'Plan — планирование',
          summary: 'Структурированные задачи в markdown',
          tourModule: 'plan',
          body: [
            'В режиме Plan агент формирует пошаговый план в markdown. План отображается в боковой панели Plan.',
            'Каждый шаг можно запустить отдельно или выполнить весь план целиком.',
            'Файл плана обычно хранится в `.februus/plans/` или в корне проекта.',
          ],
        },
        {
          id: 'build-mode',
          title: 'Build — выполнение',
          summary: 'Агент пишет код и запускает команды',
          tourModule: 'build',
          body: [
            'Build — основной рабочий режим. Агент редактирует файлы, запускает терминал, применяет изменения по шагам.',
            'Каждый шаг агента виден в ленте: чтение файла, правка, команда shell, результат.',
            'Кнопка «Стоп» прерывает текущий ход агента.',
          ],
          tips: ['Перед сложной задачей сначала обсудите в Chat, затем переключитесь в Build.'],
        },
        {
          id: 'pentest-mode',
          title: 'Pentest — безопасность',
          summary: 'Offensive security и внешние цели',
          tourModule: 'pentest',
          body: [
            'Режим Pentest активирует специализированные инструменты и промпты для тестирования безопасности.',
            'Pentest Lab — отдельная панель для работы с внешними целями (beta).',
            'Используйте только на системах, где у вас есть явное разрешение.',
          ],
        },
      ],
    },
    {
      id: 'advanced',
      icon: '⚡',
      title: 'Продвинутые функции',
      description: 'Граф, Skills, терминал и горячие клавиши',
      sections: [
        {
          id: 'understand',
          title: 'Граф проекта',
          summary: 'Визуальная карта кодовой базы',
          tourModule: 'understand',
          body: [
            'Граф знаний строится локально без LLM: файлы — узлы, импорты — связи.',
            'Откройте панель «Граф проекта» и нажмите «Сканировать» для первого построения.',
            'Внутри графа доступны режимы: Обзор, Обучение (тур по кодовой базе), Погружение.',
          ],
        },
        {
          id: 'skills',
          title: 'Skills',
          summary: 'Навыки и правила для агента',
          tourModule: 'skills',
          body: [
            'Skills — переиспользуемые инструкции для агента. Откройте панель Ctrl+K.',
            'При первом открытии проекта Februus создаёт базовые skills в `.februus/skills/`.',
            'Rules из `.februus/rules/` всегда включаются в системный промпт.',
          ],
        },
        {
          id: 'terminal',
          title: 'Терминал',
          summary: 'Встроенная консоль',
          tourModule: 'terminal',
          body: [
            'Терминал открывается кнопкой в TitleBar и появляется внизу редактора.',
            'Агент в режиме Build может выполнять команды — вывод виден в терминале.',
            'Поддерживается PowerShell, bash и другие оболочки в зависимости от ОС.',
          ],
        },
        {
          id: 'hotkeys',
          title: 'Горячие клавиши',
          summary: 'Быстрая навигация без мыши',
          tourModule: 'hotkeys',
          body: [
            'Ctrl+B — файлы/проводник',
            'Ctrl+J — чат',
            'Ctrl+, — настройки',
            'Ctrl+K — Skills',
            'Ctrl+Shift+G — граф проекта',
            'Ctrl+N — новый чат',
            'Ctrl+S — сохранить файл',
            'F11 — полноэкранный режим',
          ],
        },
      ],
    },
  ],
  en: [
    {
      id: 'start',
      icon: '🚀',
      title: 'Getting started',
      description: 'First launch, project and basic navigation',
      sections: [
        {
          id: 'welcome',
          title: 'Welcome screen',
          summary: 'Entry point when no project is open',
          tourModule: 'welcome',
          body: [
            'After accepting the policy you land on the Februus welcome screen. Open an existing folder, create a new project from a template, or pick a recent project.',
            'The "New window" button opens a second Februus instance — handy for comparing two projects or chats.',
            'The footer shows a policy summary with a link to the full text.',
          ],
          tips: [
            'Configure an AI provider in Settings before you start — chat needs a model.',
            'Recent projects are saved automatically.',
          ],
        },
        {
          id: 'open-project',
          title: 'Opening a project',
          summary: 'How Februus sees your codebase',
          tourModule: 'open-project',
          body: [
            'Click "Open folder" and select the repository root. Februus builds the file tree and prepares agent context.',
            'On first open, `.februus/` is created with skills, rules and agent memory.',
            'The Home button in the toolbar returns to the welcome screen without deleting files on disk.',
          ],
        },
        {
          id: 'layout',
          title: 'Interface layout',
          summary: 'Three columns: files · editor · chat',
          tourModule: 'layout',
          body: [
            'Left — file tree. Center — code editor with tabs. Right — AI agent chat.',
            'Between editor and chat you may see the Plan panel — tasks from a markdown plan.',
            'All panels can be collapsed via toolbar buttons or hotkeys.',
          ],
        },
      ],
    },
    {
      id: 'interface',
      icon: '🎛️',
      title: 'Toolbar',
      description: 'TitleBar buttons and panel management',
      sections: [
        {
          id: 'titlebar',
          title: 'Top bar',
          summary: 'Quick access to every app zone',
          tourModule: 'titlebar',
          body: [
            'Files panel (Ctrl+B) — show/hide project tree on the left.',
            'Plan — task list between editor and chat.',
            'Chat (Ctrl+J) — show/hide the agent panel.',
            'Pentest Lab — external targets and offensive security (beta).',
            'Project graph (Ctrl+Shift+G) — visual codebase map.',
            'Terminal — built-in console below the editor.',
            'Tutorial — help and interactive feature tour.',
          ],
        },
        {
          id: 'filetree',
          title: 'File explorer',
          summary: 'Navigation, search and file operations',
          tourModule: 'filetree',
          body: [
            'The tree shows project structure. Click opens a file. Right-click — rename, delete, duplicate, copy path.',
            'Search finds file names and workspace content.',
            'New file/folder buttons create items in the selected directory.',
          ],
          tips: ['Drag files into chat to attach them as agent context.'],
        },
        {
          id: 'editor',
          title: 'Code editor',
          summary: 'Monaco Editor with tabs',
          tourModule: 'editor',
          body: [
            'Each open file is a tab. Unsaved changes show a dot on the tab.',
            'Ctrl+S saves the current file.',
            'When no file is open, the editor shows shortcut hints.',
          ],
        },
        {
          id: 'settings',
          title: 'Settings',
          summary: 'Models, tools, themes and hotkeys',
          tourModule: 'settings',
          body: [
            'Open Settings via the TitleBar button or Ctrl+,.',
            'Models — AI providers, model picker, auto recommendations.',
            'Tools — mini player, pentest, terminal, agent notifications, break reminder.',
            'Themes — Februus default, Sakura, KSLV NOH, Kumo no Samurai.',
            'Hotkeys — customize key bindings.',
          ],
        },
      ],
    },
    {
      id: 'modes',
      icon: '💬',
      title: 'Agent modes',
      description: 'Chat · Plan · Build · Pentest',
      sections: [
        {
          id: 'chat-mode',
          title: 'Chat — discussion',
          summary: 'Questions and ideas without file edits',
          tourModule: 'chat',
          body: [
            'Chat mode is for discussion and planning. The agent reads project context but does not edit files until you switch to Build.',
            'Chat history is preserved — multiple conversation threads.',
            'The "→ Build" button switches to execution mode.',
          ],
        },
        {
          id: 'plan-mode',
          title: 'Plan — planning',
          summary: 'Structured tasks in markdown',
          tourModule: 'plan',
          body: [
            'In Plan mode the agent creates a step-by-step markdown plan shown in the Plan sidebar.',
            'Run individual steps or the entire plan.',
            'Plan files usually live in `.februus/plans/` or project root.',
          ],
        },
        {
          id: 'build-mode',
          title: 'Build — execution',
          summary: 'Agent writes code and runs commands',
          tourModule: 'build',
          body: [
            'Build is the main work mode. The agent edits files, runs terminal commands, applies changes step by step.',
            'Each agent step is visible: read file, edit, shell command, result.',
            'Stop button aborts the current agent turn.',
          ],
          tips: ['Discuss in Chat first, then switch to Build for complex tasks.'],
        },
        {
          id: 'pentest-mode',
          title: 'Pentest — security',
          summary: 'Offensive security and external targets',
          tourModule: 'pentest',
          body: [
            'Pentest mode activates specialized tools and prompts.',
            'Pentest Lab is a separate panel for external targets (beta).',
            'Use only on systems you are authorized to test.',
          ],
        },
      ],
    },
    {
      id: 'advanced',
      icon: '⚡',
      title: 'Advanced features',
      description: 'Graph, Skills, terminal and hotkeys',
      sections: [
        {
          id: 'understand',
          title: 'Project graph',
          summary: 'Visual codebase map',
          tourModule: 'understand',
          body: [
            'Knowledge graph is built locally without LLM: files as nodes, imports as edges.',
            'Open the graph panel and click Scan for the first build.',
            'Inside: Overview, Learning (codebase tour), Immersion modes.',
          ],
        },
        {
          id: 'skills',
          title: 'Skills',
          summary: 'Agent skills and rules',
          tourModule: 'skills',
          body: [
            'Skills are reusable agent instructions. Open the panel with Ctrl+K.',
            'On first project open Februus creates base skills in `.februus/skills/`.',
            'Rules from `.februus/rules/` are always injected into the system prompt.',
          ],
        },
        {
          id: 'terminal',
          title: 'Terminal',
          summary: 'Built-in console',
          tourModule: 'terminal',
          body: [
            'Terminal opens via TitleBar and appears below the editor.',
            'Build mode agent can run commands — output appears in the terminal.',
            'PowerShell, bash and other shells depending on OS.',
          ],
        },
        {
          id: 'hotkeys',
          title: 'Hotkeys',
          summary: 'Fast navigation without mouse',
          tourModule: 'hotkeys',
          body: [
            'Ctrl+B — files/explorer',
            'Ctrl+J — chat',
            'Ctrl+, — settings',
            'Ctrl+K — Skills',
            'Ctrl+Shift+G — project graph',
            'Ctrl+N — new chat',
            'Ctrl+S — save file',
            'F11 — fullscreen',
          ],
        },
      ],
    },
  ],
}

export function getGuideCategories(lang: Language): GuideCategory[] {
  return GUIDE[lang] ?? GUIDE.ru
}

export function findSectionByTourModule(
  lang: Language,
  moduleId: string,
): GuideSection | undefined {
  for (const cat of getGuideCategories(lang)) {
    const section = cat.sections.find((s) => s.tourModule === moduleId)
    if (section) return section
  }
  return undefined
}
