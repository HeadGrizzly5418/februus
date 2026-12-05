/** Validate package.json before write_file — weak models often omit closing `}`. */

export type PackageJsonValidateResult =
  | { ok: true; formatted: string }
  | { ok: false; error: string }

export function validatePackageJsonContent(content: string): PackageJsonValidateResult {
  const trimmed = content.trim()
  if (!trimmed) {
    return { ok: false, error: 'package.json пустой.' }
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'корень package.json должен быть объектом { … }.' }
    }
    return { ok: true, formatted: `${JSON.stringify(parsed, null, 2)}\n` }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return {
      ok: false,
      error:
        `невалидный JSON (${msg}). Закрой все фигурные скобки, проверь запятые. ` +
        'Пример: {"name":"app","version":"1.0.0","main":"main.js","scripts":{"start":"electron ."},"dependencies":{"electron":"^30.0.0"}}',
    }
  }
}
