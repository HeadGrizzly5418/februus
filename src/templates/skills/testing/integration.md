---
name: integration
category: testing
tags: [integration, e2e, vitest, testing, async, fixtures]
description: Паттерны интеграционных тестов на Vitest — границы, фикстуры, фейки vs моки, детерминированный setup/teardown, изоляция, async
when: [integration test, e2e test, end-to-end, system test, интеграционный тест, integration vitest]
---

# Интеграционные тесты (Vitest)

Применяй, когда нужно проверить связку нескольких модулей — codec +
файловая система, IPC bridge + main-handler, agent loop + tools — а не
один pure function. Юнит-тесты остаются основой, интеграционные
покрывают швы между ними.

## Границы теста

- Один тест — один сценарий с **минимальным набором реальных
  компонентов**. Если можно подменить дальний слой (LLM API, network)
  — подменяй; то, что проверяешь — оставляй настоящим.
- В нашем стеке типичные границы: `codec ↔ fs`, `IPC handler ↔ disk`,
  `agentLoop ↔ tool dispatcher`, `react component ↔ store`. LLM, сеть и
  системные диалоги — всегда фейк/мок.
- Не пиши «end-to-end через Electron» как unit-тест. Для этого есть
  отдельный smoke-сценарий из задачи 31/32.

## Фикстуры

- Файловые тесты — через `fs.mkdtemp(path.join(os.tmpdir(), 'feb-'))`.
  Никогда не пиши в репозиторий или в `~/.februus`.
- Фикстуру создавай в `beforeEach`, удаляй в `afterEach` (`fs.rm(dir,
  { recursive: true, force: true })`). `force: true` чтобы тест не
  падал при повторном запуске после прошлого крэша.
- Для shared read-only фикстур (sample markdown, sample plan) держи
  файлы рядом с тестом в `__fixtures__/` и читай через
  `fs.readFile(new URL('./__fixtures__/x.md', import.meta.url))`.

## Fakes vs Mocks

- **Fake** — рабочая, но упрощённая реализация: `InMemoryFs`,
  `FakeLLMProvider` который возвращает заранее заданный токен-стрим.
  Предпочтительно: код под тестом не догадывается, что работает с
  фейком.
- **Mock** — `vi.fn()` / `vi.mock()` для проверки, что функция была
  вызвана с конкретными аргументами. Используй, когда контракт —
  «должен позвать X», а не «должен получить Y».
- Не моки́руй то, что и так быстро и детерминировано (codec, pure
  utils). Моки́руй нестабильное: время, рандом, сеть, LLM.

## Детерминизм

- Время: `vi.useFakeTimers()` + `vi.setSystemTime(new Date('2025-01-01'))`.
  В `afterEach` — `vi.useRealTimers()`.
- Рандом: либо `vi.spyOn(Math, 'random').mockReturnValue(0.42)`, либо
  принимай `rng` параметром и подавай детерминированный.
- UUID/id-генераторы — параметризуй через DI или мокни модуль.
- Не полагайся на порядок ключей `Map`/`Set` между ран-ами node. Если
  порядок важен — сортируй явно перед сравнением.

## Изоляция

- Каждый `it` независим. Никаких `let sharedDir` на уровень `describe`
  без `beforeEach`-переинициализации.
- Не оставляй открытых watcher-ов, listener-ов, таймеров. Жалоба
  Vitest «process did not exit» — всегда забытый cleanup.
- Параллельный запуск (`vitest --threads`) — норма. Если тест падает
  только в параллели — у тебя shared state (singleton, module-level
  кеш, общий tmpdir).

## Async-паттерны

- Всегда `await` async-операции, даже в `beforeEach`/`afterEach` —
  Vitest ждёт returned Promise.
- Для «событие случится в течение N мс» — `vi.waitFor(() =>
  expect(...).toBe(...), { timeout: 1000 })`. Голый `setTimeout` в
  роли «подождём» — flaky.
- Отменяемые операции — передавай `AbortSignal` и проверяй, что отмена
  реально останавливает работу.

## Чек-лист

- [ ] Tmpdir создаётся и удаляется per-test.
- [ ] Время и рандом замокированы, если влияют на результат.
- [ ] LLM/сеть подменены фейком.
- [ ] Тест проходит при `vitest --run` и подряд 5 раз с `--repeat 5`.
