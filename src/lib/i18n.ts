/**
 * i18n — простая словарная локализация для UI.
 *
 * Поддержка двух языков: `ru` (по умолчанию) и `en`. Хранится в
 * localStorage под ключом `februus-lang-v1`, читается синхронно при первой
 * загрузке модуля. Смена языка через `setLanguage()` пушит событие в
 * подписчиков (используется `useLanguage` hook), чтобы React-компоненты
 * перерисовались без перезапуска приложения.
 *
 * API:
 *   - `t(key)`           — get the translation for the active language.
 *   - `setLanguage(lang)` — switch globally + persist.
 *   - `getLanguage()`    — current language id.
 *   - `useLanguage()`    — React hook returning [lang, setLang]. Подписан
 *                          на смену языка через CustomEvent.
 *
 * Инвариант: ключ должен существовать в обоих словарях. Если не существует
 * в `en` — fallback на `ru` (чтобы новые ключи никогда не показывали
 * пользователю «undefined»).
 */

export type Language = 'ru' | 'en'

export const SUPPORTED_LANGUAGES: ReadonlyArray<{ id: Language; label: string; nativeLabel: string }> = [
  { id: 'ru', label: 'Russian', nativeLabel: 'Русский' },
  { id: 'en', label: 'English', nativeLabel: 'English' },
]

const LS_KEY = 'februus-lang-v1'
const EVENT_NAME = 'februus:lang-changed'

// ---------------------------------------------------------------------------
// Dictionaries
// ---------------------------------------------------------------------------

/**
 * Полный список ключей. Добавляем новые по мере локализации UI. Тип
 * нужно держать узким, чтобы tsc ругался при опечатке в `t('...')`.
 */
export type TranslationKey =
  // Settings — общее
  | 'settings.title'
  | 'settings.close'
  | 'settings.section.models'
  | 'settings.section.tools'
  | 'settings.section.themes'
  | 'settings.section.hotkeys'
  | 'settings.section.language'
  | 'settings.section.orchestrator'
  | 'settings.language.label'
  | 'settings.language.hint'
  | 'settings.openLabel'
  // TitleBar
  | 'titlebar.files'
  | 'titlebar.chat'
  | 'titlebar.openFolder'
  | 'titlebar.newWindow'
  | 'titlebar.updates'
  | 'titlebar.about'
  | 'titlebar.openProjectHint'
  | 'titlebar.understand'
  | 'titlebar.tutorial'
  // Tutorial
  | 'tutorial.consent.title'
  | 'tutorial.consent.start'
  | 'tutorial.consent.skip'
  | 'tutorial.consent.hint'
  | 'tutorial.hub.title'
  | 'tutorial.hub.subtitle'
  | 'tutorial.hub.startTour'
  | 'tutorial.hub.startTourHint'
  | 'tutorial.hub.resume'
  | 'tutorial.hub.resumeHint'
  | 'tutorial.hub.openGuide'
  | 'tutorial.hub.openGuideHint'
  | 'tutorial.hub.categories'
  | 'tutorial.hub.read'
  | 'tutorial.hub.readHint'
  | 'tutorial.hub.show'
  | 'tutorial.hub.showHint'
  | 'tutorial.hub.progress'
  | 'tutorial.hub.progressDone'
  // Understand panel
  | 'understand.title'
  | 'understand.noProject'
  | 'understand.close'
  | 'understand.refresh'
  | 'understand.noGraph'
  | 'understand.scanTitle'
  | 'understand.scanDesc'
  | 'understand.scanButton'
  | 'understand.scanning'
  | 'understand.rescanTitle'
  | 'understand.graphUpdated'
  | 'understand.loadFailed'
  // ChatPane / picker
  | 'chat.history'
  | 'chat.newChat'
  | 'chat.send'
  | 'chat.stop'
  | 'chat.clearAll'
  | 'chat.clearAllConfirm'
  | 'chat.empty'
  | 'chat.executeInBuild'
  | 'chat.executeInBuild.hint'
  | 'chat.providerPicker.placeholder'
  | 'chat.providerPicker.configured'
  | 'chat.providerPicker.recommendations'
  | 'chat.providerPicker.applyBest'
  | 'chat.providerPicker.applyBestHint'
  | 'chat.providerPicker.ollamaSection'
  | 'chat.providerPicker.refresh'
  | 'chat.providerPicker.scanning'
  | 'chat.providerPicker.ollamaUnavailable'
  | 'chat.providerPicker.runOllama'
  | 'chat.providerPicker.noModelsInstalled'
  | 'chat.providerPicker.noModelsHint'
  | 'chat.providerPicker.visionTooltip'
  | 'chat.providerPicker.autoOn'
  | 'chat.providerPicker.autoOff'
  | 'chat.providerPicker.autoLabel'
  | 'chat.providerPicker.bestPick'
  // Modes
  | 'mode.chat.label'
  | 'mode.chat.hint'
  | 'mode.plan.label'
  | 'mode.plan.hint'
  | 'mode.build.label'
  | 'mode.build.hint'
  | 'mode.pentest.label'
  | 'mode.pentest.hint'
  // Recommender badges
  | 'recommend.badge.local'
  | 'recommend.badge.free'
  | 'recommend.badge.cheap'
  | 'recommend.badge.vision'
  | 'recommend.badge.coder'
  | 'recommend.badge.fast'
  | 'recommend.badge.frontier'
  // Misc
  | 'common.cancel'
  | 'common.save'
  | 'common.delete'
  | 'common.add'
  | 'common.edit'
  | 'common.reset'
  | 'common.yes'
  | 'common.no'
  | 'common.close'
  | 'common.open'
  | 'common.back'
  | 'common.refresh'
  | 'common.loading'
  | 'common.copy'
  | 'common.copied'
  // FileTree
  | 'filetree.title'
  | 'filetree.searchPlaceholder'
  | 'filetree.openProject'
  | 'filetree.refresh'
  | 'filetree.collapse'
  | 'filetree.newFile'
  | 'filetree.newFolder'
  | 'filetree.rename'
  | 'filetree.duplicate'
  | 'filetree.copyPath'
  | 'filetree.deleteConfirm'
  | 'filetree.deleteFile'
  | 'filetree.empty'
  // Editor
  | 'editor.title'
  | 'editor.unsaved'
  | 'editor.welcome.pickFile'
  | 'editor.welcome.noFile'
  | 'editor.welcome.shortcuts'
  | 'editor.welcome.row.chat'
  | 'editor.welcome.row.sidebar'
  | 'editor.welcome.row.newChat'
  | 'editor.welcome.row.save'
  | 'editor.welcome.row.skills'
  | 'editor.welcome.row.settings'
  | 'editor.welcome.row.fullscreen'
  | 'editor.welcome.row.stop'
  | 'editor.welcome.row.playPause'
  | 'welcome.tagline'
  | 'welcome.openFolder'
  | 'welcome.newProject'
  | 'welcome.recent'
  | 'welcome.noRecent'
  | 'welcome.removeRecent'
  | 'welcome.newWindow'
  | 'welcome.settings'
  | 'welcome.hint'
  | 'welcome.home'
  | 'legal.title'
  | 'legal.subtitle'
  | 'legal.checkbox'
  | 'legal.accept'
  | 'legal.decline'
  | 'legal.close'
  | 'legal.welcomeTitle'
  | 'legal.welcomeSummary'
  | 'legal.openFull'
  | 'agentNotify.enabled'
  | 'agentNotify.desc'
  | 'agentNotify.unfocusedOnly'
  | 'agentNotify.sound'
  // Plan sidebar
  | 'plan.title'
  | 'plan.refresh'
  | 'plan.close'
  | 'plan.empty.noProject'
  | 'plan.empty.noProjectHint'
  | 'plan.empty.noPlans'
  | 'plan.empty.noPlansHint'
  | 'plan.empty.loading'
  | 'plan.runStep'
  | 'plan.runAll'
  | 'plan.runAllConfirm'
  | 'plan.runAllAccept'
  | 'plan.runAllCancel'
  | 'plan.allDone'
  | 'plan.fileEmpty'
  | 'plan.footer'
  // Mb audio player
  | 'mb.welcome.title'
  | 'mb.welcome.body'
  | 'mb.welcome.hint'
  | 'mb.welcome.decline'
  | 'mb.welcome.accept'
  | 'mb.player.collapse'
  | 'mb.player.expand'
  | 'mb.player.close'
  // System mini player
  | 'mini.collapse'
  | 'mini.expand'
  | 'mini.disable'
  | 'mini.title'
  | 'mini.empty'
  // Chat extras
  | 'chat.changesSummary'
  | 'chat.clearCurrent'
  | 'chat.clearCurrentConfirm'
  | 'chat.placeholder.ask'
  | 'chat.placeholder.plan'
  | 'chat.placeholder.code'
  | 'chat.placeholder.agent'
  // Cost meter
  | 'cost.title'
  | 'cost.total'
  | 'cost.tokens'
  | 'cost.reset'
  | 'cost.empty'
  | 'cost.errors'
  | 'cost.note'

const DICT: Record<Language, Record<TranslationKey, string>> = {
  ru: {
    'settings.title': 'Настройки',
    'settings.close': 'Закрыть',
    'settings.section.models': 'Модели',
    'settings.section.tools': 'Инструменты',
    'settings.section.themes': 'Темы',
    'settings.section.hotkeys': 'Хоткеи',
    'settings.section.language': 'Язык',
    'settings.section.orchestrator': 'Оркестратор',
    'settings.language.label': 'Язык интерфейса',
    'settings.language.hint': 'Меняет надписи в меню, кнопках и подсказках. По умолчанию — русский.',
    'settings.openLabel': 'Настройки',

    'titlebar.files': 'Файлы (Ctrl+B)',
    'titlebar.chat': 'Чат (Ctrl+J)',
    'titlebar.openFolder': 'Открыть папку проекта',
    'titlebar.newWindow': 'Новое окно',
    'titlebar.updates': 'Обновления',
    'titlebar.about': 'О проекте',
    'titlebar.openProjectHint': 'Откройте проект, чтобы начать',
    'titlebar.understand': 'Граф проекта (Ctrl+Shift+G)',
    'titlebar.tutorial': 'Обучение — справка и интерактивный тур',
    'tutorial.consent.title': 'Пройти обучение?',
    'tutorial.consent.start': 'Начать обучение',
    'tutorial.consent.skip': 'Пропустить',
    'tutorial.consent.hint': 'Вкладка «Обучение» в панели инструментов всегда доступна.',
    'tutorial.hub.title': 'Обучение',
    'tutorial.hub.subtitle': 'Справка, интерактивный тур и категории функций',
    'tutorial.hub.startTour': 'Интерактивный тур',
    'tutorial.hub.startTourHint': 'Подсветка элементов интерфейса с пошаговыми подсказками',
    'tutorial.hub.resume': 'Продолжить',
    'tutorial.hub.resumeHint': 'Вернуться к месту, где остановились',
    'tutorial.hub.openGuide': 'Полная справка',
    'tutorial.hub.openGuideHint': 'Отдельное окно с руководством по всем функциям',
    'tutorial.hub.categories': 'Категории',
    'tutorial.hub.read': 'Читать',
    'tutorial.hub.readHint': 'Открыть этот раздел в окне справки',
    'tutorial.hub.show': 'Показать',
    'tutorial.hub.showHint': 'Интерактивный тур по этой теме',
    'tutorial.hub.progress': 'Пройдено {done} из {total}',
    'tutorial.hub.progressDone': 'Тур пройден полностью',
    'understand.title': 'Граф проекта',
    'understand.noProject': 'Откройте папку проекта, чтобы просмотреть граф. Нажмите «Сканировать проект» или запустите /understand в чате.',
    'understand.close': 'Закрыть',
    'understand.refresh': 'Обновить граф',
    'understand.noGraph': 'Граф не найден. Нажмите «Сканировать проект» или запустите /understand в чате.',
    'understand.scanTitle': 'Граф знаний ещё не построен',
    'understand.scanDesc': 'Februus просканирует исходники (.cs, .gd, .ts, .cpp и др.) и построит структурный граф: файлы как узлы, импорты как связи. Unity/Godot/Unreal — при открытии корня проекта. Без LLM, локально.',
    'understand.scanButton': 'Сканировать проект',
    'understand.scanning': 'Сканирую проект…',
    'understand.rescanTitle': 'Пересканировать проект',
    'understand.graphUpdated': 'Граф обновлён',
    'understand.loadFailed': 'Не удалось загрузить граф знаний',

    'chat.history': 'История',
    'chat.newChat': 'Новый чат',
    'chat.send': 'Отправить',
    'chat.stop': 'Остановить',
    'chat.clearAll': 'Очистить всё',
    'chat.clearAllConfirm': 'Удалить ВСЮ историю чатов? Это действие нельзя отменить.',
    'chat.empty': 'Пока нет чатов',
    'chat.executeInBuild': '→ Build',
    'chat.executeInBuild.hint':
      'Сначала план → tasks.md, затем по одному шагу. Между шагами можно править в Chat.',
    'chat.providerPicker.placeholder': 'Выбрать модель',
    'chat.providerPicker.configured': 'Настроенные',
    'chat.providerPicker.recommendations': 'Рекомендации для',
    'chat.providerPicker.applyBest': 'применить лучшую',
    'chat.providerPicker.applyBestHint': 'Применить лучшую рекомендацию прямо сейчас',
    'chat.providerPicker.ollamaSection': 'Ollama локально',
    'chat.providerPicker.refresh': 'Обновить',
    'chat.providerPicker.scanning': 'Поиск моделей...',
    'chat.providerPicker.ollamaUnavailable': 'Ollama недоступна. Запустите',
    'chat.providerPicker.runOllama': 'ollama serve',
    'chat.providerPicker.noModelsInstalled': 'Нет установленных моделей.',
    'chat.providerPicker.noModelsHint': 'ollama pull llama3.2',
    'chat.providerPicker.visionTooltip': 'Vision-модель: высокий VRAM',
    'chat.providerPicker.autoOn': 'Авто-выбор: ВКЛ. Модель меняется при смене режима.',
    'chat.providerPicker.autoOff': 'Включить авто-выбор модели по режиму',
    'chat.providerPicker.autoLabel': 'Авто',
    'chat.providerPicker.bestPick': 'Лучший выбор',

    'mode.chat.label': 'Chat',
    'mode.chat.hint': 'Обсуждение и вопросы — без правок файлов',
    'mode.plan.label': 'Plan',
    'mode.plan.hint': 'Исследование кода и построение плана без правок',
    'mode.build.label': 'Build',
    'mode.build.hint': 'Полное выполнение: чтение, запись, команды',
    'mode.pentest.label': 'Pentest',
    'mode.pentest.hint': 'Тестирование безопасности — аудит, эксплуатация, исправления',

    'recommend.badge.local': 'локально',
    'recommend.badge.free': 'бесплатно',
    'recommend.badge.cheap': 'платно',
    'recommend.badge.vision': 'vision',
    'recommend.badge.coder': 'coder',
    'recommend.badge.fast': 'быстро',
    'recommend.badge.frontier': 'топ',

    'common.cancel': 'Отмена',
    'common.save': 'Сохранить',
    'common.delete': 'Удалить',
    'common.add': 'Добавить',
    'common.edit': 'Изменить',
    'common.reset': 'Сбросить',
    'common.yes': 'Да',
    'common.no': 'Нет',
    'common.close': 'Закрыть',
    'common.open': 'Открыть',
    'common.back': 'Назад',
    'common.refresh': 'Обновить',
    'common.loading': 'Загрузка…',
    'common.copy': 'Копировать',
    'common.copied': 'Скопировано',

    'filetree.title': 'Проводник',
    'filetree.searchPlaceholder': 'Поиск по файлам…',
    'filetree.openProject': 'Открыть проект',
    'filetree.refresh': 'Обновить дерево',
    'filetree.collapse': 'Свернуть всё',
    'filetree.newFile': 'Новый файл',
    'filetree.newFolder': 'Новая папка',
    'filetree.rename': 'Переименовать',
    'filetree.duplicate': 'Дублировать',
    'filetree.copyPath': 'Копировать путь',
    'filetree.deleteConfirm': 'Удалить «{name}»? Это действие нельзя отменить.',
    'filetree.deleteFile': 'Удалить',
    'filetree.empty': 'Файлов нет',

    'editor.title': 'Редактор',
    'editor.unsaved': 'Не сохранено',
    'editor.welcome.pickFile': 'Выбери файл слева, чтобы начать редактирование.',
    'editor.welcome.noFile': 'Файл не выбран',
    'editor.welcome.shortcuts': 'Полезные хоткеи',
    'editor.welcome.row.chat': 'Чат',
    'editor.welcome.row.sidebar': 'Боковая панель',
    'editor.welcome.row.newChat': 'Новый чат',
    'editor.welcome.row.save': 'Сохранить файл',
    'editor.welcome.row.skills': 'Skills',
    'editor.welcome.row.settings': 'Настройки',
    'editor.welcome.row.fullscreen': 'Полный экран',
    'editor.welcome.row.stop': 'Остановить ИИ / закрыть',
    'editor.welcome.row.playPause': 'Воспроизведение / пауза',
    'welcome.tagline': 'Локальный AI-редактор с агентом и планом',
    'welcome.openFolder': 'Открыть папку',
    'welcome.newProject': 'Новый проект',
    'welcome.recent': 'Недавние проекты',
    'welcome.noRecent': 'Здесь появятся недавно открытые папки.',
    'welcome.removeRecent': 'Убрать из списка',
    'welcome.newWindow': 'Новое окно',
    'welcome.settings': 'Настройки',
    'welcome.hint': 'Первый запуск или новое окно — выбери проект, чтобы начать. Горячие клавиши появятся в редакторе после открытия папки.',
    'welcome.home': 'На главную',
    'legal.title': 'Политика использования и отказ от ответственности',
    'legal.subtitle':
      'Februus — исследовательский проект. Прочитайте документ до конца. Без согласия работа с программой невозможна.',
    'legal.checkbox':
      'Я ознакомился(ась) с политикой и условиями, понимаю исследовательский характер ПО, принимаю полную ответственность за свои действия и не предъявляю претензий разработчику за последствия использования Februus.',
    'legal.accept': 'Принимаю и продолжаю',
    'legal.decline': 'Отклонить и выйти',
    'legal.close': 'Закрыть',
    'legal.welcomeTitle': 'Политика, конфиденциальность и отказ от ответственности',
    'legal.welcomeSummary':
      'Проект исследовательский; вы — тестировщик. Разработчик не отвечает за ваши действия. Pentest Lab — только с разрешения владельца цели.',
    'legal.openFull': 'Открыть полный текст',
    'agentNotify.enabled': 'Уведомление, когда агент закончил',
    'agentNotify.desc':
      'Системное уведомление после успешного finish_task (задача выполнена). Клик по уведомлению возвращает в Februus.',
    'agentNotify.unfocusedOnly': 'Только когда окно свёрнуто или не в фокусе (звук — всегда)',
    'agentNotify.sound': 'Звук как старое сообщение VK',

    'plan.title': 'PLAN',
    'plan.refresh': 'Обновить список планов',
    'plan.close': 'Закрыть Plan-панель',
    'plan.empty.noProject': 'Откройте проект',
    'plan.empty.noProjectHint': 'Plan-панель появится, когда в проекте есть `.februus/specs/<id>/tasks.md`.',
    'plan.empty.noPlans': 'Планов пока нет',
    'plan.empty.noPlansHint': 'Когда агент создаст `.februus/specs/<id>/tasks.md`, его задачи появятся здесь.',
    'plan.empty.loading': 'Загрузка…',
    'plan.runStep': 'Префилл чата: выполнить этот шаг',
    'plan.runAll': 'Запустить все шаги подряд',
    'plan.runAllConfirm': 'Запустить агента по {n} оставшимся шагам подряд? Каждый edit/create всё равно потребует подтверждения в чате.',
    'plan.runAllAccept': 'Запустить все',
    'plan.runAllCancel': 'Отмена',
    'plan.allDone': 'Все задачи выполнены ({done}/{total}).',
    'plan.fileEmpty': 'Файл пуст или ещё не размечен.',
    'plan.footer': 'Run префиллит чат — отправьте Enter, чтобы агент выполнил шаг.',

    'mb.welcome.title': 'K U M O · N O · S A M U R A I',
    'mb.welcome.body': 'Включить фоновую музыку KSLV NOH?',
    'mb.welcome.hint': '4 трека на повторе, можно выключить в любой момент. Звук приглушённый — не помешает работе.',
    'mb.welcome.decline': 'Не сейчас',
    'mb.welcome.accept': 'Включить',
    'mb.player.collapse': 'Свернуть плеер',
    'mb.player.expand': 'Развернуть плеер',
    'mb.player.close': 'Закрыть плеер',

    'mini.collapse': 'Свернуть плеер',
    'mini.expand': 'Развернуть плеер',
    'mini.disable': 'Отключить мини-плеер',
    'mini.title': 'Управление музыкой Windows',
    'mini.empty': 'ничего не играет',

    'chat.changesSummary': 'Сводка изменений в текущем чате',
    'chat.clearCurrent': 'Очистить текущий чат',
    'chat.clearCurrentConfirm': 'Очистить сообщения текущего чата?',
    'chat.placeholder.ask': 'Спроси что угодно…',
    'chat.placeholder.plan': 'Какую задачу запланировать?',
    'chat.placeholder.code': 'Опиши, что нужно изменить…',
    'chat.placeholder.agent': 'Опишите задачу — выполню сам, спросив подтверждение на правки…',

    'cost.title': 'Расход за сессию',
    'cost.total': 'всего',
    'cost.tokens': 'токенов',
    'cost.reset': 'Сбросить счётчик',
    'cost.empty': 'Пока ни одного запроса не сделано.',
    'cost.errors': 'Ошибки за сессию',
    'cost.note': 'Цены берутся из метаданных провайдера (OpenRouter — в реальном времени, OpenAI/Anthropic — встроенный список). Локальные модели считаются бесплатными.',
  },
  en: {
    'settings.title': 'Settings',
    'settings.close': 'Close',
    'settings.section.models': 'Models',
    'settings.section.tools': 'Tools',
    'settings.section.themes': 'Themes',
    'settings.section.hotkeys': 'Hotkeys',
    'settings.section.language': 'Language',
    'settings.section.orchestrator': 'Orchestrator',
    'settings.language.label': 'Interface language',
    'settings.language.hint': 'Switches labels in menus, buttons and hints. Default is Russian.',
    'settings.openLabel': 'Settings',

    'titlebar.files': 'Files (Ctrl+B)',
    'titlebar.chat': 'Chat (Ctrl+J)',
    'titlebar.openFolder': 'Open project folder',
    'titlebar.newWindow': 'New window',
    'titlebar.updates': 'Updates',
    'titlebar.about': 'About',
    'titlebar.openProjectHint': 'Open a project to start',
    'titlebar.understand': 'Project graph (Ctrl+Shift+G)',
    'titlebar.tutorial': 'Tutorial — help and interactive tour',
    'tutorial.consent.title': 'Take the tutorial?',
    'tutorial.consent.start': 'Start tutorial',
    'tutorial.consent.skip': 'Skip',
    'tutorial.consent.hint': 'The Tutorial tab in the toolbar is always available.',
    'tutorial.hub.title': 'Tutorial',
    'tutorial.hub.subtitle': 'Help, interactive tour and feature categories',
    'tutorial.hub.startTour': 'Interactive tour',
    'tutorial.hub.startTourHint': 'Spotlight UI elements with step-by-step hints',
    'tutorial.hub.resume': 'Resume',
    'tutorial.hub.resumeHint': 'Continue where you left off',
    'tutorial.hub.openGuide': 'Full guide',
    'tutorial.hub.openGuideHint': 'Separate window with documentation for every feature',
    'tutorial.hub.categories': 'Categories',
    'tutorial.hub.read': 'Read',
    'tutorial.hub.readHint': 'Open this section in the guide window',
    'tutorial.hub.show': 'Show',
    'tutorial.hub.showHint': 'Interactive tour for this topic',
    'tutorial.hub.progress': 'Completed {done} of {total}',
    'tutorial.hub.progressDone': 'Tour completed',
    'understand.title': 'Project graph',
    'understand.noProject': 'Open a project folder to view the graph. Click Scan project or run /understand in chat.',
    'understand.close': 'Close',
    'understand.refresh': 'Refresh graph',
    'understand.noGraph': 'No graph found. Click Scan project or run /understand in chat.',
    'understand.scanTitle': 'Knowledge graph not built yet',
    'understand.scanDesc': 'Februus scans source files (.cs, .gd, .ts, .cpp, etc.) and builds a structural graph: files as nodes, imports as edges. Unity/Godot/Unreal — open the project root. No LLM, local.',
    'understand.scanButton': 'Scan project',
    'understand.scanning': 'Scanning project…',
    'understand.rescanTitle': 'Rescan project',
    'understand.graphUpdated': 'Graph updated',
    'understand.loadFailed': 'Failed to load knowledge graph',

    'chat.history': 'History',
    'chat.newChat': 'New chat',
    'chat.send': 'Send',
    'chat.stop': 'Stop',
    'chat.clearAll': 'Clear all',
    'chat.clearAllConfirm': 'Delete ALL chat history? This cannot be undone.',
    'chat.empty': 'No chats yet',
    'chat.providerPicker.placeholder': 'Pick a model',
    'chat.executeInBuild': '→ Build',
    'chat.executeInBuild.hint':
      'Plan → tasks.md first, then one step at a time. Adjust in Chat between steps.',
    'chat.providerPicker.configured': 'Configured',
    'chat.providerPicker.recommendations': 'Recommendations for',
    'chat.providerPicker.applyBest': 'apply best',
    'chat.providerPicker.applyBestHint': 'Apply the best recommendation right now',
    'chat.providerPicker.ollamaSection': 'Ollama (local)',
    'chat.providerPicker.refresh': 'Refresh',
    'chat.providerPicker.scanning': 'Scanning…',
    'chat.providerPicker.ollamaUnavailable': 'Ollama is unavailable. Run',
    'chat.providerPicker.runOllama': 'ollama serve',
    'chat.providerPicker.noModelsInstalled': 'No models installed.',
    'chat.providerPicker.noModelsHint': 'ollama pull llama3.2',
    'chat.providerPicker.visionTooltip': 'Vision model: high VRAM usage',
    'chat.providerPicker.autoOn': 'Auto-pick: ON. Model switches with mode.',
    'chat.providerPicker.autoOff': 'Enable auto-pick by mode',
    'chat.providerPicker.autoLabel': 'Auto',
    'chat.providerPicker.bestPick': 'Best pick',

    'mode.chat.label': 'Chat',
    'mode.chat.hint': 'Discussion and questions — no file edits',
    'mode.plan.label': 'Plan',
    'mode.plan.hint': 'Explore code and build a plan without edits',
    'mode.build.label': 'Build',
    'mode.build.hint': 'Full execution: read, write, run commands',
    'mode.pentest.label': 'Pentest',
    'mode.pentest.hint': 'Security testing — audit, exploitation, remediation',

    'recommend.badge.local': 'local',
    'recommend.badge.free': 'free',
    'recommend.badge.cheap': 'paid',
    'recommend.badge.vision': 'vision',
    'recommend.badge.coder': 'coder',
    'recommend.badge.fast': 'fast',
    'recommend.badge.frontier': 'top',

    'common.cancel': 'Cancel',
    'common.save': 'Save',
    'common.delete': 'Delete',
    'common.add': 'Add',
    'common.edit': 'Edit',
    'common.reset': 'Reset',
    'common.yes': 'Yes',
    'common.no': 'No',
    'common.close': 'Close',
    'common.open': 'Open',
    'common.back': 'Back',
    'common.refresh': 'Refresh',
    'common.loading': 'Loading…',
    'common.copy': 'Copy',
    'common.copied': 'Copied',

    'filetree.title': 'Files',
    'filetree.searchPlaceholder': 'Search files…',
    'filetree.openProject': 'Open project',
    'filetree.refresh': 'Refresh tree',
    'filetree.collapse': 'Collapse all',
    'filetree.newFile': 'New file',
    'filetree.newFolder': 'New folder',
    'filetree.rename': 'Rename',
    'filetree.duplicate': 'Duplicate',
    'filetree.copyPath': 'Copy path',
    'filetree.deleteConfirm': 'Delete "{name}"? This cannot be undone.',
    'filetree.deleteFile': 'Delete',
    'filetree.empty': 'No files',

    'editor.title': 'Editor',
    'editor.unsaved': 'Unsaved',
    'editor.welcome.pickFile': 'Pick a file on the left to start editing.',
    'editor.welcome.noFile': 'No file selected',
    'editor.welcome.shortcuts': 'Useful shortcuts',
    'editor.welcome.row.chat': 'Chat',
    'editor.welcome.row.sidebar': 'Sidebar',
    'editor.welcome.row.newChat': 'New chat',
    'editor.welcome.row.save': 'Save file',
    'editor.welcome.row.skills': 'Skills',
    'editor.welcome.row.settings': 'Settings',
    'editor.welcome.row.fullscreen': 'Fullscreen',
    'editor.welcome.row.stop': 'Stop AI / close',
    'editor.welcome.row.playPause': 'Play / pause',
    'welcome.tagline': 'Local AI editor with agent and plan',
    'welcome.openFolder': 'Open folder',
    'welcome.newProject': 'New project',
    'welcome.recent': 'Recent projects',
    'welcome.noRecent': 'Recently opened folders will appear here.',
    'welcome.removeRecent': 'Remove from list',
    'welcome.newWindow': 'New window',
    'welcome.settings': 'Settings',
    'welcome.hint': 'First launch or new window — pick a project to start. Shortcuts appear in the editor after you open a folder.',
    'welcome.home': 'Home',
    'legal.title': 'Terms of use and disclaimer',
    'legal.subtitle':
      'Februus is a research project. Read the full document. You cannot use the app without accepting these terms.',
    'legal.checkbox':
      'I have read the policy and terms, understand the research nature of the software, accept full responsibility for my actions, and will not hold the developer liable for consequences of using Februus.',
    'legal.accept': 'I accept and continue',
    'legal.decline': 'Decline and exit',
    'legal.close': 'Close',
    'legal.welcomeTitle': 'Policy, privacy, and disclaimer',
    'legal.welcomeSummary':
      'Research project; you are a tester. The developer is not liable for your actions. Pentest Lab — authorized targets only.',
    'legal.openFull': 'Open full text',
    'agentNotify.enabled': 'Notify when agent finishes',
    'agentNotify.desc':
      'System notification after a successful finish_task. Click the notification to focus Februus.',
    'agentNotify.unfocusedOnly': 'Only when the window is minimized or unfocused (sound always plays)',
    'agentNotify.sound': 'VK-style message sound',

    'plan.title': 'PLAN',
    'plan.refresh': 'Refresh plans list',
    'plan.close': 'Close Plan panel',
    'plan.empty.noProject': 'Open a project',
    'plan.empty.noProjectHint': 'Plan panel appears when the project has `.februus/specs/<id>/tasks.md`.',
    'plan.empty.noPlans': 'No plans yet',
    'plan.empty.noPlansHint': 'When the agent creates `.februus/specs/<id>/tasks.md`, its tasks will appear here.',
    'plan.empty.loading': 'Loading…',
    'plan.runStep': 'Prefill chat: run this step',
    'plan.runAll': 'Run all remaining steps in sequence',
    'plan.runAllConfirm': 'Run the agent through {n} remaining steps in sequence? Each edit/create will still require confirmation in chat.',
    'plan.runAllAccept': 'Run all',
    'plan.runAllCancel': 'Cancel',
    'plan.allDone': 'All tasks complete ({done}/{total}).',
    'plan.fileEmpty': 'File is empty or not yet structured.',
    'plan.footer': 'Run prefills chat — press Enter to let the agent run the step.',

    'mb.welcome.title': 'K U M O · N O · S A M U R A I',
    'mb.welcome.body': 'Play KSLV NOH background music?',
    'mb.welcome.hint': '4 tracks on loop, you can disable any time. Soft volume — won’t disturb your work.',
    'mb.welcome.decline': 'Not now',
    'mb.welcome.accept': 'Play',
    'mb.player.collapse': 'Collapse player',
    'mb.player.expand': 'Expand player',
    'mb.player.close': 'Close player',

    'mini.collapse': 'Collapse player',
    'mini.expand': 'Expand player',
    'mini.disable': 'Disable mini player',
    'mini.title': 'Windows media controls',
    'mini.empty': 'nothing playing',

    'chat.changesSummary': 'Summary of changes in current chat',
    'chat.clearCurrent': 'Clear current chat',
    'chat.clearCurrentConfirm': 'Clear messages in current chat?',
    'chat.placeholder.ask': 'Ask anything…',
    'chat.placeholder.plan': 'What task should I plan?',
    'chat.placeholder.code': 'Describe the change you want…',
    'chat.placeholder.agent': 'Describe the task — I will run it myself, asking confirmation for edits…',

    'cost.title': 'Session spend',
    'cost.total': 'total',
    'cost.tokens': 'tokens',
    'cost.reset': 'Reset counter',
    'cost.empty': 'No requests made yet.',
    'cost.errors': 'Errors in session',
    'cost.note': 'Prices come from provider metadata (OpenRouter live, OpenAI/Anthropic from a built-in list). Local models are counted as free.',
  },
}

// ---------------------------------------------------------------------------
// Storage + state
// ---------------------------------------------------------------------------

let activeLanguage: Language = loadLanguage()

function loadLanguage(): Language {
  if (typeof localStorage === 'undefined') return 'ru'
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (raw === 'en' || raw === 'ru') return raw
  } catch {
    /* ignore */
  }
  return 'ru'
}

function persist(lang: Language): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(LS_KEY, lang)
  } catch {
    /* quota exceeded — silent */
  }
}

export function getLanguage(): Language {
  return activeLanguage
}

export function setLanguage(lang: Language): void {
  if (lang === activeLanguage) return
  activeLanguage = lang
  persist(lang)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { lang } }))
  }
}

// ---------------------------------------------------------------------------
// t()
// ---------------------------------------------------------------------------

/**
 * Возвращает перевод ключа на текущем активном языке. Если ключа нет в
 * текущем языке (что не должно случаться по типу `TranslationKey`), но
 * например есть в `ru` — берём оттуда.
 */
export function t(key: TranslationKey): string {
  const dict = DICT[activeLanguage]
  return dict[key] ?? DICT.ru[key] ?? key
}

/**
 * Версия `t` с принудительно заданным языком. Полезна для unit-тестов и
 * для редких мест, где нужно показать строку «как в другом языке» (напр.
 * показать в выпадашке оба названия языка).
 */
export function tLang(lang: Language, key: TranslationKey): string {
  return DICT[lang][key] ?? DICT.ru[key] ?? key
}

// ---------------------------------------------------------------------------
// React subscription
// ---------------------------------------------------------------------------

import { useEffect, useState } from 'react'

/**
 * React hook: возвращает текущий язык + сеттер. Подписывается на
 * CustomEvent, чтобы все компоненты UI перерисовывались сразу после
 * `setLanguage`.
 */
export function useLanguage(): [Language, (l: Language) => void] {
  const [lang, setLang] = useState<Language>(activeLanguage)
  useEffect(() => {
    function onChange(e: Event) {
      const detail = (e as CustomEvent<{ lang: Language }>).detail
      if (detail?.lang) setLang(detail.lang)
    }
    window.addEventListener(EVENT_NAME, onChange as EventListener)
    return () => window.removeEventListener(EVENT_NAME, onChange as EventListener)
  }, [])
  return [lang, setLanguage]
}

/**
 * React hook: возвращает функцию-переводчик `t`, привязанную к текущему
 * языку. Перерисовывает компонент при смене языка автоматически.
 *
 * Использование:
 *   const t = useT()
 *   return <button>{t('chat.send')}</button>
 */
export function useT(): (key: TranslationKey) => string {
  const [lang] = useLanguage()
  return (key: TranslationKey) => DICT[lang][key] ?? DICT.ru[key] ?? key
}

// ---------------------------------------------------------------------------
// tr() — source-string-keyed translation for bulk UI coverage.
//
// The typed `t()` system above is great for stable keys, but the app has
// thousands of inline Russian strings. Converting each to a typed key is slow
// and error-prone. `tr('Русский текст')` instead looks the literal Russian up
// in PHRASES_EN. When the active language is `en` it returns the English (or
// the original Russian if not yet mapped — never "undefined"). When the
// language is `ru` it returns the input unchanged, so RU is always zero-risk.
// ---------------------------------------------------------------------------

import { PHRASES_EN } from './i18nPhrases'

export function tr(ru: string): string {
  if (activeLanguage !== 'en') return ru
  return PHRASES_EN[ru] ?? ru
}

/**
 * React hook variant of `tr` — re-renders the component when the language
 * changes. Usage: `const tr = useTr(); <span>{tr('Файлы')}</span>`.
 */
export function useTr(): (ru: string) => string {
  const [lang] = useLanguage()
  return (ru: string) => (lang === 'en' ? PHRASES_EN[ru] ?? ru : ru)
}
