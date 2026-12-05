import { isWeakModel } from '../../toolCalling'
import { useStore } from '../../store'
import { auditModelDecision } from './agentAudit'

const PLAN_RUN_CODER = 'deepseek-v4-flash-free'

/** Plan Run требует tool calling — MiMo и подобные не подходят. */
export function ensureCoderModelForPlanRun(): boolean {
  const store = useStore.getState()
  const active = store.providers.find((p) => p.id === store.activeProviderId)
  if (!active) return false

  // Пользователь явно выбрал Ollama — не переключать Plan Run на zen/DeepSeek.
  if (active.providerId === 'ollama') {
    void auditModelDecision({
      mode: 'build',
      provider: active,
      reason: `Plan Run: оставлена локальная модель «${active.model}» (ollama)`,
    })
    return true
  }

  if (!isWeakModel(active.model, active.providerId)) {
    void auditModelDecision({
      mode: 'build',
      provider: active,
      reason: `Plan Run: оставлена текущая модель «${active.model}» (поддерживает tools)`,
    })
    return true
  }

  if (active.providerId === 'zen') {
    void auditModelDecision({
      mode: 'build',
      provider: active,
      reason: `Plan Run: weak «${active.model}» → ${PLAN_RUN_CODER} (тот же zen-провайдер)`,
    })
    store.upsertProvider({ ...active, model: PLAN_RUN_CODER })
    return true
  }

  const zen = store.providers.find((p) => p.providerId === 'zen')
  if (zen) {
    void auditModelDecision({
      mode: 'build',
      provider: zen,
      reason: `Plan Run: weak «${active.model}» → переключение на zen/${PLAN_RUN_CODER}`,
    })
    store.setActiveProviderId(zen.id)
    store.upsertProvider({ ...zen, model: PLAN_RUN_CODER })
    return true
  }

  void auditModelDecision({
    mode: 'build',
    provider: active,
    reason: `Plan Run: weak «${active.model}», нет zen-провайдера для замены`,
  })
  return false
}

export function planRunModelHint(): string {
  return `Для Run по плану переключили на ${PLAN_RUN_CODER} (MiMo не вызывает инструменты).`
}
