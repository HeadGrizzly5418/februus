/**
 * Шаги интерактивного тура Februus.
 * `target` — CSS-селектор [data-tutorial="…"] для подсветки элемента.
 */

import type { Language } from './i18n'

export interface TutorialStep {
  id: string
  module: string
  /** Селектор элемента для spotlight; null — центрированная карточка. */
  target: string | null
  title: Record<Language, string>
  body: Record<Language, string>
  hint?: Record<Language, string>
  /** Пропустить шаг, если проект не открыт. */
  requiresProject?: boolean
  /** Показывать только на экране приветствия (без открытого проекта). */
  requiresNoProject?: boolean
  /** Перед показом — подготовить UI (раскрыть панель и т.д.). */
  prepare?: 'ensure-panels' | 'ensure-chat' | 'ensure-files' | 'ensure-plan'
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'intro',
    module: 'welcome',
    target: null,
    title: {
      ru: 'Добро пожаловать в Februus',
      en: 'Welcome to Februus',
    },
    body: {
      ru: 'Februus — локальный AI-редактор с агентом, планировщиком и графом проекта. Сейчас мы кратко покажем, где что находится. Можно прервать в любой момент — вкладка «Обучение» всегда доступна.',
      en: 'Februus is a local AI editor with an agent, planner and project graph. We will briefly show where everything lives. You can stop anytime — the Tutorial tab is always available.',
    },
    hint: {
      ru: 'Используйте «Далее» для перехода или «Пропустить тур» для выхода.',
      en: 'Use Next to continue or Skip tour to exit.',
    },
  },
  {
    id: 'titlebar-files',
    module: 'titlebar',
    target: '[data-tutorial="files-btn"]',
    title: { ru: 'Панель файлов', en: 'Files panel' },
    body: {
      ru: 'Кнопка с иконкой папки слева — проводник проекта. Ctrl+B быстро показывает или скрывает дерево файлов.',
      en: 'The folder icon toggles the project explorer. Ctrl+B quickly shows or hides the file tree.',
    },
  },
  {
    id: 'titlebar-plan',
    module: 'titlebar',
    target: '[data-tutorial="plan-btn"]',
    title: { ru: 'Панель Plan', en: 'Plan panel' },
    body: {
      ru: 'Список задач из markdown-плана агента. Появляется между редактором и чатом, когда план активен.',
      en: 'Task list from the agent markdown plan. Appears between editor and chat when a plan is active.',
    },
    requiresProject: true,
  },
  {
    id: 'titlebar-chat',
    module: 'titlebar',
    target: '[data-tutorial="chat-btn"]',
    title: { ru: 'Панель чата', en: 'Chat panel' },
    body: {
      ru: 'Правая колонка — диалог с ИИ-агентом. Ctrl+J переключает видимость. Здесь выбираете режим: Chat, Plan, Build, Pentest.',
      en: 'The right column is the AI agent chat. Ctrl+J toggles visibility. Pick the mode here: Chat, Plan, Build, Pentest.',
    },
  },
  {
    id: 'titlebar-pentest',
    module: 'titlebar',
    target: '[data-tutorial="pentest-btn"]',
    title: { ru: 'Pentest Lab', en: 'Pentest Lab' },
    body: {
      ru: 'Лаборатория offensive security для внешних целей (beta). Только с явным разрешением на тестирование.',
      en: 'Offensive security lab for external targets (beta). Authorized testing only.',
    },
  },
  {
    id: 'titlebar-understand',
    module: 'understand',
    target: '[data-tutorial="understand-btn"]',
    title: { ru: 'Граф проекта', en: 'Project graph' },
    body: {
      ru: 'Визуальная карта кодовой базы: файлы, связи, тур по проекту. Ctrl+Shift+G — быстрый доступ.',
      en: 'Visual codebase map: files, links, project tour. Ctrl+Shift+G for quick access.',
    },
    requiresProject: true,
  },
  {
    id: 'titlebar-terminal',
    module: 'terminal',
    target: '[data-tutorial="terminal-btn"]',
    title: { ru: 'Терминал', en: 'Terminal' },
    body: {
      ru: 'Встроенная консоль внизу редактора. Агент в Build-режиме выполняет команды — вывод здесь.',
      en: 'Built-in console below the editor. Build mode agent runs commands here.',
    },
    requiresProject: true,
  },
  {
    id: 'titlebar-tutorial',
    module: 'titlebar',
    target: '[data-tutorial="tutorial-btn"]',
    title: { ru: 'Вкладка «Обучение»', en: 'Tutorial tab' },
    body: {
      ru: 'Всегда доступна: справка в отдельном окне, повтор тура, продолжение с места остановки.',
      en: 'Always available: help in a separate window, replay tour, resume where you left off.',
    },
  },
  {
    id: 'titlebar-settings',
    module: 'settings',
    target: '[data-tutorial="settings-btn"]',
    title: { ru: 'Настройки', en: 'Settings' },
    body: {
      ru: 'Провайдеры ИИ, темы, хоткеи, инструменты. Ctrl+, — быстрый доступ. Настройте модель перед первым чатом.',
      en: 'AI providers, themes, hotkeys, tools. Ctrl+, for quick access. Configure a model before your first chat.',
    },
  },
  {
    id: 'welcome-screen',
    module: 'open-project',
    target: '[data-tutorial="welcome-open"]',
    title: { ru: 'Открытие проекта', en: 'Open a project' },
    body: {
      ru: 'Нажмите «Открыть папку» и выберите корень репозитория. Februus подготовит дерево файлов и контекст агента.',
      en: 'Click "Open folder" and select the repository root. Februus prepares the file tree and agent context.',
    },
    requiresNoProject: true,
  },
  {
    id: 'file-tree',
    module: 'filetree',
    target: '[data-tutorial="file-tree"]',
    title: { ru: 'Проводник файлов', en: 'File explorer' },
    body: {
      ru: 'Навигация по проекту. Клик — открыть файл. Правый клик — переименовать, удалить, дублировать. Поиск по workspace.',
      en: 'Project navigation. Click to open. Right-click to rename, delete, duplicate. Workspace search.',
    },
    requiresProject: true,
    prepare: 'ensure-files',
  },
  {
    id: 'editor',
    module: 'editor',
    target: '[data-tutorial="editor"]',
    title: { ru: 'Редактор', en: 'Editor' },
    body: {
      ru: 'Monaco Editor с подсветкой синтаксиса. Вкладки для открытых файлов. Ctrl+S — сохранить.',
      en: 'Monaco Editor with syntax highlighting. Tabs for open files. Ctrl+S to save.',
    },
    requiresProject: true,
  },
  {
    id: 'chat-pane',
    module: 'chat',
    target: '[data-tutorial="chat-pane"]',
    title: { ru: 'Панель чата', en: 'Chat panel' },
    body: {
      ru: 'Здесь диалог с ИИ-агентом: история чатов, выбор модели, ввод сообщений. Перетаскивайте файлы в поле ввода как контекст.',
      en: 'AI agent dialog lives here: chat history, model picker, message input. Drag files into the input as context.',
    },
    requiresProject: true,
    prepare: 'ensure-chat',
  },
  {
    id: 'mode-switcher',
    module: 'chat',
    target: '[data-tutorial="mode-switcher"]',
    title: { ru: 'Режимы: Chat · Plan · Build · Pentest', en: 'Modes: Chat · Plan · Build · Pentest' },
    body: {
      ru: 'Chat — обсуждение без правок. Plan — markdown-план задач. Build — агент пишет код и запускает команды. Pentest — security (только с разрешением).',
      en: 'Chat — discussion without edits. Plan — markdown task plan. Build — agent writes code and runs commands. Pentest — security (authorized only).',
    },
    requiresProject: true,
    prepare: 'ensure-chat',
  },
  {
    id: 'skills-btn',
    module: 'skills',
    target: '[data-tutorial="skills-btn"]',
    title: { ru: 'Skills', en: 'Skills' },
    body: {
      ru: 'Навыки агента — переиспользуемые инструкции. Кнопка в шапке чата или Ctrl+K. При первом открытии проекта создаются в `.februus/skills/`.',
      en: 'Agent skills — reusable instructions. Button in chat header or Ctrl+K. Created in `.februus/skills/` on first project open.',
    },
    requiresProject: true,
    prepare: 'ensure-chat',
  },
  {
    id: 'plan-sidebar',
    module: 'plan',
    target: '[data-tutorial="plan-sidebar"]',
    title: { ru: 'Панель Plan', en: 'Plan sidebar' },
    body: {
      ru: 'Задачи из плана агента. Запускайте шаги по одному или весь план целиком кнопкой «Выполнить всё».',
      en: 'Tasks from the agent plan. Run steps one by one or the entire plan with Run all.',
    },
    requiresProject: true,
    prepare: 'ensure-plan',
  },
  {
    id: 'finish',
    module: 'welcome',
    target: null,
    title: { ru: 'Готово!', en: 'All set!' },
    body: {
      ru: 'Базовый тур завершён. Полное руководство — в окне справки (кнопка «Обучение» → «Справка»). Удачной работы с Februus!',
      en: 'Basic tour complete. Full guide is in the help window (Tutorial → Guide). Happy coding with Februus!',
    },
    hint: {
      ru: 'Откройте проект и настройте провайдера в «Настройки», если ещё не сделали.',
      en: 'Open a project and configure a provider in Settings if you have not yet.',
    },
  },
]

export function getStepsForModule(moduleId: string, hasProject: boolean): TutorialStep[] {
  return getActiveSteps(hasProject, moduleId)
}

export function getActiveSteps(hasProject: boolean, moduleOnly?: string): TutorialStep[] {
  let steps = TUTORIAL_STEPS.filter((s) => {
    if (s.requiresProject && !hasProject) return false
    if (s.requiresNoProject && hasProject) return false
    return true
  })
  if (moduleOnly) {
    steps = steps.filter((s) => s.module === moduleOnly)
  }
  return steps
}

/** @deprecated Use getActiveSteps */
export function getFilteredSteps(hasProject: boolean): TutorialStep[] {
  return getActiveSteps(hasProject)
}

export function getStepIndexById(stepId: string): number {
  return TUTORIAL_STEPS.findIndex((s) => s.id === stepId)
}

export function getFirstStepIndexForModule(moduleId: string, hasProject: boolean): number {
  const moduleSteps = getActiveSteps(hasProject, moduleId)
  const first = moduleSteps[0]
  if (!first) return 0
  return TUTORIAL_STEPS.findIndex((s) => s.id === first.id)
}
