import { Sparkles, Zap, X } from 'lucide-react'
import { useLanguage } from '../lib/i18n'
import { useStore } from '../store'
import { cn } from '../utils'

interface Props {
  onDismiss: () => void
  authConfigApiUrl?: string
}

export function ProviderFirstPickModal({ onDismiss, authConfigApiUrl }: Props) {
  const [lang] = useLanguage()

  const subtitle =
    lang === 'en'
      ? 'Februus is the recommended provider — no API key needed, just pick your speed. You can change this later in Settings.'
      : 'Februus — рекомендуемый провайдер, не требует API-ключа. Просто выбери скорость. Позже можно сменить в настройках.'

  function handlePick(model: string) {
    const resolvedBaseUrl = authConfigApiUrl
      ? `${authConfigApiUrl.replace(/\/+$/, '')}/api/proxy/v1`
      : 'https://februus.pro/api/proxy/v1'

    useStore.getState().upsertProvider({
      id: 'februus-default',
      providerId: 'februus',
      name: 'Februus',
      baseUrl: resolvedBaseUrl,
      model,
      enabled: true,
    })
    useStore.getState().setActiveProviderId('februus-default')
    onDismiss()
  }

  return (
    <div
      data-solid="true"
      className="fixed inset-0 z-[94] bg-black/70 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-fade-in"
    >
      <div
        data-solid-card="true"
        className="w-full max-w-lg flex flex-col bg-bg-elevated border border-border-subtle rounded-2xl overflow-hidden shadow-2xl relative"
        style={{
          boxShadow: '0 24px 80px rgba(0,0,0,0.45), 0 0 0 1px rgb(var(--accent) / 0.12)',
        }}
      >
        <div
          className="h-1 w-full shrink-0"
          style={{
            background: 'linear-gradient(90deg, rgb(var(--accent)), rgb(var(--accent) / 0.3))',
          }}
        />

        <button
          type="button"
          onClick={onDismiss}
          className="absolute top-3 right-3 p-1.5 rounded-lg text-fg-muted hover:text-fg hover:bg-bg-subtle transition-colors"
        >
          <X size={18} />
        </button>

        <div className="px-6 pt-8 pb-4 text-center">
          <div className="mx-auto mb-5 h-16 w-16 rounded-2xl flex items-center justify-center bg-gradient-to-br from-accent/30 to-accent/5 border border-accent/25 shadow-[0_0_32px_rgb(var(--accent)/0.2)]">
            <Sparkles size={32} className="text-accent" strokeWidth={1.5} />
          </div>

          <h2 className="text-xl font-semibold text-fg tracking-tight">
            {lang === 'en' ? 'Choose your provider' : 'Выберите провайдера'}
          </h2>
          <p className="mt-2 text-[13px] text-fg-muted leading-relaxed max-w-sm mx-auto">
            {subtitle}
          </p>
        </div>

        <div className="px-6 pb-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => handlePick('februus-pro')}
            className={cn(
              'w-full flex items-center gap-4 px-4 py-3.5 rounded-xl text-left',
              'bg-accent text-accent-fg font-medium text-[13px]',
              'hover:brightness-110 transition-all shadow-[0_4px_20px_rgb(var(--accent)/0.25)]',
            )}
          >
            <Sparkles size={20} className="shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="font-semibold">
                {lang === 'en' ? 'Februus Pro' : 'Februus Pro'}
              </div>
              <div className="text-[11px] opacity-80">
                {lang === 'en' ? 'Best quality for complex tasks' : 'Лучшее качество для сложных задач'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handlePick('februus-fast')}
            className={cn(
              'w-full flex items-center gap-4 px-4 py-3.5 rounded-xl text-left',
              'border border-border-subtle text-fg text-[13px]',
              'hover:bg-bg-subtle transition-colors',
            )}
          >
            <Zap size={20} className="shrink-0 text-fg-muted" />
            <div className="flex-1 min-w-0">
              <div className="font-semibold">
                {lang === 'en' ? 'Februus Fast' : 'Februus Fast'}
              </div>
              <div className="text-[11px] text-fg-muted">
                {lang === 'en' ? 'Fast responses for simple tasks' : 'Быстрые ответы для простых задач'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onDismiss}
            className={cn(
              'w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl',
              'border border-border-subtle text-fg-muted text-[13px]',
              'hover:text-fg hover:bg-bg-subtle transition-colors mt-1',
            )}
          >
            {lang === 'en' ? 'Skip — I will configure later' : 'Пропустить — настрою позже'}
          </button>
        </div>
      </div>
    </div>
  )
}
