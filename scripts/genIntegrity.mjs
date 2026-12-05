#!/usr/bin/env node
/**
 * Build-time скрипт: считает SHA-256 от всех критичных файлов сборки и
 * пишет manifest в `dist-electron/integrity.json`. Этот файл потом проверяется
 * runtime-ом в `electron/lib/tamperGuard.ts`.
 *
 * Запускается автоматически из `npm run build` после `vite build`. См.
 * `package.json § scripts.build`.
 *
 * ВАЖНО: manifest сам тоже подписан HMAC-ключом, который зашит в main.js
 * на этапе сборки через переменную окружения `FEBRUUS_INTEGRITY_KEY`.
 * Если ключ не задан — генерим случайный per-build (для dev-сборки) и пишем
 * в `dist-electron/integrity.key.txt`. В production-builds ключ должен
 * приходить из CI-secret и НЕ должен оказаться в репо.
 */

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')

const TARGETS = [
  'dist-electron/main.js',
  'dist-electron/preload.js',
  'dist/index.html',
]

// Дополнительно покрываем все .js из dist/assets кроме monaco-language-чанков
// (их слишком много, и они валидируются через index.html → import map).
const ASSETS_DIR = path.join(ROOT, 'dist/assets')
function collectAssets() {
  if (!fs.existsSync(ASSETS_DIR)) return []
  const items = fs.readdirSync(ASSETS_DIR)
  return items
    .filter((f) => f.startsWith('index-') && f.endsWith('.js'))
    .map((f) => path.relative(ROOT, path.join(ASSETS_DIR, f)).replace(/\\/g, '/'))
}

function sha256File(absPath) {
  const buf = fs.readFileSync(absPath)
  return crypto.createHash('sha256').update(buf).digest('hex')
}

function main() {
  const allTargets = [...TARGETS, ...collectAssets()]
  const entries = {}
  let missing = 0

  for (const rel of allTargets) {
    const abs = path.join(ROOT, rel)
    if (!fs.existsSync(abs)) {
      console.warn(`[integrity] missing: ${rel}`)
      missing++
      continue
    }
    entries[rel] = sha256File(abs)
  }

  if (missing > 0) {
    console.error(`[integrity] aborting: ${missing} target(s) missing`)
    process.exit(1)
  }

  // HMAC всего манифеста ключом из env (или random на dev).
  const key =
    process.env.FEBRUUS_INTEGRITY_KEY ??
    crypto.randomBytes(32).toString('hex')

  const payload = JSON.stringify({ version: 1, entries }, null, 2)
  const hmac = crypto.createHmac('sha256', key).update(payload).digest('hex')

  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    entries,
    hmac,
  }

  const outPath = path.join(ROOT, 'dist-electron', 'integrity.json')
  fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2), 'utf8')
  console.log(`[integrity] wrote ${Object.keys(entries).length} entries → ${path.relative(ROOT, outPath)}`)

  // dev-режим: ключ кладём рядом, чтобы main.ts мог его прочитать в dev.
  // Production-сборка должна задать FEBRUUS_INTEGRITY_KEY через CI и
  // НЕ хранить ключ в файле.
  if (!process.env.FEBRUUS_INTEGRITY_KEY) {
    const keyPath = path.join(ROOT, 'dist-electron', 'integrity.key.txt')
    fs.writeFileSync(keyPath, key, 'utf8')
    console.log(`[integrity] dev key written → ${path.relative(ROOT, keyPath)}`)
    console.log(`[integrity] WARNING: production builds should set FEBRUUS_INTEGRITY_KEY env var`)
  }
}

main()
