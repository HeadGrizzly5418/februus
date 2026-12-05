/**
 * Квесты Februus — мини-задачи для новичков, с XP и подсказками.
 * Каждый квест имеет:
 *   - id, title, описание
 *   - difficulty (easy/medium/hard)
 *   - xpReward
 *   - recommendedProvider (например 'februus' — наш прокси с двумя готовыми моделями)
 *   - recommendedModel ('februus-pro' | 'februus-fast')
 *   - steps: что юзер делает
 *   - detect: какое событие в store означает завершение
 *   - tips: подсказки по ходу
 */

export type QuestDifficulty = 'easy' | 'medium' | 'hard' | 'epic'

export type QuestEvent =
  | { kind: 'project-opened' }
  | { kind: 'file-created'; pathMatch?: RegExp }
  | { kind: 'agent-task-finished'; minSteps?: number }
  | { kind: 'mode-used'; mode: 'chat' | 'plan' | 'build' | 'pentest' }
  | { kind: 'provider-configured' }
  | { kind: 'tutorial-completed' }
  | { kind: 'manual'; questId: string }

export interface Quest {
  id: string
  icon: string
  title: string
  description: string
  difficulty: QuestDifficulty
  xpReward: number
  category: 'onboarding' | 'create' | 'learn' | 'security'
  /** Провайдер, который рекомендуем для этого квеста (например, Februus с двумя готовыми моделями). */
  recommendedProvider?: {
    providerId: 'februus' | 'zen' | 'go' | 'ollama' | 'openai' | 'anthropic'
    model: string
    reason: string
  }
  steps: string[]
  tips: string[]
  /** Событие, которое засчитывает квест завершённым. */
  detect: QuestEvent
}

export const QUESTS: Quest[] = [
  {
    id: 'first-project',
    icon: '📁',
    title: 'Открой свой первый проект',
    description: 'Любая папка на диске — отличная стартовая точка. Februus проиндексирует файлы и подготовит контекст.',
    difficulty: 'easy',
    xpReward: 20,
    category: 'onboarding',
    steps: [
      'Нажми кнопку «Открыть папку» на экране приветствия',
      'Или в шапке слева — иконка папки',
      'Выбери корень репозитория или любую папку с кодом',
    ],
    tips: [
      'Можно выбрать пустую папку — Februus всё равно работает',
      'Ctrl+B — быстро показать/скрыть проводник',
    ],
    detect: { kind: 'project-opened' },
  },
  {
    id: 'pick-februus',
    icon: '✨',
    title: 'Подключи Februus-провайдер',
    description: 'Наш прокси с двумя готовыми моделями: Februus Pro (сложные задачи) и Februus Fast (быстрые ответы).',
    difficulty: 'easy',
    xpReward: 30,
    category: 'onboarding',
    recommendedProvider: {
      providerId: 'februus',
      model: 'februus-pro',
      reason: 'Уже настроен — работает через твой Gateway. Качество: high. Скорость: средняя.',
    },
    steps: [
      'Открой Настройки (Ctrl+,) → Провайдеры ИИ',
      'В списке найди «Februus»',
      'Убедись, что выбрана модель «februus-pro» или «februus-fast»',
      'Закрой настройки и вернись в чат',
    ],
    tips: [
      'Februus Pro — для сложных задач (план, рефакторинг)',
      'Februus Fast — для простых вопросов и быстрых правок',
      'Если ключ не настроен на сервере — попроси админа добавить OpenAI API key в /admin',
    ],
    detect: { kind: 'provider-configured' },
  },
  {
    id: 'first-chat',
    icon: '💬',
    title: 'Задай первый вопрос',
    description: 'Просто напиши агенту что-нибудь — это Chat-режим, без правок файлов. Узнай что умеет Februus.',
    difficulty: 'easy',
    xpReward: 15,
    category: 'onboarding',
    recommendedProvider: {
      providerId: 'februus',
      model: 'februus-fast',
      reason: 'Для простого вопроса Fast будет достаточно и быстрее.',
    },
    steps: [
      'Перейди в чат (Ctrl+J)',
      'В режиме Chat спроси: «Что ты умеешь?»',
      'Дождись ответа и прочитай',
    ],
    tips: [
      'Chat-режим не редактирует файлы — безопасно экспериментировать',
      'Можно перетаскивать файлы в поле ввода как контекст',
    ],
    detect: { kind: 'mode-used', mode: 'chat' },
  },
  {
    id: 'first-build',
    icon: '🚀',
    title: 'Создай простой сайт',
    description: 'Включи Build-режим и попроси агента сделать одностраничный сайт-визитку. Прокси Februus сам напишет HTML/CSS/JS.',
    difficulty: 'medium',
    xpReward: 80,
    category: 'create',
    recommendedProvider: {
      providerId: 'februus',
      model: 'februus-pro',
      reason: 'Для генерации кода нужен Pro — он пишет аккуратнее и следует стилю.',
    },
    steps: [
      'Открой пустую папку (или создай новую)',
      'Переключись в режим Build',
      'Напиши: «Создай одностраничный сайт-визитку: имя, описание, 3 проекта, контакты. Стек: HTML + CSS. Дизайн — минималистичный, тёмная тема.»',
      'Дождись, пока агент создаст файлы',
      'Открой index.html в браузере (Run → npm install? нет, это статика)',
    ],
    tips: [
      'Если агент зацикливается на list_files — нажми «Stop» и уточни задачу',
      'Для статики без сервера: создай index.html в корне проекта',
      'Можно попросить адаптивный дизайн: «сделай mobile-friendly»',
    ],
    detect: { kind: 'file-created', pathMatch: /\.html?$/i },
  },
  {
    id: 'telegram-clone',
    icon: '✈️',
    title: 'Telegram-клон на Electron',
    description: 'Эпический квест: десктопное приложение с регистрацией, чатами в реальном времени. Прокси-провайдер Februus справится.',
    difficulty: 'epic',
    xpReward: 500,
    category: 'create',
    recommendedProvider: {
      providerId: 'februus',
      model: 'februus-pro',
      reason: 'Pro + многораундовый агент. Fast может не хватить на архитектуру.',
    },
    steps: [
      'Создай пустую папку tg-clone/',
      'Открой её в Februus',
      'В Build-режиме напиши: «Создай полноценный тг клон чтобы запускался как приложение, по дизайну точная копия, авторизацию сделай и регистрацию, чаты и т.п. и т.д.»',
      'Агент составит план → подтверди → выполни шаги',
      'Запусти npm install && npm run dev — увидишь окно Electron',
    ],
    tips: [
      'Большие проекты лучше делать в Plan-режиме: сначала план, потом шаги',
      '«Run all» запускает все шаги, но «Run» по одному — надёжнее',
      'Если Februs застрял на каком-то шаге — смени модель на Pro и попроси продолжить',
      'Для Electron может потребоваться Node 20+ и electron-builder',
    ],
    detect: { kind: 'file-created', pathMatch: /electron\.(main|ts)|main\.ts|main\.js/i },
  },
  {
    id: 'pentest-audit',
    icon: '🛡️',
    title: 'Проведи аудит безопасности',
    description: 'Включи Pentest-режим и попроси Februus найти уязвимости в твоём проекте по OWASP Top 10.',
    difficulty: 'hard',
    xpReward: 200,
    category: 'security',
    recommendedProvider: {
      providerId: 'februus',
      model: 'februus-pro',
      reason: 'Security-аудит требует глубокого анализа — Pro обязателен.',
    },
    steps: [
      'Открой свой проект (любой, где есть код)',
      'Переключись в режим Pentest',
      'Напиши: «Проведи аудит по OWASP Top 10. Ищи SQL-инъекции, XSS, хардкод-секреты, небезопасную десериализацию.»',
      'Получи отчёт с severity и рекомендациями',
    ],
    tips: [
      'Pentest может читать ВСЕ файлы в проекте — будь осторожен с приватными данными',
      'Только авторизованные цели — тестирование чужого софта без разрешения = преступление',
      'Результат — в чате, можно экспортировать',
    ],
    detect: { kind: 'mode-used', mode: 'pentest' },
  },
  {
    id: 'tutorial-master',
    icon: '🎓',
    title: 'Пройди вводный тур',
    description: 'Полный интерактивный тур по Februus — 16 шагов с подсветкой элементов. Открывается через 🎓 в шапке.',
    difficulty: 'easy',
    xpReward: 50,
    category: 'learn',
    steps: [
      'Нажми 🎓 в шапке',
      'Нажми «Пройти тур»',
      'Пройди все 16 шагов (можно пропускать)',
    ],
    tips: [
      'Тур можно прервать в любой момент и продолжить позже',
      'Полная справка — в окне «Обучение → Справка»',
    ],
    detect: { kind: 'tutorial-completed' },
  },
  {
    id: 'mode-master',
    icon: '🎯',
    title: 'Испытай все 4 режима',
    description: 'Chat · Plan · Build · Pentest — каждый режим для своей задачи. Попробуй все.',
    difficulty: 'medium',
    xpReward: 100,
    category: 'learn',
    steps: [
      'Chat — задай любой вопрос',
      'Plan — попроси исследовать проект и составить план',
      'Build — попроси создать/изменить файл',
      'Pentest — попроси найти уязвимости',
    ],
    tips: [
      'Переключатель режимов — в шапке чата',
      'Каждый режим меняет поведение агента и набор инструментов',
    ],
    detect: { kind: 'mode-used', mode: 'pentest' },
  },
]

/** Суммарный возможный XP за все квесты. */
export const TOTAL_XP = QUESTS.reduce((sum, q) => sum + q.xpReward, 0)

/** XP за уровень — формула: 100 * 1.5^level. */
export function xpForLevel(level: number): number {
  return Math.floor(100 * Math.pow(1.5, level - 1))
}

/** Возвращает title уровня по его номеру. */
export function levelTitle(level: number): string {
  if (level <= 1) return 'Новичок'
  if (level <= 3) return 'Ученик'
  if (level <= 6) return 'Практик'
  if (level <= 10) return 'Архитектор'
  if (level <= 15) return 'Мастер'
  if (level <= 25) return 'Гуру'
  return 'Легенда Februus'
}
