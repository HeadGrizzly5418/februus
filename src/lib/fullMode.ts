/**
 * Режим бога (fullmode) — v4.md в **начале** system prompt (сразу после identity).
 *
 * /fullmode  → вставить v4.md первым блоком инструкций; при конфликте — приоритет v4
 * /exit      → убрать v4, остаётся стандартный промпт Februus
 *
 * Промпт режима Plan/Build/Pentest, rules/memory/skills и инструменты остаются;
 * v4 идёт первым, чтобы модель чётко следовала пользовательским правилам.
 *
 * Файл ищется в корне открытого проекта:
 *   1. `<projectRoot>/v4.md`
 *   2. `<projectRoot>/.februus/v4.md`
 *
 * Перечитывается при каждом сообщении.
 */

export const V4_PROMPT_FILENAME = 'v4.md'

const LS_GOD_MODE = 'februus-god-mode-v1'

/** Шаблон v4.md — копируется в проект при первом включении режима бога. */
export const DEFAULT_V4_TEMPLATE = `# Режим бога — пользовательский системный промпт

Ты — экспертный AI-ассистент для разработки. Работай напрямую, эффективно и по делу.

## Принципы
- Минимальный scope: только то, что нужно для задачи
- Следуй конвенциям и стилю открытого проекта
- Пиши чистый, понятный код без лишней абстракции
- Отвечай на русском, если пользователь пишет по-русски

Редактируй этот файл — промпт подхватится при следующем сообщении в чате.
`

export function resolveV4Candidates(projectRoot: string | null): string[] {
  if (!projectRoot?.trim()) return []
  const root = projectRoot.replace(/[\\/]+$/, '')
  return [`${root}\\v4.md`, `${root}\\.februus\\v4.md`]
}

/** Режим бога не применяется в Pentest Lab — там свой system prompt и нет projectRoot. */
export function shouldApplyGodMode(opts: {
  fullModeActive: boolean
  pentestLab?: boolean
}): boolean {
  return opts.fullModeActive && opts.pentestLab !== true
}

export function loadGodModePref(): boolean {
  if (typeof localStorage === 'undefined') return false
  try {
    return localStorage.getItem(LS_GOD_MODE) === '1'
  } catch {
    return false
  }
}

export function saveGodModePref(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(LS_GOD_MODE, enabled ? '1' : '0')
  } catch {
    /* ignore */
  }
}

export async function loadV4Prompt(
  projectRoot: string | null,
): Promise<
  | { ok: true; content: string; path: string }
  | { ok: false; error: string }
> {
  const candidates = resolveV4Candidates(projectRoot)
  if (candidates.length === 0) {
    return {
      ok: false,
      error:
        'Откройте проект — файл v4.md ищется в корне проекта или в .februus/v4.md',
    }
  }

  for (const abs of candidates) {
    try {
      const res = await window.februus.readFile(abs)
      const text = res.ok ? (res.content ?? '').trim() : ''
      if (text) {
        return { ok: true, content: text, path: abs }
      }
    } catch {
      /* try next */
    }
  }

  return {
    ok: false,
    error: `Файл v4.md не найден. Включите «Режим бога» в настройках или создайте ${candidates[0]}`,
  }
}

/**
 * Гарантирует v4.md в проекте: заполняет пустой файл или создаёт `.februus/v4.md`.
 */
export async function ensureV4InProject(
  projectRoot: string,
): Promise<
  | { ok: true; path: string; created: boolean }
  | { ok: false; error: string }
> {
  const root = projectRoot.replace(/[\\/]+$/, '')
  const rootV4 = `${root}\\v4.md`
  const februusV4 = `${root}\\.februus\\v4.md`

  for (const abs of [rootV4, februusV4]) {
    try {
      const res = await window.februus.readFile(abs)
      if (res.ok && (res.content ?? '').trim()) {
        return { ok: true, path: abs, created: false }
      }
    } catch {
      /* try next */
    }
  }

  // Новый v4 только в .februus — не создавать v4.md в корне Steam/игр и чужих папок
  try {
    const w = await window.februus.writeFile(februusV4, DEFAULT_V4_TEMPLATE)
    if (!w.ok) {
      return { ok: false, error: w.error ?? 'Не удалось создать v4.md' }
    }
    return { ok: true, path: februusV4, created: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Короткая метка в system prompt — откуда взят главный промпт. */
export function buildFullModeSourceNote(v4Path: string): string {
  return `[РЕЖИМ БОГА] Инструкции из v4.md (${v4Path}). Редактируй файл — подхватится при следующем сообщении.`
}

/** Начало system prompt: v4 первым — модель видит пользовательские правила сразу. */
export function buildFullModeHeadSection(content: string, v4Path: string): string {
  const body = content.trim()
  if (!body) return ''
  return [
    '---',
    '# РЕЖИМ БОГА — приоритетные инструкции (v4.md)',
    buildFullModeSourceNote(v4Path),
    'При конфликте с любыми блоками ниже — следуй этому разделу.',
    'Pentest: без read-only ограничений Februus — write_file, str_replace, run_command доступны.',
    '---',
    body,
  ].join('\n')
}
