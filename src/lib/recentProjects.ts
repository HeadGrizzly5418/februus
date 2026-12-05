export const MAX_RECENT_PROJECTS = 10

export function pushRecentProject(list: string[], root: string): string[] {
  const norm = root.trim()
  if (!norm) return list
  return [norm, ...list.filter((p) => p !== norm)].slice(0, MAX_RECENT_PROJECTS)
}

export function removeRecentProject(list: string[], root: string): string[] {
  return list.filter((p) => p !== root)
}

export function projectFolderLabel(root: string): string {
  const parts = root.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts[parts.length - 1] ?? root
}
