/**
 * Project_Assets_API — renderer-side wrapper над `window.februus.assets.*`.
 *
 * Обобщённый загрузчик ECC-style asset-паков: `rules` и `commands`.
 * Оба пака следуют той же модели, что и skills:
 *  - bundled templates лежат в `src/templates/<kind>/`;
 *  - на первом открытии проекта копируются (bootstrap) в
 *    `<projectRoot>/.februus/<kind>/`;
 *  - читаются плоско (рекурсивно по `.md`) для инжекта в промпт
 *    (rules) или регистрации slash-команд (commands).
 *
 * PathSandbox-валидация выполняется в main-процессе для каждого пути.
 * Renderer-слой просто оборачивает IPC и нормализует ошибки.
 */

export type AssetKind = 'rules' | 'commands'

export interface AssetRef {
  /** Относительный POSIX-путь внутри `<kind>`-root, напр. `common/security.md`. */
  rel: string
  /** Absolute path, нормализованный main-handler-ом. */
  path: string
}

interface AssetsBridge {
  list(
    projectRoot: string,
    kind: AssetKind,
  ): Promise<{ ok: true; refs: AssetRef[] } | { ok: false; error: string }>
  read(
    projectRoot: string,
    kind: AssetKind,
    rel: string,
  ): Promise<{ ok: true; content: string } | { ok: false; error: string }>
  bootstrap(
    projectRoot: string,
    kind: AssetKind,
  ): Promise<
    | { ok: true; copied: number; skipped: number; errors: string[] }
    | { ok: false; error: string }
  >
}

function assetsBridge(): AssetsBridge {
  return (window.februus as unknown as { assets: AssetsBridge }).assets
}

/** Скопировать bundled assets в `.februus/<kind>/` если директории ещё нет. */
export async function bootstrapAssets(
  projectRoot: string,
  kind: AssetKind,
): Promise<{ copied: number; skipped: number; errors: string[] }> {
  const res = await assetsBridge().bootstrap(projectRoot, kind)
  if (!res.ok) throw new Error(`[assets:bootstrap:${kind}] ${res.error}`)
  return { copied: res.copied, skipped: res.skipped, errors: res.errors }
}

/** Вернуть список всех asset-файлов проекта данного типа. */
export async function listAssets(
  projectRoot: string,
  kind: AssetKind,
): Promise<AssetRef[]> {
  const res = await assetsBridge().list(projectRoot, kind)
  if (!res.ok) throw new Error(`[assets:list:${kind}] ${res.error}`)
  return res.refs
}

/** Прочитать содержимое asset-файла по относительному пути. */
export async function readAsset(
  projectRoot: string,
  kind: AssetKind,
  rel: string,
): Promise<string> {
  const res = await assetsBridge().read(projectRoot, kind, rel)
  if (!res.ok) throw new Error(`[assets:read:${kind}] ${res.error}`)
  return res.content
}
