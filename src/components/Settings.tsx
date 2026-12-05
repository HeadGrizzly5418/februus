import { useEffect, useRef, useState } from 'react'
import { X, Plus, Trash2, Check, Eye, EyeOff, RefreshCw, AlertCircle, Cpu, Wifi, WifiOff, FileText, Copy, ExternalLink } from 'lucide-react'
import { useStore } from '../store'
import { PROVIDER_TEMPLATES, ZEN_MODELS, listOllamaModels, listOpenAIModels, listOpenRouterModels, listCapyModels, listCapyProjects, normalizeProviderConfig, type OllamaModelInfo, type OpenRouterModel } from '../providers'
import type { ProviderConfig, ProviderId } from '../types'
import { getProviderApiKey, setProviderApiKey } from '../types'
import { cn, formatBytes, isVisionModel } from '../utils'
import {
  loadHotkeys,
  saveHotkeys,
  formatBinding,
  captureNextBinding,
  DEFAULT_HOTKEYS,
  type HotkeyAction,
  type HotkeyEntry,
} from '../lib/hotkeys'
import {
  BUILTIN_THEMES,
  applyTheme,
  createCustomTheme,
  deleteCustomTheme,
  listAllThemes,
  loadActiveThemeId,
  updateCustomTheme,
  type Theme,
  type ThemePalette,
} from '../lib/themes'
import { useThemeId } from '../lib/useTheme'
import { isLockEnabled, setPassword as setAppPassword, clearPassword, verifyPassword } from '../lib/appLock'
import { BreakReminderSection } from './BreakReminder'
import { AgentNotifySection } from './AgentNotifySection'
import { GodModeSection } from './GodModeSection'
import { AccountSection } from './AccountSection'
import { ProgressionSection } from './ProgressionSection'
import { PentestToolsSection } from './PentestToolsSection'
import { TerminalShellSection } from './TerminalShellSection'
import { ConnectivityIndicator, type ConnectivityStatus } from './ConnectivityIndicator'
import { SUPPORTED_LANGUAGES, useLanguage, useT } from '../lib/i18n'
import { useEscapeClose } from '../lib/useEscapeClose'

/**
 * Probe a provider once after the user clicks «Сохранить» (REQ 7.1, 7.5).
 *
 * Не блокирует save — статус оседает в local state и отображается рядом с
 * именем провайдера через `ConnectivityIndicator`.
 */
async function dispatchListModels(
  p: ProviderConfig,
  apiKey: string | undefined,
  signal: AbortSignal,
): Promise<void> {
  const baseUrl = p.baseUrl ?? ''
  switch (p.providerId) {
    case 'openai':
    case 'openai-compatible':
    case 'openrouter':
      await listOpenAIModels(baseUrl, apiKey, signal)
      return
    case 'zen': {
      // OpenCode Zen: no /models endpoint — probe chat/completions (same path as chat).
      const url = (baseUrl || 'https://opencode.ai/zen/v1').replace(/\/+$/, '') + '/chat/completions'
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`
      const res = await window.februus.net.fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: p.model || 'mimo-v2.5-free',
          messages: [{ role: 'user', content: 'hi' }],
          max_tokens: 1,
        }),
      })
      if (res.ok) return
      // IPC network failure — no HTTP status (fetch failed, timeout, DNS).
      const status = 'status' in res && typeof res.status === 'number' ? res.status : undefined
      if (!status) {
        throw new Error(`Zen API: ${res.error || 'connectivity check failed'}`)
      }
      if (status === 401 || status === 403) {
        throw new Error('Неверный API ключ OpenCode Zen')
      }
      // Any other HTTP response means opencode.ai is reachable (model/rate-limit errors are OK here).
      return
    }
    case 'ollama':
      await listOllamaModels(baseUrl, signal)
      return
    case 'capy':
      if (!apiKey) throw new Error('Нужен API ключ Capy для проверки')
      await listCapyModels(baseUrl, apiKey)
      return
    case 'anthropic': {
      // Anthropic не отдаёт /v1/models публично; делаем HEAD на /messages.
      // 405 (Method Not Allowed) трактуем как «дошли до API» — REQ 7.1 + design.md TODO.
      const url = (baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '') + '/messages'
      const headers: Record<string, string> = {}
      if (apiKey) {
        headers['x-api-key'] = apiKey
        headers['anthropic-version'] = '2023-06-01'
      }
      const r = await fetch(url, { method: 'HEAD', headers, signal })
      if (r.status >= 500) {
        throw new Error(`Anthropic ${r.status}: ${r.statusText}`)
      }
      return
    }
    default:
      throw new Error(`Неизвестный providerId: ${p.providerId}`)
  }
}

export function SettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { providers, upsertProvider, removeProvider, activeProviderId, setActiveProviderId } = useStore()
  const [editing, setEditing] = useState<ProviderConfig | null>(null)
  const t = useT()
  // Esc — закрыть модалку.
  useEscapeClose(open, onClose)
  // API keys live in the secrets shim (transitional; final IPC lands in task
  // 2.2). The editor keeps a parallel local state so the user can type a key
  // without it landing in `ProviderConfig`.
  const [editingApiKey, setEditingApiKey] = useState<string>('')
  const [showKey, setShowKey] = useState(false)
  // Per-provider connectivity status — transient, sbrasываются при закрытии
  // модалки (REQ 7.x; tests run only on save — REQ 7.8).
  const [connectivity, setConnectivity] = useState<Record<string, ConnectivityStatus>>({})

  if (!open) return null

  function startNew(providerId: ProviderId) {
    const tpl = PROVIDER_TEMPLATES.find((t) => t.id === providerId)!
    setEditing({
      id: crypto.randomUUID(),
      providerId,
      name: tpl.label,
      baseUrl: tpl.defaultBaseUrl,
      model: tpl.defaultModel,
      enabled: true,
    })
    setEditingApiKey('')
  }

  function startEdit(p: ProviderConfig) {
    setEditing({ ...p })
    setEditingApiKey(getProviderApiKey(p) ?? '')
    setShowKey(false)
  }

  function save() {
    if (!editing) return
    const normalized = normalizeProviderConfig(editing)
    upsertProvider(normalized)
    setProviderApiKey(normalized.id, editingApiKey || undefined)
    runConnectivityTest(normalized, editingApiKey || undefined)
    setEditing(null)
    setEditingApiKey('')
  }

  function runConnectivityTest(p: ProviderConfig, apiKey: string | undefined) {
    setConnectivity((s) => ({ ...s, [p.id]: { kind: 'pending' } }))
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 10_000) // REQ 7.6
    dispatchListModels(p, apiKey, ctl.signal)
      .then(() => {
        setConnectivity((s) => ({ ...s, [p.id]: { kind: 'ok' } }))
      })
      .catch((e: unknown) => {
        const err = e as { name?: string; message?: string }
        if (err?.name === 'AbortError') {
          setConnectivity((s) => ({ ...s, [p.id]: { kind: 'timeout' } }))
        } else {
          const message = String(err?.message ?? e).slice(0, 200)
          setConnectivity((s) => ({ ...s, [p.id]: { kind: 'error', message } }))
        }
      })
      .finally(() => {
        clearTimeout(timer)
      })
  }

  const tpl = editing ? PROVIDER_TEMPLATES.find((t) => t.id === editing.providerId) : null

  return (
    <div
      onClick={onClose}
      data-solid="true"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[82vh] flex flex-col bg-bg-elevated border border-border-subtle rounded-xl overflow-hidden shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-border-subtle">
          <div className="text-[14px] font-semibold text-fg">{t('settings.title')}</div>
          <button onClick={onClose} className="text-fg-muted hover:text-fg p-1 rounded hover:bg-bg-subtle" title={t('settings.close')}>
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-5 space-y-5">
          {/* Active providers list */}
          <div className="space-y-2">
            {providers.length === 0 ? (
              <div className="text-[12px] text-fg-muted">Пока нет добавленных моделей.</div>
            ) : (
              providers.map((p) => {
                const tpl = PROVIDER_TEMPLATES.find((t) => t.id === p.providerId)!
                const isActive = activeProviderId === p.id
                const hasKey = !!getProviderApiKey(p)
                const needsKey = tpl.needsApiKey
                return (
                  <div
                    key={p.id}
                    className={cn(
                      'flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border transition-colors',
                      isActive ? 'border-accent/40 bg-accent/5' : 'border-border-subtle bg-bg',
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="h-8 w-8 rounded-md inline-flex items-center justify-center text-[11px] font-bold"
                        style={{ background: providerColor(p.providerId) + '22', color: providerColor(p.providerId) }}
                      >
                        {tpl.label.slice(0, 1)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] text-fg truncate flex items-center gap-1.5">
                          {p.name}
                          <ConnectivityIndicator status={connectivity[p.id] ?? { kind: 'idle' }} />
                          {needsKey && hasKey && (
                            <span
                              className="text-[10px] inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/20"
                              title="API-ключ сохранён"
                            >
                              <Check size={9} /> ключ
                            </span>
                          )}
                          {needsKey && !hasKey && (
                            <span
                              className="text-[10px] inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/20"
                              title="API-ключ не задан"
                            >
                              <AlertCircle size={9} /> нет ключа
                            </span>
                          )}
                        </div>
                        <div className="text-[11.5px] text-fg-muted truncate">
                          {tpl.label} · {p.model}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {!isActive && (
                        <button
                          onClick={() => setActiveProviderId(p.id)}
                          className="text-[11.5px] px-2 py-1 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle"
                        >
                          Сделать активной
                        </button>
                      )}
                      {isActive && (
                        <span className="text-[11px] inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/15 text-accent">
                          <Check size={11} /> активна
                        </span>
                      )}
                      <button
                        onClick={() => startEdit(p)}
                        className="text-[11.5px] px-2 py-1 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle"
                      >
                        Изменить
                      </button>
                      <button
                        onClick={() => removeProvider(p.id)}
                        className="p-1.5 rounded text-fg-subtle hover:text-red-400 hover:bg-bg-subtle"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* Add new */}
          <div>
            <div className="text-[11px] uppercase tracking-wider text-fg-subtle mb-2">Добавить модель</div>
            <div className="grid grid-cols-2 gap-2">
              {PROVIDER_TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => startNew(t.id)}
                  className="text-left p-3 rounded-lg border border-border-subtle hover:border-accent/40 hover:bg-bg-subtle transition-colors group"
                >
                  <div className="flex items-center gap-2">
                    <div
                      className="h-7 w-7 rounded-md inline-flex items-center justify-center text-[11px] font-bold"
                      style={{ background: providerColor(t.id) + '22', color: providerColor(t.id) }}
                    >
                      {t.label.slice(0, 1)}
                    </div>
                    <div className="text-[13px] text-fg group-hover:text-fg">{t.label}</div>
                    <Plus size={13} className="ml-auto text-fg-subtle group-hover:text-accent" />
                  </div>
                  <div className="mt-1.5 text-[11.5px] text-fg-muted">{t.description}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Editor */}
          {editing && tpl && (
            <div className="p-4 rounded-lg border border-border-subtle bg-bg space-y-3">
              <div className="flex items-center gap-2">
                <div
                  className="h-7 w-7 rounded-md inline-flex items-center justify-center text-[11px] font-bold"
                  style={{ background: providerColor(editing.providerId) + '22', color: providerColor(editing.providerId) }}
                >
                  {tpl.label.slice(0, 1)}
                </div>
                <div className="text-[12.5px] text-fg">{tpl.label}</div>
              </div>

              <Field label="Название">
                <input
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className={inputCls}
                />
              </Field>

              {editing.providerId !== 'februus' && (
                <Field label="Base URL">
                  <input
                    value={editing.baseUrl ?? ''}
                    onChange={(e) => setEditing({ ...editing, baseUrl: e.target.value })}
                    placeholder={tpl.defaultBaseUrl}
                    className={inputCls}
                  />
                </Field>
              )}

              {tpl.needsApiKey && (
                <Field label="API ключ">
                  <div className="relative">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={editingApiKey}
                      onChange={(e) => setEditingApiKey(e.target.value)}
                      placeholder="sk-..."
                      className={cn(inputCls, 'pr-9')}
                    />
                    <button
                      onClick={() => setShowKey((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg"
                    >
                      {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </div>
                  {editingApiKey && (
                    <div className="mt-1 text-[10.5px] text-emerald-300/80 inline-flex items-center gap-1">
                      <Check size={10} /> Будет сохранён локально на этом устройстве и подхвачен после перезапуска.
                    </div>
                  )}
                </Field>
              )}

              {editing.providerId === 'capy' && (
                <Field label="Project ID">
                  <CapyProjectPicker
                    baseUrl={editing.baseUrl ?? tpl.defaultBaseUrl ?? ''}
                    apiKey={editingApiKey}
                    selected={editing.projectId ?? ''}
                    onSelect={(id) => setEditing({ ...editing, projectId: id })}
                  />
                </Field>
              )}

              {editing.providerId === 'capy' && (
                <Field label="Reasoning (рассуждения модели)">
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ['off', 'Off — дешевле всего'],
                        ['minimal', 'Minimal'],
                        ['low', 'Low'],
                        ['medium', 'Medium'],
                        ['high', 'High'],
                      ] as const
                    ).map(([val, label]) => {
                      const active = (editing.reasoningMode ?? 'off') === val
                      return (
                        <button
                          key={val}
                          onClick={() => setEditing({ ...editing, reasoningMode: val })}
                          className={cn(
                            'text-[11px] px-2 py-0.5 rounded-full border transition-colors',
                            active
                              ? 'bg-accent/20 border-accent/40 text-fg'
                              : 'bg-bg-subtle border-border-subtle text-fg-muted hover:text-fg',
                          )}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                  <div className="text-[10.5px] text-fg-subtle mt-1">
                    Off отключает скрытые reasoning-токены (экономит до 60–80% стоимости).
                  </div>
                </Field>
              )}

              <Field label="Модель">
                {editing.providerId === 'ollama' ? (
                  <OllamaModelPicker
                    baseUrl={editing.baseUrl ?? tpl.defaultBaseUrl ?? 'http://localhost:11434'}
                    selected={editing.model}
                    onSelect={(m) => setEditing({ ...editing, model: m })}
                  />
                ) : editing.providerId === 'openrouter' ? (
                  <OpenRouterModelPicker
                    suggestions={tpl.modelSuggestions}
                    selected={editing.model}
                    onSelect={(m) => setEditing({ ...editing, model: m })}
                  />
                ) : editing.providerId === 'zen' ? (
                  <ZenModelPicker
                    suggestions={tpl.modelSuggestions}
                    selected={editing.model}
                    onSelect={(m) => setEditing({ ...editing, model: m })}
                  />
                ) : editing.providerId === 'openai' ? (
                  <OpenAIModelPicker
                    baseUrl={editing.baseUrl ?? tpl.defaultBaseUrl ?? ''}
                    apiKey={editingApiKey}
                    suggestions={tpl.modelSuggestions}
                    selected={editing.model}
                    onSelect={(m) => setEditing({ ...editing, model: m })}
                  />
                ) : editing.providerId === 'capy' ? (
                  <CapyModelPicker
                    baseUrl={editing.baseUrl ?? tpl.defaultBaseUrl ?? ''}
                    apiKey={editingApiKey}
                    suggestions={tpl.modelSuggestions}
                    selected={editing.model}
                    onSelect={(m) => setEditing({ ...editing, model: m })}
                  />
                ) : (
                  <ManualModelPicker
                    suggestions={tpl.modelSuggestions}
                    selected={editing.model}
                    placeholder={tpl.defaultModel}
                    onSelect={(m) => setEditing({ ...editing, model: m })}
                  />
                )}
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Размер контекста (токенов)">
                  <ContextSizePicker
                    value={editing.contextSize}
                    isOllama={editing.providerId === 'ollama'}
                    onChange={(n) => setEditing({ ...editing, contextSize: n })}
                  />
                </Field>
                <Field label="Температура">
                  <input
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={editing.temperature ?? ''}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        temperature: e.target.value === '' ? undefined : Number(e.target.value),
                      })
                    }
                    placeholder="по умолчанию"
                    className={inputCls}
                  />
                </Field>
              </div>

              {editing.providerId === 'ollama' && (
                <div className="text-[11px] text-fg-muted bg-bg-elevated/50 border border-border-subtle rounded-md px-2.5 py-1.5">
                  Если получаете <code className="font-mono">cudaMalloc out of memory</code> — уменьшите размер контекста (1024–4096) или выберите более лёгкую модель.
                </div>
              )}
              {editing.providerId === 'openrouter' && (
                <div className="text-[11px] text-fg-muted bg-bg-elevated/50 border border-border-subtle rounded-md px-2.5 py-1.5 space-y-1">
                  <div>
                    Получите ключ на{' '}
                    <a
                      href="https://openrouter.ai/keys"
                      target="_blank"
                      rel="noreferrer"
                      className="text-accent hover:underline"
                    >
                      openrouter.ai/keys
                    </a>
                    . Доступ ко всем моделям по одному ключу с пополняемым балансом.
                  </div>
                  <div className="text-fg-subtle">
                    Бесплатные варианты: модели с суффиксом <code className="font-mono">:free</code>.
                  </div>
                </div>
              )}
              {editing.providerId === 'capy' && (
                <div className="text-[11px] text-fg-muted bg-bg-elevated/50 border border-border-subtle rounded-md px-2.5 py-1.5 space-y-1">
                  <div>
                    Создайте токен <code className="font-mono">capy_…</code> на{' '}
                    <a
                      href="https://capy.ai/settings/tokens"
                      target="_blank"
                      rel="noreferrer"
                      className="text-accent hover:underline"
                    >
                      capy.ai/settings/tokens
                    </a>{' '}
                    и выберите Project ID выше.
                  </div>
                  <div className="text-fg-subtle">
                    Capy запускает задачи в собственной VM — ответы приходят с задержкой 5–60 секунд.
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  onClick={() => {
                    setEditing(null)
                    setEditingApiKey('')
                  }}
                  className="px-3 py-1.5 text-[12px] rounded-md text-fg-muted hover:text-fg hover:bg-bg-subtle"
                >
                  Отмена
                </button>
                <button
                  onClick={save}
                  disabled={!editing.model.trim()}
                  className="px-3 py-1.5 text-[12px] rounded-md bg-accent hover:bg-accent-hover text-white disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Сохранить
                </button>
              </div>
            </div>
          )}

          {/* Account — выход из Februus access */}
          <AccountSection />

          {/* Progression — XP, уровень, квесты */}
          <ProgressionSection />

          {/* Orchestrator settings */}
          <OrchestratorSection />

          {/* God mode — v4.md as main system prompt */}
          <GodModeSection />

          {/* Tools / extras */}
          <ToolsSection />

          {/* Language */}
          <LanguageSection />

          {/* Themes */}
          <ThemesSection />

          {/* Hotkeys */}
          <HotkeysSection />
        </div>
      </div>
    </div>
  )
}

const inputCls =
  'w-full px-2.5 py-1.5 text-[12.5px] bg-bg-elevated border border-border-subtle rounded-md outline-none focus:border-accent/50 placeholder:text-fg-subtle text-fg'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11.5px] text-fg-muted mb-1">{label}</div>
      {children}
    </div>
  )
}

function ContextSizePicker({
  value,
  isOllama,
  onChange,
}: {
  value: number | undefined
  isOllama: boolean
  onChange: (n: number | undefined) => void
}) {
  const presets = isOllama ? [1024, 2048, 4096, 8192, 16384] : [4096, 8192, 16384, 32768, 128000]
  return (
    <div className="space-y-1.5">
      <input
        type="number"
        min={256}
        step={256}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
        placeholder={isOllama ? 'по умолчанию (2048)' : 'по умолчанию модели'}
        className={inputCls}
      />
      <div className="flex flex-wrap gap-1">
        {presets.map((p) => (
          <button
            key={p}
            onClick={() => onChange(p)}
            className={cn(
              'text-[11px] px-2 py-0.5 rounded-full border transition-colors',
              value === p
                ? 'bg-accent/20 border-accent/40 text-fg'
                : 'bg-bg-subtle border-border-subtle text-fg-muted hover:text-fg',
            )}
          >
            {p >= 1000 ? `${(p / 1024).toFixed(p % 1024 === 0 ? 0 : 1)}k` : p}
          </button>
        ))}
        {value !== undefined && (
          <button
            onClick={() => onChange(undefined)}
            className="text-[11px] px-2 py-0.5 rounded-full border border-border-subtle text-fg-subtle hover:text-fg"
          >
            сброс
          </button>
        )}
      </div>
    </div>
  )
}

function ManualModelPicker({  suggestions,
  selected,
  placeholder,
  onSelect,
}: {
  suggestions: string[]
  selected: string
  placeholder: string
  onSelect: (m: string) => void
}) {
  return (
    <div>
      <input
        value={selected}
        onChange={(e) => onSelect(e.target.value)}
        placeholder={placeholder}
        className={inputCls}
      />
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1.5">
          {suggestions.map((m) => (
            <button
              key={m}
              onClick={() => onSelect(m)}
              className={cn(
                'text-[11px] px-2 py-0.5 rounded-full border transition-colors',
                selected === m
                  ? 'bg-accent/20 border-accent/40 text-fg'
                  : 'bg-bg-subtle border-border-subtle text-fg-muted hover:text-fg',
              )}
            >
              {m}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function OllamaModelPicker({
  baseUrl,
  selected,
  onSelect,
}: {
  baseUrl: string
  selected: string
  onSelect: (m: string) => void
}) {
  const [models, setModels] = useState<OllamaModelInfo[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [custom, setCustom] = useState(selected)
  const debouncedUrl = useDebounced(baseUrl, 400)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const list = await listOllamaModels(debouncedUrl)
      setModels(list)
      // Auto-pick first if current selection is empty / not present
      if ((!selected || !list.find((m) => m.name === selected)) && list.length > 0) {
        onSelect(list[0].name)
        setCustom(list[0].name)
      }
    } catch (e: any) {
      setError(e?.message ?? 'Не удалось подключиться к Ollama')
      setModels([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedUrl])

  useEffect(() => {
    setCustom(selected)
  }, [selected])

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11.5px]">
          {loading ? (
            <>
              <RefreshCw size={11} className="animate-spin text-fg-muted" />
              <span className="text-fg-muted">Поиск моделей...</span>
            </>
          ) : error ? (
            <>
              <WifiOff size={11} className="text-amber-400" />
              <span className="text-amber-300/90 truncate max-w-[260px]" title={error}>
                Ollama недоступна
              </span>
            </>
          ) : (
            <>
              <Wifi size={11} className="text-emerald-400" />
              <span className="text-fg-muted">
                {models?.length ?? 0} {pluralRu(models?.length ?? 0, ['модель', 'модели', 'моделей'])} установлено
              </span>
            </>
          )}
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1 text-[11.5px] text-fg-muted hover:text-fg px-2 py-1 rounded hover:bg-bg-subtle disabled:opacity-40"
        >
          <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
          Обновить
        </button>
      </div>

      {error ? (
        <div className="flex items-start gap-2 px-2.5 py-2 rounded-md border border-amber-500/20 bg-amber-500/5 text-[11.5px] text-amber-200/90">
          <AlertCircle size={13} className="mt-0.5 shrink-0" />
          <div className="space-y-1">
            <div>{error}</div>
            <div className="text-fg-muted">
              Запустите Ollama: <code className="bg-bg px-1 py-0.5 rounded">ollama serve</code>, либо проверьте Base URL.
            </div>
          </div>
        </div>
      ) : models === null ? (
        <div className="px-2.5 py-2 rounded-md border border-border-subtle bg-bg text-[11.5px] text-fg-muted">
          {loading ? 'Загрузка списка моделей...' : 'Подключаюсь к Ollama...'}
        </div>
      ) : models.length === 0 ? (
        <div className="px-2.5 py-2 rounded-md border border-border-subtle bg-bg text-[11.5px] text-fg-muted">
          Нет установленных моделей. Скачайте, например:{' '}
          <code className="bg-bg-subtle px-1 py-0.5 rounded">ollama pull qwen2.5-coder:7b</code>
        </div>
      ) : (
        <div className="max-h-56 overflow-auto rounded-md border border-border-subtle bg-bg">
          {models.map((m) => {
            const active = selected === m.name
            const vision = isVisionModel(m.name)
            return (
              <button
                key={m.name}
                onClick={() => {
                  onSelect(m.name)
                  setCustom(m.name)
                }}
                className={cn(
                  'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors',
                  active ? 'bg-accent/10' : 'hover:bg-bg-subtle',
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Cpu size={12} className={active ? 'text-accent' : 'text-fg-subtle'} />
                  <span className={cn('text-[12.5px] font-mono truncate', active ? 'text-fg' : 'text-fg')}>
                    {m.name}
                  </span>
                  {vision && (
                    <span
                      className="text-[10px] px-1 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/20"
                      title="Vision-модель: высокий расход VRAM, может не загрузиться на 8–11 GiB GPU"
                    >
                      vision
                    </span>
                  )}
                  {m.parameterSize && (
                    <span className="text-[10.5px] px-1 py-0.5 rounded bg-bg-subtle text-fg-muted">
                      {m.parameterSize}
                    </span>
                  )}
                  {m.quantization && (
                    <span className="text-[10.5px] px-1 py-0.5 rounded bg-bg-subtle text-fg-muted">
                      {m.quantization}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {m.size && <span className="text-[10.5px] text-fg-subtle">{formatBytes(m.size)}</span>}
                  {active && <Check size={12} className="text-accent" />}
                </div>
              </button>
            )
          })}
        </div>
      )}

      {selected && isVisionModel(selected) && (
        <div className="flex items-start gap-2 px-2.5 py-1.5 rounded-md border border-amber-500/20 bg-amber-500/5 text-[11.5px] text-amber-200/90">
          <AlertCircle size={12} className="mt-0.5 shrink-0" />
          <div>
            Это vision-модель — она требует значительно больше VRAM для своего визуального энкодера. На GPU с 8–11 GiB часто падает с OOM. Для кода берите текстовые модели: <code className="font-mono">qwen2.5-coder:7b</code>, <code className="font-mono">llama3.1:8b</code>, <code className="font-mono">mistral:7b</code>.
          </div>
        </div>
      )}

      <div>
        <div className="text-[11px] text-fg-subtle mb-1">или введите имя вручную</div>
        <input
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value)
            onSelect(e.target.value)
          }}
          placeholder="например, llama3.2:latest"
          className={inputCls}
        />
      </div>
    </div>
  )
}

function OpenAIModelPicker({
  baseUrl,
  apiKey,
  suggestions,
  selected,
  onSelect,
}: {
  baseUrl: string
  apiKey?: string
  suggestions: string[]
  selected: string
  onSelect: (m: string) => void
}) {
  const [models, setModels] = useState<string[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const debouncedUrl = useDebounced(baseUrl, 400)
  const debouncedKey = useDebounced(apiKey ?? '', 400)

  async function load() {
    if (!debouncedKey) {
      setModels(null)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const list = await listOpenAIModels(debouncedUrl, debouncedKey)
      setModels(list)
    } catch (e: any) {
      setError(e?.message ?? 'Ошибка запроса')
      setModels(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedUrl, debouncedKey])

  return (
    <div className="space-y-2">
      <input
        value={selected}
        onChange={(e) => onSelect(e.target.value)}
        placeholder="gpt-4o-mini"
        className={inputCls}
      />
      <div className="flex items-center justify-between text-[11.5px]">
        <div className="text-fg-muted">
          {loading ? 'Загрузка списка...' : models ? `${models.length} моделей доступно` : 'Введите API ключ для списка'}
        </div>
        {apiKey && (
          <button
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1 text-fg-muted hover:text-fg px-2 py-1 rounded hover:bg-bg-subtle disabled:opacity-40"
          >
            <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
            Обновить
          </button>
        )}
      </div>
      {error && (
        <div className="text-[11.5px] text-amber-300/90">⚠ {error}</div>
      )}
      <div className="flex flex-wrap gap-1">
        {(models ?? suggestions).slice(0, 24).map((m) => (
          <button
            key={m}
            onClick={() => onSelect(m)}
            className={cn(
              'text-[11px] px-2 py-0.5 rounded-full border transition-colors',
              selected === m
                ? 'bg-accent/20 border-accent/40 text-fg'
                : 'bg-bg-subtle border-border-subtle text-fg-muted hover:text-fg',
            )}
          >
            {m}
          </button>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// OpenCode Zen Model Picker — uses static ZEN_MODELS list (no /models endpoint)
// ---------------------------------------------------------------------------
function ZenModelPicker({
  suggestions,
  selected,
  onSelect,
}: {
  suggestions: string[]
  selected: string
  onSelect: (m: string) => void
}) {
  const [filter, setFilter] = useState<'all' | 'free' | 'paid'>('all')
  const [search, setSearch] = useState('')

  const filtered = ZEN_MODELS.filter((m) => {
    if (filter === 'free' && !m.isFree) return false
    if (filter === 'paid' && m.isFree) return false
    if (search && !m.id.toLowerCase().includes(search.toLowerCase()) && !m.name.toLowerCase().includes(search.toLowerCase())) return false
    return true
  })

  return (
    <div className="space-y-2">
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Поиск моделей..."
        className={inputCls}
      />
      <div className="flex items-center gap-2 text-[11.5px]">
        <div className="text-fg-muted">{filtered.length} моделей доступно</div>
        <div className="flex gap-1 ml-auto">
          {(['all', 'free', 'paid'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cn(
                'text-[10px] px-2 py-0.5 rounded-full border transition-colors',
                filter === f
                  ? 'bg-accent/20 border-accent/40 text-fg'
                  : 'bg-bg-subtle border-border-subtle text-fg-muted hover:text-fg',
              )}
            >
              {f === 'all' ? 'Все' : f === 'free' ? 'Free' : 'Paid'}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        {filtered.map((m) => (
          <button
            key={m.id}
            onClick={() => onSelect(m.id)}
            className={cn(
              'text-[11px] px-2 py-0.5 rounded-full border transition-colors',
              selected === m.id
                ? 'bg-accent/20 border-accent/40 text-fg'
                : 'bg-bg-subtle border-border-subtle text-fg-muted hover:text-fg',
            )}
            title={m.description}
          >
            {m.name}
            {m.isFree && <span className="ml-1 text-green-400">★</span>}
          </button>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// OpenRouter Model Picker — со списком моделей и фильтром Free/Paid
// ---------------------------------------------------------------------------

function OpenRouterModelPicker({
  suggestions,
  selected,
  onSelect,
}: {
  suggestions: string[]
  selected: string
  onSelect: (m: string) => void
}) {
  const [models, setModels] = useState<OpenRouterModel[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'free' | 'paid'>('all')
  const [search, setSearch] = useState('')
  const [showUnavailable, setShowUnavailable] = useState(false)

  async function load() {
    setLoading(true)
    setError(null)
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 20_000)
    try {
      const list = await listOpenRouterModels(undefined, ctl.signal)
      setModels(list)
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(
        e instanceof DOMException && e.name === 'AbortError'
          ? 'Таймаут: openrouter.ai не ответил за 20 сек. Проверьте VPN/интернет.'
          : msg,
      )
      setModels(null)
    } finally {
      clearTimeout(timer)
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  // Filter & search.
  // По умолчанию мёртвые модели (без pricing/context) скрыты, чтобы пользователь
  // не выбрал ту, которая вернёт 404. Включить их обратно можно тоглом
  // «Показать недоступные».
  const filtered = (models ?? []).filter((m) => {
    if (!showUnavailable && !m.available) return false
    if (filter === 'free' && !m.isFree) return false
    if (filter === 'paid' && m.isFree) return false
    if (search) {
      const q = search.toLowerCase()
      const hay = (m.id + ' ' + m.name).toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  const counts = {
    all: (models ?? []).filter((m) => m.available).length,
    free: (models ?? []).filter((m) => m.isFree && m.available).length,
    paid: (models ?? []).filter((m) => !m.isFree && m.available).length,
    unavailable: (models ?? []).filter((m) => !m.available).length,
  }

  // Найдём текущую выбранную модель в каталоге, чтобы показать её
  // развёрнутую карточку наверху и предупреждение если она «мертва».
  const selectedModel = (models ?? []).find((m) => m.id === selected)
  const selectedAvailable = selectedModel?.available

  // Форматирование цены: показываем минимум 2 знака, для очень дешёвых
  // моделей переходим на 4 чтобы не было «0.00» при реальной цене.
  function fmtPrice(usdPerMTok: number): string {
    if (usdPerMTok === 0) return 'free'
    if (usdPerMTok < 0.01) return '$' + usdPerMTok.toFixed(4)
    if (usdPerMTok < 1) return '$' + usdPerMTok.toFixed(3)
    return '$' + usdPerMTok.toFixed(2)
  }

  return (
    <div className="space-y-2">
      {/* Текущий выбор — карточка с предупреждением если мертва */}
      {selectedModel ? (
        <div
          className={cn(
            'rounded-md border px-2.5 py-2 text-[12px]',
            selectedAvailable
              ? 'border-accent/40 bg-accent/8'
              : 'border-rose-500/40 bg-rose-500/8',
          )}
        >
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[12px]">
              {selectedModel.isFree ? '🆓' : '💰'}
            </span>
            <span className="font-medium text-fg flex-1 truncate">
              {selectedModel.name}
            </span>
            {!selectedAvailable && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 border border-rose-500/30 uppercase tracking-wider">
                Удалена
              </span>
            )}
          </div>
          <div className="font-mono text-[10.5px] text-fg-muted truncate">
            {selectedModel.id}
          </div>
          {!selectedAvailable && (
            <div className="text-[11px] text-rose-200 mt-1.5">
              ⚠ Эта модель удалена с OpenRouter — запросы вернут 404. Выберите
              другую из списка ниже.
            </div>
          )}
        </div>
      ) : selected ? (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/8 px-2.5 py-1.5 text-[11.5px] text-amber-200">
          ⚠ Модель <code className="font-mono">{selected}</code> отсутствует в каталоге
          OpenRouter. Скорее всего она была удалена. Выберите другую ниже.
        </div>
      ) : null}

      {/* Filter tabs */}
      <div className="flex items-center gap-1.5 text-[11px]">
        <button
          onClick={() => setFilter('all')}
          className={cn(
            'px-2 py-0.5 rounded border transition-colors',
            filter === 'all'
              ? 'bg-accent/20 border-accent/40 text-fg'
              : 'bg-bg-subtle border-border-subtle text-fg-muted hover:text-fg',
          )}
        >
          Все ({counts.all})
        </button>
        <button
          onClick={() => setFilter('free')}
          className={cn(
            'px-2 py-0.5 rounded border transition-colors',
            filter === 'free'
              ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
              : 'bg-bg-subtle border-border-subtle text-fg-muted hover:text-fg',
          )}
        >
          🆓 Бесплатные ({counts.free})
        </button>
        <button
          onClick={() => setFilter('paid')}
          className={cn(
            'px-2 py-0.5 rounded border transition-colors',
            filter === 'paid'
              ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
              : 'bg-bg-subtle border-border-subtle text-fg-muted hover:text-fg',
          )}
        >
          💰 Платные ({counts.paid})
        </button>
        <div className="flex-1" />
        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1 text-fg-muted hover:text-fg px-2 py-0.5 rounded hover:bg-bg-subtle disabled:opacity-40"
          title="Перезагрузить список с openrouter.ai"
        >
          <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
          Обновить
        </button>
      </div>

      {/* Search */}
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Поиск: claude, gpt, llama, deepseek, qwen..."
        className={cn(inputCls, 'text-[12px]')}
      />

      {error && (
        <div className="text-[11.5px] text-amber-300/90">⚠ {error}</div>
      )}

      {/* Model list */}
      <div className="max-h-[360px] overflow-auto rounded-md border border-border-subtle">
        {loading && !models && (
          <div className="text-[11.5px] text-fg-muted px-3 py-2">
            Загрузка списка моделей с openrouter.ai...
          </div>
        )}
        {!loading && models && filtered.length === 0 && (
          <div className="text-[11.5px] text-fg-muted px-3 py-2">
            {search
              ? 'Ничего не найдено. Попробуйте другой запрос или нажмите «Показать недоступные».'
              : 'Нет моделей в этой категории'}
          </div>
        )}
        {!models && !loading && (
          <div className="space-y-1 p-1.5">
            <div className="text-[11px] text-fg-subtle px-1">Рекомендуемые:</div>
            {suggestions.map((m) => (
              <button
                key={m}
                onClick={() => onSelect(m)}
                className={cn(
                  'w-full text-left text-[11.5px] px-2 py-1 rounded font-mono transition-colors',
                  selected === m
                    ? 'bg-accent/15 text-fg'
                    : 'hover:bg-bg-subtle text-fg-muted',
                )}
              >
                {m.endsWith(':free') ? '🆓 ' : '💰 '}
                {m}
              </button>
            ))}
          </div>
        )}
        {filtered.map((m) => (
          <button
            key={m.id}
            onClick={() => onSelect(m.id)}
            title={m.description}
            className={cn(
              'w-full text-left px-3 py-2 border-b border-border-subtle/40 last:border-b-0 transition-colors',
              selected === m.id
                ? 'bg-accent/15'
                : 'hover:bg-bg-subtle',
              !m.available && 'opacity-55',
            )}
          >
            {/* Row 1: name + badge + price */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] shrink-0">
                {m.isFree ? '🆓' : '💰'}
              </span>
              <span
                className={cn(
                  'text-[12px] flex-1 truncate font-medium',
                  selected === m.id ? 'text-fg' : 'text-fg',
                )}
              >
                {m.name}
              </span>
              {!m.available && (
                <span className="text-[9.5px] px-1 py-0 rounded bg-rose-500/15 text-rose-200 border border-rose-500/25 uppercase tracking-wider whitespace-nowrap">
                  Недоступна
                </span>
              )}
              {m.contextLength ? (
                <span className="text-[10px] text-fg-subtle whitespace-nowrap">
                  {m.contextLength >= 1000
                    ? (m.contextLength / 1000).toFixed(0) + 'K'
                    : m.contextLength}
                </span>
              ) : null}
            </div>
            {/* Row 2: id + price */}
            <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-fg-subtle">
              <span className="font-mono truncate flex-1">{m.id}</span>
              {!m.isFree && m.promptPrice > 0 && (
                <span className="whitespace-nowrap">
                  in {fmtPrice(m.promptPrice)} · out {fmtPrice(m.completionPrice)} / 1M
                </span>
              )}
            </div>
          </button>
        ))}
      </div>

      {/* Toggle unavailable */}
      {(counts.unavailable > 0 || showUnavailable) && (
        <label className="flex items-center gap-2 text-[11px] text-fg-muted cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showUnavailable}
            onChange={(e) => setShowUnavailable(e.target.checked)}
            className="accent-accent"
          />
          Показать недоступные модели ({counts.unavailable})
        </label>
      )}

      <div className="text-[10.5px] text-fg-subtle leading-relaxed">
        🆓 Бесплатные модели имеют общий rate limit ~50 запросов/день.
        💰 Платные используют ваш баланс на openrouter.ai.
        Список обновляется при открытии — нажмите «Обновить» если на сайте появилась новая модель.
      </div>
    </div>
  )
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  const t = useRef<number>()
  useEffect(() => {
    window.clearTimeout(t.current)
    t.current = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(t.current)
  }, [value, ms])
  return v
}

function pluralRu(n: number, forms: [string, string, string]) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return forms[0]
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1]
  return forms[2]
}

function providerColor(id: ProviderId): string {
  switch (id) {
    case 'openai':
      return '#10a37f'
    case 'anthropic':
      return '#cc785c'
    case 'ollama':
      return '#7c5cff'
    case 'openai-compatible':
      return '#5b9dff'
    case 'openrouter':
      return '#ff6b35'
    case 'capy':
      return '#22c55e'
    case 'zen':
      return '#10b981'
    case 'go':
      return '#06b6d4'
    case 'februus':
      return '#8b5cf6'
  }
  return '#7c5cff'
}


function CapyModelPicker({
  baseUrl,
  apiKey,
  suggestions,
  selected,
  onSelect,
}: {
  baseUrl: string
  apiKey?: string
  suggestions: string[]
  selected: string
  onSelect: (m: string) => void
}) {
  const [models, setModels] = useState<string[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const debouncedKey = useDebounced(apiKey ?? '', 400)
  const debouncedUrl = useDebounced(baseUrl, 400)

  async function load() {
    if (!debouncedKey) {
      setModels(null)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const list = await listCapyModels(debouncedUrl, debouncedKey)
      setModels(list)
    } catch (e: any) {
      setError(e?.message ?? 'Не удалось загрузить список моделей')
      setModels(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedUrl, debouncedKey])

  return (
    <div className="space-y-2">
      <input
        value={selected}
        onChange={(e) => onSelect(e.target.value)}
        placeholder="claude-sonnet-4-6"
        className={inputCls}
      />
      <div className="flex items-center justify-between text-[11.5px]">
        <div className="text-fg-muted">
          {loading
            ? 'Загрузка...'
            : !apiKey
            ? 'Введите API ключ'
            : models && models.length > 0
            ? `${models.length} моделей доступно`
            : 'Список не получен — выберите из подсказок ниже или впишите вручную'}
        </div>
        {apiKey && (
          <button
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1 text-fg-muted hover:text-fg px-2 py-1 rounded hover:bg-bg-subtle disabled:opacity-40"
          >
            <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
            Обновить
          </button>
        )}
      </div>
      {error && <div className="text-[11.5px] text-amber-300/90">⚠ {error}</div>}
      <div className="flex flex-wrap gap-1">
        {(models && models.length > 0 ? models : suggestions).slice(0, 24).map((m) => (
          <button
            key={m}
            onClick={() => onSelect(m)}
            className={cn(
              'text-[11px] px-2 py-0.5 rounded-full border transition-colors',
              selected === m
                ? 'bg-accent/20 border-accent/40 text-fg'
                : 'bg-bg-subtle border-border-subtle text-fg-muted hover:text-fg',
            )}
          >
            {m}
          </button>
        ))}
      </div>
    </div>
  )
}

function CapyProjectPicker({
  baseUrl,
  apiKey,
  selected,
  onSelect,
}: {
  baseUrl: string
  apiKey?: string
  selected: string
  onSelect: (id: string) => void
}) {
  const [projects, setProjects] = useState<{ id: string; name?: string }[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const debouncedKey = useDebounced(apiKey ?? '', 400)
  const debouncedUrl = useDebounced(baseUrl, 400)

  async function load() {
    if (!debouncedKey) {
      setProjects(null)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const list = await listCapyProjects(debouncedUrl, debouncedKey)
      setProjects(list)
      if (!selected && list.length > 0) onSelect(list[0].id)
    } catch (e: any) {
      setError(e?.message ?? 'Не удалось загрузить проекты')
      setProjects(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedUrl, debouncedKey])

  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <input
          value={selected}
          onChange={(e) => onSelect(e.target.value)}
          placeholder="prj_xxx или UUID"
          className={cn(inputCls, 'flex-1')}
        />
        <button
          onClick={load}
          disabled={loading || !apiKey}
          className="inline-flex items-center gap-1 text-[11.5px] px-2 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle disabled:opacity-40 border border-border-subtle"
        >
          <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
          Обновить
        </button>
      </div>
      {error && <div className="text-[11.5px] text-amber-300/90">⚠ {error}</div>}
      {projects && projects.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {projects.slice(0, 12).map((p) => (
            <button
              key={p.id}
              onClick={() => onSelect(p.id)}
              className={cn(
                'text-[11px] px-2 py-0.5 rounded-full border transition-colors',
                selected === p.id
                  ? 'bg-accent/20 border-accent/40 text-fg'
                  : 'bg-bg-subtle border-border-subtle text-fg-muted hover:text-fg',
              )}
              title={p.id}
            >
              {p.name ?? p.id}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}


// ---------------------------------------------------------------------------
// Orchestrator section — Plan-and-Execute настройки
// ---------------------------------------------------------------------------

function OrchestratorSection() {
  const { providers, orchestrator, setOrchestratorSettings, flags, setSubsystemFlag } = useStore()
  const [open, setOpen] = useState(false)

  const enabled = flags.orchestrator && !orchestrator.singleModel

  return (
    <div className="rounded-lg border border-border-subtle bg-bg overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2.5 flex items-center justify-between text-left hover:bg-bg-subtle/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <span className="text-[11px] uppercase tracking-wider text-fg-subtle">Оркестратор</span>
          <span
            className={cn(
              'text-[10px] px-1.5 py-0.5 rounded-full',
              enabled
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/20'
                : 'bg-bg-subtle text-fg-subtle border border-border-subtle',
            )}
          >
            {enabled ? 'Plan-and-Execute' : flags.orchestrator ? 'одна модель' : 'выключен'}
          </span>
        </div>
        <span className="text-[11px] text-fg-muted">{open ? 'свернуть' : 'развернуть'}</span>
      </button>

      {open && (
        <div className="px-3 py-3 border-t border-border-subtle space-y-3">
          {/* Master switch */}
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={flags.orchestrator}
              onChange={(e) => setSubsystemFlag('orchestrator', e.target.checked)}
              className="mt-1"
            />
            <div className="flex-1">
              <div className="text-[12.5px] text-fg">Включить оркестратор</div>
              <div className="text-[11px] text-fg-muted">
                Активирует Plan-and-Execute pipeline в режимах Ask/Plan/Code (не Agent).
                В режиме Agent работает старый ReAct-цикл.
              </div>
            </div>
          </label>

          {/* Single-model toggle */}
          {flags.orchestrator && (
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={!orchestrator.singleModel}
                onChange={(e) => setOrchestratorSettings({ singleModel: !e.target.checked })}
                className="mt-1"
              />
              <div className="flex-1">
                <div className="text-[12.5px] text-fg">Использовать несколько моделей</div>
                <div className="text-[11px] text-fg-muted">
                  Классификатор → Планировщик → Кодер → Ревьюер. Подходит для сложных задач.
                  Если выкл — оркестратор просто стримит активной моделью без ролей.
                </div>
              </div>
            </label>
          )}

          {flags.orchestrator && !orchestrator.singleModel && (
            <>
              <div className="text-[11px] text-fg-muted">
                Назначь провайдера и модель для каждой роли. Если оставить пустым — будет использована активная модель.
              </div>

              <RoleBindingRow
                role="classifier"
                label="Классификатор"
                hint="Определяет, простая задача или сложная. Хватит дешёвой быстрой модели."
              />
              <RoleBindingRow
                role="planner"
                label="Планировщик"
                hint="Делит задачу на подзадачи (JSON-план). Лучше мощная модель: Claude Sonnet, GPT-4, deepseek-chat-v3."
              />
              <RoleBindingRow
                role="coder"
                label="Кодер"
                hint="Пишет код для каждой подзадачи. Можно ту же что и планировщик, или специализированную coder-модель."
              />
              <RoleBindingRow
                role="reviewer"
                label="Ревьюер"
                hint="Проверяет результат. Опционально, можно использовать ту же что и планировщик."
              />

              <Field label="Параллелизм (одновременных кодеров)">
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={orchestrator.parallelism}
                  onChange={(e) =>
                    setOrchestratorSettings({
                      parallelism: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                    })
                  }
                  className={inputCls}
                />
              </Field>
            </>
          )}

          {providers.length === 0 && (
            <div className="px-2.5 py-2 rounded-md border border-amber-500/20 bg-amber-500/5 text-[11px] text-amber-200/90">
              Сначала добавь хотя бы одного провайдера выше — без них оркестратор работать не сможет.
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function RoleBindingRow({
  role,
  label,
  hint,
}: {
  role: 'classifier' | 'planner' | 'coder' | 'reviewer'
  label: string
  hint: string
}) {
  const { providers, orchestrator, setOrchestratorSettings } = useStore()
  const binding = orchestrator.roles[role]
  const selectedProvider = providers.find((p) => p.id === binding.providerConfigId)

  // Build the candidate model list for the selected provider:
  //   - the provider's currently configured model (always present)
  //   - any extra suggestions from the provider template
  // De-duplicated, with provider's own model first.
  const candidateModels: string[] = (() => {
    if (!selectedProvider) return []
    const tpl = PROVIDER_TEMPLATES.find((t) => t.id === selectedProvider.providerId)
    const seen = new Set<string>()
    const out: string[] = []
    const add = (m: string | undefined) => {
      if (!m || seen.has(m)) return
      seen.add(m)
      out.push(m)
    }
    add(selectedProvider.model)
    add(binding.model)
    for (const s of tpl?.modelSuggestions ?? []) add(s)
    return out
  })()

  return (
    <div className="rounded-md border border-border-subtle bg-bg-elevated/40 p-2.5 space-y-2">
      <div>
        <div className="text-[12px] text-fg font-medium">{label}</div>
        <div className="text-[10.5px] text-fg-subtle leading-tight">{hint}</div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <select
          value={binding.providerConfigId}
          onChange={(e) => {
            const newProvId = e.target.value
            const newProv = providers.find((p) => p.id === newProvId)
            setOrchestratorSettings({
              roles: {
                ...orchestrator.roles,
                [role]: {
                  providerConfigId: newProvId,
                  // Reset model to provider's default when switching providers,
                  // since old model name is unlikely to exist on the new one.
                  model: newProv?.model ?? '',
                },
              },
            })
          }}
          className={cn(inputCls, 'pr-2')}
        >
          <option value="">— активная модель —</option>
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          value={binding.model}
          disabled={!binding.providerConfigId}
          onChange={(e) =>
            setOrchestratorSettings({
              roles: {
                ...orchestrator.roles,
                [role]: { ...binding, model: e.target.value },
              },
            })
          }
          className={cn(inputCls, 'pr-2 disabled:opacity-50 font-mono')}
        >
          {!binding.providerConfigId && <option value="">—</option>}
          {candidateModels.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
          {/* If the bound model is not in candidates yet (e.g. user typed it
              manually before), still show it so the select doesn't reset. */}
          {binding.model && !candidateModels.includes(binding.model) && (
            <option value={binding.model}>{binding.model}</option>
          )}
        </select>
      </div>
      {selectedProvider && (
        <div className="text-[10.5px] text-fg-subtle">
          Если нужной модели нет в списке — добавь её в карточку провайдера выше или впиши вручную:{' '}
          <input
            type="text"
            value={binding.model}
            onChange={(e) =>
              setOrchestratorSettings({
                roles: {
                  ...orchestrator.roles,
                  [role]: { ...binding, model: e.target.value },
                },
              })
            }
            className="ml-1 px-1.5 py-0.5 text-[10.5px] bg-bg-elevated border border-border-subtle rounded font-mono w-44 focus:border-accent/50 outline-none"
            placeholder="custom-model-id"
          />
        </div>
      )}
    </div>
  )
}



// ---------------------------------------------------------------------------
// Tools / extras section — мини-плеер и другие необязательные виджеты.
// ---------------------------------------------------------------------------

function ToolsSection() {
  const flags = useStore((s) => s.flags)
  const setSubsystemFlag = useStore((s) => s.setSubsystemFlag)
  const autoConfirm = useStore((s) => s.autoConfirm)
  const setAutoConfirm = useStore((s) => s.setAutoConfirm)
  const projectRoot = useStore((s) => s.project.root)
  const platform = window.februus?.platform
  const isWindows = platform === 'win32'
  // v0.10.4 — секция «Дополнительно» сворачивается как другие секции
  // (HotkeysSection, ThemesSection, OrchestratorSection). По умолчанию
  // collapsed, чтобы окно настроек не было длинным простыней при первом
  // открытии. Состояние локально-сессионное, не персистится.
  const [open, setOpen] = useState(false)
  const [auditPath, setAuditPath] = useState<string | null>(null)
  const [auditErr, setAuditErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  async function loadAuditPath() {
    try {
      setAuditErr(null)
      const r = await window.februus?.audit?.path?.()
      if (r && 'ok' in r && r.ok && typeof (r as any).path === 'string') {
        setAuditPath((r as any).path)
        return
      }
      setAuditErr('Audit API недоступен (нужен перезапуск приложения).')
    } catch (e: any) {
      setAuditErr(e?.message ?? String(e))
    }
  }

  async function openAuditLog() {
    try {
      setAuditErr(null)
      const r = await window.februus?.audit?.open?.()
      if (r && 'ok' in r && r.ok && typeof (r as any).path === 'string') {
        setAuditPath((r as any).path)
        return
      }
      setAuditErr('Не удалось открыть лог (audit:open недоступен).')
    } catch (e: any) {
      setAuditErr(e?.message ?? String(e))
    }
  }

  async function copyAuditPath() {
    if (!auditPath) return
    try {
      await navigator.clipboard.writeText(auditPath)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch (e: any) {
      setAuditErr(e?.message ?? 'Не удалось скопировать путь')
    }
  }

  // v0.9 — toggle skills вызывает skillsLibrary.init на includ-е (REQ 19.5).
  async function handleSkillsToggle(value: boolean) {
    setSubsystemFlag('skills', value)
    if (value && projectRoot) {
      try {
        const { skillsLibrary } = await import('../lib/skills/skillsLibrary')
        const index = await skillsLibrary.init(projectRoot)
        useStore.setState({ skillIndex: index })
      } catch (e) {
        console.warn(
          '[settings] skills enable: init failed:',
          e instanceof Error ? e.message : e,
        )
      }
    } else {
      // false → false — сбрасываем index чтобы matchAndInject не отдавал
      // устаревшие данные.
      useStore.setState({ skillIndex: null })
    }
  }

  return (
    <div className="rounded-lg border border-border-subtle bg-bg overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2.5 flex items-center justify-between text-left hover:bg-bg-subtle/50 transition-colors"
      >
        <span className="text-[11px] uppercase tracking-wider text-fg-subtle">
          Дополнительно
        </span>
        <span className="text-[11px] text-fg-muted">{open ? 'свернуть' : 'развернуть'}</span>
      </button>
      {open && (
      <div className="px-3 py-3 border-t border-border-subtle space-y-3">
        <label
          className={cn(
            'flex items-start gap-2',
            isWindows ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed',
          )}
        >
          <input
            type="checkbox"
            checked={flags.miniPlayer}
            onChange={(e) => setSubsystemFlag('miniPlayer', e.target.checked)}
            disabled={!isWindows}
            className="mt-1"
          />
          <div className="flex-1">
            <div className="text-[12.5px] text-fg">Мини-плеер</div>
            <div className="text-[11px] text-fg-muted">
              Маленькая панель в левом нижнем углу: пауза/далее/назад и громкость.
              Управляет любым медиа-приложением Windows (Spotify, YouTube Music,
              браузер).
              {!isWindows && ' Сейчас доступно только на Windows.'}
            </div>
          </div>
        </label>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={flags.splitEditor}
            onChange={(e) => setSubsystemFlag('splitEditor', e.target.checked)}
            className="mt-1"
          />
          <div className="flex-1">
            <div className="text-[12.5px] text-fg">Split-редактор</div>
            <div className="text-[11px] text-fg-muted">
              Разделение редактора на две колонки — открыть два файла рядом.
              В шапке редактора появится кнопка «разделить» / «объединить».
            </div>
          </div>
        </label>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={autoConfirm.write}
            onChange={(e) => setAutoConfirm('write', e.target.checked)}
            className="mt-1"
          />
          <div className="flex-1">
            <div className="text-[12.5px] text-fg">
              Автопилот: применять правки без подтверждения
            </div>
            <div className="text-[11px] text-fg-muted">
              Агент сам пишет, изменяет и удаляет файлы — не останавливается на
              кнопках «Принять / Отклонить» после каждого шага. Удобно для
              крупных задач (создать проект целиком, прогнать рефакторинг). В
              истории шаги всё равно остаются — можно откатить через чекпойнты.
            </div>
          </div>
        </label>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={autoConfirm.run}
            onChange={(e) => setAutoConfirm('run', e.target.checked)}
            className="mt-1"
          />
          <div className="flex-1">
            <div className="text-[12.5px] text-fg">
              Автопилот: выполнять shell-команды без подтверждения
            </div>
            <div className="text-[11px] text-fg-muted">
              Агент сам запускает npm install, vol3, npm start и другие команды.
              Опасные команды (rm -rf, git push --force) всё равно требуют
              подтверждения. В режимах Build и Pentest команды запускаются
              автоматически даже при выключенной галочке.
            </div>
          </div>
        </label>

        <PentestToolsSection />

        <TerminalShellSection />

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={flags.retry_modal}
            onChange={(e) => setSubsystemFlag('retry_modal', e.target.checked)}
            className="mt-1"
          />
          <div className="flex-1">
            <div className="text-[12.5px] text-fg">Спрашивать после 3 повторов</div>
            <div className="text-[11px] text-fg-muted">
              После трёх автоматических повторов одного типа ошибки показывать
              окно с выбором: продолжить, прервать или сменить провайдера.
              По умолчанию выключено — Februus тихо ретраит до конца кривой.
            </div>
          </div>
        </label>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={flags.playersCollapsedByDefault}
            onChange={(e) => setSubsystemFlag('playersCollapsedByDefault', e.target.checked)}
            className="mt-1"
          />
          <div className="flex-1">
            <div className="text-[12.5px] text-fg">
              Сворачивать плееры по умолчанию
            </div>
            <div className="text-[11px] text-fg-muted">
              Системный мини-плеер и встроенный плеер темы «Кумо но Самурай»
              стартуют в виде маленького круглого chip'а внизу, не загораживая
              файловое дерево. Раскрываются кликом по chip'у. Если выключить —
              плееры будут открываться сразу в полном виде, как раньше.
            </div>
          </div>
        </label>

        {/* v0.9 — Memory layer toggle (REQ 19.4). */}
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={flags.memory}
            onChange={(e) => setSubsystemFlag('memory', e.target.checked)}
            className="mt-1"
          />
          <div className="flex-1">
            <div className="text-[12.5px] text-fg">Память агента</div>
            <div className="text-[11px] text-fg-muted">
              Агент читает <code>.februus/memory/user.md</code>,{' '}
              <code>project.md</code>, <code>notes.md</code> в начале каждой
              сессии и инжектит блок [Память] в системный промпт. Записывает
              через <code>&lt;memory_save&gt;</code> и читает через{' '}
              <code>&lt;memory_recall&gt;</code>. По умолчанию выключено.
            </div>
          </div>
        </label>

        {/* v0.9 — Skills library toggle (REQ 19.4, 19.5). */}
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={flags.skills}
            onChange={(e) => handleSkillsToggle(e.target.checked)}
            className="mt-1"
          />
          <div className="flex-1">
            <div className="text-[12.5px] text-fg">Skills library</div>
            <div className="text-[11px] text-fg-muted">
              Библиотека повторно используемых навыков в{' '}
              <code>.februus/skills/&lt;category&gt;/&lt;name&gt;.md</code>.
              Релевантные skills автоматически инжектятся в системный промпт
              перед запросом. При первом включении 10 bundled skills
              копируются в проект. Открыть панель — <kbd>Ctrl+K</kbd>.
            </div>
          </div>
        </label>

        {/* v0.11 — Rules toggle (always-follow guidelines in system prompt). */}
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={flags.rules}
            onChange={(e) => setSubsystemFlag('rules', e.target.checked)}
            className="mt-1"
          />
          <div className="flex-1">
            <div className="text-[12.5px] text-fg">Project Rules</div>
            <div className="text-[11px] text-fg-muted">
              Always-follow guidelines из <code>.februus/rules/</code>.
              Загружаются релевантные стеку правила (common + язык/фреймворк) и
              инжектятся в системный промпт целиком. Быстрая адаптация ECC-правил
              под проект. По умолчанию выключено.
            </div>
          </div>
        </label>

        {/* v0.11 — Commands toggle (ECC slash-command templates). */}
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={flags.commands}
            onChange={(e) => {
              setSubsystemFlag('commands', e.target.checked)
              if (e.target.checked) {
                void useStore.getState().reloadProjectCommands()
              } else {
                useStore.setState({ projectCommands: [] })
              }
            }}
            className="mt-1"
          />
          <div className="flex-1">
            <div className="text-[12.5px] text-fg">ECC Commands</div>
            <div className="text-[11px] text-fg-muted">
              79 markdown slash-команд из ECC (<code>.februus/commands/*.md</code>).
              Ввод <code>/plan</code>, <code>/code-review</code>, <code>/tdd</code> и т.д.
              подставляет готовый промпт-шаблон с аргументами.
              По умолчанию выключено.
            </div>
          </div>
        </label>

        {/* v0.9.4 — Semantic skill matching через Ollama embeddings. */}
        <SemanticSkillsToggle />

        {/* Agent log (audit.jsonl) */}
        <div className="rounded-md border border-border-subtle bg-bg-elevated/40 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileText size={13} className="text-fg-subtle shrink-0" />
              <div className="text-[12.5px] text-fg">Agent log</div>
              <div className="text-[11px] text-fg-subtle truncate">
                {auditPath ? auditPath : 'audit.jsonl'}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={loadAuditPath}
                className="h-7 inline-flex items-center gap-1.5 px-2 rounded text-[11.5px] text-fg-muted hover:text-fg hover:bg-bg-subtle border border-transparent hover:border-border-subtle transition-colors"
                title="Показать путь к логу"
              >
                <ExternalLink size={12} />
                Path
              </button>
              <button
                onClick={openAuditLog}
                className="h-7 inline-flex items-center gap-1.5 px-2 rounded text-[11.5px] bg-accent/15 text-accent hover:bg-accent/20 border border-accent/30 transition-colors"
                title="Открыть audit.jsonl"
              >
                <FileText size={12} />
                Open
              </button>
              <button
                onClick={copyAuditPath}
                disabled={!auditPath}
                className={cn(
                  'h-7 inline-flex items-center gap-1.5 px-2 rounded text-[11.5px] border transition-colors',
                  auditPath
                    ? 'border-border-subtle text-fg-muted hover:text-fg hover:bg-bg-subtle'
                    : 'border-border-subtle text-fg-subtle/40 opacity-60 cursor-not-allowed',
                )}
                title="Скопировать путь"
              >
                <Copy size={12} />
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
          {auditErr && (
            <div className="mt-2 text-[11.5px] text-amber-300/90">
              ⚠ {auditErr}
            </div>
          )}
          <div className="mt-1 text-[11px] text-fg-subtle">
            Пишет полный трейс: user → provider/model/flags → tools → ошибки. Файл: <code className="font-mono">audit.jsonl</code>.
          </div>
        </div>

        <AppLockToggle />
        <AgentNotifySection />
        <BreakReminderSection />
      </div>
      )}
    </div>
  )
}


// ---------------------------------------------------------------------------
// Language section — переключение языка интерфейса (ru/en, по умолчанию ru).
// Persistence через `lib/i18n.ts` (localStorage `februus-lang-v1`).
// ---------------------------------------------------------------------------

function LanguageSection() {
  const t = useT()
  const [lang, setLang] = useLanguage()
  const [open, setOpen] = useState(false)

  return (
    <div className="border border-border-subtle rounded-lg overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 hover:bg-bg-subtle transition-colors"
      >
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-fg">{t('settings.section.language')}</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/30">
            {SUPPORTED_LANGUAGES.find((l) => l.id === lang)?.nativeLabel ?? lang}
          </span>
        </div>
        <span className="text-fg-subtle text-[11px]">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="px-3 py-3 border-t border-border-subtle space-y-3">
          <div className="text-[12.5px] text-fg">{t('settings.language.label')}</div>
          <div className="flex flex-wrap gap-1.5">
            {SUPPORTED_LANGUAGES.map((opt) => {
              const active = opt.id === lang
              return (
                <button
                  key={opt.id}
                  onClick={() => setLang(opt.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] rounded-md border transition-colors',
                    active
                      ? 'bg-accent/15 text-accent border-accent/40'
                      : 'bg-bg border-border-subtle text-fg-muted hover:text-fg hover:border-accent/30',
                  )}
                >
                  <span className="font-medium">{opt.nativeLabel}</span>
                  <span className="text-fg-subtle text-[10.5px]">({opt.id.toUpperCase()})</span>
                  {active && <Check size={11} className="text-accent" />}
                </button>
              )
            })}
          </div>
          <div className="text-[11px] text-fg-muted leading-relaxed">
            {t('settings.language.hint')}
          </div>
        </div>
      )}
    </div>
  )
}


// ---------------------------------------------------------------------------
// Hotkeys editor — кастомные сочетания клавиш с автосохранением в localStorage.
// ---------------------------------------------------------------------------

function HotkeysSection() {
  const [open, setOpen] = useState(false)
  const [map, setMap] = useState(() => loadHotkeys())
  const [capturing, setCapturing] = useState<HotkeyAction | null>(null)

  async function startCapture(action: HotkeyAction) {
    setCapturing(action)
    const b = await captureNextBinding()
    setCapturing(null)
    if (!b) return
    const next = { ...map, [action]: { ...map[action], binding: b } }
    setMap(next)
    saveHotkeys(next)
  }

  function reset(action: HotkeyAction) {
    const def = DEFAULT_HOTKEYS[action]
    const next = {
      ...map,
      [action]: { ...map[action], binding: { ...def.binding } },
    }
    setMap(next)
    saveHotkeys(next)
  }

  function resetAll() {
    if (!window.confirm('Сбросить все хоткеи к значениям по умолчанию?')) return
    const next: Record<HotkeyAction, HotkeyEntry> = {} as any
    for (const k of Object.keys(DEFAULT_HOTKEYS) as HotkeyAction[]) {
      next[k] = { ...DEFAULT_HOTKEYS[k], binding: { ...DEFAULT_HOTKEYS[k].binding } }
    }
    setMap(next)
    saveHotkeys(next)
  }

  return (
    <div className="rounded-lg border border-border-subtle bg-bg overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2.5 flex items-center justify-between text-left hover:bg-bg-subtle/50 transition-colors"
      >
        <span className="text-[11px] uppercase tracking-wider text-fg-subtle">
          Сочетания клавиш
        </span>
        <span className="text-[11px] text-fg-muted">{open ? 'свернуть' : 'развернуть'}</span>
      </button>

      {open && (
        <div className="px-3 py-3 border-t border-border-subtle space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-fg-muted mb-1">
            <span>Нажми «Изменить» и введи новое сочетание. Esc — отмена.</span>
            <button
              onClick={resetAll}
              className="text-fg-subtle hover:text-fg px-1.5 py-0.5 rounded hover:bg-bg-subtle"
            >
              сбросить все
            </button>
          </div>
          {Object.values(map).map((entry) => {
            const isCapturing = capturing === entry.action
            const isCustom =
              JSON.stringify(entry.binding) !==
              JSON.stringify(DEFAULT_HOTKEYS[entry.action].binding)
            return (
              <div
                key={entry.action}
                className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-bg-subtle/50"
              >
                <div className="flex-1 text-[12.5px] text-fg">{entry.label}</div>
                <kbd
                  className={cn(
                    'px-2 py-0.5 text-[11px] font-mono rounded border',
                    isCapturing
                      ? 'border-accent text-accent animate-pulse'
                      : 'border-border-subtle text-fg-muted bg-bg-elevated',
                  )}
                  style={{ minWidth: 90, textAlign: 'center' }}
                >
                  {isCapturing ? 'нажми клавишу…' : formatBinding(entry.binding)}
                </kbd>
                <button
                  onClick={() => startCapture(entry.action)}
                  disabled={isCapturing}
                  className="text-[11px] px-1.5 py-0.5 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle disabled:opacity-50"
                >
                  изменить
                </button>
                {isCustom && !isCapturing && (
                  <button
                    onClick={() => reset(entry.action)}
                    title="Вернуть по умолчанию"
                    className="text-[11px] px-1.5 py-0.5 rounded text-fg-subtle hover:text-fg hover:bg-bg-subtle"
                  >
                    ↺
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}


// ---------------------------------------------------------------------------
// Themes section — выбор темы + кнопка «Открыть редактор тем».
// ---------------------------------------------------------------------------

function ThemesSection() {
  const activeId = useThemeId()
  const [open, setOpen] = useState(false)
  const [themes, setThemes] = useState(() => listAllThemes())
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingThemeId, setEditingThemeId] = useState<string | null>(null)

  function refresh() {
    setThemes(listAllThemes())
  }

  function pick(id: string) {
    applyTheme(id)
  }

  function startNew() {
    setEditingThemeId(null)
    setEditorOpen(true)
  }

  function startEdit(t: Theme) {
    if (t.builtin) {
      // Cloning a built-in for customization is allowed; it creates a new
      // custom theme rather than mutating the built-in.
      setEditingThemeId(t.id)
      setEditorOpen(true)
    } else {
      setEditingThemeId(t.id)
      setEditorOpen(true)
    }
  }

  function remove(t: Theme) {
    if (t.builtin) return
    if (!window.confirm(`Удалить тему «${t.name}»?`)) return
    deleteCustomTheme(t.id)
    if (activeId === t.id) applyTheme('default')
    refresh()
  }

  return (
    <>
      <div className="rounded-lg border border-border-subtle bg-bg overflow-hidden">
        <button
          onClick={() => setOpen((v) => !v)}
          className="w-full px-3 py-2.5 flex items-center justify-between text-left hover:bg-bg-subtle/50 transition-colors"
        >
          <div className="flex items-center gap-2">
            <span className="text-[11px] uppercase tracking-wider text-fg-subtle">Тема</span>
            <span
              className="text-[10px] px-1.5 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/30"
            >
              {themes.find((t) => t.id === activeId)?.name ?? 'default'}
            </span>
          </div>
          <span className="text-[11px] text-fg-muted">{open ? 'свернуть' : 'развернуть'}</span>
        </button>

        {open && (
          <div className="px-3 py-3 border-t border-border-subtle space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {themes.map((t) => (
                <ThemeCard
                  key={t.id}
                  theme={t}
                  active={activeId === t.id}
                  onPick={() => pick(t.id)}
                  onEdit={() => startEdit(t)}
                  onDelete={() => remove(t)}
                />
              ))}
            </div>
            <button
              onClick={startNew}
              className="w-full mt-2 px-3 py-2 rounded-md border border-dashed border-border-subtle hover:border-accent/40 hover:bg-bg-subtle text-[12.5px] text-fg-muted hover:text-fg transition-colors"
            >
              + Открыть полный редактор тем
            </button>
          </div>
        )}
      </div>

      <ThemeEditorModal
        open={editorOpen}
        onClose={() => {
          setEditorOpen(false)
          refresh()
        }}
        editingThemeId={editingThemeId}
      />
    </>
  )
}

function ThemeCard({
  theme,
  active,
  onPick,
  onEdit,
  onDelete,
}: {
  theme: Theme
  active: boolean
  onPick: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const p = theme.palette
  return (
    <div
      className={cn(
        'rounded-md border transition-colors p-2.5 cursor-pointer',
        active ? 'border-accent/60 bg-accent/5' : 'border-border-subtle hover:border-accent/30',
      )}
      onClick={onPick}
    >
      {/* Mini preview swatch */}
      <div
        className="h-12 rounded border border-border-subtle/50 mb-2 relative overflow-hidden"
        style={{ background: p.bg }}
      >
        <div
          className="absolute top-1 left-1 right-1 h-2 rounded-sm"
          style={{ background: p.bgElevated }}
        />
        <div
          className="absolute bottom-1 left-1 w-1/2 h-2 rounded-sm"
          style={{ background: p.fg, opacity: 0.85 }}
        />
        <div
          className="absolute top-1/2 right-2 -translate-y-1/2 w-3 h-3 rounded-full"
          style={{ background: p.accent, boxShadow: `0 0 8px ${p.accent}` }}
        />
      </div>
      <div className="flex items-center justify-between gap-1">
        <div className="text-[12px] text-fg truncate">{theme.name}</div>
        {active && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-accent/20 text-accent">
            активна
          </span>
        )}
      </div>
      <div className="flex items-center gap-1 mt-1.5">
        <button
          onClick={(e) => {
            e.stopPropagation()
            onEdit()
          }}
          className="text-[10.5px] px-1.5 py-0.5 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle"
        >
          {theme.builtin ? 'клонировать' : 'изменить'}
        </button>
        {!theme.builtin && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              onDelete()
            }}
            className="text-[10.5px] px-1.5 py-0.5 rounded text-fg-subtle hover:text-red-400 hover:bg-bg-subtle"
          >
            удалить
          </button>
        )}
        {theme.builtin && (
          <span className="text-[10px] text-fg-subtle ml-auto">встроенная</span>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Theme editor modal — большая палитра с превью + сохранение.
// ---------------------------------------------------------------------------

const FIELDS: { key: keyof ThemePalette; label: string; group: string; hint?: string }[] = [
  { key: 'bg',           label: 'Фон',                    group: 'Фоны' },
  { key: 'bgElevated',   label: 'Поднятый фон',           group: 'Фоны' },
  { key: 'bgSubtle',     label: 'Лёгкий фон / hover',     group: 'Фоны' },
  { key: 'border',       label: 'Граница',                group: 'Границы' },
  { key: 'borderSubtle', label: 'Тонкая граница',         group: 'Границы' },
  { key: 'fg',           label: 'Основной текст',         group: 'Текст' },
  { key: 'fgMuted',      label: 'Приглушённый текст',     group: 'Текст' },
  { key: 'fgSubtle',     label: 'Слабый текст / hint',    group: 'Текст' },
  { key: 'accent',       label: 'Акцент',                 group: 'Акцент' },
  { key: 'accentHover',  label: 'Акцент hover',           group: 'Акцент' },
  { key: 'codeBg',       label: 'Фон блоков кода',        group: 'Код' },
]

function ThemeEditorModal({
  open,
  onClose,
  editingThemeId,
}: {
  open: boolean
  onClose: () => void
  editingThemeId: string | null
}) {
  const [name, setName] = useState('')
  const [palette, setPalette] = useState<ThemePalette>(BUILTIN_THEMES[0].palette)
  const [previewActive, setPreviewActive] = useState(false)
  const previewIdRef = useRef<string>('__preview__')
  useEscapeClose(open, onClose)

  // Initialize whenever the modal opens.
  useEffect(() => {
    if (!open) return
    if (editingThemeId) {
      const all = listAllThemes()
      const t = all.find((x) => x.id === editingThemeId)
      if (t) {
        setPalette(t.palette)
        setName(t.builtin ? `${t.name} — копия` : t.name)
      }
    } else {
      setName('Новая тема')
      setPalette(BUILTIN_THEMES[0].palette)
    }
    setPreviewActive(false)
  }, [open, editingThemeId])

  // Live preview: inject a temporary <style> for `__preview__` and apply it.
  useEffect(() => {
    if (!open || !previewActive) return
    const styleEl = document.createElement('style')
    styleEl.id = 'februus-preview-theme'
    document.head.appendChild(styleEl)
    return () => {
      styleEl.remove()
      // Restore the saved active theme.
      const id = loadActiveThemeId()
      document.documentElement.dataset.theme = id
    }
  }, [open, previewActive])

  useEffect(() => {
    if (!open || !previewActive) return
    const styleEl = document.getElementById('februus-preview-theme') as HTMLStyleElement | null
    if (!styleEl) return
    const triplet = (c: string) => {
      const m = c.trim().replace('#', '').padEnd(6, '0').slice(0, 6)
      const r = parseInt(m.slice(0, 2), 16) || 0
      const g = parseInt(m.slice(2, 4), 16) || 0
      const b = parseInt(m.slice(4, 6), 16) || 0
      return `${r} ${g} ${b}`
    }
    styleEl.textContent = `:root[data-theme='${previewIdRef.current}'] {
      --bg: ${triplet(palette.bg)};
      --bg-elevated: ${triplet(palette.bgElevated)};
      --bg-subtle: ${triplet(palette.bgSubtle)};
      --border: ${triplet(palette.border)};
      --border-subtle: ${triplet(palette.borderSubtle)};
      --fg: ${triplet(palette.fg)};
      --fg-muted: ${triplet(palette.fgMuted)};
      --fg-subtle: ${triplet(palette.fgSubtle)};
      --accent: ${triplet(palette.accent)};
      --accent-hover: ${triplet(palette.accentHover)};
      --code-bg: ${triplet(palette.codeBg)};
      color-scheme: dark;
    }`
    document.documentElement.dataset.theme = previewIdRef.current
  }, [palette, open, previewActive])

  function setColor(key: keyof ThemePalette, value: string) {
    setPalette((p) => ({ ...p, [key]: value }))
  }

  function save() {
    const trimmed = name.trim() || 'Без названия'
    const editingExisting =
      editingThemeId && !BUILTIN_THEMES.find((t) => t.id === editingThemeId)
    if (editingExisting) {
      updateCustomTheme(editingThemeId!, { name: trimmed, palette })
      applyTheme(editingThemeId!)
    } else {
      const created = createCustomTheme(trimmed, palette)
      applyTheme(created.id)
    }
    onClose()
  }

  if (!open) return null

  // Group fields by category for the editor layout.
  const groups = FIELDS.reduce((acc, f) => {
    ;(acc[f.group] ??= []).push(f)
    return acc
  }, {} as Record<string, typeof FIELDS>)

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-bg-elevated border border-border-subtle rounded-xl overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-3 border-b border-border-subtle flex items-center justify-between">
          <div className="text-[14px] font-semibold text-fg">Редактор тем</div>
          <button
            onClick={onClose}
            className="text-fg-muted hover:text-fg p-1 rounded hover:bg-bg-subtle"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-5 space-y-5">
          {/* Name + clone source helper */}
          <Field label="Название темы">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Моя тема"
              className={inputCls}
            />
          </Field>

          {/* Quick-clone palette from a built-in */}
          <Field label="Скопировать палитру из">
            <div className="flex gap-2 flex-wrap">
              {BUILTIN_THEMES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setPalette(t.palette)}
                  className="text-[11.5px] px-2 py-1 rounded border border-border-subtle hover:border-accent/40 hover:text-fg text-fg-muted"
                >
                  {t.name}
                </button>
              ))}
            </div>
          </Field>

          {/* Color groups */}
          {Object.entries(groups).map(([group, fields]) => (
            <div key={group}>
              <div className="text-[11px] uppercase tracking-wider text-fg-subtle mb-2">
                {group}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {fields.map((f) => (
                  <ColorField
                    key={f.key}
                    label={f.label}
                    value={palette[f.key]}
                    onChange={(v) => setColor(f.key, v)}
                  />
                ))}
              </div>
            </div>
          ))}

          {/* Live preview block */}
          <div className="rounded-lg border border-border-subtle bg-bg p-4">
            <div className="text-[11px] uppercase tracking-wider text-fg-subtle mb-3">
              Предпросмотр
            </div>
            <ThemePreview palette={palette} />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-border-subtle flex items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-[12px] text-fg-muted cursor-pointer">
            <input
              type="checkbox"
              checked={previewActive}
              onChange={(e) => setPreviewActive(e.target.checked)}
            />
            Применить ко всему окну (живой предпросмотр)
          </label>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 text-[12px] rounded-md text-fg-muted hover:text-fg hover:bg-bg-subtle"
            >
              Отмена
            </button>
            <button
              onClick={save}
              disabled={!name.trim()}
              className="px-3 py-1.5 text-[12px] rounded-md bg-accent hover:bg-accent-hover text-white disabled:opacity-40"
            >
              Сохранить и применить
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  const safe = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value) ? value : '#000000'
  return (
    <div className="flex items-center gap-2 px-2 py-1.5 rounded-md border border-border-subtle bg-bg">
      <input
        type="color"
        value={safe}
        onChange={(e) => onChange(e.target.value)}
        className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
      />
      <div className="flex-1 min-w-0">
        <div className="text-[11px] text-fg-muted truncate">{label}</div>
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full text-[11.5px] font-mono bg-transparent outline-none text-fg"
        />
      </div>
    </div>
  )
}

function ThemePreview({ palette }: { palette: ThemePalette }) {
  return (
    <div
      className="rounded-md p-3 space-y-2 border"
      style={{
        background: palette.bg,
        color: palette.fg,
        borderColor: palette.border,
      }}
    >
      <div className="flex items-center justify-between">
        <div
          className="text-[12px] font-semibold"
          style={{ color: palette.fg }}
        >
          Февруус
        </div>
        <span
          className="text-[10px] px-1.5 py-0.5 rounded"
          style={{
            background: palette.accent + '22',
            color: palette.accent,
            border: `1px solid ${palette.accent}55`,
          }}
        >
          accent
        </span>
      </div>
      <div
        className="rounded p-2 text-[11px]"
        style={{
          background: palette.bgElevated,
          color: palette.fgMuted,
          border: `1px solid ${palette.borderSubtle}`,
        }}
      >
        Карточка с приглушённым текстом, как в чате.
      </div>
      <div
        className="rounded p-2 font-mono text-[11px]"
        style={{ background: palette.codeBg, color: palette.fg }}
      >
        <span style={{ color: palette.accent }}>const</span> привет ={' '}
        <span style={{ color: palette.fgMuted }}>'мир'</span>
      </div>
      <div className="flex gap-1">
        <button
          className="text-[11px] px-2 py-1 rounded"
          style={{ background: palette.accent, color: '#fff' }}
        >
          Кнопка
        </button>
        <button
          className="text-[11px] px-2 py-1 rounded"
          style={{
            background: 'transparent',
            border: `1px solid ${palette.border}`,
            color: palette.fgMuted,
          }}
        >
          Отмена
        </button>
      </div>
    </div>
  )
}


// ---------------------------------------------------------------------------
// AppLockToggle — пароль при запуске приложения.
// ---------------------------------------------------------------------------

function SemanticSkillsToggle() {
  const flags = useStore((s) => s.flags)
  const setSubsystemFlag = useStore((s) => s.setSubsystemFlag)
  const ctx = useStore((s) => s.skillSemanticContext)
  const rebuildSemanticContext = useStore((s) => s.rebuildSemanticContext)
  const projectRoot = useStore((s) => s.project.root)
  const [building, setBuilding] = useState(false)

  // Toggle включает/выключает флаг и при включении — кикает построение.
  async function onToggle(value: boolean) {
    setSubsystemFlag('skillsSemantic', value)
    if (value && projectRoot && flags.skills) {
      setBuilding(true)
      try {
        await rebuildSemanticContext()
      } finally {
        setBuilding(false)
      }
    }
  }

  const ready = ctx !== null && ctx.skillEmbeddings.size > 0
  const disabled = !flags.skills

  return (
    <label
      className={cn(
        'flex items-start gap-2',
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
      )}
    >
      <input
        type="checkbox"
        checked={flags.skillsSemantic && !disabled}
        disabled={disabled}
        onChange={(e) => onToggle(e.target.checked)}
        className="mt-1"
      />
      <div className="flex-1">
        <div className="text-[12.5px] text-fg flex items-center gap-2">
          Семантический матчинг (Ollama)
          {flags.skillsSemantic && (
            <span
              className={cn(
                'text-[9.5px] px-1.5 py-0.5 rounded-full border',
                building
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : ready
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-fg-subtle/15 text-fg-subtle border-fg-subtle/30',
              )}
            >
              {building
                ? 'индексация…'
                : ready
                  ? `готов · ${ctx!.skillEmbeddings.size} skills`
                  : 'нет связи с Ollama'}
            </span>
          )}
        </div>
        <div className="text-[11px] text-fg-muted">
          Подбирает skills по смыслу, а не только по ключевым словам.
          Требует Ollama + embed-модель <code>nomic-embed-text</code>{' '}
          (<code>ollama pull nomic-embed-text</code>). Также определяет
          стек проекта (React/Python/Go/...) и поднимает релевантные
          skills вверх. Если Ollama недоступна — graceful fallback на
          обычный поиск, ничего не ломается.
        </div>
        {flags.skillsSemantic && ready && (
          <button
            onClick={() => {
              setBuilding(true)
              rebuildSemanticContext().finally(() => setBuilding(false))
            }}
            disabled={building}
            className="mt-1 text-[10.5px] text-accent hover:underline disabled:opacity-50"
          >
            Пересобрать индекс
          </button>
        )}
      </div>
    </label>
  )
}


// ---------------------------------------------------------------------------
// AppLockToggle — пароль при запуске приложения.
// ---------------------------------------------------------------------------

function AppLockToggle() {
  const [enabled, setEnabled] = useState(() => isLockEnabled())
  const [editing, setEditing] = useState(false)
  const [pwd, setPwd] = useState('')
  const [confirm, setConfirm] = useState('')
  const [hint, setHint] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [removingPwd, setRemovingPwd] = useState('')
  const [removeMode, setRemoveMode] = useState(false)

  async function handleSet() {
    setError(null)
    if (pwd.length < 4) {
      setError('Минимум 4 символа')
      return
    }
    if (pwd !== confirm) {
      setError('Пароли не совпадают')
      return
    }
    await setAppPassword(pwd, hint)
    setEnabled(true)
    setEditing(false)
    setPwd('')
    setConfirm('')
    setHint('')
  }

  async function handleRemove() {
    setError(null)
    const ok = await verifyPassword(removingPwd)
    if (!ok) {
      setError('Неверный пароль')
      return
    }
    clearPassword()
    setEnabled(false)
    setRemoveMode(false)
    setRemovingPwd('')
  }

  return (
    <div className="rounded-md border border-border-subtle bg-bg-elevated/40 p-3 space-y-2">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <div className="text-[12.5px] text-fg flex items-center gap-2">
            Пароль при запуске
            {enabled && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                включён
              </span>
            )}
          </div>
          <div className="text-[11px] text-fg-muted">
            Februus попросит ввести пароль каждый раз при запуске. Хеш PBKDF2
            хранится локально, сам пароль никогда не сохраняется.
          </div>
        </div>
        {!enabled && !editing && (
          <button
            onClick={() => setEditing(true)}
            className="text-[11.5px] px-2 py-1 rounded bg-accent text-white hover:bg-accent-hover"
          >
            Установить
          </button>
        )}
        {enabled && !editing && !removeMode && (
          <div className="flex items-center gap-1">
            <button
              onClick={() => setEditing(true)}
              className="text-[11.5px] px-2 py-1 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle"
            >
              Изменить
            </button>
            <button
              onClick={() => setRemoveMode(true)}
              className="text-[11.5px] px-2 py-1 rounded text-fg-subtle hover:text-red-300 hover:bg-bg-subtle"
            >
              Снять
            </button>
          </div>
        )}
      </div>

      {editing && (
        <div className="space-y-2 pt-2 border-t border-border-subtle">
          <input
            type="password"
            value={pwd}
            onChange={(e) => setPwd(e.target.value)}
            placeholder="Новый пароль (минимум 4 символа)"
            className={inputCls}
          />
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Повторите пароль"
            className={inputCls}
          />
          <input
            type="text"
            value={hint}
            onChange={(e) => setHint(e.target.value)}
            placeholder="Подсказка (необязательно, показывается при ошибке)"
            className={inputCls}
          />
          {error && <div className="text-[11px] text-red-300">{error}</div>}
          <div className="flex justify-end gap-2">
            <button
              onClick={() => {
                setEditing(false)
                setError(null)
                setPwd('')
                setConfirm('')
              }}
              className="text-[11.5px] px-2 py-1 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle"
            >
              Отмена
            </button>
            <button
              onClick={handleSet}
              disabled={!pwd || !confirm}
              className="text-[11.5px] px-2 py-1 rounded bg-accent text-white hover:bg-accent-hover disabled:opacity-50"
            >
              Сохранить
            </button>
          </div>
        </div>
      )}

      {removeMode && (
        <div className="space-y-2 pt-2 border-t border-border-subtle">
          <input
            type="password"
            value={removingPwd}
            onChange={(e) => setRemovingPwd(e.target.value)}
            placeholder="Текущий пароль для подтверждения"
            className={inputCls}
            autoFocus
          />
          {error && <div className="text-[11px] text-red-300">{error}</div>}
          <div className="flex justify-end gap-2">
            <button
              onClick={() => {
                setRemoveMode(false)
                setError(null)
                setRemovingPwd('')
              }}
              className="text-[11.5px] px-2 py-1 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle"
            >
              Отмена
            </button>
            <button
              onClick={handleRemove}
              disabled={!removingPwd}
              className="text-[11.5px] px-2 py-1 rounded bg-red-500/80 text-white hover:bg-red-500 disabled:opacity-50"
            >
              Снять защиту
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
