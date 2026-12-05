---
name: commit-message
category: git
tags: [git, commit, conventional, changelog, style]
description: Писать осмысленные commit-сообщения по Conventional Commits — структура subject/body, breaking changes, ссылки на задачи
when: [commit message, conventional commits, git commit, changelog, написать коммит, оформить коммит, breaking change, semver]
---

# Commit-сообщение (Conventional Commits)

Применяй при подготовке любого коммита. Хорошее сообщение читается без
открытия diff и работает как материал для CHANGELOG / release notes.

## Формат заголовка (subject)

```
<type>(<scope>)?: <imperative summary>
```

- `type` — обязателен, lowercase, из закрытого списка:
  - `feat` — новая функциональность (минорный bump в semver).
  - `fix` — исправление бага (патч-bump).
  - `refactor` — изменение кода без изменения поведения.
  - `perf` — улучшение производительности.
  - `test` — добавление/правка тестов.
  - `docs` — только документация.
  - `build`, `ci`, `chore`, `style` — инфраструктура и форматирование.
- `scope` — опциональный модуль/фича в скобках: `feat(memory): ...`,
  `fix(diff/parser): ...`. Используй имена директорий или леф-модулей.
- `summary` — императив, lowercase, без точки в конце, ≤ 72 символа.
  Хорошо: `add skills bootstrap copy step`. Плохо: `Added new feature.`

## Тело (body)

- Отделяй от subject **пустой строкой**.
- Wrap по 72 символа в строке.
- Объясняй **почему**, а не **что** (что видно в diff). Контекст,
  trade-offs, отвергнутые альтернативы.
- Ссылайся на issues/specs в конце: `Refs: #123`, `Closes: #456`,
  `Spec: februus-v0-9-memory-skills/REQ-7.4`.

## Breaking changes

- Помечай восклицательным знаком: `feat(api)!: drop /v1 endpoints`.
- В body добавляй секцию-trailer:
  ```
  BREAKING CHANGE: /api/v1 routes removed. Migrate clients to /api/v2.
  ```
- Любой breaking change → мажорный bump в semver, даже если type
  выглядит как `fix`.

## Атомарность

- Один коммит = одна логическая единица. `feat` + рефакторинг рядом —
  два разных коммита.
- Коммит должен оставлять репозиторий в собираемом состоянии: lint,
  typecheck и тесты должны проходить на каждом коммите ветки.

## Типичные ошибки

- Subject в past tense: `fixed bug` → правильно `fix bug`.
- Слишком общий summary: `update code`, `wip`, `misc fixes` —
  бесполезны в `git log`.
- Смешивание не связанных правок в одном коммите.
- Реальная причина изменения только в PR description, а не в body
  коммита.
- Точка в конце subject (стилевой шум для `git shortlog`).

## Чек-лист перед `git commit`

- [ ] Subject ≤ 72 символа, императив, без точки.
- [ ] `type` из списка; `scope` отражает реальную папку/модуль.
- [ ] Body объясняет мотивацию, обёрнут по 72.
- [ ] Breaking changes помечены `!` и trailer-ом.
- [ ] Ссылки на issues/specs добавлены в trailers.
- [ ] Diff содержит только связанные изменения.
