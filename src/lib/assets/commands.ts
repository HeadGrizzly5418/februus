/**
 * Commands_Loader — загрузка markdown slash-команд из `.februus/commands/`.
 *
 * Адаптация `ConfigCommand` из opencode (`src/config/command.ts`):
 * команда — это markdown-файл с YAML frontmatter и телом-шаблоном.
 *
 * Формат файла:
 *   ---
 *   description: Краткое описание команды
 *   argument-hint: "[аргумент]"
 *   agent: planner        # опционально
 *   model: ...            # опционально (игнорируется в februus)
 *   ---
 *   <тело шаблона с плейсхолдерами $ARGUMENTS, $1, $2, ...>
 *
 * Имя команды = относительный путь без `.md`, со срезанным префиксом
 * `command/`/`commands/` (как в opencode `configEntryNameFromPath`).
 *
 * При вводе `/<name> <args>` тело шаблона подставляется (substitute) и
 * отправляется в чат как обычный prompt. Это превращает 79 ECC-команд в
 * готовые промпт-пресеты.
 */

import yaml from 'js-yaml'
import { bootstrapAssets, listAssets, readAsset } from './assets'

export interface ProjectCommand {
  /** Имя команды (текст после `/`), напр. `plan`, `code-review`. */
  name: string
  /** Описание из frontmatter (для popup-хинта). */
  description: string
  /** Подсказка по аргументам, напр. `[feature description]`. */
  argumentHint: string
  /** Тело шаблона (markdown после frontmatter). */
  template: string
  /** Относительный путь файла (для дебага). */
  rel: string
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n?---\r?\n?/

/**
 * Распарсить content команды → frontmatter + template. Толерантен к
 * отсутствию frontmatter (тогда description пустой, всё тело — шаблон).
 */
export function parseCommand(rel: string, content: string): ProjectCommand {
  const name = commandNameFromRel(rel)
  const match = content.match(FRONTMATTER_RE)

  let description = ''
  let argumentHint = ''
  let template = content

  if (match) {
    template = content.slice(match[0].length)
    try {
      const data = yaml.load(match[1]) as Record<string, unknown> | null
      if (data && typeof data === 'object') {
        if (typeof data.description === 'string') description = data.description
        const hint = data['argument-hint'] ?? data['argumentHint']
        if (typeof hint === 'string') argumentHint = hint
      }
    } catch {
      /* malformed frontmatter — treat whole file as template */
      template = content
    }
  }

  return { name, description, argumentHint, template: template.trim(), rel }
}

/**
 * Имя команды из относительного пути: срезаем `command/`/`commands/`
 * префикс, `.md`, заменяем `/` на `-`.
 */
export function commandNameFromRel(rel: string): string {
  let r = rel.replace(/\\/g, '/')
  r = r.replace(/^commands?\//, '')
  r = r.replace(/\.md$/i, '')
  return r.replace(/\//g, '-')
}

// ---------------------------------------------------------------------------
// Template substitution (mirrors opencode prompt.command())
// ---------------------------------------------------------------------------

/**
 * Подставить аргументы в шаблон команды.
 *  - `$ARGUMENTS` → вся строка аргументов;
 *  - `$1`, `$2`, ... → позиционные (последний поглощает остаток);
 *  - если плейсхолдеров нет, а аргументы есть — дописываем их в конец.
 */
export function substituteCommand(template: string, args: string): string {
  const trimmed = args.trim()
  const hasArguments = template.includes('$ARGUMENTS')
  const positional = /\$(\d+)/.test(template)

  let out = template

  if (positional) {
    const parts = trimmed.length > 0 ? trimmed.split(/\s+/) : []
    const nums = [...template.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]))
    const maxN = nums.length > 0 ? Math.max(...nums) : 0
    out = out.replace(/\$(\d+)/g, (_, d: string) => {
      const i = Number(d) - 1
      // Последний плейсхолдер поглощает все оставшиеся аргументы.
      if (Number(d) === maxN) return parts.slice(i).join(' ')
      return parts[i] ?? ''
    })
  }

  if (hasArguments) {
    out = out.replace(/\$ARGUMENTS/g, trimmed)
  }

  // Если ни один плейсхолдер не использован, но аргументы есть — дописываем.
  if (!hasArguments && !positional && trimmed.length > 0) {
    out = `${out}\n\n${trimmed}`
  }

  return out
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

/**
 * Загрузить все проектные команды из `.februus/commands/`. Bootstrap-ит
 * bundled-команды из templates при первом вызове. Best-effort: битые
 * файлы логируются и пропускаются.
 */
export async function loadCommands(projectRoot: string | null): Promise<ProjectCommand[]> {
  if (!projectRoot) return []

  try {
    await bootstrapAssets(projectRoot, 'commands')
  } catch (err) {
    console.warn(`[commands] bootstrap failed: ${err instanceof Error ? err.message : String(err)}`)
  }

  let refs: { rel: string; path: string }[]
  try {
    refs = await listAssets(projectRoot, 'commands')
  } catch (err) {
    console.warn(`[commands] list failed: ${err instanceof Error ? err.message : String(err)}`)
    return []
  }

  const out: ProjectCommand[] = []
  for (const ref of refs) {
    try {
      const content = await readAsset(projectRoot, 'commands', ref.rel)
      out.push(parseCommand(ref.rel, content))
    } catch (err) {
      console.warn(`[commands] read failed: ${ref.rel}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name))
  return out
}
