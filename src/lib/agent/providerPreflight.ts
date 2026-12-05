import type { ProviderConfig } from '../../types'
import { listOllamaModels, normalizeProviderConfig } from '../../providers'
import { isWeakModel } from '../../toolCalling'
import {
  isLocalProvider,
  LOCAL_MIN_CONTEXT_FOR_TOOLS,
  localContextPreflightWarning,
} from './localLean'

export type PreflightResult =
  | { ok: true; warning?: string }
  | { ok: false; message: string }

/**
 * Fail fast before the agent loop when the provider is unreachable or misconfigured.
 */
export async function preflightProvider(provider: ProviderConfig): Promise<PreflightResult> {
  const p = normalizeProviderConfig(provider)
  if (p.providerId === 'ollama') {
    const base = (p.baseUrl || 'http://localhost:11434').replace(/\/+$/, '')
    try {
      const res = await fetch(`${base}/api/tags`, {
        signal: AbortSignal.timeout(8_000),
      })
      if (!res.ok) {
        return {
          ok: false,
          message:
            `Ollama ответила с ошибкой ${res.status}.\n\n` +
            'Запустите Ollama (иконка в трее) и повторите. ' +
            'Или Settings (Ctrl+,) → другой провайдер (OpenRouter / OpenAI).',
        }
      }
      const models = await listOllamaModels(base)
      const want = p.model.trim()
      const names = models.map((m) => m.name)
      const found = names.some(
        (name) => name === want || name.startsWith(`${want}:`) || want.startsWith(`${name}:`),
      )
      if (!found && names.length > 0) {
        return {
          ok: false,
          message:
            `Модель «${want}» не установлена в Ollama.\n\n` +
            `Доступные: ${names.slice(0, 6).join(', ')}${names.length > 6 ? '…' : ''}\n\n` +
            `В терминале: ollama pull ${want.split(':')[0]}`,
        }
      }
      if (!found && names.length === 0) {
        return {
          ok: false,
          message:
            `В Ollama нет моделей. Скачайте: ollama pull ${want.split(':')[0] || 'qwen2.5-coder:7b'}`,
        }
      }
      const ctxWarn =
        (p.contextSize ?? 0) < LOCAL_MIN_CONTEXT_FOR_TOOLS
          ? ` Контекст ${p.contextSize ?? 'не задан'} — для tools задайте ≥${LOCAL_MIN_CONTEXT_FOR_TOOLS} в Settings (рекомендуем 32768).`
          : ''
      return { ok: true, warning: ctxWarn || undefined }
    } catch {
      return {
        ok: false,
        message:
          'Ollama недоступна (localhost:11434).\n\n' +
          '• Запустите приложение Ollama\n' +
          '• Или смените провайдера: Settings (Ctrl+,) → Модели\n' +
          '• Для кодинга рекомендуем qwen2.5-coder:7b или deepseek-coder',
      }
    }
  }

  if (
    p.providerId === 'openai' ||
    p.providerId === 'openrouter' ||
    p.providerId === 'anthropic' ||
    p.providerId === 'zen' ||
    p.providerId === 'go'
  ) {
    const { getProviderApiKey } = await import('../secretsShim')
    const key = getProviderApiKey(p)
    if (!key?.trim()) {
      return {
        ok: false,
        message:
          `Нет API-ключа для ${p.providerId}.\n\n` +
          'Settings (Ctrl+,) → провайдер → вставьте ключ.',
      }
    }
  }

  if (isWeakModel(p.model, p.providerId)) {
    const local = isLocalProvider(p)
    const gemma4 = local && /gemma-?4|gemma4/i.test(p.model)
    return {
      ok: true,
      warning:
        gemma4
          ? `Gemma 4 «${p.model}»: native tools через Ollama /api/chat (как Ollama Chat). ` +
            'JSON schema → tool_calls → write_file. Fallback rescue если prose.'
          : local && /gemma/i.test(p.model)
            ? `Модель «${p.model}» на Ollama часто пишет длинный текст вместо tools (write_file). ` +
              'Build надёжнее с qwen2.5-coder:7b или deepseek-coder. Februus ограничит длину ответа и продолжит цикл.'
            : local
              ? `Модель «${p.model}» (локальная) может не вызывать tools стабильно. ` +
                'Для Build рекомендуем qwen2.5-coder:7b. Februus использует lean context и короткий maxTokens.'
              : `Модель «${p.model}» часто отвечает текстом вместо инструментов или обрывает длинные сессии без finish_task. ` +
                'Для Build надёжнее: deepseek-v4-flash-free (Zen), qwen2.5-coder:7b (Ollama), gpt-4o. Cursor использует такие модели по умолчанию.',
    }
  }

  if (p.providerId !== 'openai-compatible' && !p.baseUrl?.trim()) {
    return {
      ok: false,
      message:
        `Провайдер «${p.name}» без URL API.\n\n` +
        'Выберите модель заново в шапке чата или настройте провайдер в Settings (Ctrl+,).',
    }
  }

  return { ok: true }
}
