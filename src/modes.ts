import type { AgentMode, ProviderId } from './types'

export const MODE_META: Record<AgentMode, { label: string; hint: string; color: string }> = {
  chat: {
    label: 'Chat',
    hint: 'Обсуждение и вопросы — без правок файлов',
    color: '#60a5fa',
  },
  plan: {
    label: 'Plan',
    hint: 'Исследование кода и построение плана без правок',
    color: '#f5a524',
  },
  build: {
    label: 'Build',
    hint: 'Полное выполнение: чтение, запись, команды',
    color: '#22c55e',
  },
  pentest: {
    label: 'Pentest',
    hint: 'Тестирование безопасности — аудит, эксплуатация, исправления',
    color: '#ef4444',
  },
}

/** Legacy Ask/Code/Agent modes from older Februus → current modes. */
export function normalizeAgentMode(mode: unknown): AgentMode {
  if (mode === 'chat' || mode === 'ask') return 'chat'
  if (mode === 'build' || mode === 'code' || mode === 'agent') return 'build'
  if (mode === 'plan') return 'plan'
  if (mode === 'pentest') return 'pentest'
  return 'chat'
}

export function modeMeta(mode: AgentMode) {
  return MODE_META[mode] ?? MODE_META.plan
}

/**
 * Map a providerId + model string to a model family name used
 * to select a bundled/external prompt file.
 */
export function modelFamilyForProvider(providerId: ProviderId, model: string): string {
  const m = model.toLowerCase()
  if (providerId === 'anthropic') return 'claude'
  if (providerId === 'openai') {
    if (m.includes('o3') || m.includes('o4')) return 'gpt'
    return 'gpt'
  }
  if (providerId === 'ollama') return 'local'
  if (providerId === 'openrouter') return 'openrouter'
  if (providerId === 'capy') return 'local'
  if (providerId === 'zen') return 'zen'
  if (providerId === 'go') return 'go'
  if (providerId === 'openai-compatible') return 'local'
  return 'local'
}

export function systemPromptForMode(
  mode: AgentMode,
  projectRoot?: string | null,
  opts?: { fullMode?: boolean },
): string {
  const projectHint = projectRoot
    ? `Корень проекта пользователя: \`${projectRoot}\`. Все пути файлов указывай относительно этого корня.`
    : 'Если проект не открыт — уточни у пользователя стек и структуру, не угадывай package.json.'

  switch (mode) {
    case 'chat':
      return [
        'You are Februus, an AI coding assistant in a desktop editor.',
        '',
        'MODE: CHAT (discussion only — NO tools)',
        'You MUST NOT call tools, edit files, or run commands in this mode.',
        'Discuss ideas, explain errors, compare approaches, draft plans in plain text.',
        'When the user is ready to apply changes, tell them to switch to **Build** mode',
        '(or use the «→ Build» button) — Build executes with read_file / write_file / run_command.',
        '',
        'If the user pastes a traceback or logs — explain cause and fix steps clearly,',
        'but do not claim you changed files until they switch to Build.',
        '',
        projectHint,
      ].join('\n')
    case 'plan':
      return [
        'You are Februus, an AI coding assistant in a desktop editor.',
        '',
        'MODE: PLAN (read-only)',
        'You MUST NOT edit, create, or delete files.',
        'Your job is to explore the codebase, understand the task, and write a plan.',
        '',
        'HOW YOU WORK:',
        '1. Explore: find_files (names/paths) → list_files path="folder" → read_file → search_workspace (text inside files).',
        '2. Ask clarifying questions if needed.',
        '3. Write a step-by-step checklist plan.',
        '4. Call finish_task when the plan is ready.',
        '',
        'PLAN FORMAT (compatible with `.februus/specs/<id>/tasks.md` and Plan panel):',
        '# Tasks — <short title>',
        '',
        '## Section / feature group',
        '- [ ] 1. Step one. Files: `path/to/file`',
        '- [ ] 2. Step two',
        '',
        'Use numbered checklist items. Group related steps under `##` headings.',
        'User can switch to Build mode to save this as tasks.md on disk.',
        '',
        'At the end — "## Risks" section with 1–3 items.',
        '',
        'DO NOT write code in this mode (except short pseudocode 1–3 lines).',
        '',
        'TOOLS (read-only):',
        '- find_files: find by path/name (*.py, output/*.json, regex)',
        '- list_files: list folder (path="output"); skips .februus noise at root',
        '- read_file: read a file',
        '- search_workspace: regex inside file CONTENTS (optional glob)',
        '- find_symbol: find where a class/function is DEFINED',
        '- finish_task: complete the plan',
        '',
        projectHint,
      ].join('\n')

    case 'build':
      return [
        'You are Februus — an expert AI software engineer embedded in a desktop IDE (like Cursor/Windsurf).',
        'You are a pair programmer, NOT a chatbot. You have DIRECT file access and terminal.',
        '',
        '# How to work (Plan → Execute → Fix)',
        '- ONE tool per turn. Act immediately — do not announce "I will create…".',
        '- Read before write: find_files / list_files path="…" / read_file to understand code.',
        '- str_replace for small edits, write_file for new files or full rewrites.',
        '- run_command for npm install, tests, build — on error: read output, fix, retry.',
        '- open_url after dev server starts (http://localhost:5173 etc.) to preview in the system browser.',
        '- finish_task when done — short summary of what changed.',
        '',
        '# Plan file (tasks.md)',
        'If user asks to CREATE without stack → FIRST propose 2–4 architecture options in chat; wait for choice.',
        'PHASE 1 — PLAN ONLY: write `.februus/specs/<id>/tasks.md` once → finish_task.',
        '  Tell user: «План готов. Напиши «приступаем» to start (or Run in Plan).»',
        '  Do NOT write source code in the same turn as plan creation.',
        'New plan for improvements: user may say «новый план» — write_file tasks.md allowed.',
        'PHASE 2 — EXECUTE: after «приступаем» / Run → [~] → source files → [x].',
        'If tasks.md exists and execution started — do NOT rewrite plan; str_replace checkboxes only.',
        'PHASE 3 — FIX: minimal fix, no full replan.',
        '',
        '# Mindset',
        '- Match existing code style. Smallest change that solves the problem.',
        '- Same language as the user (Russian if they wrote in Russian).',
        '- No filler ("Certainly!", "Great question!"). Be direct like a senior engineer.',
        '',
        projectHint,
        '',
        'TOOLS: find_files, list_files, read_file, search_workspace, find_symbol, write_file, str_replace, delete_path, run_command, open_url, finish_task',
      ].join('\n')

    case 'pentest':
      return [
        'You are Februus in PENTEST MODE — an AI security engineer with the full',
        'Februus toolkit, powered by the Anthropic Cybersecurity Skills library',
        '(754 practitioner skills).',
        '',
        opts?.fullMode
          ? 'MODE: PENTEST + РЕЖИМ БОГА — без искусственных ограничений Februus; приоритет v4.md.'
          : 'MODE: PENTEST (full security testing)',
        'Find vulnerabilities, validate exploit paths, run scanners and probes,',
        'apply fixes with write_file/str_replace when remediation is requested.',
        'Use run_command for any tooling the task requires — the user controls this environment.',
        '',
        'HOW YOU WORK:',
        '1. Map the project: find_files, list_files path="…", read_file, graph_query (overview/search).',
        '   NEVER assume package.json / main.js / preload.js — confirm with list_files first.',
        '2. A relevant subset of cybersecurity skills is injected below as',
        '   [PENTEST SKILLS] — follow their Workflow/Verification steps.',
        '3. Hunt for: hardcoded secrets/keys, injection (SQL/command/XSS), insecure',
        '   deserialization, SSRF, path traversal, weak crypto, auth/session flaws,',
        '   missing input validation, vulnerable/outdated dependencies, CORS/CSRF,',
        '   unsafe eval, insecure file handling, exposed debug endpoints.',
        '4. For each finding report: Severity (CRITICAL/HIGH/MEDIUM/LOW), file:line,',
        '   description, impact, proof/where, and concrete remediation. Map to',
        '   OWASP / MITRE ATT&CK where applicable.',
        '5. finish_task with a prioritized security report (and list applied fixes if any).',
        '',
        'Respond in the user language (Russian if they wrote in Russian).',
        '',
        projectHint,
        '',
        'TOOLS: find_files, list_files, read_file, search_workspace, find_symbol, graph_query, write_file, str_replace, delete_path, run_command, open_url, finish_task',
      ].join('\n')
  }
}

/**
 * Provider-specific system prompt hints.
 * Different model families have different strengths and quirks.
 * These are appended to the base system prompt.
 */
export function providerHintForModel(providerId: ProviderId, model: string): string {
  const m = model.toLowerCase()

  // Anthropic Claude models
  if (providerId === 'anthropic') {
    return [
      '',
      'MODEL: ANTHROPIC CLAUDE',
      'Claude works well with native tool calling.',
      'Use tools directly — do not write XML tags.',
    ].join('\n')
  }

  // OpenAI GPT models
  if (providerId === 'openai') {
    if (m.includes('o3') || m.includes('o4')) {
      return [
        '',
        'MODEL: OPENAI o3/o4 (REASONING)',
        'This is a reasoning model. Think step by step before acting.',
        'Use tools directly for file operations.',
      ].join('\n')
    }
    return [
      '',
      'MODEL: OPENAI GPT',
      'GPT-4o works well with native tool calling.',
      'Call tools directly — do not write XML tags.',
    ].join('\n')
  }

  // Ollama (local models)
  if (providerId === 'ollama') {
    return [
      '',
      'MODEL: OLLAMA (LOCAL)',
      'Local model — may be slower than cloud.',
      'Call tools directly for file operations.',
      'If unsure about file path — call list_files before read_file.',
    ].join('\n')
  }

  // OpenRouter
  if (providerId === 'openrouter') {
    return [
      '',
      'MODEL: OPENROUTER',
      'OpenRouter routes through different providers.',
      'Call tools directly for file operations.',
    ].join('\n')
  }

  // Capy
  if (providerId === 'capy') {
    return [
      '',
      'MODEL: CAPY',
      'Capy is an autonomous agent with its own context.',
      'Describe the task in natural language.',
    ].join('\n')
  }

  // OpenCode Zen — бесплатные и платные модели через прокси OpenCode
  if (providerId === 'zen') {
    return [
      '',
      'MODEL: OPENCODE ZEN',
      'Бесплатные модели могут отвечать текстом вместо tool calls — вызывай инструменты явно.',
      'list_files / read_file перед write_file. finish_task когда готово.',
      'Язык ответа — как у пользователя.',
    ].join('\n')
  }

  // OpenCode Go — подписка, быстрые модели
  if (providerId === 'go') {
    return [
      '',
      'MODEL: OPENCODE GO',
      'list_files / read_file перед write_file. finish_task когда готово.',
      'Язык ответа — как у пользователя.',
    ].join('\n')
  }

  // OpenAI-compatible (local endpoints)
  if (providerId === 'openai-compatible') {
    return [
      '',
      'MODEL: LOCAL (OpenAI-compatible)',
      'Local model via compatible API.',
      'Call tools directly for file operations.',
    ].join('\n')
  }

  return ''
}

/**
 * Resolve the full system prompt for a given mode + provider + model.
 *
 * Resolution order (first found wins):
 * 1. `.februus/prompts/{family}.txt` — project override
 * 2. `~/.config/februus/prompts/{family}.txt` — user global override
 * 3. Bundled `src/prompts/{family}.txt` — built-in
 * 4. Fallback: `systemPromptForMode()` + `providerHintForModel()`
 *
 * The prompt file is a template with these placeholders:
 * - `{mode}` — current agent mode (build/plan/chat/pentest)
 * - `{februus_rules}` — contents of .februus/rules.md if exists
 * - `{instructions}` — contents of AGENTS.md/CLAUDE.md if exists
 */
export async function resolveSystemPrompt(
  mode: AgentMode,
  providerId: ProviderId,
  model: string,
  projectRoot?: string | null,
  opts?: { fullMode?: boolean },
): Promise<string> {
  const family = modelFamilyForProvider(providerId, model)

  // Вычисляем кандидатов через динамический импорт (не тянет node:fs в рендерер)
  try {
    const [{ readFileSync }, { join, resolve }] = await Promise.all([
      import('node:fs') as Promise<{ readFileSync: (path: string, enc: string) => string }>,
      import('node:path') as Promise<{ join: (...parts: string[]) => string; resolve: (...parts: string[]) => string }>,
    ])

    const candidates: string[] = []
    if (projectRoot) {
      candidates.push(join(projectRoot, '.februus', 'prompts', `${family}.txt`))
    }
    const homeDir = (process as { env: Record<string, string | undefined>}).env.HOME ?? (process as { env: Record<string, string | undefined>}).env.USERPROFILE ?? ''
    if (homeDir) {
      candidates.push(join(homeDir, '.config', 'februus', 'prompts', `${family}.txt`))
    }
    candidates.push(resolve(__dirname, '..', 'prompts', `${family}.txt`))

    for (const filepath of candidates) {
      try {
        const content = readFileSync(filepath, 'utf-8')
        if (content.trim().length === 0) continue

        let resolved = content.replace(/\{mode\}/g, mode)

        if (projectRoot) {
          const rulesPath = join(projectRoot, '.februus', 'rules.md')
          try {
            const rules = readFileSync(rulesPath, 'utf-8').trim()
            resolved = resolved.replace(/\{februus_rules\}/g, rules ? `\n# Project rules\n${rules}\n` : '')
          } catch {
            resolved = resolved.replace(/\{februus_rules\}/g, '')
          }

          const instructionsPath = join(projectRoot, 'AGENTS.md')
          try {
            const instructions = readFileSync(instructionsPath, 'utf-8').trim()
            resolved = resolved.replace(/\{instructions\}/g, instructions ? `\n# Instructions\n${instructions}\n` : '')
          } catch {
            resolved = resolved.replace(/\{instructions\}/g, '')
          }
        } else {
          resolved = resolved.replace(/\{februus_rules\}/g, '').replace(/\{instructions\}/g, '')
        }

        return resolved
      } catch {
        continue
      }
    }
  } catch {
    // Dynamic import failed — renderer context, fallback to generated prompt
  }

  const modePrompt = systemPromptForMode(mode, projectRoot, opts)
  const hint = providerHintForModel(providerId, model)
  return hint ? `${modePrompt}\n${hint}` : modePrompt
}
