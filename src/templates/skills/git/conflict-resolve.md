---
name: conflict-resolve
category: git
tags: [git, merge, rebase, conflict, rerere]
description: Практические паттерны разрешения merge/rebase-конфликтов в git с пониманием сторон, инструментов и стратегии «маленьких коммитов»
when: [merge conflict, git conflict, resolve conflict, rebase conflict, three-way merge, конфликт слияния, разрешить конфликт, git rerere]
---

# Разрешение git-конфликтов

Применяй, когда `git merge`, `git rebase`, `git pull` или `git cherry-pick`
останавливаются с сообщением `CONFLICT (content): Merge conflict in ...`.

## Кто есть кто: HEAD vs incoming

В маркерах конфликта порядок сторон зависит от команды:

```
<<<<<<< HEAD              ← "ours" (current, куда применяем)
твоя версия
=======
их версия
>>>>>>> branch-name       ← "theirs" (incoming)
```

- `git merge feature` на `main` → HEAD = `main`, incoming = `feature`.
- `git rebase main` на `feature` → **инверсия:** HEAD = `main` (база),
  incoming = твой коммит. Частая причина потерянных правок.
- `git cherry-pick X` → HEAD = текущая ветка, incoming = коммит `X`.

`git status` показывает `both modified: <file>`, а `git log --merge -p <file>`
— оба коммита, породивших конфликт.

## Базовый workflow

1. `git status` — список конфликтных файлов.
2. Открой файл, найди маркеры `<<<<<<<`, `=======`, `>>>>>>>`.
3. Реши конфликт, удали все три маркера.
4. `git add <file>` — пометь как resolved. Повтори для всех файлов.
5. Продолжи: `git merge --continue` / `git rebase --continue` /
   `git cherry-pick --continue`.

## Принять одну сторону целиком

```bash
git checkout --ours <file>      # оставить версию HEAD
git checkout --theirs <file>    # оставить incoming
git add <file>
```

В rebase помни про инверсию: `--ours` = база, `--theirs` = твой коммит.

## Tooling

- `git mergetool` — 3-way merge tool (vimdiff, meld, kdiff3, VS Code).
  Конфигурация: `git config --global merge.tool vscode`.
- VS Code: inline-кнопки `Accept Current` / `Accept Incoming` / `Accept Both`.
- `git diff --check` — найти оставленные маркеры перед коммитом.

## Abort и safety net

- `git merge --abort` / `git rebase --abort` / `git cherry-pick --abort`.
- `git reflog` + `git reset --hard HEAD@{N}` — последний рубеж.

## rerere — запоминание решений

`git rerere` (reuse recorded resolution) автоматически применяет ранее
принятые решения для одинаковых конфликтов. Полезно при долгих rebase.

```bash
git config --global rerere.enabled true
```

## Профилактика: меньше конфликтов

- **Маленькие коммиты по одной теме** — реже пересекаются с чужими правками.
- **Часто rebase'ить feature-ветку на main** (`git pull --rebase`),
  не копить дивергенцию неделями.
- **Форматирование/рефакторинг — отдельным коммитом**, не смешивай с логикой.
- **.editorconfig + общий lint** убирают целый класс whitespace/EOL-конфликтов.

## Чек-лист после resolve

- [ ] Все маркеры удалены (`git diff --check`).
- [ ] Тесты и линтер прошли — merge мог собрать рабочую логику в нерабочую.
- [ ] Если был force-push после rebase — `git push --force-with-lease`,
      не `--force`.
