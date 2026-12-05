<div align="center">
  <img src="docs/icon.webp" width="84" height="84" alt="Februus">
  <h1>Februus</h1>
  <p><strong>Десктопная AI-IDE с полноценным агентом. Своя альтернатива Cursor, Kiro и GitHub Copilot.</strong></p>
  <p>Откройте папку, разберитесь в коде вместе с моделью, составьте план и проверьте изменения в редакторе.</p>
  <p>
    <a href="https://www.electronjs.org/"><img src="https://img.shields.io/badge/Electron-32-47848f?style=for-the-badge&logo=electron&logoColor=white" alt="Electron 32"></a>
    <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-18.3-61dafb?style=for-the-badge&logo=react&logoColor=0c0b09" alt="React 18"></a>
    <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.6-3178c6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.6"></a>
    <a href="https://vite.dev/"><img src="https://img.shields.io/badge/Vite-5.4-646cff?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 5"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-22c55e?style=for-the-badge" alt="MIT"></a>
  </p>
  <p><a href="#быстрый-старт">Быстрый старт</a> · <a href="#возможности">Возможности</a> · <a href="#режимы">Режимы</a> · <a href="#pentest-lab">Pentest Lab</a> · <a href="#галерея">Галерея</a> · <a href="#сборка-и-проверки">Сборка</a></p>
  <img src="docs/ide-main.webp" width="1024" alt="Окно Februus в теме Kumo no Samurai с проводником, редактором и панелью чата">
</div>

## Версия для GitHub

Здесь исходники настольной IDE, встроенный редактор, чат, планирование, граф проекта и ресурсы установщика. Лендинг, сервер бета-доступа, музыка, видео, фоновые иллюстрации и отдельные наборы сторонних утилит в эту копию не входят. Скриншоты показывают полную версию.

## Возможности

| Рабочая область | Что можно сделать |
| --- | --- |
| **Model-driven агент** | Модель сама выбирает инструменты: читает файлы, ищет код, пишет правки, запускает команды и завершает задачу через `finish_task`. |
| **Редактор и терминал** | Monaco Editor с diff/apply, split-режимом и подсветкой; встроенный терминал с классификатором опасных команд. |
| **Чат с контекстом проекта** | Вопросы о коде, контекст из рабочей папки, память проекта и переключение модели под задачу. |
| **Планирование** | Plan-панель и `tasks.md`: разбить задачу на шаги, согласовать план и выполнять его по одному шагу. |
| **Оркестратор** | Plan-and-Execute: Classifier → Planner → Coder × N → Reviewer. Для каждой роли можно выбрать свою модель. |
| **Граф проекта** | Understand-Anything: структура, импорты, экспорт, поиск, соседи, пути и объяснение. |
| **Память и навыки** | `.februus/memory/` для `user.md`, `project.md` и `notes.md`; 259 навыков, 115 правил и 80 slash-команд. |
| **Мульти-провайдер** | OpenAI, Anthropic, Google, Groq, OpenRouter, OpenCode Zen/Go, Cerebras, Together, Ollama и OpenAI-compatible API. |
| **Pentest Lab** | Отдельный экран для offensive security: 22 инструмента, 754 навыка, live-терминал и Docker-набор HackingTool. |
| **Оформление** | Default (dark), Sakura и Kumo no Samurai с оверлеями, атмосферным фоном и аудио-плеером. |
| **Закрытая beta** | Auth-gate с заявкой на лендинге, кодом на email и активацией на одном ПК; автообновления через manifest, GitHub или Google Drive. |

## Режимы

| Режим | Когда использовать |
| --- | --- |
| **Chat** | Обсудить код, уточнить требования или получить объяснение без правок файлов. |
| **Plan** | Изучить проект и согласовать последовательность изменений в `tasks.md`. |
| **Build** | Выполнить согласованные изменения и проверить результат по diff. |
| **Pentest** | Аудит безопасности, работа с инструментами и материалами Pentest Lab. |
| **God** | Максимальный контроль через `/fullmode` и собственный `v4.md`. |

Агентский цикл выглядит так:

```text
User message
  → System prompt (memory + rules + skills + graph + audit)
  → LLM выбирает инструмент
  → ExecuteTool → Observation
  → LLM делает следующий шаг
  → … → finish_task
```

Инструменты: `list_files`, `read_file`, `write_file`, `str_replace`, `search_workspace`, `run_command`, `graph_query`, `open_url`, `finish_task` и другие. Опасные команды блокируются, destructive-операции требуют подтверждения, read-only выполняются без вопросов.

## Pentest Lab

Отдельная полноэкранная лаборатория, не связанная с основным чатом IDE:

- **22 инструмента** в каталоге: Nmap, Nuclei, SQLMap, Subfinder, httpx, WhatWeb, theHarvester, Amass, Nikto, Masscan, WPScan и другие.
- **Изолированные чаты** и свой выбор модели для Pentest-режима.
- **Live-терминал агента** с ручным вводом команд.
- **Установка on-demand** через `winget`, `pip`, `go` и Docker.
- **HackingTool в Docker** — доступ к Linux-набору из 100+ утилит.
- **754 навыка** Anthropic Cybersecurity Skills: Recon/OSINT, Web, AD, Cloud, Binary и Forensics.
- **Memory forensics**: Volatility 3 + WinPMEM, снятие дампа RAM.

Каталог инструментов лежит в `pentest-lab/catalog.json`, установщик — в `pentest-tools/`, Docker-набор — в `hackingtool-master/`.

## Быстрый старт

**Требования** · Node.js 20.19 или новее и npm. Для первой установки зависимостей требуется интернет.

На Windows можно запустить [Запустить.bat](Запустить.bat). Для воспроизводимой установки из lock-файла выполните в папке проекта:

```bash
npm ci
npm run dev
```

Vite запускает локальный сервер на `127.0.0.1:51737`, затем открывается окно Electron. В этой версии используется локальный запуск без сервера бета-доступа.

### Первый сценарий

1. Откройте папку тестового проекта через проводник Februus.
2. В настройках провайдеров выберите модель. Для облачного сервиса укажите свой API-ключ. Для Ollama запустите локальный сервер и загрузите модель.
3. В **Chat** попросите объяснить точки входа проекта. Перейдите в **Plan**, чтобы составить план небольшого изменения.
4. После согласования плана выполните правку в **Build** и проверьте diff в редакторе.

При использовании облачной модели контекст запроса отправляется выбранному провайдеру. Ключи хранятся через Electron `safeStorage`, а не в открытом JSON.

> **Auth-гейт:** в `auth.config.json` стоит `skipInDev: true`, поэтому dev-режим открывается без входа. Production-сборка включает гейт и требует собственный auth-сервер — см. ниже.

## Галерея

<img src="docs/landing.webp" width="1024" alt="Первый экран лендинга Februus с обзором проекта">

<details>
<summary>Ещё скриншоты проекта</summary>

<p>Обзор продукта на лендинге</p>
<img src="docs/product-overview.webp" width="1024" alt="Раздел лендинга о рабочей области Februus">

<p>Режимы работы на лендинге</p>
<img src="docs/landing-modes.webp" width="1024" alt="Карточки режимов работы на проектном лендинге">

<p>Отдельное окно материалов по безопасности</p>
<img src="docs/pentest-lab.webp" width="1024" alt="Интерфейс Pentest Lab в бета-версии">

</details>

## Как устроен проект

```mermaid
flowchart LR
    UI["React · интерфейс IDE"] --> BR["Electron · preload и IPC"]
    BR --> FS["Рабочая папка и терминал"]
    UI --> AI["Сессия модели"]
    AI --> MODELS["Облачный провайдер или Ollama"]
    UI --> GRAPH["Understand-Anything"]
```

```text
februus/
├─ src/                        # React-рендерер, агент, store, компоненты
│  ├─ agent.ts                 # парсер тегов и защита от галлюцинаций
│  ├─ agentTools.ts            # инструменты агента
│  ├─ providers.ts             # провайдеры и модели
│  ├─ store.ts                 # Zustand-состояние
│  ├─ components/              # 70 компонентов UI
│  ├─ lib/                     # agent, memory, skills, orchestrator, pentest, understand
│  └─ templates/               # 259 skills, 115 rules, 80 commands
├─ electron/                   # main, preload, updater, tamper guard
├─ packages/understand-anything/core/  # vendored-ядро графа
├─ server/                     # Express auth-gateway, admin, SMTP
├─ landing/                    # статический сайт beta-доступа
├─ public/                     # темы, музыка, звуки
├─ pentest-lab/                # каталог 22 инструментов
├─ pentest-tools/              # установщик Volatility/WinPMEM
├─ hackingtool-master/         # Docker-набор Linux-утилит
├─ Anthropic-Cybersecurity-Skills-main/ # index + 754 SKILL.md
├─ video/                      # фон режима God
├─ build/                      # иконки и NSIS-ассеты
├─ scripts/                    # сборка, integrity, релизы
├─ docs/                       # скриншоты для README
├─ package.json
├─ vite.config.ts
├─ tsconfig.json
├─ auth.config.json
├─ release.config.json
├─ cloudpub.config.json
├─ Запустить.bat
├─ Сборка.bat
└─ LICENSE
```

| Каталог | Назначение |
| --- | --- |
| [src/](src/) | Интерфейс, управление сессиями, контекст модели и редактор. |
| [electron/](electron/) | Главное окно и интеграция с операционной системой через IPC. |
| [packages/understand-anything/core/](packages/understand-anything/core/) | Ядро построения и поиска по графу проекта. |
| [build/](build/) и [scripts/](scripts/) | Ресурсы установщика и скрипты подготовки сборки. |

## Сборка и проверки

| Команда | Результат |
| --- | --- |
| `npm run dev` | Vite + Electron с горячей перезагрузкой. |
| `npm run typecheck` | Проверяет TypeScript без сборки. |
| `npm test` | Запускает Vitest: 1321 тест в 119 файлах. |
| `npm run build` | Собирает интерфейс и Electron, формирует данные проверки целостности. |
| `npm run dist` | Готовит локальный Windows-установщик x64 в `release/`. |

Проверено на Windows 11, Node.js 24.20.0, npm 11.19.0:

- `npm run typecheck` — без ошибок.
- `npm test` — **1321 passed**, 119 файлов.
- `npm run build` — renderer + Electron + `integrity.json`.

Для `npm run dist` нужен интернет: electron-builder скачивает NSIS и утилиты. Подпись кода по умолчанию отключена; для публичного релиза добавьте сертификат.

В [auth.config.json](auth.config.json) отключена обязательная бета-авторизация. В [release.config.json](release.config.json) отключена автоматическая загрузка обновлений. Команда сборки установщика сохраняет его локально.

## Безопасность

- HMAC-SHA256 integrity-manifest и anti-tamper guard.
- Блокировка DevTools и remote debugging в production.
- Строгий CSP без `eval` и внешних скриптов.
- `PathSandbox` не даёт агенту писать за пределы проекта.
- Классификатор терминала: blacklist, destructive-подтверждение, read-only без вопросов.
- API-ключи — в Electron `safeStorage`; single-instance lock и аудит-лог `audit.jsonl`.

## Лицензия

Код Februus распространяется по [лицензии MIT](LICENSE). У сторонних компонентов и изображений сохраняются собственные условия. Ядро Understand-Anything включено в [packages/understand-anything/core/](packages/understand-anything/core/).


`node_modules/`, результаты сборки и локальная конфигурация исключены через [.gitignore](.gitignore). Lock-файлы остаются в репозитории.

---

<div align="center">

**Код пишет модель. Решение принимает человек.**

Если проект пригодился — поставьте ⭐

</div>
