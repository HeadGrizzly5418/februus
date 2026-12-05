/**
 * About modal — описание проекта Februus, его возможностей и разработчика.
 */

import { X, Sparkles, Cpu, Wrench, MessageSquare, Layers, Music, Mail, ShieldAlert, Terminal, Target } from 'lucide-react'
import { APP_VERSION } from '../version'
import { FEBRUUS_DEVELOPER_FULL } from '../lib/februusIdentity'
import { KatanaSvg } from './SakuraOverlay'
import { PentestLabBetaBadge } from './PentestLabBetaBadge'
import { useThemeId } from '../lib/useTheme'
import { useEscapeClose } from '../lib/useEscapeClose'
import { assetUrl } from '../lib/assetUrl'

interface Props {
  open: boolean
  onClose: () => void
}

export function AboutModal({ open, onClose }: Props) {
  const themeId = useThemeId()
  const isSakura = themeId === 'sakura'
  const isMb = themeId === 'mb-samurai'
  useEscapeClose(open, onClose)
  if (!open) return null
  return (
    <div
      onClick={onClose}
      data-solid="true"
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        data-solid-card="true"
        className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-bg-elevated border border-border-subtle rounded-xl overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-border-subtle">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-accent" />
            <div className="text-[14px] font-semibold text-fg">О проекте</div>
          </div>
          <button
            onClick={onClose}
            className="text-fg-muted hover:text-fg p-1 rounded hover:bg-bg-subtle"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-6 space-y-6">
          {/* Hero — katana glyph in sakura mode, sparkles otherwise */}
          <div className="flex items-start gap-4">
            {isSakura ? (
              <div className="shrink-0 h-14 flex items-center">
                <KatanaSvg style={{ width: 130, height: 32 }} />
              </div>
            ) : isMb ? (
              <div
                className="relative h-14 w-14 shrink-0 rounded-2xl overflow-hidden border"
                style={{
                  borderColor: 'rgba(95,182,184,0.45)',
                  boxShadow:
                    '0 0 18px rgba(95,182,184,0.25), 0 0 0 1px rgba(95,182,184,0.15) inset',
                  backgroundImage: `url(${assetUrl('/themes/mb/samurai-1.png')})`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'top center',
                }}
              >
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(10,20,24,0.0) 30%, rgba(10,20,24,0.85) 100%)',
                  }}
                />
              </div>
            ) : (
              <div className="relative h-14 w-14 shrink-0 rounded-2xl flex items-center justify-center bg-gradient-to-br from-accent/30 to-accent/10 border border-accent/40">
                <Sparkles size={28} className="text-accent" strokeWidth={1.6} />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div
                className="text-[28px] font-bold tracking-[0.06em] text-fg leading-none"
                style={{ fontFamily: "'Bebas Neue', 'Oswald', sans-serif" }}
              >
                FEBRUUS
              </div>
              <div className="text-[12px] text-fg-muted mt-1">
                {isSakura
                  ? 'Katana Style · десктоп AI-IDE для разработки с ИИ-агентами'
                  : isMb
                  ? 'Кумо но Самурай · десктоп AI-IDE для разработки с ИИ-агентами'
                  : 'Десктоп AI-IDE для разработки с ИИ-агентами'}
              </div>
              <div className="mt-2 inline-flex items-center gap-2 text-[11px]">
                <span className="px-2 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/30 font-mono">
                  v{APP_VERSION}
                </span>
                <span className="text-fg-subtle">Electron · React · Monaco · Zustand</span>
              </div>
            </div>
          </div>

          {/* Pentest Lab — flagship feature */}
          <div className="relative overflow-hidden rounded-xl border border-rose-500/35 bg-gradient-to-br from-rose-950/40 via-[#0d0a0c] to-[#0a0a0c] p-5 shadow-[0_0_40px_rgba(244,63,94,0.08)]">
            <div
              className="pointer-events-none absolute -top-16 -right-16 h-40 w-40 rounded-full bg-rose-500/10 blur-3xl"
              aria-hidden
            />
            <div
              className="pointer-events-none absolute -bottom-10 -left-10 h-32 w-32 rounded-full bg-amber-500/5 blur-2xl"
              aria-hidden
            />
            <div className="relative flex items-start gap-4">
              <div className="shrink-0 h-12 w-12 rounded-xl flex items-center justify-center bg-rose-500/15 border border-rose-400/30 shadow-[0_0_20px_rgba(244,63,94,0.15)]">
                <ShieldAlert size={24} className="text-rose-400" strokeWidth={1.6} />
              </div>
              <div className="flex-1 min-w-0 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3
                    className="text-[20px] font-bold tracking-wide text-fg leading-none"
                    style={{ fontFamily: "'Bebas Neue', 'Oswald', sans-serif" }}
                  >
                    PENTEST LAB
                  </h3>
                  <PentestLabBetaBadge size="md" />
                </div>
                <p className="text-[13px] text-fg-muted leading-relaxed">
                  Отдельный командный центр offensive security — не аудит вашего проекта в IDE,
                  а любая <strong className="text-fg font-medium">авторизованная внешняя цель</strong>.
                  Полноэкранная панель из шапки (иконка щита): AI-оператор, каталог 22+ инструментов,
                  live-терминал и изолированные чаты Lab с собственным выбором модели.
                </p>
                <ul className="grid sm:grid-cols-2 gap-2 text-[12px] text-fg-muted">
                  <li className="flex gap-2 items-start">
                    <Target size={13} className="text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-fg/90">Два режима:</strong> свободный диалог (scope, OWASP, «привет»)
                      и execution по явной команде («просканируй», «установи nmap»)
                    </span>
                  </li>
                  <li className="flex gap-2 items-start">
                    <Terminal size={13} className="text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-fg/90">On-demand tooling:</strong> nmap, nuclei, sqlmap, subfinder,
                      Docker/HackingTool — агент ставит только нужное, статус в sidebar
                    </span>
                  </li>
                  <li className="flex gap-2 items-start">
                    <MessageSquare size={13} className="text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-fg/90">Изолированные чаты:</strong> отдельное хранилище,
                      несколько сессий — не смешиваются с основным Build/Plan
                    </span>
                  </li>
                  <li className="flex gap-2 items-start">
                    <Cpu size={13} className="text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-fg/90">754 Cybersecurity Skills</strong> + Volatility 3 / WinPMEM
                      для memory forensics
                    </span>
                  </li>
                </ul>
                <p className="text-[11px] text-amber-200/80 border-t border-rose-500/20 pt-3 leading-relaxed">
                  Раздел помечен <strong>beta</strong> — каталог инструментов, Docker-окружение и UX
                  будут дорабатываться в следующих релизах. Используйте только на целях с письменным разрешением.
                </p>
              </div>
            </div>
          </div>

          {/* What it does */}
          <Section title="Что это" icon={<Wrench size={13} />}>
            Februus — собственная альтернатива Cursor / Kiro / GitHub Copilot, в
            которой ты сам выбираешь модели и провайдеров. Под капотом —
            full-stack агентский цикл: ReAct в режиме Agent, Plan-and-Execute
            оркестрация когда нужно несколько ролей (планировщик / кодер /
            ревьюер) на разных моделях, memory + skills — агент помнит проект
            и пользователя между сессиями, и накапливает повторно используемые
            навыки. С v0.13.0 — авторизация с кодом, профиль на лендинге, автоматические обновления.
            С v0.12.9 — токен-экономика, прогрессия и баг-репорты.
            С v0.12.8 — закрытая beta: заявка на лендинге, код на email,
            активация на одном ПК, автоматические обновления.
            Авто-подбор лучшей модели, встроенный терминал с защитой,
            изображения в чате, @-упоминания и /-команды, граф знаний проекта
            (Understand-Anything) с интеграцией в контекст агента,{' '}
            <strong className="text-fg font-medium">Pentest Lab</strong> — отдельный
            offensive security hub для внешних целей (beta), классический Pentest-режим
            в чате для аудита проекта, и «Режим бога» с пользовательским
            промптом из{' '}
            <code className="font-mono text-[11px]">v4.md</code>.
            {' '}С версии 0.12 агентский цикл полностью model-driven (как в
            OpenCode): без жёстких шаблонов и предзаданных сценариев — модель
            сама решает, какие инструменты вызвать и в каком порядке. ECC
            (rules / commands / skills) подключён напрямую в системный промпт,
            а вся работа агента пишется в аудит-лог{' '}
            <code className="font-mono text-[11px]">audit.jsonl</code> для
            прозрачной отладки.
          </Section>

          {/* Capabilities */}
          <Section title="Возможности" icon={<Layers size={13} />}>
            <ul className="space-y-1.5 list-none pl-0 text-[12.5px]">
              <Bullet>
                <strong>Авторизация и профиль (v0.13.0):</strong> закрытая beta — заявка
                на лендинге → код на email → вход в приложении. Профиль на лендинге
                показывает XP, уровень, баланс токенов, реферальную ссылку и список
                приглашённых. Сессия привязана к одному ПК.
              </Bullet>
              <Bullet>
                <strong>Новый лендинг (v0.13.0):</strong> anti-gravity particles (90),
                mouse glow 500px, floating orbs, 3D-tilt карточек, scroll-reveal с
                blur→clear, hero parallax. Видео-фон с повышенной яркостью.
              </Bullet>
              <Bullet>
                <strong>Автообновления (v0.13.0):</strong> полностью автоматический цикл —
                приложение само проверяет, скачивает и устанавливает новые версии.
                Перезапуск в один клик.
              </Bullet>
              <Bullet>
                <strong>Прогрессия и токены (v0.12.9):</strong> система уровней с
                XP (Новичок → Легенда), 8 квестов с подсказками, рефералы с бонусами.
                Токены: старт 1000, −2 за запрос Februus, заработок через квесты и
                приглашения друзей. Всё в Настройках → Прогрессия.
              </Bullet>
              <Bullet>
                <strong>Баг-репорты (v0.12.9):</strong> красная кнопка 🐛 в шапке —
                модалка с описанием, скриншотом (Ctrl+V) и авто-логом агента.
                Offline-очередь: при недоступности сервера репорты сохраняются и
                отправляются автоматически при восстановлении связи.
              </Bullet>
              <Bullet>
                <strong>Quick-start чипы (v0.12.9):</strong> в пустом чате —
                кликабельные подсказки «С чего начать», контекстные к режиму
                (Chat/Plan/Build/Pentest). Заполняют поле ввода — юзеру остаётся
                нажать Enter.
              </Bullet>
              <Bullet>
                <strong>Doom-loop guard (v0.12.9):</strong> жёсткая защита от
                зацикливания — после 6 раундов list_files/read_file без правок
                агент принудительно останавливается с пояснением.
              </Bullet>
              <Bullet>
                <strong>Februus-провайдер по умолчанию (v0.12.9):</strong> для
                новичков активен Februus с моделями pro/fast; улучшенный «Run all»
                с явными инструкциями write_file → str_replace → finish_task;
                URL автоматически синхронизирован с CloudPub.
              </Bullet>
              <Bullet>
                <strong>Доступ и активация (v0.12.8):</strong> закрытая beta — заявка
                на лендинге, код на email. При первом запуске
                введите email + код; привязка к одному компьютеру, сессия
                сохраняется без повторного ввода.
              </Bullet>
              <Bullet>
                <strong>Обновления (v0.12.8):</strong> автоматическая проверка и
                доставка новых версий приложения.
              </Bullet>
              <Bullet>
                <strong>Лендинг и установщик (v0.12.8):</strong> шаг 1 — заявка,
                шаг 2 — скачивание .exe с сайта; NSIS-страница Pentest (PATH,
                Volatility 3, WinPMEM, автопилот терминала).
              </Bullet>
              <Bullet>
                <strong>Управление доступом (v0.12.8):</strong> заявки на участие в
                beta, активации по коду, онлайн-статус и мониторинг сессий.
              </Bullet>
              <Bullet>
                <strong>Pentest Lab (beta, v0.12.7):</strong> полноэкранный offensive
                security hub — кнопка щита в шапке. Внешние цели (не проект IDE),
                AI-оператор с двумя режимами (диалог / execution), каталог 22+ tools
                с on-demand установкой, live-терминал, изолированные чаты и отдельный
                picker модели. 754 Anthropic Cybersecurity Skills, Volatility 3.
              </Bullet>
              <Bullet>
                <strong>Чат-режимы:</strong> Plan (read-only, план и анализ),
                Build (автономные правки и команды), Pentest (аудит безопасности
                текущего проекта — полный toolkit в основном чате).
              </Bullet>
              <Bullet>
                <strong>Plan-and-Execute оркестратор:</strong> Classifier →
                Planner → Coder → Reviewer на разных моделях. Параллельный
                запуск кодеров, разделение работы по файлам.
              </Bullet>
              <Bullet>
                <strong>Spec-driven workflow:</strong> агент создаёт{' '}
                <code className="font-mono text-[11px]">.februus/specs/&lt;id&gt;/tasks.md</code>{' '}
                с пронумерованным планом и помечает [~] / [x] по мере выполнения.
              </Bullet>
              <Bullet>
                <strong>Подтверждение правок:</strong> любое изменение файла
                показывается карточкой «Применить / Отклонить». Чекпоинты для
                отката.
              </Bullet>
              <Bullet>
                <strong>RAG-индекс:</strong> SQLite + FTS5 для семантического
                поиска по проекту.
              </Bullet>
              <Bullet>
                <strong>Diff-движок:</strong> hunk-level применение, fuzzy-fallback
                для смещённого контекста, гарантия чекпоинта.
              </Bullet>
              <Bullet>
                <strong>Контекст-менеджер:</strong> авто-сжатие старых сообщений
                в summary, бюджет токенов, счётчик потраченных $.
              </Bullet>
              <Bullet>
                <strong>Проводник:</strong> создание / переименование /
                дублирование / удаление файлов и папок прямо в дереве.
              </Bullet>
              <Bullet>
                <strong>Мини-плеер:</strong> управление системными медиа-клавишами
                Windows для любого музыкального приложения. Метаданные трека из
                Windows GSMTC, ползунок громкости через IAudioEndpointVolume.
              </Bullet>
              <Bullet>
                <strong>Темы:</strong> две встроенные (Стандартная и Сакура·Katana
                Style) плюс полноценный редактор тем с 11 цветовыми токенами и
                живым предпросмотром. Сакура добавляет падающие лепестки и
                катану-глиф в шапке и приветственном экране.
              </Bullet>
              <Bullet>
                <strong>Кастомные хоткеи:</strong> 9 действий с переназначением
                клавиш и автосохранением в localStorage.
              </Bullet>
              <Bullet>
                <strong>Split-редактор:</strong> две независимые колонки с
                собственными вкладками — VS Code-style.
              </Bullet>
              <Bullet>
                <strong>Open in browser / shell:</strong> `.html` файлы
                открываются в браузере, `.bat`/`.cmd` запускаются — прямо из
                проводника.
              </Bullet>
              <Bullet>
                <strong>Lock screen:</strong> опциональный пароль при запуске
                с PBKDF2-хешем. В сакура-теме — анимация катаны рассекающей
                панель и звук рассекания через WebAudio.
              </Bullet>
              <Bullet>
                <strong>Smart Break Reminder:</strong> отслеживает реальную
                активность (мышь/клавиатура), паузится при простое, шлёт
                уведомление со звуком после N минут активной работы. График
                за 7 дней в настройках.
              </Bullet>
              <Bullet>
                <strong>Память агента (v0.9):</strong> агент читает{' '}
                <code className="font-mono text-[11px]">.februus/memory/</code>{' '}
                (user.md, project.md, notes.md) в начале сессии, инжектит блок{' '}
                [Память] в системный промпт под бюджетом ≤ 25% контекста.
                Записывает через{' '}
                <code className="font-mono text-[11px]">&lt;memory_save&gt;</code>,
                читает через{' '}
                <code className="font-mono text-[11px]">&lt;memory_recall&gt;</code>.
              </Bullet>
              <Bullet>
                <strong>Skills library (v0.9):</strong> 10 встроенных skills
                (frontend / backend / testing / git / refactor) копируются в
                проект при первом включении. Релевантные навыки fuzzy-матчатся
                под user message и инжектятся top-3 в системный промпт. Панель
                по Ctrl+K — обзор, фильтры, удаление.
              </Bullet>
              <Bullet>
                <strong>Self-learning (v0.9):</strong> после успешного{' '}
                <code className="font-mono text-[11px]">&lt;finish&gt;</code>{' '}
                с ≥3 мутациями агент получает скрытую подсказку — предлагает
                сохранить решение как skill, если оно универсально. Пять новых
                XML-тулов: memory_save / memory_recall / skill_save /
                skill_update / skill_list. Skill_save и skill_update требуют
                подтверждения с markdown-preview.
              </Bullet>
              <Bullet>
                <strong>Plan-панель (v0.10):</strong> третья колонка между
                Editor и Chat, рисует активный{' '}
                <code className="font-mono text-[11px]">tasks.md</code> с
                группировкой по{' '}
                <code className="font-mono text-[11px]">## секциям</code>,
                live-watcher через chokidar — галочки сами появляются по
                мере выполнения шагов. ▶ Run рядом с первым pending шагом
                префиллит чат, ▶ Run all — массовый прогон.
              </Bullet>
              <Bullet>
                <strong>Project Templates (v0.10):</strong> 4 встроенных
                стартовых шаблона (Vite+React+TS, Node+Express, Python+Flask,
                Electron+Vite). Кнопка FolderPlus в шапке открывает мастер
                с выбором шаблона / имени / родительской папки.
              </Bullet>
              <Bullet>
                <strong>@-mention и slash-команды (v0.10):</strong>{' '}
                <code className="font-mono text-[11px]">@file</code> — fuzzy
                по всему проекту с приоритетом basename, выбранный файл
                автоматически прикрепляется к контексту.{' '}
                <code className="font-mono text-[11px]">/new</code>,{' '}
                <code className="font-mono text-[11px]">/clear</code>,{' '}
                <code className="font-mono text-[11px]">/plan</code>,{' '}
                <code className="font-mono text-[11px]">/skills</code>,{' '}
                <code className="font-mono text-[11px]">/settings</code> —
                быстрые команды прямо в инпуте.
              </Bullet>
              <Bullet>
                <strong>Plan + Code chip (v0.10):</strong> один клик включает
                orchestrator с двумя моделями — Planner (тяжёлый reasoner) и
                Coder (быстрый исполнитель). Авто-подбор моделей при первом
                включении, popover с ручным выбором.
              </Bullet>
              <Bullet>
                <strong>Changes Summary (v0.10):</strong> кнопка FileDiff в
                шапке чата открывает full-screen панель со всеми правками
                сессии: full-file LCS-diff, +N/−M счётчик, разделение
                pending/accepted/rejected.
              </Bullet>
              <Bullet>
                <strong>Floating-плееры с CornerStack (v0.10.4):</strong>{' '}
                системный MiniPlayer и встроенный плеер темы Кумо но Самурай
                сворачиваются в круглый chip 44×44, делят нижний-левый угол
                через общий регистр слотов. Адаптивная ширина обоих —
                одной формулой <code className="font-mono text-[11px]">computePlayerWidth</code>.
                По умолчанию плееры стартуют свёрнутыми (флаг в Settings →
                Дополнительно).
              </Bullet>
              <Bullet>
                <strong>Перформанс (v0.10.4):</strong> убраны дорогие
                CSS-анимации (cloud drift, mix-blend-mode) в теме Кумо но
                Самурай. timeupdate KSLV-плеера throttled до 2 fps + skip
                render когда свёрнут. PowerShell GSMTC poll в 6 раз реже
                в свёрнутом MiniPlayer.
              </Bullet>
              <Bullet>
                <strong>Fixed popovers (v0.10.4):</strong> CostMeter и
                Plan+Code popover больше не уезжают за правый край узкого
                ChatPane — позиционирование через{' '}
                <code className="font-mono text-[11px]">position: fixed</code>{' '}
                + bounding-rect клампинг.
              </Bullet>
              <Bullet>
                <strong>Локализация (v0.10.4):</strong> 70+ новых ключей
                для FileTree / Editor / Plan / Mb / Mini / Chat / Cost
                в обоих языках. Английский — равноправный fallback,
                tsc проверяет полноту словаря через узкий{' '}
                <code className="font-mono text-[11px]">TranslationKey</code>.
              </Bullet>
              <Bullet>
                <strong>Провайдер Zen (v0.10.6):</strong> встроенный
                провайдер OpenCode Zen с доступом к моделям через прокси.
                Автоматический fallback — если выбранная модель недоступна,
                Februus переключится на запасную из{' '}
                <code className="font-mono text-[11px]">ZEN_FALLBACK_CHAIN</code>.
              </Bullet>
              <Bullet>
                <strong>Авто-подбор модели (v0.10.6):</strong> кнопка
                «Авто» в пикере моделей — Februus выбирает лучшую модель
                для текущего режима (Plan/Build) по бейджам (локально,
                бесплатно, vision, coder, быстрые, топовые). Рекомендации
                с одной кнопкой «Применить лучшую».
              </Bullet>
              <Bullet>
                <strong>Терминал с защитой (v0.10.6):</strong> встроенный
                терминал с системой безопасности: опасные команды блокируются,
                destructive требуют подтверждения, read-only работают без
                вопросов. Таймаут 120 сек, логирование всех запусков.
              </Bullet>
              <Bullet>
                <strong>Изображения в чате (v0.10.6):</strong> вставка
                картинок через скрепку или Ctrl+V, превью перед отправкой,
                авто-определение vision-моделей, fallback при нехватке памяти.
              </Bullet>
              <Bullet>
                <strong>Мультивыбор файлов (v0.10.6):</strong> Ctrl+Click,
                Shift+Click и框选 мышью для выделения нескольких файлов.
                Удаление нескольких файлов за раз с одним подтверждением.
              </Bullet>
              <Bullet>
                <strong>@-упоминания и /-команды (v0.10.6):</strong> @имя
                файла — быстрый поиск по проекту. /new, /clear, /plan,
                /skills, /settings — быстрые команды в инпуте.
              </Bullet>
              <Bullet>
                <strong>Безопасность (v0.10.6):</strong> блокировка
                отладки в production (DevTools через Konami-код), запрет
                удалённого подключения, строгие CSP-заголовки, блокировка
                навигации и webview.
              </Bullet>
              <Bullet>
                <strong>Model-driven агент (v0.12):</strong> убраны жёсткие
                шаблоны и детерминированные сценарии — модель сама ведёт
                цикл и выбирает инструменты, как в OpenCode. Фильтрация тулов
                по{' '}
                <code className="font-mono text-[11px]">buildOnly</code>: в
                Plan только read-only, в Build — полный набор.
              </Bullet>
              <Bullet>
                <strong>ECC интеграция (v0.12):</strong> rules, commands и
                skills из Everything Claude Code подключены без конфликтов
                между оркестратором, agent loop и памятью. Системный промпт
                дедуплицирован — секции не повторяются.
              </Bullet>
              <Bullet>
                <strong>Аудит-лог (v0.12):</strong> полная трассировка в{' '}
                <code className="font-mono text-[11px]">audit.jsonl</code>:
                ввод пользователя, выбор модели/провайдера, состав промпта,
                раунды, вызовы инструментов, ошибки и снимок настроек при
                запуске.
              </Bullet>
              <Bullet>
                <strong>Надёжность слабых моделей (v0.12):</strong> пустые и
                unknown-раунды получают подсказку «продолжай / finish_task» и
                считаются отдельно — нет зависаний и бесконечных циклов.
                DeepSeek reasoning_content корректно прокидывается обратно,
                на SSE-потоки повешен 60-сек watchdog.
              </Bullet>
              <Bullet>
                <strong>Граф проекта (v0.12.1):</strong> Understand-Anything
                сканирует файлы и импорты, строит{' '}
                <code className="font-mono text-[11px]">knowledge-graph.json</code>.
                Граф попадает в системный контекст агента, доступен через
                инструмент{' '}
                <code className="font-mono text-[11px]">graph_query</code>{' '}
                и slash-команду{' '}
                <code className="font-mono text-[11px]">/understand</code>.
                Интерфейс графа полностью на русском.
              </Bullet>
              <Bullet>
                <strong>Shell autopilot (v0.12.1):</strong> при автоподтверждении
                записи shell-команды запускаются без лишних диалогов; если вы
                нажали «Запустить» вручную — остальные команды в этом чате тоже
                идут без повторного подтверждения.
              </Bullet>
              <Bullet>
                <strong>DeepSeek tool loop (v0.12.1):</strong> исправлена ошибка
                400 при параллельных инструментах — пары assistant/tool_calls +
                tool result записываются корректно, история чата чинится перед
                каждым запросом к API.
              </Bullet>
              <Bullet>
                <strong>Проводник (v0.12.1):</strong> «Открыть проект» и
                «Новое окно» — в шапке проводника рядом с обновлением дерева;
                заголовок TitleBar стал компактнее.
              </Bullet>
              <Bullet>
                <strong>Локализация (v0.12.1):</strong> реактивный{' '}
                <code className="font-mono text-[11px]">tr()</code> /{' '}
                <code className="font-mono text-[11px]">useTr()</code> —
                переключение ru/en без перезагрузки для основных панелей
                интерфейса.
              </Bullet>
              <Bullet>
                <strong>Обновления (v0.12.6):</strong> автоматическая проверка новых
                версий с уведомлением в приложении и установкой в один клик.
              </Bullet>
              <Bullet>
                <strong>DSML fallback (v0.12.6):</strong> если DeepSeek выводит
                tool-вызовы текстом (
                <code className="font-mono text-[11px]">&lt;｜｜DSML｜｜invoke&gt;</code>
                ), Februus парсит разметку, выполняет инструмент и скрывает её
                из чата.
              </Bullet>
              <Bullet>
                <strong>Pentest в чате (v0.12.5):</strong> режим агента для аудита
                безопасности открытого проекта — полный набор инструментов.
                До 5 релевантных скиллов из 754 Anthropic Cybersecurity Skills,
                отчёт с severity / file:line / remediation. Отдельно от Pentest Lab.
              </Bullet>
              <Bullet>
                <strong>Режим бога (v0.12.5):</strong> настройки → чекбокс или{' '}
                <code className="font-mono text-[11px]">/fullmode</code> —
                содержимое{' '}
                <code className="font-mono text-[11px]">v4.md</code> вставляется
                в начало system prompt с приоритетом при конфликте. При первом
                включении создаётся{' '}
                <code className="font-mono text-[11px]">.februus/v4.md</code>,
                видео-фон вместо постера «Кумо но Самурай», бейдж «бог» в
                шапке чата.
              </Bullet>
              <Bullet>
                <strong>Надёжность инструментов (v0.12.5):</strong>{' '}
                <code className="font-mono text-[11px]">list_files</code>{' '}
                нормализует абсолютные пути под корень проекта;{' '}
                <code className="font-mono text-[11px]">toolBridge</code>{' '}
                принимает алиасы{' '}
                <code className="font-mono text-[11px]">file</code> /{' '}
                <code className="font-mono text-[11px]">filepath</code> от
                слабых локальных моделей.
              </Bullet>
            </ul>
          </Section>

          {/* Themes */}
          <Section title="Темы оформления" icon={<Sparkles size={13} />}>
            <ul className="space-y-1.5 list-none pl-0 text-[12.5px]">
              <Bullet>
                <strong>Стандартная</strong> — фиолетовый акцент, нейтральный
                тёмный фон.
              </Bullet>
              <Bullet>
                <strong>Сакура · Katana Style</strong> — розово-сливовая
                палитра, падающие лепестки, катана-глиф вместо логотипа,
                собственная unlock-анимация (катана рассекает экран).
              </Bullet>
              <Bullet>
                <strong>KSLV Noh</strong> — чёрно-охровая VHS-эстетика,
                маски хання в углу с ротацией, glitch-flash, рандомные
                creepy-laugh звуки.
              </Bullet>
              <Bullet>
                <strong>Кумо но Самурай (M.B., v0.10)</strong> — морская
                волна, дрейф облаков, парящий силуэт самурая в углу, лунный
                halo. Опциональный встроенный плеер с плейлистом KSLV NOH
                (4 трека). Своя unlock-анимация — бирюзовая волна с каплями.
              </Bullet>
              <Bullet>
                <strong>Свои темы</strong> — полноценный редактор: 11 цветовых
                токенов, живой предпросмотр, сохранение в localStorage.
              </Bullet>
            </ul>
          </Section>

          {/* Providers */}
          <Section title="Поддерживаемые провайдеры" icon={<Cpu size={13} />}>
            OpenAI, Anthropic Claude, OpenRouter (300+ моделей по одному ключу),
            Capy, Ollama (локальные модели), OpenCode Zen (прокси с авто-fallback),
            любой OpenAI-совместимый endpoint (LM Studio, vLLM, Together, Groq
            и т.п.). API-ключи хранятся локально в localStorage и не уходят
            в state-export.
          </Section>

          {/* Architecture */}
          <Section title="Архитектура" icon={<Layers size={13} />}>
            <div className="text-[12.5px] text-fg-muted leading-relaxed">
              Чистая логика — в{' '}
              <code className="font-mono text-[11px]">src/lib/**</code>:
              codecs (diff, plan, audit, lsp, router), apply-engine, sandbox,
              chunker. IPC-сервисы main-процесса — в{' '}
              <code className="font-mono text-[11px]">electron/lib/**</code>:
              terminal-bridge с blacklist, secrets через safeStorage, audit-log
              с ротацией. Все codecs закрыты property-тестами на fast-check
              (numRuns=100). Подсистемы изолированы флагами.
            </div>
          </Section>

          {/* Developer */}
          <Section title="Разработчик" icon={<MessageSquare size={13} />}>
            <div className="rounded-lg border border-accent/20 bg-accent/5 p-3 space-y-1">
              <div className="text-[14px] font-semibold text-fg">
                {FEBRUUS_DEVELOPER_FULL}
              </div>
              <div className="text-[11.5px] text-fg-muted">
                Идея, дизайн, реализация, поддержка
              </div>
            </div>
          </Section>

          {/* Hotkeys reminder */}
          <Section title="Полезные хоткеи" icon={<Music size={13} />}>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] text-fg-muted font-mono">
              <span>Щит в шапке</span><span>Pentest Lab (beta)</span>
              <span>Ctrl + B</span><span>боковая панель</span>
              <span>Ctrl + J</span><span>чат</span>
              <span>Ctrl + K</span><span>панель Skills</span>
              <span>Ctrl + N</span><span>новый чат</span>
              <span>Ctrl + ,</span><span>настройки</span>
              <span>Ctrl + S</span><span>сохранить файл</span>
              <span>F11</span><span>полный экран</span>
              <span>Esc</span><span>закрыть модалку / остановить стрим</span>
            </div>
          </Section>

          {/* Code stats — мелким шрифтом в самом конце */}
          <CodeStats />
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// CodeStats — статистика по строкам кода в проекте, проценты по языкам.
// ---------------------------------------------------------------------------
//
// Цифры собраны вручную через скрипт `scripts/count-loc.ps1`. При следующем
// крупном релизе можно автоматически встраивать их в build-step.

const LOC_BY_LANG: { lang: string; lines: number; color: string }[] = [
  { lang: 'TypeScript', lines: 23996, color: '#3178c6' },
  { lang: 'CSS',        lines: 161,   color: '#264de4' },
  { lang: 'JavaScript', lines: 110,   color: '#f7df1e' },
]

function CodeStats() {
  const total = LOC_BY_LANG.reduce((s, x) => s + x.lines, 0)
  const formatted = total.toLocaleString('ru-RU')
  return (
    <div className="pt-2 mt-2 border-t border-border-subtle">
      <div className="text-[10px] text-fg-subtle leading-relaxed space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <span>Всего строк кода:</span>
          <span className="font-mono text-fg-muted">{formatted}</span>
        </div>

        {/* Stacked bar */}
        <div className="h-1.5 rounded-full overflow-hidden flex bg-bg-subtle">
          {LOC_BY_LANG.map((x) => {
            const pct = (x.lines / total) * 100
            return (
              <div
                key={x.lang}
                style={{ width: `${pct}%`, background: x.color }}
                title={`${x.lang}: ${x.lines.toLocaleString('ru-RU')} строк (${pct.toFixed(1)}%)`}
              />
            )
          })}
        </div>

        {/* Legend */}
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {LOC_BY_LANG.map((x) => {
            const pct = ((x.lines / total) * 100).toFixed(1)
            return (
              <span key={x.lang} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-2 h-2 rounded-sm"
                  style={{ background: x.color }}
                />
                <span className="text-fg-muted">{x.lang}</span>
                <span className="font-mono">{pct}%</span>
              </span>
            )
          })}
        </div>

        <div className="pt-1.5 text-center text-fg-subtle italic">
          Februus собран с заботой. Хорошего вам дня! 🌸
        </div>
      </div>
    </div>
  )
}

function Section({
  title,
  icon,
  children,
}: {
  title: string
  icon?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section>
      <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-fg-subtle mb-2">
        {icon}
        {title}
      </div>
      <div className="text-[13px] text-fg leading-relaxed">{children}</div>
    </section>
  )
}

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-2">
      <span className="text-accent shrink-0 mt-0.5">•</span>
      <span className="text-fg-muted">{children}</span>
    </li>
  )
}
