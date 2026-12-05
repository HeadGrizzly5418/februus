import React from 'react'
import ReactDOM from 'react-dom/client'
import './monacoSetup'
import App from './App'
import { GuideApp } from './components/GuideApp'
import { markGuideWindowFromUrl } from './lib/guideWindow'
import './styles/index.css'
// Локальные шрифты вместо Google Fonts CDN. Бандлятся в dist/assets/, грузятся
// без интернета и без CSP-исключений. См. BUILD.md если решите вернуться на CDN.
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import { initThemes } from './lib/themes'

// Apply saved theme before React mounts so we never flash the default palette.
initThemes()

const isGuideWindow = markGuideWindowFromUrl()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isGuideWindow ? <GuideApp /> : <App />}
  </React.StrictMode>,
)
