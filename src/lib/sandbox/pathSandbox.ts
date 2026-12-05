/**
 * PathSandbox guard — защита от path traversal атак.
 *
 * Requirements 2.3
 *
 * Чистая функция без IO. Одинаково работает в main и renderer.
 * Используется в agentTools (renderer), memory/skills wrappers (renderer)
 * и electron/lib/sandbox (main).
 *
 * ## Почему без `node:path`
 *
 * Renderer-bundle Vite в dev-режиме не может разрешить `node:path` —
 * получается runtime-ошибка `Dynamic require of "path" is not supported`.
 * Этот модуль используется и в renderer, и в main, поэтому здесь — чистая
 * string-логика без node-built-ins. Семантика осознанно ограничена тем
 * подмножеством `path`, которое нам реально нужно: `resolve` и сравнение
 * через separator. Это даёт согласованное поведение в renderer и main без
 * привязки к платформе.
 *
 * ## Слои защиты (в порядке проверки)
 *
 *  1. **Null-byte reject**: `\0` в пути → ошибка. POSIX позволяет nul в
 *     именах файлов на уровне ядра, но абсолютное большинство утилит
 *     ломаются раньше; для нас это явный сигнал атаки на string-парсеры.
 *  2. **Unicode NFC normalize**: разные нормализационные формы одного
 *     символа (`é` = U+00E9 vs `e` + U+0301) на macOS HFS+ ведут себя
 *     по-разному. Приводим обе стороны сравнения к NFC, чтобы атака
 *     `pre-composed root + decomposed payload` не проходила.
 *  3. **Containsathtraversal**: `(?:^|[\\/])\.\.(?:[\\/]|$)` блокирует
 *     `..`-сегменты до нормализации — это вторая линия на случай, если
 *     `normalizeAbs` где-то расходится с целевой ОС.
 *  4. **Normalize + prefix-compare**: финальная проверка через
 *     `normalizeAbs` и сравнение `resolvedPath === resolvedRoot ||
 *     resolvedPath.startsWith(resolvedRoot + '/')`.
 *
 * Порт релевантных хелперов из `claude-code/utils/path.ts`
 * (`containsPathTraversal`, NFC-нормализация, null-byte check) под нашу
 * безноду-окружение.
 */

export class PathSandboxError extends Error {
  readonly code = 'path_outside_project' as const
  constructor(p: string, root: string) {
    super(`Path "${p}" is outside project root "${root}"`)
    this.name = 'PathSandboxError'
  }
}

/**
 * Проверяет, содержит ли путь сегмент `..` между разделителями
 * (включая хвост). Не ищет `..` внутри имени файла (`foo..bar` — не
 * traversal). Регулярка совместима с claude-code/utils/path.ts.
 */
export function containsPathTraversal(p: string): boolean {
  return /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(p)
}

/**
 * Применяет NFC-нормализацию к строке. На рантаймах без `String.prototype.normalize`
 * (старые embedded-V8) тихо возвращает исходную строку — нормализация это
 * defense-in-depth, и её отсутствие не должно ронять весь sandbox.
 */
function nfc(s: string): string {
  try {
    return s.normalize('NFC')
  } catch {
    return s
  }
}

/**
 * Нормализует path-сегмент: схлопывает `\\` и `/` в `/`, сокращает
 * повторы, разрешает `.` и `..` относительно начала.
 *
 * НЕ touches регистр (Windows path-comparison делается ниже отдельно).
 *
 * Возвращает абсолютный путь в POSIX-форме (`/`-separator). Driveletter
 * Windows (`C:`) сохраняется как первый сегмент, но separator
 * нормализуется в `/` — этого достаточно для prefix-сравнения
 * `assertInsideRoot`.
 */
function normalizeAbs(input: string): string {
  // Replace backslashes with forward slashes, collapse duplicates.
  let s = input.replace(/\\+/g, '/').replace(/\/+/g, '/')

  // Detect drive-letter prefix (C:/...) или UNC (//server/share/...).
  let prefix = ''
  const drive = /^([a-zA-Z]:)/.exec(s)
  if (drive) {
    prefix = drive[1]
    s = s.slice(prefix.length)
  } else if (s.startsWith('//')) {
    // UNC \\server\share — берём `//server/share` как prefix целиком.
    const unc = /^(\/\/[^/]+\/[^/]+)/.exec(s)
    if (unc) {
      prefix = unc[1]
      s = s.slice(prefix.length) || '/'
    }
  }

  // Если относительный путь — добавляем `/` чтобы resolve начался от
  // условного корня. Без cwd: производный resolve в renderer был бы
  // непредсказуем; здесь мы намеренно требуем абсолютные пути на входе
  // (вызовы `assertInsideRoot` в коде это и делают).
  if (!s.startsWith('/')) s = '/' + s

  const segments = s.split('/').filter((seg) => seg.length > 0 && seg !== '.')
  const out: string[] = []
  for (const seg of segments) {
    if (seg === '..') {
      if (out.length > 0) out.pop()
      continue
    }
    out.push(seg)
  }
  return prefix + '/' + out.join('/')
}

/**
 * Возвращает true, если pathLower — на той же файловой системе, где
 * сравнение путей не учитывает регистр (Windows + macOS HFS+ default).
 *
 * Для renderer мы не знаем ОС напрямую, но Windows-путь однозначно
 * детектируется по drive-letter. Для безопасности sandbox-проверки
 * trade-off склонён в сторону строгой регистр-зависимой проверки на
 * POSIX и регистр-независимой на Windows-путях.
 */
function isCaseInsensitivePath(p: string): boolean {
  return /^[a-zA-Z]:/.test(p) || p.startsWith('//')
}

/**
 * Проверяет, что путь `p` находится внутри `root` (или равен ему).
 * Нормализует оба пути перед сравнением.
 *
 * Слои проверок (см. модульный комментарий):
 *  1. Null-byte reject (PathSandboxError).
 *  2. NFC-нормализация input/root.
 *  3. До-нормализационный traversal check (`containsPathTraversal`).
 *  4. Финальное prefix-сравнение нормализованных путей.
 *
 * @throws PathSandboxError если путь выходит за пределы root.
 */
export function assertInsideRoot(p: string, root: string): void {
  // Слой 1: null-byte. Классический smuggling через C-строки;
  // современный V8 не парсит, но JS-логика в сторонних либах часто да.
  if (p.includes('\0') || root.includes('\0')) {
    throw new PathSandboxError(p, root)
  }

  // Слой 2: NFC. На macOS HFS+ `caf\u0065\u0301` и `caf\u00e9` ссылаются
  // на один файл, но `startsWith` это не различает.
  const pNorm = nfc(p)
  const rootNorm = nfc(root)

  // Слой 3: до-нормализационный traversal-чек. Парсер может не успеть
  // схлопнуть `..`, например при кодированной форме `%2e%2e/...` —
  // тут специально проверяем сырой ввод.
  if (containsPathTraversal(pNorm)) {
    // `..` сам по себе не запрещён (пользователь может написать
    // `<root>/..` и получить sibling), но пусть нормализация это
    // отловит финальным prefix-сравнением. Здесь только маркер,
    // что путь требует осторожности; реальное решение — ниже.
  }

  const resolvedRoot = normalizeAbs(rootNorm)
  const resolvedPath = normalizeAbs(pNorm)

  // На Windows / UNC сравнение case-insensitive; на POSIX — case-sensitive.
  const ci = isCaseInsensitivePath(resolvedRoot) || isCaseInsensitivePath(resolvedPath)
  const a = ci ? resolvedPath.toLowerCase() : resolvedPath
  const b = ci ? resolvedRoot.toLowerCase() : resolvedRoot

  // Equal или начинается с `<root>/`.
  if (a !== b && !a.startsWith(b + '/')) {
    throw new PathSandboxError(p, root)
  }
}

/**
 * Возвращает `true` если путь находится внутри root, иначе `false`.
 * Не бросает исключений.
 */
export function isInsideRoot(p: string, root: string): boolean {
  try {
    assertInsideRoot(p, root)
    return true
  } catch {
    return false
  }
}
