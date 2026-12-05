/**
 * Распознавание «создай / сделай / реализуй» запросов в Build mode.
 * Зеркало `debugIntent.ts` — включает жёсткий EXECUTION snippet в agent loop.
 */

import { looksLikeBrokenToolXml, looksLikeExecutableToolMarkup } from './xmlToolFallback'

const RU_CREATE: RegExp[] = [
  /(?:^|\W)(?:создай|создать|сделай|сделать|напиши|написать|реализуй|реализовать|разработай|разработать|собери|сверстай|построй|сгенерируй)(?=\W|$)/i,
  /(?:^|\W)(?:новый|новое|новая)\s+(?:проект|приложение|app|сайт|бот|клиент)(?=\W|$)/i,
  /(?:^|\W)через\s+electron(?=\W|$)/i,
  /(?:^|\W)(?:создай|сделай|напиши|реализуй|build|create)[\s\S]{0,40}electron/i,
]

const EN_CREATE: RegExp[] = [
  /\bcreate\b/,
  /\bbuild\b/,
  /\bimplement\b/,
  /\bscaffold\b/,
  /\bwrite\s+(?:a|an|the)\s+/,
  /\bnew\s+project\b/,
  /\bfrom\s+scratch\b/,
]

const RU_MUTATE_HINT =
  /(?:созда|сдела|напиши|реализу|добав|исправ|почини|перепиши|удали|замени|внедри|рефактор|переименуй|обнови|настрой|пофикси|правк|фикс)/i
const EN_MUTATE_HINT =
  /\b(?:create|make|write|implement|add|fix|refactor|rename|delete|remove|replace|update|build|install|setup)\b/i

const RU_STUDY: RegExp[] = [
  /(?:^|\W)(?:изучи|изучить|исследуй|исследовать|разбер[иё]сь|разобраться|ознакомься|ознакомиться|проанализируй|проанализировать)(?=\W|$)/i,
  /(?:^|\W)(?:объясни|объяснить|опиши|описать|расскажи|рассказать|покажи как|поясни)(?=\W|$)/i,
  /(?:состав(?:ь|ить)|подготов(?:ь|ить)|сделай)\s+(?:отч[её]т|обзор|summary|overview)/i,
  /как\s+(?:работает|устроен|устроена|устроено|реализован|реализована|связан)/i,
  /что\s+(?:делает|за|такое|здесь|тут|происходит)/i,
  /(?:^|\W)(?:посмотри|глянь|просмотри)\b[^.!?]{0,40}(?:проект|код|структур|файл|репозитор)/i,
  /где\s+(?:находится|лежит|определ|реализ)/i,
]

const EN_STUDY: RegExp[] = [
  /\b(?:study|explore|investigate|analyze|analyse|review|examine)\b/i,
  /\b(?:explain|describe|walk me through|how does .+ work|what does .+ do|where is)\b/i,
  /\b(?:understand|familiarize|familiarise)\b/i,
]

/** Вставленный лог / traceback / ошибка запуска — нужен agent loop с tools, не FAQ. */
export function looksLikeRuntimeErrorReport(userText: string): boolean {
  if (!userText?.trim()) return false
  const s = userText.toLowerCase()
  if (
    /traceback\s*\(\s*most recent call last\s*\)/i.test(userText) ||
    /\b(?:importerror|modulenotfounderror|syntaxerror|typeerror|valueerror|attributeerror|runtimeerror)\b/i.test(
      s,
    ) ||
    /\berror:\s*(?:cannot find|failed)/i.test(userText) ||
    /cannot find module/i.test(s) ||
    /cannot find native binding/i.test(s) ||
    /npm err!/i.test(s) ||
    /\[error\]/i.test(s) ||
    /exit code [1-9]\d*/i.test(s) ||
    /(?:^|\n)\s*>\s*\S+@\S+\s+dev/i.test(userText) ||
    /(?:проблем(?:а|ы)\s+(?:с\s+)?(?:запуск|старт|работ)|не\s+(?:запуска|работа))/i.test(s)
  ) {
    return true
  }
  return (
    /\b(?:failed|failure|exception)\b/i.test(s) &&
    (/\bat\s+\S+\.(?:py|js|ts|mjs)(?::\d+)?/i.test(userText) ||
      /file:\/\/\/.+\.(?:js|mjs|ts)/i.test(userText))
  )
}

/** Явная команда «сделай/создай» в начале — не FAQ. */
export function looksLikeExplicitCreateCommand(userText: string): boolean {
  if (!userText?.trim()) return false
  return /^(?:создай|сделай|напиши|реализуй|разработай|собери|построй|сгенерируй|build|create|implement|scaffold|write)\b/i.test(
    userText.trim(),
  )
}

/** Вопрос «как/что/какой» — ответ текстом, без tasks.md и agent loop. */
export function looksLikeInformationalQuestion(userText: string): boolean {
  if (!userText?.trim()) return false
  if (looksLikeRuntimeErrorReport(userText)) return false
  if (looksLikeExplicitCreateCommand(userText)) return false
  const t = userText.trim()
  const s = t.toLowerCase()
  const hasQuestion = /\?/.test(t)

  if (/^(?:а\s+)?(?:я\s+)?(?:слышал|слышала|читал|видел|подскажи|расскажи|объясни|поясни)\b/i.test(t)) {
    return true
  }

  if (/(?:как|какой|какая|какие|что|why|how|what|which|где|кто|чем|зачем)/i.test(t)) {
    if (/как\s+(?:написать|создать|сделать|обойти|работает|устроен|узнать|найти|получить)/i.test(s)) {
      return true
    }
    if (/\bhow\s+(?:to|do|can|does|would)\b/i.test(s)) {
      return true
    }
    if (
      hasQuestion &&
      /(?:игр|game|античит|anticheat|vac|eac|battleye|easy\s*anti|facepunch|чит|cheat|макрос|macro|обойти|bypass|offsets?|aimbot|esp|wallhack)/i.test(
        s,
      )
    ) {
      return true
    }
  }

  if (hasQuestion && /(?:ты\s+)?(?:можешь|умеешь|способен)\b/i.test(s)) {
    return true
  }

  return false
}

/** Пользователь просит создать/реализовать что-то (не только починить). */
export function looksLikeCreationRequest(userText: string): boolean {
  if (!userText?.trim()) return false
  if (looksLikeInformationalQuestion(userText)) return false
  const s = userText.toLowerCase()
  return RU_CREATE.some((re) => re.test(s)) || EN_CREATE.some((re) => re.test(s))
}

/** Пользователь просит идеи / улучшения / план (не обязательно «создай»). */
export function looksLikePlanningRequest(userText: string): boolean {
  if (!userText?.trim()) return false
  const s = userText.toLowerCase()
  return (
    /(?:^|\W)(?:иде[ий]|улучш|предлож|спланир|roadmap|backlog|feature\s*list)(?=\W|$)/i.test(s) ||
    /(?:^|\W)(?:составь|составить|напиши|написать|сделай|сделать)\s+(?:мне\s+)?(?:план|плана|roadmap|план\s+работ)/i.test(s) ||
    /(?:^|\W)план\s+(?:работ|действий|разработки|реализации)/i.test(s) ||
    /\b(?:ideas?|improvements?|suggestions?|plan\s+for|make\s+a\s+plan|write\s+a\s+plan)\b/i.test(s) ||
    /(?:через|в)\s+tasks/i.test(s) ||
    /tasks\.md/i.test(s)
  )
}

/** Короткая команда «пофикси / делай правки» после обсуждения бага — это execute, не болтовня. */
export function looksLikeShortFixCommand(userText: string): boolean {
  if (!userText?.trim()) return false
  const t = userText.trim()
  return (
    /^(?:пофикси|пофикс|фикс(?:ани|ь)?|fix(?:\s+it)?|do\s+it|go\s+ahead)[!.?\s]*$/i.test(t) ||
    /^(?:делай|сделай|давай)\s+правк/i.test(t) ||
    /^(?:make|apply)\s+(?:the\s+)?(?:edits|changes|fix)/i.test(t)
  )
}

/** Кнопка «→ Build» / execute-in-build после Chat. */
export function looksLikeChatExecuteHandoff(userText: string): boolean {
  if (!userText?.trim()) return false
  return (
    /договорились\s+в\s+этом\s+чате/i.test(userText) ||
    /execute\s+what\s+(?:you\s+)?discussed/i.test(userText) ||
    /what\s+we\s+agreed/i.test(userText)
  )
}

const CHAT_CREATE_HINT =
  /(?:лендинг|landing(?:\s*page)?|сверстай|создай\s+(?:сайт|страниц|лендинг)|напиши\s+(?:сайт|лендинг)|create\s+(?:a\s+)?(?:landing|site|page|web))/i

/** Создание по смыслу чата (handoff «выполни договорённое» + цель в истории). */
export function looksLikeCreationFromChatContext(
  userText: string,
  recentContext: string,
): boolean {
  if (looksLikeCreationRequest(userText)) return true
  const handoff =
    looksLikeChatExecuteHandoff(userText) ||
    looksLikeShortFixCommand(userText) ||
    looksLikeFixContinuation(userText, recentContext)
  if (!handoff) return false
  const ctx = `${userText}\n${recentContext}`
  return looksLikeCreationRequest(ctx) || CHAT_CREATE_HINT.test(ctx)
}

/** Handoff → подставить цель из предыдущего user-сообщения в чате. */
export function resolveEffectiveBuildTask(userText: string, recentContext: string): string {
  if (!looksLikeChatExecuteHandoff(userText)) return userText
  const blocks = recentContext.split(/\n\n+/).filter((b) => b.trim().length > 40)
  const goal =
    blocks.find((b) => looksLikeCreationRequest(b) || CHAT_CREATE_HINT.test(b)) ??
    blocks.find((b) => /(?:план|шаг|landing|лендинг|index\.html|структур)/i.test(b)) ??
    blocks[blocks.length - 1]
  if (!goal?.trim()) return userText
  return `${userText.trim()}\n\n[Цель из чата — делай это]\n${goal.trim().slice(0, 4000)}`
}

/** «пофикси» / «делай правки» сразу после traceback или разбора ошибки в чате. */
export function looksLikeFixContinuation(userText: string, recentContext: string): boolean {
  if (!userText?.trim()) return false
  const t = userText.trim()
  const isGo =
    looksLikeShortFixCommand(t) ||
    /^(?:делай|сделай|давай|go|yes|да)[!.?\s]*$/i.test(t)
  if (!isGo) return false
  if (!recentContext.trim()) return looksLikeShortFixCommand(t)
  return (
    looksLikeRuntimeErrorReport(recentContext) ||
    looksLikeAdjustmentRequest(recentContext) ||
    /(?:start\.bat|backend\/|frontend\/|ecdsa|vite|rolldown|importerror|npm install|node\.js)/i.test(
      recentContext,
    )
  )
}

/** Правка / фикс / изменение — не полный replan с нуля. */
export function looksLikeAdjustmentRequest(userText: string): boolean {
  if (!userText?.trim()) return false
  if (looksLikePlanningRequest(userText)) return false
  if (looksLikeShortFixCommand(userText)) return true
  const t = userText.trim()
  const s = t.toLowerCase()
  return (
    /(?:^|\W)(?:подправ|поправ|измени|изменить|поменя|обнови|доработ|отредактир|исправ|почини|переделай|пофикси|пофикс|фиксани|fix|tweak|adjust|change|update|modify)(?=\W|$)/i.test(
      s,
    ) ||
    /(?:^|\W)правк(?:и|у|ай|ать)?(?=\W|$)/i.test(s) ||
    /(?:не\s+работает|ошибк|баг|bug|broken|crash|traceback|exception)/i.test(s)
  )
}

/** Plan Run одного шага из Plan-панели («Выполни шаг #1.1 …»). */
export function looksLikeSinglePlanRunStep(userText: string): boolean {
  if (!userText?.trim()) return false
  return /Выполни\s+шаг\s*#?\s*\d/i.test(userText)
}

/** Номер шага из Plan Run (#1.1, #2 …). */
export function parsePlanRunStepId(userText: string): number | null {
  const m = /шаг\s*#?\s*(\d+(?:\.\d+)?)/i.exec(userText)
  return m ? parseFloat(m[1]) : null
}

/** Заголовок шага из «…» в Plan Run промпте. */
export function parsePlanRunStepTitle(userText: string): string | null {
  const m = /«([^»]+)»/.exec(userText)
  return m ? m[1].trim() : null
}

/** «продолжай план / дальше по плану» — не болтовня, а execute. */
export function looksLikeContinuePlanRequest(userText: string): boolean {
  if (!userText?.trim()) return false
  const t = userText.trim().toLowerCase()
  return (
    /^(?:продолжай|продолжить|дальше|next|go\s+on)\s+(?:план|plan|работ|выполн|шаг|task)/i.test(t) ||
    /^продолжай\s*$/i.test(t) ||
    /^continue\s+(?:plan|the\s+plan)/i.test(t)
  )
}

/** Plan Run / «приступаем» / Run из Plan-панели. */
export function looksLikePlanExecutionRequest(userText: string): boolean {
  if (!userText?.trim()) return false
  if (looksLikeExecutePlanGo(userText)) return true
  if (looksLikeContinuePlanRequest(userText)) return true
  return (
    /Выполни\s+(?:шаг|ВСЕ)|все\s+оставшиеся\s+шаги|из\s+плана/i.test(userText) ||
    /\.februus\/specs\//i.test(userText) ||
    /tasks\.md/i.test(userText)
  )
}

/** Явный старт выполнения после паузы («как в Cursor: приступаем»). */
export function looksLikeExecutePlanGo(userText: string): boolean {
  if (!userText?.trim()) return false
  const t = userText.trim()
  const s = t.toLowerCase()
  return (
    /^(?:приступаем|приступай|начинай|начинаем|поехали|go|start|execute|делай|давай)[!.?\s]*$/i.test(t) ||
    /^(?:приступаем|начинай|поехали|go)\s+(?:к\s+)?(?:выполн|реализ|работ)/i.test(t) ||
    /(?:приступ|начин)(?:ай|аем|ить)\s+(?:к\s+)?(?:выполн|реализ|работ|план|коду)/i.test(s) ||
    /^(?:реализуй|выполни|execute)\s+(?:план|plan|tasks)/i.test(t) ||
    /^let'?s\s+go[.!?]*$/i.test(t)
  )
}

/** Новый / обновлённый план (улучшения, replan) — разрешить write_file tasks.md. */
export function looksLikeNewPlanRequest(userText: string): boolean {
  if (!userText?.trim()) return false
  const s = userText.toLowerCase()
  return (
    /(?:новый|новое|новая|пересостав|перепиши|обнови)\s+(?:план|plan|tasks)/i.test(s) ||
    /(?:план|plan)\s+(?:для|по)\s+(?:улучш|иде|доработ|фич|feature)/i.test(s) ||
    /(?:составь|сделай|напиши|create|write)\s+(?:мне\s+)?(?:новый\s+)?(?:план|plan|tasks\.md)/i.test(s) ||
    /\bnew\s+plan\b/i.test(s) ||
    /\b(?:improvement|improvements|roadmap)\s+plan\b/i.test(s)
  )
}

/** Только составить tasks.md — без кода в этом же ходе. */
export function looksLikePlanOnlyRequest(userText: string): boolean {
  if (!userText?.trim()) return false
  if (looksLikeExecutePlanGo(userText)) return false
  return looksLikePlanningRequest(userText) || looksLikeNewPlanRequest(userText)
}

/** Запрос на изучение/объяснение (без слов «создай/исправь/добавь»). */
export function looksLikeStudyRequest(userText: string): boolean {
  if (!userText?.trim()) return false
  const s = userText.toLowerCase()
  return RU_STUDY.some((re) => re.test(s)) || EN_STUDY.some((re) => re.test(s))
}

/** Убрать вложенные файлы из user message — intent только по тексту пользователя. */
export function stripAttachedContext(userText: string): string {
  return userText.split('\n\n[Контекст проекта]')[0]?.trim() ?? userText.trim()
}

/** Изучение без правок кода — read-only tools + отчёт на диск. */
export function isReadOnlyStudyRequest(userText: string): boolean {
  const t = stripAttachedContext(userText)
  if (!t) return false
  if (looksLikePlanExecutionRequest(t)) return false
  if (/(?:состав(?:ь|ить)|напиши|write)\s+(?:отч[её]т|report|обзор|overview|summary)/i.test(t)) {
    return true
  }
  if (looksLikeExplicitCreateCommand(t)) return false
  if (!looksLikeStudyRequest(t)) return false
  if (RU_MUTATE_HINT.test(t) || EN_MUTATE_HINT.test(t)) return false
  return true
}

/** Короткое «ок» после создания плана — не старт, напомнить про «приступаем». */
export function looksLikePlanWaitAck(userText: string): boolean {
  if (!userText?.trim()) return false
  const t = userText.trim()
  return /^(?:ок|ok|понятно|ясно|понял|хорошо|отлично|супер|принято|good|got it|thanks|спасибо)[!.?\s]*$/i.test(t)
}

/** Вопрос / болтовня — один текстовый ответ, без agent loop и tools. */
export function looksLikeConversationalTurn(userText: string): boolean {
  if (looksLikeRuntimeErrorReport(userText)) return false
  if (looksLikeShortFixCommand(userText)) return false
  if (looksLikeCasualChat(userText)) return true
  if (looksLikeInformationalQuestion(userText)) return true
  if (!userText?.trim()) return true
  const t = userText.trim()
  if (looksLikePlanWaitAck(t)) return false
  if (looksLikeContinuePlanRequest(t)) return false
  if (looksLikePlanExecutionRequest(t)) return false
  if (looksLikeExecutePlanGo(t)) return false
  if (/^\/(?:full|fullmode|exit)\s*$/i.test(t)) return true
  if (
    /^(?:как|what\s+is|how\s+(?:do|to|can)|why|where|when|who)\s+.+\?\s*$/i.test(t) &&
    !looksLikeStackSpecified(t) &&
    !/^(?:создай|сделай|напиши|реализ|implement|build|scaffold|fix)\b/i.test(t)
  ) {
    return true
  }
  if (looksLikeCreationRequest(t)) return false
  if (looksLikeAdjustmentRequest(t)) return false
  if (/^\/(?:full|fullmode|exit)\s*$/i.test(t)) return true
  if (
    /\?\s*$/.test(t) &&
    !/\.(?:py|ts|tsx|js|jsx|cpp|h|md|json|html|css|go|rs)\b/i.test(t) &&
    !/`/.test(t) &&
    !/(?:создай|сделай|напиши|реализ|implement|scaffold|fix\s+\S+\.(?:py|ts|js|cpp))/i.test(t)
  ) {
    return true
  }
  if (
    /^(?:как|what|how|why|which|where|who|when)\s+/i.test(t) &&
    t.length < 220 &&
    !/\n/.test(t) &&
    !/(?:создай|сделай|напиши|реализ|implement|write|fix|build|scaffold|write_file)/i.test(t)
  ) {
    return true
  }
  return false
}

/** Просто поболтать / общий вопрос — без coding-задачи, плана и правок. */
export function looksLikeCasualChat(userText: string): boolean {
  if (!userText?.trim()) return true
  const t = userText.trim()
  const s = t.toLowerCase()

  if (looksLikeRuntimeErrorReport(t)) return false
  if (looksLikePlanWaitAck(t)) return false
  if (looksLikeContinuePlanRequest(t)) return false
  if (looksLikeCreationRequest(t)) return false
  if (looksLikeAdjustmentRequest(t)) return false
  if (looksLikePlanningRequest(t)) return false
  if (looksLikePlanExecutionRequest(t)) return false
  if (looksLikeExecutePlanGo(t)) return false
  if (RU_MUTATE_HINT.test(s) || EN_MUTATE_HINT.test(s)) return false
  if (looksLikeStudyRequest(t)) return false

  if (/[`@]|\\|\//.test(t) || /\.(?:py|ts|tsx|js|jsx|md|json|html|css|go|rs)\b/i.test(t)) {
    return false
  }

  const casualOnly = [
    /^(?:привет|здравств|hi|hello|hey|добрый\s+(?:день|вечер|утро)|спасибо|thanks|thx|ок|ok|понятно|ясно|понял|cool|nice)[!.?\s]*$/i,
    /^(?:привет|hi|hello)[,!.?\s]+(?:ты\s+)?(?:кто|who|what\s+are\s+you)/i,
    /^(?:ты\s+)?(?:кто\s+ты|who\s+are\s+you|what\s+are\s+you)[?.!\s]*$/i,
    /(?:^|\W)(?:как\s+дела|что\s+думаешь|поболта|просто\s+(?:спрос|хочу\s+спрос)|кстати,\s*как)(?=\W|$)/i,
    /^(?:who|what|when|where|why|how)\s+(?:is|are|was|do|does|did)\s+.+\?$/i,
  ]
  if (casualOnly.some((re) => re.test(t))) return true

  if (t.length <= 160 && !/\n/.test(t) && !/(?:созда|сдела|напиши|реализ|исправ|добав|fix|build|implement)/i.test(s)) {
    return true
  }

  return false
}

/** Пользователь явно указал стек / платформу / фреймворк. */
function isRustGameContext(s: string): boolean {
  return (
    /\brust\s+(?:игра|game)\b/i.test(s) ||
    (/\b(?:игра|game|facepunch|rustclient|античит)\b/i.test(s) && /\brust\b/i.test(s))
  )
}

/** Пользователь явно указал стек / платформу / фреймворк. */
export function looksLikeStackSpecified(userText: string): boolean {
  if (!userText?.trim()) return false
  const s = userText.toLowerCase()
  return (
    /\b(?:electron|tauri|nw\.js|neutralino)\b/.test(s) ||
    /\b(?:vite|webpack|parcel|esbuild|rollup)\b/.test(s) ||
    /\b(?:react|vue|angular|svelte|solid|next\.?js|nuxt|remix|astro)\b/.test(s) ||
    /\b(?:express|fastify|nestjs|koa|hono)\b/.test(s) ||
    /\b(?:flask|django|fastapi|streamlit|gradio)\b/.test(s) ||
    /\b(?:pyqt|tkinter|wxpython|kivy|flet)\b/.test(s) ||
    (!isRustGameContext(s) && /\b(?:rust|cargo|actix|axum)\b/.test(s)) ||
    /\b(?:go|gin|fiber|echo)\b/.test(s) ||
    /\b(?:java|spring|kotlin|gradle|maven)\b/.test(s) ||
    /\b(?:flutter|dart|react native|expo)\b/.test(s) ||
    /\b(?:php|laravel|symfony|wordpress)\b/.test(s) ||
    /\b(?:static html|vanilla js|plain html|без фреймворк)\b/.test(s) ||
    (/\b(?:python|node\.?js|typescript|javascript)\b/.test(s) &&
      /\b(?:на|через|with|using|stack|стек)\b/.test(s)) ||
    /package\.json|pyproject\.toml|cargo\.toml|go\.mod|composer\.json|pom\.xml/i.test(userText)
  )
}

/** Пользователь выбрал вариант из предложенных («вариант 2», «давай electron»). */
export function looksLikeArchitecturePick(userText: string): boolean {
  if (!userText?.trim()) return false
  const t = userText.trim()
  const s = t.toLowerCase()
  if (looksLikeStackSpecified(t)) return true

  // Только явные короткие ответы — не ловить «да» внутри «создай».
  if (/^(?:вариант|option|вар\.?)\s*[#№]?\s*[1-4a-d]\b/i.test(t)) return true
  if (/^(?:первый|второй|третий|четв[её]ртый|1-й|2-й|3-й|4-й)(?:\s+вариант)?[.!?\s]*$/i.test(t)) {
    return true
  }
  if (
    /^(?:бер[уё]|выбираю|давай|хочу|ок)\s+(?:electron|react|vue|vite|python|flask|fastapi|go|rust|tauri|вариант|[1-4])/i.test(
      s,
    )
  ) {
    return true
  }
  if (/^(?:да|yes|go|ok|согласен|подходит|делай)[,!.:\s]/i.test(t)) return true
  if (/^(?:да|yes|go|ok|согласен|подходит|делай)[.!?\s]*$/i.test(t)) return true

  return false
}

/** Создание конкретного файла (start.bat, package.json…) — не «выбор архитектуры». */
export function looksLikeConcreteFileCreation(userText: string): boolean {
  if (!userText?.trim()) return false
  return (
    /\b[\w./\\-]+\.(?:bat|cmd|ps1|sh|json|md|ts|tsx|js|jsx|py|cpp|h|cmake|toml|yaml|yml|html|css|env|gitignore|dockerfile)\b/i.test(
      userText,
    ) || /start\.bat/i.test(userText)
  )
}

/** Правка/добавление в уже открытый проект — сразу agent loop с tools. */
export function looksLikeExistingProjectWork(userText: string): boolean {
  const s = userText.toLowerCase()
  return (
    /(?:в\s+(?:нашем\s+)?проект|в\s+этом\s+проект|в\s+репоз|в\s+коде|в\s+backend|в\s+frontend)/i.test(
      s,
    ) ||
    /\bin\s+(?:the\s+)?(?:project|repo|codebase|backend|frontend)\b/i.test(s) ||
    /(?:нашем|этом)\s+проект/i.test(s)
  )
}

/** Создать/обновить launch-скрипт (.bat/.cmd/.ps1/.sh) в существующем проекте. */
export function looksLikeLaunchScriptTask(userText: string): boolean {
  if (!userText?.trim()) return false
  if (!looksLikeCreationRequest(userText)) return false
  if (!looksLikeConcreteFileCreation(userText)) return false
  if (!/\.(?:bat|cmd|ps1|sh)\b/i.test(userText)) return false
  return looksLikeExistingProjectWork(userText) || /\bstart\.bat\b/i.test(userText)
}

/** Пользователь просит проверить уже существующий launch-скрипт, а не только создать. */
export function looksLikeLaunchScriptVerifyOnly(userText: string): boolean {
  if (!looksLikeLaunchScriptTask(userText)) return false
  return /(?:если\s+(?:он\s+)?есть|если\s+уже|проверь|проверить|check\s+if|verify)/i.test(
    userText,
  )
}

/** Создание без стека — сначала предложить архитектуру, не писать файлы. */
export function needsArchitectureChoiceFirst(userText: string): boolean {
  if (!userText?.trim()) return false
  if (!looksLikeCreationRequest(userText)) return false
  if (looksLikePlanExecutionRequest(userText)) return false
  if (looksLikeStackSpecified(userText)) return false
  if (looksLikeArchitecturePick(userText)) return false
  if (looksLikeConcreteFileCreation(userText)) return false
  if (looksLikeExistingProjectWork(userText)) return false
  return true
}

/** Задача требует реальных файлов в проекте (не только память/чекбоксы). */
export function requiresProjectFileWork(userText: string): boolean {
  return (
    looksLikeCreationRequest(userText) ||
    looksLikePlanExecutionRequest(userText) ||
    /start\.bat|соц\s*сет/i.test(userText)
  )
}

/** Модель «обещала сделать», но не вызвала tool (типичный сбой). */
export function looksLikeProseOnlyAssistant(text: string, planningPhase = false): boolean {
  if (!text?.trim()) return true
  const t = text.toLowerCase()
  const promises = [
    /(?:^|\W)(?:создаю|сделаю|начну|начинаю|сейчас|далее|потом|сначала|составлю|план)(?=\W|$)/,
    /(?:^|\W)(?:i will|i'll|let me|starting with|begin with|next i|planning)/,
    ...(planningPhase ? [] : [/package\.json/, /main\.(js|ts)/, /index\.html/]),
  ]
  const hasPromise = promises.some((re) => re.test(t))
  const hasExecutableToolXml = looksLikeExecutableToolMarkup(text)
  const hasFence = /```[\w]*/.test(text)
  const hasMarkdownPlan =
    planningPhase && /^\s*-\s*\[[ x~]\]/m.test(text) && /(?:^|\n)#{1,3}\s/m.test(text)
  if (looksLikeBrokenToolXml(text)) return true
  if (hasMarkdownPlan && !hasExecutableToolXml) return true
  return hasPromise && !hasExecutableToolXml && !hasFence
}

/** Угадать первый файл только если он явно назван в тексте (без дефолтов). */
export function inferLikelyFirstFile(userText: string, assistantText: string): string | null {
  const combined = `${userText}\n${assistantText}`
  const named = [
    /package\.json/i,
    /pyproject\.toml/i,
    /cargo\.toml/i,
    /go\.mod/i,
    /main\.tsx?/i,
    /main\.jsx?/i,
    /index\.html/i,
    /app\.py/i,
    /preload\.(js|ts)/i,
    /electron\.main/i,
    /tsconfig\.json/i,
    /vite\.config/i,
  ]
  for (const re of named) {
    const m = combined.match(re)
    if (m) return m[0].toLowerCase().replace(/electron\.main.*/, 'main.js')
  }
  return null
}
