/**
 * Fuzzy_Files — лёгкий поиск по списку файлов проекта для @-mention popup'а.
 *
 * Алгоритм рейтинга (повышение приоритета сверху вниз):
 *   1) basename starts with query  → +200 — самое типичное «нашёл руками»;
 *   2) basename includes query     → +120 — partial match по имени;
 *   3) full path starts with query → +60  — навигация по папкам;
 *   4) full path includes query    → +30  — substring match в пути;
 *   5) subsequence match по basename → +10 — fallback (vs.code → vsc → vite-config);
 *
 * Пенальти за длину пути (короче — лучше). Тай-брейк по алфавиту basename'а.
 *
 * Если query пустой — отдаём первые `limit` файлов в алфавитном порядке;
 * это полезно когда юзер только нажал `@` и ещё ничего не печатал.
 */

export interface FileMatch {
  absPath: string
  /** Путь относительно projectRoot, прямые слэши. */
  relPath: string
  basename: string
}

export function scoreFileMatches(
  files: string[],
  projectRoot: string,
  query: string,
  limit = 10,
): FileMatch[] {
  const normRoot = projectRoot.replace(/\\/g, '/').replace(/\/+$/, '')
  const q = query.toLowerCase()

  // Готовим кандидатов: пропускаем папки/системное; нормализуем пути.
  const candidates: FileMatch[] = []
  for (const raw of files) {
    const norm = raw.replace(/\\/g, '/')
    if (!norm.startsWith(normRoot + '/') && norm !== normRoot) continue
    const rel = norm.slice(normRoot.length + 1)
    if (!rel) continue
    // Не предлагаем мусор внутри `.februus/specs/...` через @mention —
    // это служебные файлы, для них есть Plan-панель.
    if (rel.startsWith('.februus/specs/')) continue
    const name = rel.slice(rel.lastIndexOf('/') + 1)
    candidates.push({ absPath: raw, relPath: rel, basename: name })
  }

  if (!q) {
    candidates.sort((a, b) => a.relPath.localeCompare(b.relPath))
    return candidates.slice(0, limit)
  }

  interface Scored {
    m: FileMatch
    score: number
  }
  const scored: Scored[] = []
  for (const c of candidates) {
    const baseLower = c.basename.toLowerCase()
    const relLower = c.relPath.toLowerCase()
    let s = -1
    if (baseLower.startsWith(q)) s = 200
    else if (baseLower.includes(q)) s = 120
    else if (relLower.startsWith(q)) s = 60
    else if (relLower.includes(q)) s = 30
    else if (subsequence(baseLower, q)) s = 10
    if (s < 0) continue
    // Penalty по длине, чтобы более короткие пути всплывали наверх.
    s -= relLower.length / 200
    scored.push({ m: c, score: s })
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return a.m.relPath.localeCompare(b.m.relPath)
  })
  return scored.slice(0, limit).map((s) => s.m)
}

/** Проверка subsequence: все символы `q` встречаются в `s` по порядку. */
function subsequence(s: string, q: string): boolean {
  let i = 0
  for (let j = 0; j < s.length && i < q.length; j++) {
    if (s.charCodeAt(j) === q.charCodeAt(i)) i += 1
  }
  return i === q.length
}
