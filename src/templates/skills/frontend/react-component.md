---
name: react-component
category: frontend
tags: [react, typescript, tsx, component, hooks]
description: Создание новых функциональных React-компонентов на TypeScript с типизированными props и хуками
when: [create react component, new component, tsx file, react функция, новый компонент, добавить компонент, react props]
---

# React-компонент (TypeScript)

Практические паттерны для создания нового функционального компонента в
проекте. Применяй, когда нужно добавить новый `.tsx`-файл в
`src/components/` или внутри подпапки фичи.

## Расположение файла

- Один компонент — один файл, имя файла = имя компонента в PascalCase:
  `src/components/UserCard.tsx`.
- Тесты — рядом, в подпапке `__tests__/`: `src/components/__tests__/UserCard.test.tsx`.
- Если компонент большой (>200 строк) или у него есть вспомогательные
  хуки/утилиты — выноси их в отдельные файлы рядом, не раздувай
  основной модуль.

## Скелет функционального компонента

```tsx
import { useState, useCallback } from 'react'

export interface UserCardProps {
  userId: string
  name: string
  onSelect?: (userId: string) => void
}

export function UserCard({ userId, name, onSelect }: UserCardProps): JSX.Element {
  const [hovered, setHovered] = useState(false)

  const handleClick = useCallback(() => {
    onSelect?.(userId)
  }, [onSelect, userId])

  return (
    <button
      type="button"
      onClick={handleClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={hovered ? 'bg-zinc-800' : 'bg-zinc-900'}
    >
      {name}
    </button>
  )
}
```

## Правила

- **Только функциональные компоненты.** Никаких class-компонентов.
- **Props всегда типизированы** через `interface ...Props` и
  экспортируются (`export interface`), чтобы родитель мог их переиспользовать.
- **Возвращаемый тип** — `JSX.Element` для обязательного рендера
  или `JSX.Element | null` если возможен ранний return.
- **Опциональные коллбеки** — через `?` и optional chaining (`onSelect?.(...)`),
  без дефолтных `() => {}`-заглушек.
- **Стабильные ссылки.** Любой коллбек, который уходит в children или
  в `useEffect`-deps, оборачивай в `useCallback`. Объекты — в `useMemo`.
- **Не мутируй props и state.** Новый объект/массив — через spread.

## Хуки

- `useState` — для локального UI-состояния (hover, открыт/закрыт, draft input).
- `useEffect` — для синхронизации с внешним миром (подписки, IPC,
  таймеры). Всегда возвращай cleanup, если что-то регистрировалось.
- `useMemo`/`useCallback` — только когда профайлер показывает проблему
  или значение уходит в deps другого хука. Без причины не оборачивай.
- Глобальный state — через zustand-стор из `src/store.ts`, а не через
  React Context, если нет специфической причины.

## Что НЕ делать

- Не пиши `React.FC<Props>` — лишний implicit `children`, не нужный по
  умолчанию.
- Не используй `any` в props. Если тип реально неизвестен — `unknown` +
  narrowing.
- Не делай side-effects прямо в теле функции (кроме чистых вычислений).
- Не пиши inline-объекты в JSX-атрибуты, которые потом сравниваются по
  ссылке (`style={{...}}` в memo-компонентах — частая причина лишних
  рендеров).

## Чек-лист перед коммитом

- [ ] Props-интерфейс экспортирован.
- [ ] Все коллбеки опциональны там, где это имеет смысл.
- [ ] Нет неиспользуемых импортов и переменных.
- [ ] Прошёл `npm run lint` и `npm run typecheck`.
- [ ] Если есть нетривиальная логика — добавлен unit-тест.
