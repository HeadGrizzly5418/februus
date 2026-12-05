/**
 * Project_Templates — компактный реестр стартовых шаблонов проектов.
 *
 * Каждый шаблон описан как чистая функция, возвращающая map
 * `{ relPath: content }`. Никакого fs, никакого require — просто
 * литералы. Это позволяет:
 *   - тестировать шаблоны юнит-тестом (snapshot структуры файлов);
 *   - добавлять новые шаблоны без правок Electron-main;
 *   - легко локализовать (template metadata в `metadata.label`,
 *     не в content — content всегда нейтральный).
 *
 * Контракт пути: ключи map'а — относительные пути от targetDir, без
 * leading-slash и без `..`. Sandbox-проверка делается дополнительно
 * в Electron main перед записью.
 *
 * v0.10 — добавляются шаблоны итеративно. Сейчас в реестре 4 базовых:
 *   - vite-react      — Vite + React + TypeScript
 *   - node-express    — простой Express API
 *   - python-flask    — минимальный Flask app
 *   - electron-app    — стартовый Electron+Vite
 */

export interface TemplateDescriptor {
  /** Уникальный ID. Используется в выпадашке и в IPC. */
  id: string
  /** Имя в UI, кратко. */
  label: string
  /** Однострочное описание для подсказки в выпадашке. */
  description: string
  /** Иконка lucide-react, имя в нижнем регистре. */
  icon: string
  /**
   * Сборщик файлов. На вход — имя проекта (для подстановки в package.json
   * и т.п.), на выход — карта `relPath → text content`.
   * НЕ должен бросать. Бинарные файлы не поддерживаются.
   */
  build: (projectName: string) => Record<string, string>
}

const SAFE_NAME_RE = /^[a-z][a-z0-9-]{0,40}$/
function safeName(name: string, fallback = 'app'): string {
  const norm = name.trim().toLowerCase().replace(/\s+/g, '-')
  if (SAFE_NAME_RE.test(norm)) return norm
  return fallback
}

// ---------------------------------------------------------------------------
// vite-react
// ---------------------------------------------------------------------------

const viteReact: TemplateDescriptor = {
  id: 'vite-react',
  label: 'Vite + React + TS',
  description: 'Минимальный Vite-проект с React и TypeScript',
  icon: 'atom',
  build: (rawName) => {
    const name = safeName(rawName, 'vite-react-app')
    return {
      'package.json': JSON.stringify(
        {
          name,
          private: true,
          version: '0.0.0',
          type: 'module',
          scripts: {
            dev: 'vite',
            build: 'tsc -b && vite build',
            preview: 'vite preview',
          },
          dependencies: {
            react: '^18.3.1',
            'react-dom': '^18.3.1',
          },
          devDependencies: {
            '@types/react': '^18.3.11',
            '@types/react-dom': '^18.3.0',
            '@vitejs/plugin-react': '^4.3.2',
            typescript: '^5.6.3',
            vite: '^5.4.9',
          },
        },
        null,
        2,
      ),
      'index.html': `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
      'tsconfig.json': JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2020',
            useDefineForClassFields: true,
            lib: ['ES2020', 'DOM', 'DOM.Iterable'],
            module: 'ESNext',
            skipLibCheck: true,
            moduleResolution: 'bundler',
            allowImportingTsExtensions: true,
            resolveJsonModule: true,
            isolatedModules: true,
            noEmit: true,
            jsx: 'react-jsx',
            strict: true,
          },
          include: ['src'],
        },
        null,
        2,
      ),
      'vite.config.ts': `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { port: 3000, strictPort: false },
})
`,
      'src/main.tsx': `import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
`,
      'src/App.tsx': `export default function App() {
  return (
    <main style={{ fontFamily: 'system-ui', padding: 32 }}>
      <h1>Hello from ${name} 👋</h1>
      <p>Edit src/App.tsx and save to reload.</p>
    </main>
  )
}
`,
      'README.md': `# ${name}

Стартовый Vite + React + TypeScript проект, созданный Februus.

## Запуск

\`\`\`bash
npm install
npm run dev
\`\`\`
`,
    }
  },
}

// ---------------------------------------------------------------------------
// node-express
// ---------------------------------------------------------------------------

const nodeExpress: TemplateDescriptor = {
  id: 'node-express',
  label: 'Node + Express',
  description: 'Простой REST API на Express',
  icon: 'server',
  build: (rawName) => {
    const name = safeName(rawName, 'express-api')
    return {
      'package.json': JSON.stringify(
        {
          name,
          version: '0.0.0',
          private: true,
          type: 'module',
          scripts: {
            dev: 'node --watch src/index.js',
            start: 'node src/index.js',
          },
          dependencies: {
            express: '^4.21.0',
          },
        },
        null,
        2,
      ),
      'src/index.js': `import express from 'express'

const app = express()
app.use(express.json())

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, ts: Date.now() })
})

const port = Number(process.env.PORT ?? 3000)
app.listen(port, () => console.log('listening on :' + port))
`,
      '.gitignore': 'node_modules\n.env\n',
      'README.md': `# ${name}

Express API.

## Запуск

\`\`\`bash
npm install
npm run dev
\`\`\`

GET http://localhost:3000/api/health
`,
    }
  },
}

// ---------------------------------------------------------------------------
// python-flask
// ---------------------------------------------------------------------------

const pythonFlask: TemplateDescriptor = {
  id: 'python-flask',
  label: 'Python + Flask',
  description: 'Минимальный Flask-app с health endpoint',
  icon: 'flask-conical',
  build: (rawName) => {
    const name = safeName(rawName, 'flask-app')
    return {
      'requirements.txt': 'flask>=3.0.0\n',
      'app.py': `from flask import Flask, jsonify

app = Flask(__name__)


@app.get("/api/health")
def health():
    return jsonify(ok=True)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)
`,
      'README.md': `# ${name}

Flask app.

## Запуск

\`\`\`bash
python -m venv .venv
.venv/Scripts/activate   # Windows
# source .venv/bin/activate  # Linux/macOS
pip install -r requirements.txt
python app.py
\`\`\`
`,
    }
  },
}

// ---------------------------------------------------------------------------
// electron-app
// ---------------------------------------------------------------------------

const electronApp: TemplateDescriptor = {
  id: 'electron-app',
  label: 'Electron + Vite + TS',
  description: 'Базовое десктоп-приложение Electron',
  icon: 'monitor',
  build: (rawName) => {
    const name = safeName(rawName, 'electron-app')
    return {
      'package.json': JSON.stringify(
        {
          name,
          version: '0.0.0',
          main: 'dist-electron/main.js',
          scripts: {
            dev: 'vite',
            build: 'tsc -b && vite build',
          },
          devDependencies: {
            electron: '^32.2.0',
            typescript: '^5.6.3',
            vite: '^5.4.9',
            'vite-plugin-electron': '^0.28.8',
          },
        },
        null,
        2,
      ),
      'electron/main.ts': `import { app, BrowserWindow } from 'electron'
import path from 'node:path'

async function createWindow() {
  const win = new BrowserWindow({
    width: 1024,
    height: 720,
  })
  if (process.env.VITE_DEV_SERVER_URL) {
    await win.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    await win.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.whenReady().then(createWindow)
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
`,
      'src/main.ts': `document.body.innerHTML = '<h1>Hello from ${name} 👋</h1>'
`,
      'index.html': `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <title>${name}</title>
  </head>
  <body>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
`,
      'README.md': `# ${name}

Electron app.

\`\`\`bash
npm install
npm run dev
\`\`\`
`,
    }
  },
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const PROJECT_TEMPLATES: TemplateDescriptor[] = [
  viteReact,
  nodeExpress,
  pythonFlask,
  electronApp,
]

/** Найти шаблон по id. `null` для неизвестных id. */
export function findTemplate(id: string): TemplateDescriptor | null {
  return PROJECT_TEMPLATES.find((t) => t.id === id) ?? null
}
