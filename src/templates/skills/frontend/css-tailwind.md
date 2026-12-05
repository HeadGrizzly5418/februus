---
name: css-tailwind
category: frontend
tags: [tailwind, css, styling, utility-first, responsive, dark-mode]
description: Практические паттерны Tailwind CSS 3.x — utility-first композиция, responsive- и dark-варианты, расширение темы через CSS-переменные
when: [tailwind class, utility class, responsive design, dark mode, mobile first, breakpoint, hover focus, theme color, расширить тему, кастомный цвет, стилизация компонента]
---

# Tailwind CSS — практический набор

Стек: `tailwindcss@3.4`, `darkMode: 'class'`, токены темы — CSS-переменные
из `src/styles/themes.css`, проброшенные в `theme.extend.colors` (`bg`,
`fg`, `border`, `accent`).

## Utility-first композиция

Группируй классы логически: `layout → spacing → typography → color →
state` — diff-ы читаются быстрее. Повторы в 3+ местах выноси в `clsx`
или `@apply` под `@layer components`, но только когда повтор реальный.

```tsx
<button className="
  inline-flex items-center gap-2
  px-3 py-1.5 rounded-md text-sm font-medium
  bg-accent text-white hover:bg-accent-hover
  disabled:opacity-50 disabled:cursor-not-allowed
"/>
```

## Цвета через токены темы

Используй `bg-bg`, `bg-bg-elevated`, `text-fg`, `text-fg-muted`,
`border-border`, `bg-accent`. Они переключаются через `data-theme` на
`<html>` и работают в обеих темах. Альфа-вариант — `bg-bg/80`,
`text-fg-muted/60` (переменные в формате `r g b`).

## Responsive — mobile first

Базовые классы — для узкого экрана. Префиксы `sm:`/`md:`/`lg:`/`xl:`
добавляются только при росте viewport-а.

```tsx
<div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3" />
```

## Dark mode

`dark:` нужен только когда токена темы недостаточно (подсветка кода и
т.п.) — иначе предпочитай токены.

```tsx
<pre className="bg-bg-subtle text-fg dark:bg-zinc-900 dark:text-zinc-100" />
```

## Состояния

`hover:`, `focus-visible:`, `active:`, `disabled:`, `group-hover:`,
`peer-checked:` стакаются в любом порядке. Для клавиатуры предпочитай
`focus-visible:` вместо `focus:`.

## Расширение темы

Новые токены — в `tailwind.config.cjs` под `theme.extend`. Не
переопределяй `theme.colors` напрямую, потеряешь дефолтную палитру.

```js
extend: {
  colors: { warning: 'rgb(var(--warning) / <alpha-value>)' },
  spacing: { 18: '4.5rem' },
}
```

## Подводные камни

- **Динамические имена классов.** `` `text-${color}-500` `` не работает
  — Tailwind не сканирует runtime. Используй полные имена через map.
- **Конфликты порядка.** `p-2 p-4` — побеждает последний; для склейки
  classNames из разных источников бери `tailwind-merge`.
- **`@apply` живёт только в `.css`** под `@layer components`, не в JSX.
- **Произвольные значения** (`w-[37px]`, `bg-[#1a1a1a]`) допустимы, но
  при повторе заведи токен в `theme.extend`.

## Чек-лист

- [ ] Цвета через токены, не сырые палитры.
- [ ] Mobile-first; состояния через `hover:`, `focus-visible:`, `disabled:`.
- [ ] Никаких runtime-конкатенаций имён классов; обе темы проверены.
