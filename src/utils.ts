export function cn(...args: Array<string | false | null | undefined>): string {
  return args.filter(Boolean).join(' ')
}

const LANG_BY_EXT: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
  mjs: 'javascript', cjs: 'javascript', json: 'json', md: 'markdown', mdx: 'markdown',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin',
  swift: 'swift', c: 'c', cc: 'cpp', cpp: 'cpp', h: 'cpp', hpp: 'cpp',
  cs: 'csharp', php: 'php', html: 'html', css: 'css', scss: 'scss',
  sass: 'scss', less: 'less', vue: 'html', svelte: 'html', toml: 'ini',
  yaml: 'yaml', yml: 'yaml', xml: 'xml', sh: 'shell', bash: 'shell',
  zsh: 'shell', ps1: 'powershell', bat: 'bat', sql: 'sql', lua: 'lua',
  dart: 'dart', r: 'r', scala: 'scala',
}

export function detectLanguage(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  return LANG_BY_EXT[ext] ?? 'plaintext'
}

export function basename(p: string): string {
  return p.split(/[\\/]/).pop() ?? p
}

export function relativePath(root: string | null, p: string): string {
  if (!root) return p
  if (p.startsWith(root)) {
    const rel = p.slice(root.length).replace(/^[\\/]/, '')
    return rel || basename(p)
  }
  return p
}

/** Normalize an optional subdirectory from a tool call into a project-relative path. */
export function normalizeToolSubdirPath(
  projectRoot: string,
  rawPath: string,
): { ok: true; rel: string } | { ok: false; error: string } {
  let sub = rawPath
    .replace(/\\/g, '/')
    .replace(/^\.\/?/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')

  const normRoot = projectRoot.replace(/\\/g, '/').replace(/\/+$/, '')
  const normSub = sub.replace(/\\/g, '/')

  if (/^[a-zA-Z]:\//.test(normSub) || normSub.startsWith('/')) {
    if (normSub.toLowerCase() === normRoot.toLowerCase()) {
      return { ok: true, rel: '' }
    }
    const prefix = `${normRoot}/`
    if (normSub.toLowerCase().startsWith(prefix.toLowerCase())) {
      return { ok: true, rel: normSub.slice(prefix.length) }
    }
    return {
      ok: false,
      error:
        `абсолютный путь вне проекта: "${rawPath}". ` +
        `Используй относительный путь от корня проекта.`,
    }
  }

  if (/(?:^|\/)\.\.(?:\/|$)/.test(sub)) {
    return { ok: false, error: `путь содержит "..": "${rawPath}".` }
  }

  return { ok: true, rel: sub }
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  let v = bytes
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`
}

/**
 * Check if a provider/model combo supports image (vision) input.
 * Ollama models: check by name. Cloud providers: OpenAI GPT-4o series
 * and Claude 3+ support vision; others (DeepSeek, etc.) typically don't.
 */
export function supportsVisionInput(providerId: string, model: string): boolean {
  const m = model.toLowerCase()
  // Anthropic Claude 3+
  if (providerId === 'anthropic') {
    return /claude/.test(m) && !/claude-?[12]/i.test(m)
  }
  // OpenAI GPT-4o, GPT-4-turbo, o1
  if (providerId === 'openai' || providerId === 'februus') {
    return /gpt-4[ot]|gpt-4-turbo|o[1-9]|vision/i.test(m)
  }
  // Ollama — check model name
  if (providerId === 'ollama') {
    return isVisionModel(model)
  }
  // OpenRouter — depends on underlying model, guess by name
  if (providerId === 'openrouter') {
    return /vision|vl|llava|gpt-4o|claude|gemini/i.test(m) || isVisionModel(model)
  }
  // OpenCode Zen / Go — DeepSeek models don't support vision
  if (providerId === 'zen' || providerId === 'go') {
    return /gpt-4o|claude|gemini|vision/i.test(m)
  }
  return false
}

export function isVisionModel(name: string): boolean {
  const n = name.toLowerCase()
  return (
    /(^|[-_:/])(vl|vision|llava|moondream|bakllava|minicpm-v|cogvlm|qwen-?vl|qwen2\.?5-?vl|llama3\.?2-?vision|gemma-?3|gemma3|pixtral|llama-?vision)([-_:/]|$)/.test(
      n,
    )
  )
}

/**
 * Pick the best installed Ollama text model for coding.
 * Prefers known coder/instruct families, avoids vision models.
 */
export function pickBestOllamaModel(names: string[]): string | null {
  if (!names.length) return null
  const text = names.filter((n) => !isVisionModel(n))
  if (text.length === 0) return null

  const score = (name: string): number => {
    const n = name.toLowerCase()
    let s = 0
    if (/coder/.test(n)) s += 100
    if (/qwen2\.?5-?coder/.test(n)) s += 60
    if (/deepseek-?coder/.test(n)) s += 50
    if (/codellama/.test(n)) s += 30
    if (/llama-?3/.test(n)) s += 20
    if (/llama-?3\.?[12]/.test(n)) s += 10
    if (/mistral/.test(n)) s += 15
    if (/qwen/.test(n)) s += 10
    if (/instruct|chat/.test(n)) s += 5
    // Prefer 7B-13B sweet spot
    const m = n.match(/(\d+)\s*b/)
    if (m) {
      const b = Number(m[1])
      if (b >= 7 && b <= 14) s += 25
      else if (b >= 3 && b < 7) s += 15
      else if (b >= 15 && b <= 35) s += 5
      else if (b >= 70) s -= 20
      else if (b < 3) s += 8
    }
    // Prefer q4_K_M / q4_0 quantizations
    if (/q4_k_m|q4_0|q5_k_m/.test(n)) s += 10
    // Penalize huge "iq2"/"q2" extreme quants slightly
    if (/q2_/.test(n)) s -= 5
    return s
  }

  return [...text].sort((a, b) => score(b) - score(a))[0]
}

/**
 * Approximate token count without bringing a heavy tokenizer.
 * ~3.5 chars/token works well for mixed English / Russian / code.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0
  return Math.ceil(text.length / 3.5)
}

/** Budget rules per provider — leaves room for the model response. */
export function getInputBudget(contextSize: number | undefined, providerId: string): number {
  const total = contextSize ?? defaultContextFor(providerId)
  // Reserve room for the model output: ~30% for chat/cloud, ~25% for ollama
  const reserve = providerId === 'ollama' ? 0.25 : 0.3
  return Math.max(512, Math.floor(total * (1 - reserve)))
}

export function defaultContextFor(providerId: string): number {
  switch (providerId) {
    case 'ollama':
      return 32_768
    case 'anthropic':
      return 200_000
    case 'openai':
      return 128_000
    case 'zen':
      return 128_000
    case 'go':
      return 128_000
    default:
      return 8192
  }
}
