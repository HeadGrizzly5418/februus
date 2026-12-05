/**
 * Spec Runner — управление файлами .plan / .design / .tasks для агентного режима.
 *
 * Идея: вместо того чтобы держать план в голове модели (что не работает
 * для слабых моделей типа qwen2.5-coder:7b), агент записывает план на диск
 * в три файла:
 *
 *   .februus/specs/<feature-id>/
 *     ├── plan.md     — описание задачи и подхода (свободная форма)
 *     ├── design.md   — архитектура, компоненты, структура файлов
 *     └── tasks.md    — пронумерованный список задач со статусами
 *
 * Цикл агента читает tasks.md, берёт первую невыполненную задачу,
 * выполняет её, помечает как сделанную, переходит к следующей.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TaskStatus = 'pending' | 'in_progress' | 'done' | 'failed'

export interface SpecTask {
  /** Числовой ID задачи (1, 2, 3...). */
  id: number
  /** Краткое название задачи. */
  title: string
  /** Подробное описание (опционально). */
  description?: string
  /** Файлы которые задача затрагивает (опционально). */
  files?: string[]
  /** Текущий статус. */
  status: TaskStatus
  /** Сообщение об ошибке если статус = 'failed'. */
  error?: string
}

export interface ParsedTasks {
  tasks: SpecTask[]
  raw: string
}

// ---------------------------------------------------------------------------
// Tasks parser
// ---------------------------------------------------------------------------

/**
 * Парсит tasks.md в список задач.
 *
 * Поддерживаемый формат (Markdown checklist):
 *
 *   # Tasks
 *
 *   - [ ] 1. Создать index.html
 *     - Файлы: `index.html`
 *     - Описание: базовая структура HTML5
 *
 *   - [x] 2. Добавить CSS стили
 *
 *   - [~] 3. Добавить JavaScript  (in progress)
 *
 *   - [!] 4. Деплой  (failed)
 */
export function parseTasksMd(content: string): ParsedTasks {
  const tasks: SpecTask[] = []
  const lines = content.split('\n')

  let currentTask: SpecTask | null = null
  let nextAutoId = 1

  const taskWithIdRe = /^\s*-\s*\[([x ~!])\]\s*(\d+(?:\.\d+)?)(?:\.\s+|\s+)(.+)$/i
  const taskPlainRe = /^\s*-\s*\[([x ~!])\]\s*(.+)$/i

  const statusFromChar = (c: string): TaskStatus =>
    c === 'x' ? 'done' : c === '~' ? 'in_progress' : c === '!' ? 'failed' : 'pending'

  for (const line of lines) {
    const taskMatch = taskWithIdRe.exec(line)
    if (taskMatch) {
      if (currentTask) tasks.push(currentTask)

      const id = parseFloat(taskMatch[2])
      const title = taskMatch[3].trim()
      nextAutoId = Math.max(nextAutoId, (Number.isInteger(id) ? id : Math.ceil(id)) + 1)

      currentTask = {
        id,
        title,
        status: statusFromChar(taskMatch[1].toLowerCase()),
      }
      continue
    }

    // Agents often write `- [ ] Title` without numeric ids — auto-assign so Plan panel works.
    const plainMatch = taskPlainRe.exec(line)
    if (plainMatch) {
      if (currentTask) tasks.push(currentTask)

      const id = nextAutoId++
      currentTask = {
        id,
        title: plainMatch[2].trim(),
        status: statusFromChar(plainMatch[1].toLowerCase()),
      }
      continue
    }

    // Match nested attributes: "  - Файлы: `a.ts`, `b.ts`"
    const filesMatch = /^\s+-\s*(?:Файлы|Files|files)\s*:\s*(.+)$/i.exec(line)
    if (filesMatch && currentTask) {
      const filesStr = filesMatch[1]
      const files = [...filesStr.matchAll(/[`"']([^`"']+)[`"']/g)].map((m) => m[1])
      if (files.length > 0) currentTask.files = files
      continue
    }

    // Match nested description: "  - Описание: ..."
    const descMatch = /^\s+-\s*(?:Описание|Description|desc)\s*:\s*(.+)$/i.exec(line)
    if (descMatch && currentTask) {
      currentTask.description = descMatch[1].trim()
      continue
    }
  }

  if (currentTask) tasks.push(currentTask)

  return { tasks, raw: content }
}

// ---------------------------------------------------------------------------
// Tasks serializer
// ---------------------------------------------------------------------------

/**
 * Сериализует список задач обратно в Markdown.
 * Сохраняет порядок и статусы.
 */
export function serializeTasksMd(tasks: SpecTask[], header = '# Tasks'): string {
  const lines: string[] = [header, '']

  for (const task of tasks) {
    const statusChar =
      task.status === 'done'
        ? 'x'
        : task.status === 'in_progress'
          ? '~'
          : task.status === 'failed'
            ? '!'
            : ' '

    lines.push(
      `- [${statusChar}] ${Number.isInteger(task.id) ? `${task.id}.` : task.id} ${task.title}`,
    )

    if (task.files && task.files.length > 0) {
      const filesStr = task.files.map((f) => `\`${f}\``).join(', ')
      lines.push(`  - Файлы: ${filesStr}`)
    }

    if (task.description) {
      lines.push(`  - Описание: ${task.description}`)
    }

    if (task.error) {
      lines.push(`  - Ошибка: ${task.error}`)
    }

    lines.push('')
  }

  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Status updates
// ---------------------------------------------------------------------------

/**
 * Обновляет статус задачи по ID, возвращает новый Markdown.
 */
export function updateTaskStatus(
  tasksMd: string,
  taskId: number,
  status: TaskStatus,
  error?: string,
): string {
  const parsed = parseTasksMd(tasksMd)
  const task = parsed.tasks.find((t) => t.id === taskId)
  if (!task) return tasksMd

  task.status = status
  if (error !== undefined) task.error = error

  return serializeTasksMd(parsed.tasks)
}

/**
 * Возвращает первую задачу со статусом 'pending'.
 */
export function getNextPendingTask(tasksMd: string): SpecTask | null {
  const parsed = parseTasksMd(tasksMd)
  return parsed.tasks.find((t) => t.status === 'pending') ?? null
}

/**
 * Проверяет все ли задачи выполнены (или упали с ошибкой).
 */
export function allTasksFinished(tasksMd: string): boolean {
  const parsed = parseTasksMd(tasksMd)
  if (parsed.tasks.length === 0) return false
  return parsed.tasks.every((t) => t.status === 'done' || t.status === 'failed')
}

/**
 * Возвращает краткую статистику по задачам.
 */
export function getTasksSummary(tasksMd: string): {
  total: number
  done: number
  pending: number
  inProgress: number
  failed: number
} {
  const parsed = parseTasksMd(tasksMd)
  return {
    total: parsed.tasks.length,
    done: parsed.tasks.filter((t) => t.status === 'done').length,
    pending: parsed.tasks.filter((t) => t.status === 'pending').length,
    inProgress: parsed.tasks.filter((t) => t.status === 'in_progress').length,
    failed: parsed.tasks.filter((t) => t.status === 'failed').length,
  }
}

// ---------------------------------------------------------------------------
// Spec paths
// ---------------------------------------------------------------------------

/**
 * Возвращает пути к spec-файлам для заданного feature ID.
 */
export function getSpecPaths(featureId: string): {
  dir: string
  plan: string
  design: string
  tasks: string
} {
  const dir = `.februus/specs/${featureId}`
  return {
    dir,
    plan: `${dir}/plan.md`,
    design: `${dir}/design.md`,
    tasks: `${dir}/tasks.md`,
  }
}

/**
 * Генерирует feature ID из задачи пользователя.
 * Простая нормализация: первые слова, kebab-case.
 */
export function generateFeatureId(userTask: string): string {
  const normalized = userTask
    .toLowerCase()
    .replace(/[^a-zа-я0-9\s-]/gi, '')
    .trim()
    .split(/\s+/)
    .slice(0, 4)
    .join('-')
    .slice(0, 50)

  if (!normalized) {
    // Fallback to timestamp-based ID
    return `task-${Date.now().toString(36)}`
  }
  return normalized
}
