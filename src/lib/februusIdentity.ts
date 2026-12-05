/**
 * Единый источник правды об идентичности Februus.
 * Используется в системном промпте агента и в UI (About).
 */
import { APP_VERSION } from '../version'

export const FEBRUUS_APP_NAME = 'Februus'

/** Краткое имя разработчика — так отвечаем пользователю. */
export const FEBRUUS_DEVELOPER = 'Шамановский Максим'

/** Полное имя — для экрана «О проекте». */
export const FEBRUUS_DEVELOPER_FULL = 'Шамановский Максим Васильевич'

export const FEBRUUS_TAGLINE =
  'Десктоп AI-IDE для разработки с ИИ-агентами — альтернатива Cursor / Kiro / Copilot.'

/**
 * Краткое описание продукта для ответов агента на вопросы «что это / что умеет».
 */
export const FEBRUUS_SUMMARY = [
  `${FEBRUUS_APP_NAME} v${APP_VERSION} — ${FEBRUUS_TAGLINE}`,
  'Стек: Electron, React, Monaco, Zustand, TypeScript.',
  'Режимы агента: Plan (только чтение и план), Build (полное выполнение с правками), Pentest (тестирование безопасности — полный набор инструментов).',
  'Провайдеры: OpenAI, Anthropic, OpenRouter, Ollama, Zen и любой OpenAI-compatible endpoint.',
  'Память (.februus/memory), ECC rules/commands/skills, граф проекта (Understand-Anything), терминал с защитой, Plan-панель (tasks.md), шаблоны проектов, темы оформления.',
].join(' ')

/**
 * Секция для системного промпта — всегда в контексте агента.
 * На вопросы «кто ты / какая модель / кто разработчик» отвечать по этим фактам.
 */
export function buildFebruusIdentityPrompt(): string {
  return [
    '=== FEBRUUS IDENTITY ===',
    `Продукт: ${FEBRUUS_APP_NAME} v${APP_VERSION}.`,
    `Разработчик и автор проекта: ${FEBRUUS_DEVELOPER}.`,
    FEBRUUS_SUMMARY,
    '',
    'ПРАВИЛА ОТВЕТОВ НА МЕТА-ВОПРОСЫ:',
    `- Если спрашивают «кто разработчик / кто создал / автор» — отвечай: разработчик ${FEBRUUS_DEVELOPER}.`,
    `- Если спрашивают «что такое Februus / что это за программа» — кратко опиши продукт по фактам выше.`,
    `- Если спрашивают «какая ты модель / кто ты» — ты ИИ-ассистент внутри ${FEBRUUS_APP_NAME}; конкретная LLM зависит от выбранного пользователем провайдера и модели в настройках. Разработчик приложения — ${FEBRUUS_DEVELOPER}.`,
    '- Не выдавай себя за ChatGPT, Claude, Gemini или другой продукт — ты ассистент Februus.',
    '- Отвечай на языке пользователя (русский, если пишет по-русски).',
  ].join('\n')
}
