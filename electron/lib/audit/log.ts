/**
 * Audit_Log writer — append-only `.jsonl` + ротация.
 *
 * Реализует Requirements 8.4, 8.5, 9.2:
 *
 *  - `appendAuditEvent(e)` пишет одну JSON-Lines строку в
 *    `<userData>/audit.jsonl` через `encodeAuditEvent`.
 *  - Перед записью прогоняет через `redactSecrets` со списком значений
 *    из secrets-store (чтобы API-ключи не попали в лог).
 *  - Ротация: при достижении ≥ 10 МБ файл переименовывается в
 *    `audit.jsonl.1` (предыдущий `.1` удаляется), и создаётся новый
 *    `audit.jsonl`.
 *  - `tailAuditLog(n)` возвращает последние `n` строк (для IPC `audit:tail`).
 *  - Все операции атомарны на уровне одной записи (write-append).
 *    Параллельные вызовы сериализуются через простую очередь промисов.
 */

import { app } from 'electron'
import path from 'node:path'
import fs from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { encodeAuditEvent } from '../../../src/lib/audit/codec'
import { redactSecrets } from '../../../src/lib/security/redact'
import type { AuditEvent } from '../../../src/types/audit'

// ---------------------------------------------------------------------------
// Константы
// ---------------------------------------------------------------------------

const ROTATION_BYTES = 10 * 1024 * 1024 // 10 МБ

// ---------------------------------------------------------------------------
// Пути
// ---------------------------------------------------------------------------

function getLogPath(): string {
  return path.join(app.getPath('userData'), 'audit.jsonl')
}

function getRotatedPath(): string {
  return path.join(app.getPath('userData'), 'audit.jsonl.1')
}

// ---------------------------------------------------------------------------
// Очередь записи (сериализация параллельных вызовов)
// ---------------------------------------------------------------------------

let writeQueue: Promise<void> = Promise.resolve()

function enqueue(task: () => Promise<void>): Promise<void> {
  writeQueue = writeQueue.then(task, task)
  return writeQueue
}

// ---------------------------------------------------------------------------
// Ротация
// ---------------------------------------------------------------------------

async function rotateIfNeeded(logPath: string): Promise<void> {
  let size = 0
  try {
    const stat = await fs.stat(logPath)
    size = stat.size
  } catch {
    // Файл ещё не существует — ротация не нужна.
    return
  }
  if (size < ROTATION_BYTES) return

  const rotated = getRotatedPath()
  // Удаляем старый .1 если есть.
  try {
    await fs.unlink(rotated)
  } catch {
    // Нет — ок.
  }
  await fs.rename(logPath, rotated)
}

// ---------------------------------------------------------------------------
// Получение ключей для redact
// ---------------------------------------------------------------------------

/**
 * Возвращает список значений секретов из secrets-store.
 * Используется для redact перед записью в лог.
 *
 * Импортируем динамически, чтобы избежать циклических зависимостей
 * при инициализации модуля.
 */
async function getSecretValues(): Promise<string[]> {
  try {
    const { listSecrets, getSecret } = await import('../secrets')
    const listResult = await listSecrets()
    if (!listResult.ok) return []
    const values: string[] = []
    for (const key of listResult.keys) {
      const r = await getSecret(key)
      if (r.ok && r.value) {
        values.push(r.value)
      }
    }
    return values
  } catch {
    return []
  }
}

// ---------------------------------------------------------------------------
// Публичный API
// ---------------------------------------------------------------------------

/**
 * Записывает одно событие в audit.jsonl.
 * Перед записью редактирует секреты из secrets-store.
 * Ротирует файл при достижении 10 МБ.
 */
export function appendAuditEvent(event: AuditEvent): Promise<void> {
  return enqueue(async () => {
    const logPath = getLogPath()

    // Ротация перед записью.
    await rotateIfNeeded(logPath)

    // Кодируем событие.
    let line = encodeAuditEvent(event)

    // Редактируем секреты.
    const secretValues = await getSecretValues()
    if (secretValues.length > 0) {
      // encodeAuditEvent добавляет \n в конце — редактируем без него,
      // потом возвращаем.
      const withoutNewline = line.endsWith('\n') ? line.slice(0, -1) : line
      const redacted = redactSecrets(withoutNewline, secretValues)
      line = redacted + '\n'
    }

    // Append-запись.
    await fs.appendFile(logPath, line, 'utf8')
  })
}

/**
 * Возвращает последние `n` строк из audit.jsonl.
 * Используется для IPC `audit:tail`.
 */
export async function tailAuditLog(n: number): Promise<string[]> {
  const logPath = getLogPath()
  let content: string
  try {
    content = await fs.readFile(logPath, 'utf8')
  } catch {
    return []
  }
  const lines = content.split('\n').filter((l) => l.trim().length > 0)
  return lines.slice(-Math.max(0, n))
}
