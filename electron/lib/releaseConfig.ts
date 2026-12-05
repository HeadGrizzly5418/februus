import path from 'node:path'
import fs from 'node:fs'

export type UpdateProvider = 'github' | 'generic' | 'drive' | 'manifest'

export interface ReleaseConfig {
  github: { owner: string; repo: string; private?: boolean }
  update?: {
    /** manifest/drive — update.json на сайте или Drive. github — GitHub Release. generic — latest.yml на HTTP. */
    provider?: UpdateProvider
    /** generic: базовый URL папки с latest.yml */
    url?: string
    /** manifest/drive: прямая ссылка на update.json */
    manifestUrl?: string
    /** Скачивать обновление сразу после обнаружения (без кнопки «Скачать»). */
    autoDownload?: boolean
    /** Установить и перезапустить сразу после загрузки (или при выходе для GitHub). */
    autoInstall?: boolean
  }
}

const FALLBACK: ReleaseConfig = {
  github: { owner: 'YOUR_GITHUB_USERNAME', repo: 'februus', private: true },
  update: { provider: 'manifest', autoDownload: false, autoInstall: false },
}

function configCandidates(): string[] {
  return [
    path.join(__dirname, '..', 'release.config.json'),
    path.join(__dirname, '..', '..', 'release.config.json'),
    path.join(process.cwd(), 'release.config.json'),
  ]
}

export function loadReleaseConfig(): ReleaseConfig {
  for (const p of configCandidates()) {
    try {
      if (!fs.existsSync(p)) continue
      const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as Partial<ReleaseConfig>
      const gh = raw.github ?? FALLBACK.github
      return {
        github: {
          owner: String(gh.owner ?? FALLBACK.github.owner),
          repo: String(gh.repo ?? FALLBACK.github.repo),
          private: gh.private ?? true,
        },
        update: {
          provider: raw.update?.provider ?? 'manifest',
          url: raw.update?.url,
          manifestUrl: raw.update?.manifestUrl,
          autoDownload: raw.update?.autoDownload ?? false,
          autoInstall: raw.update?.autoInstall ?? false,
        },
      }
    } catch {
      /* try next */
    }
  }
  return FALLBACK
}
