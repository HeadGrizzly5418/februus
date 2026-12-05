/**
 * Быстрый профиль открытой папки — чтобы агент не искал package.json
 * в установке Steam-игры и не выдумывал Electron-структуру.
 */

export type WorkspaceKind = 'source' | 'game_install' | 'mixed' | 'empty'

const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|py|cs|gd|cpp|h|hpp|go|rs|java|kt|rb|php|vue|svelte)$/i
const BINARY_EXT = /\.(dll|exe|pak|vpk|so|dylib|bin|sig|db|vdf|bsp|nav|mdl|vtx|vvd|phy|wav|mp3|ogg|png|jpg|jpeg|webp|dds|tga|fbx|glb|gltf|unity3d|asset)$/i

export interface WorkspaceProfile {
  kind: WorkspaceKind
  totalFiles: number
  sourceFiles: number
  binaryFiles: number
  hasPackageJson: boolean
  hasGit: boolean
  topFolders: string[]
}

export function classifyWorkspacePaths(relativePaths: string[]): WorkspaceProfile {
  let sourceFiles = 0
  let binaryFiles = 0
  let hasPackageJson = false
  let hasGit = false
  const top = new Set<string>()

  for (const raw of relativePaths) {
    const p = raw.replace(/\\/g, '/')
    const seg = p.split('/').filter(Boolean)
    if (seg[0]) top.add(seg[0])
    const base = seg[seg.length - 1] ?? p
    if (base === 'package.json') hasPackageJson = true
    if (seg[0] === '.git' || p.includes('/.git/')) hasGit = true
    if (SOURCE_EXT.test(base)) sourceFiles++
    else if (BINARY_EXT.test(base)) binaryFiles++
  }

  const totalFiles = relativePaths.length
  let kind: WorkspaceKind = 'source'
  if (totalFiles === 0) kind = 'empty'
  else if (sourceFiles === 0 && binaryFiles >= 20) kind = 'game_install'
  else if (
    sourceFiles < 15 &&
    binaryFiles >= 80 &&
    (top.has('game') || [...top].some((f) => /^(bin|Binaries|Content|Paks)$/i.test(f)))
  ) {
    kind = 'game_install'
  } else if (sourceFiles > 0 && binaryFiles > sourceFiles * 3) kind = 'mixed'

  return {
    kind,
    totalFiles,
    sourceFiles,
    binaryFiles,
    hasPackageJson,
    hasGit,
    topFolders: [...top].slice(0, 12),
  }
}

export async function analyzeWorkspaceProfile(projectRoot: string): Promise<WorkspaceProfile | null> {
  if (!projectRoot || !window.februus?.listFiles) return null
  try {
    const abs = await window.februus.listFiles(projectRoot)
    const rels = abs.map((p) => {
      const r = p.replace(/\\/g, '/')
      const root = projectRoot.replace(/\\/g, '/').replace(/\/+$/, '')
      return r.toLowerCase().startsWith(root.toLowerCase() + '/')
        ? r.slice(root.length + 1)
        : r
    })
    return classifyWorkspacePaths(rels)
  } catch {
    return null
  }
}

export function buildWorkspaceProfileSnippet(profile: WorkspaceProfile, projectRoot: string): string {
  const root = projectRoot.replace(/\\/g, '/')
  const lines = [
    '',
    '[WORKSPACE PROFILE]',
    `Root: \`${root}\``,
    `Files: ${profile.totalFiles} · source-like: ${profile.sourceFiles} · binaries/assets: ${profile.binaryFiles}`,
    `package.json: ${profile.hasPackageJson ? 'yes' : 'no'} · .git: ${profile.hasGit ? 'yes' : 'no'}`,
    profile.topFolders.length ? `Top folders: ${profile.topFolders.join(', ')}` : '',
  ].filter(Boolean)

  if (profile.kind === 'game_install') {
    lines.push(
      'TYPE: commercial game / engine install (NOT an app source repo).',
      'Do NOT assume package.json, main.js, preload.js, or npm scripts exist.',
      'Do NOT create cheat/exploit tools unless the user explicitly asked AND source for their own project is open.',
      'Security audit here = config files (.cfg, .vdf, .json), scripts if any — not reverse-engineering binaries.',
      'If the user meant "test my code project" — tell them to open their dev folder, not Steam/game.',
    )
  } else if (profile.kind === 'mixed') {
    lines.push(
      'TYPE: mixed (many binaries + some source). Prefer list_files/find_files before read_file.',
      'Do not assume a standard Node/Electron layout — inspect actual paths first.',
    )
  } else if (profile.kind === 'empty') {
    lines.push('TYPE: empty or unreadable folder.')
  } else {
    lines.push('TYPE: source codebase. Use list_files / find_files to locate entry points — do not guess filenames.')
  }

  return lines.join('\n')
}
