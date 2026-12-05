/**
 * Electron IPC-backed fetch for AI SDK providers.
 * Bypasses renderer CORS (e.g. opencode.ai/zen) via main-process net:fetch / net:fetchSSE.
 */

type NetFetchOk = {
  ok: true
  status: number
  statusText: string
  headers: Record<string, string>
  body: string
}

type NetFetchErr = { ok: false; error: string }

// DeepSeek "thinking mode" requires echoing back `reasoning_content` on next turns.
// The Vercel AI SDK CoreMessage type doesn't model that field, so we patch the
// raw OpenAI-compatible request bodies at the fetch boundary.
/** One reasoning blob per completed model response (tool-loop may have many). */
const deepseekReasoningStackBySession = new Map<string, string[]>()
const DEEPSEEK_REASONING_STACK_LS_PREFIX = 'februus.deepseek_reasoning_stack.'
/** Legacy single-value cache (migrated into stack on read). */
const DEEPSEEK_REASONING_LS_PREFIX = 'februus.deepseek_reasoning.'

async function auditProviderError(args: {
  url: string
  status?: number
  message: string
  sessionId: string | null
}): Promise<void> {
  try {
    // Lazy import to avoid cycles in preload init.
    const mod = await import('./agent/agentAudit')
    await mod.auditAgentEvent({
      phase: 'provider_error',
      conversationId: args.sessionId ?? undefined,
      message: `[${args.status ?? 'net'}] ${args.url} :: ${String(args.message).slice(0, 4000)}`,
    })
  } catch {
    // ignore
  }
}

async function auditProviderNote(args: { url: string; message: string; sessionId: string | null }): Promise<void> {
  try {
    const mod = await import('./agent/agentAudit')
    await mod.auditAgentEvent({
      phase: 'note',
      conversationId: args.sessionId ?? undefined,
      message: `[net] ${args.url} :: ${String(args.message).slice(0, 4000)}`,
    })
  } catch {
    // ignore
  }
}

function loadDeepseekReasoningStack(session: string): string[] {
  const mem = deepseekReasoningStackBySession.get(session)
  if (mem?.length) return [...mem]

  try {
    const raw = globalThis.localStorage?.getItem(`${DEEPSEEK_REASONING_STACK_LS_PREFIX}${session}`)
    if (raw) {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) {
        const stack = parsed.filter((x): x is string => typeof x === 'string')
        if (stack.length) {
          deepseekReasoningStackBySession.set(session, stack)
          return [...stack]
        }
      }
    }
  } catch {
    /* ignore */
  }

  // Migrate legacy single-string cache.
  try {
    const legacy = globalThis.localStorage?.getItem(`${DEEPSEEK_REASONING_LS_PREFIX}${session}`)
    if (legacy?.trim()) {
      const stack = [legacy.trim()]
      deepseekReasoningStackBySession.set(session, stack)
      return [...stack]
    }
  } catch {
    /* ignore */
  }

  return []
}

function saveDeepseekReasoningStack(session: string, stack: string[]): void {
  const trimmed = stack.map((s) => s.trim()).filter(Boolean)
  deepseekReasoningStackBySession.set(session, trimmed)
  try {
    globalThis.localStorage?.setItem(
      `${DEEPSEEK_REASONING_STACK_LS_PREFIX}${session}`,
      JSON.stringify(trimmed),
    )
  } catch {
    // ignore
  }
}

/** Append one assistant-turn reasoning blob (empty string is valid for DeepSeek). */
function pushDeepseekReasoningTurn(session: string, reasoning: string): void {
  const stack = loadDeepseekReasoningStack(session)
  stack.push(reasoning)
  while (stack.length > 200) stack.shift()
  saveDeepseekReasoningStack(session, stack)
}

function extractReasoningFromPayload(j: unknown): string | null {
  if (!j || typeof j !== 'object') return null
  const o = j as Record<string, unknown>
  const choice = (o.choices as unknown[])?.[0] as Record<string, unknown> | undefined
  const delta = choice?.delta as Record<string, unknown> | undefined
  const message = choice?.message as Record<string, unknown> | undefined
  const candidates = [
    delta?.reasoning_content,
    message?.reasoning_content,
    delta?.reasoning_text,
    message?.reasoning_text,
    delta?.reasoning,
    message?.reasoning,
  ]
  for (const c of candidates) {
    if (typeof c === 'string' && c.length > 0) return c
  }
  return null
}

function headersToRecord(headers?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {}
  if (!headers) return out
  if (headers instanceof Headers) {
    headers.forEach((v, k) => {
      out[k] = v
    })
    return out
  }
  if (Array.isArray(headers)) {
    for (const [k, v] of headers) out[k] = v
    return out
  }
  return { ...headers }
}

async function readBody(body: BodyInit | null | undefined): Promise<string | undefined> {
  if (body == null) return undefined
  if (typeof body === 'string') return body
  if (body instanceof ArrayBuffer) return new TextDecoder().decode(body)
  if (ArrayBuffer.isView(body)) {
    return new TextDecoder().decode(body as ArrayBufferView)
  }
  if (body instanceof Blob) return body.text()
  // ReadableStream / FormData — handled upstream when available (Request.clone().text()).
  return undefined
}

function wantsStream(body?: string, headers?: Record<string, string>): boolean {
  if (body) {
    try {
      const parsed = JSON.parse(body) as { stream?: boolean }
      if (parsed.stream === true) return true
    } catch {
      /* ignore */
    }
  }
  const accept = headers?.Accept ?? headers?.accept ?? ''
  return accept.includes('text/event-stream')
}

function getSessionId(headers?: Record<string, string>): string | null {
  const h = headers ?? {}
  return (
    h['x-opencode-session'] ??
    h['X-Opencode-Session'] ??
    h['x-opencode-request'] ??
    h['X-Opencode-Request'] ??
    null
  )
}

function patchDeepseekThinkingBody(
  url: string,
  body: string | undefined,
  headers?: Record<string, string>,
): string | undefined {
  if (!body) return body
  // Heuristic: OpenAI-compatible chat/completions request containing a deepseek model.
  if (!/\/chat\/completions\b/i.test(url)) return body

  let parsed: any
  try {
    parsed = JSON.parse(body)
  } catch {
    return body
  }

  const model = String(parsed?.model ?? '')
  if (!/deepseek/i.test(model)) return body

  let changed = false
  // Thinking mode rejects tool_choice=required (400 from Zen/DeepSeek).
  if (parsed?.tool_choice === 'required') {
    parsed.tool_choice = 'auto'
    changed = true
  }

  const session = getSessionId(headers)
  if (!session) {
    if (!changed) return body
    try {
      return JSON.stringify(parsed)
    } catch {
      return body
    }
  }

  const messages = parsed?.messages
  if (!Array.isArray(messages) || messages.length === 0) {
    if (!changed) return body
    try {
      return JSON.stringify(parsed)
    } catch {
      return body
    }
  }

  const stack = loadDeepseekReasoningStack(session)

  // DeepSeek thinking mode: every assistant turn must echo `reasoning_content`
  // (OpenCode sets the field even when empty). Tool loops produce multiple
  // assistant messages — we align stack entries in chronological order.
  let ai = 0
  for (const m of messages) {
    if (!m || typeof m !== 'object' || m.role !== 'assistant') continue
    const expected = stack[ai] ?? ''
    if (m.reasoning_content !== expected) {
      m.reasoning_content = expected
      changed = true
    }
    ai++
  }

  if (!changed) return body
  try {
    return JSON.stringify(parsed)
  } catch {
    return body
  }
}

function maybeStoreDeepseekReasoning(
  url: string,
  responseBody: string,
  headers?: Record<string, string>,
): void {
  if (!/\/chat\/completions\b/i.test(url)) return
  const session = getSessionId(headers)
  if (!session) return

  try {
    const j = JSON.parse(responseBody) as unknown
    const rc = extractReasoningFromPayload(j)
    pushDeepseekReasoningTurn(session, rc ?? '')
  } catch {
    // ignore
  }
}

function ipcStreamResponse(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
  signal?: AbortSignal,
): Response {
  const net = window.februus!.net
  const enc = new TextEncoder()
  let ctrl!: ReadableStreamDefaultController<Uint8Array>
  const session = getSessionId(init.headers)
  let lastReasoning = ''
  let lastActivityAt = Date.now()
  const WATCHDOG_MS = /localhost:11434|127\.0\.0\.1:11434|\[::1\]:11434/i.test(url)
    ? 180_000
    : 60_000
  const watchdog = window.setInterval(() => {
    if (signal?.aborted) return
    if (Date.now() - lastActivityAt < WATCHDOG_MS) return
    lastActivityAt = Date.now()
    void auditProviderError({
      url,
      status: 408,
      message: `SSE timeout: no data for ${WATCHDOG_MS}ms`,
      sessionId: session,
    })
    try {
      ctrl.error(new Error('SSE timeout'))
    } catch {
      // ignore
    }
    try {
      ctrl.close()
    } catch {
      // ignore
    }
    window.clearInterval(watchdog)
  }, 5_000)

  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      ctrl = controller
    },
  })

  void net.fetchSSE!(
    url,
    init,
    (line) => {
      lastActivityAt = Date.now()
      // Capture DeepSeek reasoning_content from streaming deltas.
      // OpenAI-compatible SSE lines look like: "data: {...}" or "data: [DONE]".
      // Only JSON.parse when the line plausibly carries reasoning — avoids
      // double-parsing every content/tool delta on the renderer main thread
      // (the AI SDK already parses these). Matters for thinking models that
      // stream hundreds of chunks.
      if (session && typeof line === 'string' && line.includes('reasoning')) {
        const trimmed = line.trim()
        if (trimmed.startsWith('data:')) {
          const payload = trimmed.slice('data:'.length).trim()
          if (payload && payload !== '[DONE]') {
            try {
              const j = JSON.parse(payload) as unknown
              const rc = extractReasoningFromPayload(j)
              if (rc) lastReasoning += rc
            } catch {
              // ignore parse errors for non-JSON lines
            }
          }
        }
      }
      try {
        ctrl.enqueue(enc.encode(`${line}\n\n`))
      } catch {
        /* stream closed */
      }
    },
    () => {
      window.clearInterval(watchdog)
      if (session) {
        pushDeepseekReasoningTurn(session, lastReasoning)
      }
      try {
        ctrl.close()
      } catch {
        /* already closed */
      }
    },
    (err) => {
      window.clearInterval(watchdog)
      void auditProviderError({
        url,
        message: String(err ?? 'SSE error'),
        sessionId: session,
      })
      try {
        ctrl.error(new Error(err))
      } catch {
        /* already closed */
      }
    },
  ).then((res) => {
    if (!res.ok) {
      window.clearInterval(watchdog)
      void auditProviderError({
        url,
        status: (res as any).status,
        message: String((res as any).error ?? 'SSE request failed'),
        sessionId: session,
      })
      try {
        ctrl.error(new Error(res.error ?? 'SSE request failed'))
      } catch {
        /* already closed */
      }
    }
  })

  signal?.addEventListener('abort', () => {
    window.clearInterval(watchdog)
    try {
      ctrl.close()
    } catch {
      /* ignore */
    }
  })

  return new Response(readable, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  })
}

async function ipcBufferedResponse(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
): Promise<Response> {
  const patchedBody = patchDeepseekThinkingBody(url, init.body, init.headers)
  const res = (await window.februus!.net.fetch(url, { ...init, body: patchedBody })) as
    | NetFetchOk
    | NetFetchErr
  if (!res.ok) {
    const msg = 'error' in res ? res.error : 'IPC fetch failed'
    void auditProviderError({ url, message: msg, sessionId: getSessionId(init.headers) })
    return new Response(msg, { status: 502, statusText: msg })
  }
  if (res.status >= 400) {
    void auditProviderError({
      url,
      status: res.status,
      message: res.body,
      sessionId: getSessionId(init.headers),
    })
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    })
  }

  // Learn reasoning_content for the next request (DeepSeek thinking mode).
  maybeStoreDeepseekReasoning(url, res.body, init.headers)

  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  })
}

/** Returns IPC fetch when running inside Electron preload, else undefined. */
export function createIpcFetch(): typeof fetch | undefined {
  if (typeof window === 'undefined') return undefined
  const net = window.februus?.net
  if (!net?.fetch) return undefined

  const ipcFetch: typeof fetch = async (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    const headers = headersToRecord(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    // AI SDK sometimes passes a Request with a ReadableStream body; IPC layer needs the full JSON string.
    let body: string | undefined =
      (await readBody(init?.body)) ?? undefined
    if (!body && input instanceof Request) {
      try {
        // clone() is required; reading consumes the stream.
        body = await input.clone().text()
      } catch {
        body = undefined
      }
    }

    const patchedBody = patchDeepseekThinkingBody(url, body, headers)

    // Log outgoing LLM requests (helps debug "agent started but nothing happens").
    if (/\/chat\/completions\b/i.test(url) && patchedBody) {
      const session = getSessionId(headers)
      try {
        const j = JSON.parse(patchedBody) as any
        const model = String(j?.model ?? '')
        const stream = Boolean(j?.stream)
        const msgCount = Array.isArray(j?.messages) ? j.messages.length : undefined
        void auditProviderNote({
          url,
          sessionId: session,
          message: `request: model=${model || '?'} stream=${stream} messages=${msgCount ?? '?'}`,
        })
      } catch {
        // ignore
      }
    }

    if (wantsStream(patchedBody, headers) && net.fetchSSE) {
      return ipcStreamResponse(
        url,
        { method, headers, body: patchedBody },
        init?.signal ?? (input instanceof Request ? input.signal : undefined),
      )
    }

    return ipcBufferedResponse(url, { method, headers, body: patchedBody })
  }

  return ipcFetch
}

/** Prefer IPC proxy in Electron; fall back to native fetch in tests/browser. */
export function februusFetch(): typeof fetch {
  return createIpcFetch() ?? globalThis.fetch.bind(globalThis)
}

/**
 * Zen (opencode.ai) has no CORS → must use main-process IPC.
 * OpenRouter/OpenAI/Anthropic: renderer fetch (Settings + chat). IPC — fallback only.
 */
export function resolveProviderFetch(providerId: string): typeof fetch {
  const native = globalThis.fetch.bind(globalThis)
  if (providerId === 'zen' || providerId === 'go' || providerId === 'ollama') {
    return createIpcFetch() ?? native
  }
  return native
}

/** GET from a cloud API: native fetch first, IPC fallback (Zen-only path uses IPC directly). */
export async function fetchCloudText(url: string, signal?: AbortSignal): Promise<string> {
  try {
    const res = await fetch(url, { signal })
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
    return await res.text()
  } catch (nativeErr) {
    const proxy = typeof window !== 'undefined' ? window.februus?.net?.fetch : undefined
    if (!proxy) throw nativeErr
    const res = await proxy(url, { method: 'GET' })
    if (!res.ok) {
      throw new Error(
        'error' in res && res.error
          ? String(res.error)
          : `${(res as { status?: number }).status ?? 'error'} ${(res as { statusText?: string }).statusText ?? ''}`.trim(),
      )
    }
    return res.body
  }
}
