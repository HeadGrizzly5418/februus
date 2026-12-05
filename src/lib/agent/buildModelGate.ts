import type { ProviderConfig } from '../../types'
import { isWeakModel } from '../../toolCalling'

/** Models that are chat-only — warn in Build, do not hard-block (code path may still progress). */
const BUILD_WEAK_CHAT_MODELS = [/^mimo/i]

export interface BuildModelGateResult {
  blocked: boolean
  message: string
  suggestModel?: string
}

export function checkBuildModelGate(provider: ProviderConfig): BuildModelGateResult {
  const model = provider.model.trim()
  const weakChat = BUILD_WEAK_CHAT_MODELS.some((re) => re.test(model))
  if (weakChat) {
    return {
      blocked: false,
      message:
        `Модель «${model}» — чат/reasoning, слабо вызывает инструменты. ` +
        'Для уверенной работы с проектом лучше deepseek-v4-flash-free или qwen2.5-coder:7b.',
      suggestModel: provider.providerId === 'zen' ? 'deepseek-v4-flash-free' : undefined,
    }
  }
  if (isWeakModel(model, provider.providerId)) {
    return {
      blocked: false,
      message:
        `Модель «${model}» слабо вызывает инструменты. ` +
        'Для создания проектов лучше qwen2.5-coder:7b или deepseek-v4-flash-free.',
    }
  }

  return { blocked: false, message: '' }
}
