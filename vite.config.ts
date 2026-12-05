import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron/simple'
import path from 'node:path'
import fs from 'node:fs'
import fsp from 'node:fs/promises'

const coreSrc = path.resolve(__dirname, 'packages/understand-anything/core/src')
const graphologyShim = path.resolve(__dirname, 'src/shims/graphology.ts')
const eventsShim = path.resolve(__dirname, 'node_modules/events/events.js')

// Fine-grained GitHub PAT (read-only: Contents: Read) зашивается в main.js
// на этапе сборки. В dev-режиме не используется (auto-updater отключён).
const BAKED_GH_TOKEN = process.env.FEBRUUS_GH_TOKEN ?? ''

const zodV3Shim = path.resolve(__dirname, 'src/shims/zod-v3.ts')
const opencodeDev = path.resolve(__dirname, 'opencode-dev')
const understandMain = path.resolve(__dirname, 'Understand-Anything-main')
const VIDEO_DIR = path.resolve(__dirname, 'video')

/** Ждём HTTP-ответ Vite перед запуском Electron (main/preload build блокирует event loop). */
async function waitForDevServer(url: string, timeoutMs = 120_000): Promise<void> {
  const origin = url.replace(/\/$/, '').split('?')[0]
  const deadline = Date.now() + timeoutMs
  let delay = 300
  while (Date.now() < deadline) {
    try {
      const res = await fetch(origin, { signal: AbortSignal.timeout(5000), redirect: 'follow' })
      if (res.ok || res.status === 304) return
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, delay))
    delay = Math.min(Math.floor(delay * 1.35), 2500)
  }
  console.warn(`[februus] dev server slow at ${origin} — starting Electron anyway`)
}

const VIDEO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
}

const ELECTRON_DIR = path.resolve(__dirname, 'electron')
const DIST_ELECTRON = path.resolve(__dirname, 'dist-electron')
const IMAGE_VIEWER_HTML_SRC = path.join(ELECTRON_DIR, 'image-viewer.html')
const IMAGE_VIEWER_HTML_DEST = path.join(DIST_ELECTRON, 'image-viewer.html')

/** Windows: dist-electron/image-viewer.html часто залочен открытым Electron-окном. */
async function filesEqual(a: string, b: string): Promise<boolean> {
  try {
    const [sa, sb] = await Promise.all([fsp.stat(a), fsp.stat(b)])
    if (sa.size !== sb.size) return false
    const [ca, cb] = await Promise.all([fsp.readFile(a), fsp.readFile(b)])
    return ca.equals(cb)
  } catch {
    return false
  }
}

async function copyFileRobust(src: string, dest: string, maxRetries = 10): Promise<void> {
  if (await filesEqual(src, dest)) return

  await fsp.mkdir(path.dirname(dest), { recursive: true })
  let lastErr: unknown
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const tmp = `${dest}.tmp-${process.pid}-${attempt}`
    try {
      await fsp.copyFile(src, tmp)
      try {
        await fsp.rename(tmp, dest)
      } catch {
        await fsp.unlink(tmp).catch(() => {})
        await fsp.copyFile(src, dest)
      }
      return
    } catch (err: unknown) {
      await fsp.unlink(tmp).catch(() => {})
      lastErr = err
      const code = (err as NodeJS.ErrnoException)?.code
      if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'EACCES') throw err
      await new Promise((r) => setTimeout(r, 100 * (attempt + 1)))
    }
  }
  if (await filesEqual(src, dest)) return
  throw lastErr
}

/** Собирает preload окна просмотра изображений и копирует HTML. */
function februusImageViewerPlugin(): Plugin {
  const copyHtml = () => copyFileRobust(IMAGE_VIEWER_HTML_SRC, IMAGE_VIEWER_HTML_DEST)

  let buildPromise: Promise<void> | null = null
  const buildPreload = () => {
    if (buildPromise) return buildPromise
    buildPromise = (async () => {
      const esbuild = await import('esbuild')
      await fsp.mkdir(DIST_ELECTRON, { recursive: true })
      await esbuild.build({
        entryPoints: [path.join(ELECTRON_DIR, 'imageViewerPreload.ts')],
        outfile: path.join(DIST_ELECTRON, 'imageViewerPreload.js'),
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node18',
        external: ['electron'],
      })
      await copyHtml()
    })().finally(() => {
      buildPromise = null
    })
    return buildPromise
  }

  return {
    name: 'februus-image-viewer',
    async buildStart() {
      await buildPreload()
    },
    configureServer() {
      void buildPreload()
    },
    async closeBundle() {
      await copyHtml()
    },
  }
}

/** Раздаёт `video/` в dev и копирует в `dist/video/` при сборке. */
function februusVideoPlugin(): Plugin {
  return {
    name: 'februus-video-static',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const raw = req.url?.split('?')[0] ?? ''
        if (!raw.startsWith('/video/')) return next()
        const rel = decodeURIComponent(raw.slice('/video/'.length))
        if (!rel || rel.includes('..')) {
          res.statusCode = 403
          res.end()
          return
        }
        const filePath = path.join(VIDEO_DIR, rel)
        fsp
          .stat(filePath)
          .then((stat) => {
            if (!stat.isFile()) {
              next()
              return
            }
            const ext = path.extname(filePath).toLowerCase()
            res.setHeader('Content-Type', VIDEO_MIME[ext] ?? 'application/octet-stream')
            fs.createReadStream(filePath).pipe(res)
          })
          .catch(() => next())
      })
    },
    async closeBundle() {
      try {
        await fsp.access(VIDEO_DIR)
      } catch {
        return
      }
      const dest = path.resolve(__dirname, 'dist/video')
      await fsp.mkdir(dest, { recursive: true })
      await fsp.cp(VIDEO_DIR, dest, { recursive: true })
    },
  }
}

export default defineConfig({
  root: __dirname,
  // Относительные пути в production-сборке. Без этого Vite генерирует
  // абсолютные ссылки `/assets/...`, которые в Electron-сборке (HTML
  // загружается через `file://`) резолвятся относительно корня диска
  // и ничего не находят.
  base: './',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      'zod/v3': zodV3Shim,
      // Shim re-exports ESM default; `events` aliased below for EventEmitter.
      graphology: graphologyShim,
      events: eventsShim,
      '@understand-anything/core/schema': path.join(coreSrc, 'schema.ts'),
      '@understand-anything/core/search': path.join(coreSrc, 'search.ts'),
      '@understand-anything/core/types': path.join(coreSrc, 'types.ts'),
      '@understand-anything/core': coreSrc,
    },
  },
  plugins: [
    react(),
    februusImageViewerPlugin(),
    februusVideoPlugin(),
    // Vite ставит crossorigin на script/link — при loadFile (file://) ES-модули
    // не грузятся → чёрный экран в production-сборке Electron.
    {
      name: 'februus-strip-crossorigin',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          return html.replace(/\s+crossorigin(="anonymous")?/g, '')
        },
      },
    },
    electron({
      main: {
        entry: 'electron/main.ts',
        onstart({ startup }) {
          const url = process.env.VITE_DEV_SERVER_URL
          if (!url) {
            void startup()
            return
          }
          void waitForDevServer(url).finally(() => startup())
        },
        vite: {
          build: {
            outDir: 'dist-electron',
            rollupOptions: {
              external: ['electron'],
              output: {
                format: 'cjs',
                entryFileNames: 'main.js',
              },
            },
          },
          define: {
            __FEBRUUS_BAKED_GH_TOKEN__: JSON.stringify(BAKED_GH_TOKEN),
          },
        },
      },
      preload: {
        input: path.join(__dirname, 'electron/preload.ts'),
        vite: {
          build: {
            outDir: 'dist-electron',
            rollupOptions: {
              external: ['electron'],
              output: {
                format: 'cjs',
                entryFileNames: 'preload.js',
              },
            },
          },
        },
      },
      renderer: {},
    }),
  ],
  build: {
    modulePreload: false,
    rollupOptions: {
      input: path.resolve(__dirname, 'index.html'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 51737,
    strictPort: true,
    fs: {
      deny: [opencodeDev, understandMain],
    },
  },
  clearScreen: false,
  optimizeDeps: {
    include: [
      'events',
      'graphology-communities-louvain',
      'ai',
      '@ai-sdk/openai',
      '@ai-sdk/anthropic',
      '@ai-sdk/openai-compatible',
      'zod',
    ],
    esbuildOptions: {
      alias: {
        'zod/v3': zodV3Shim,
      },
    },
  },
})
