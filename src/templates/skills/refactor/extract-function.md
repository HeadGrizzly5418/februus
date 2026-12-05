---
name: extract-function
category: refactor
tags: [refactor, extract, function, clean-code, readability]
description: Выделение фрагмента кода в отдельную функцию с осмысленным именем, минимальной поверхностью параметров и явными сайд-эффектами
when: [extract function, refactor function, long function, code smell, выделить функцию, рефакторинг функции, длинная функция, дублирование кода]
---

# Extract Function

Выделение куска кода в отдельную именованную функцию — самый частый
рефакторинг. Применяй, когда блок внутри функции делает что-то
самостоятельное и его смысл хочется выразить именем, а не комментарием.

## Когда выделять (smell-сигналы)

- Функция >30 строк и в ней есть «секции», разделённые пустой строкой
  или комментарием `// validate input` — комментарий просится стать именем.
- Один и тот же фрагмент встречается в двух местах (даже с отличиями —
  выделяй и параметризуй разницу).
- Глубокая вложенность `if`/`for` мешает читать основную ветку.
- Тесты сложно писать — приходится прогонять всю функцию ради куска.

## Имя функции

- Глагол + существительное: `validateUserInput`, `computeTotalPrice`,
  `sendAuditEvent`. Не `helper`, `process`, `doStuff`.
- Описывай **что делает**, а не **как**: `normalizePath`, а не
  `replaceBackslashesAndLowercase`.
- Возвращает `boolean` → префикс `is`/`has`/`can`: `isExpired`.

## Параметры vs замыкание

- Параметры — всё, что функция реально читает извне. Чем меньше
  параметров, тем легче тестировать и переиспользовать.
- Если параметров >4 — сгруппируй в объект (`{ userId, role, locale }`).
- Не тащи `state` или `this` целиком, передавай только нужные поля.
- Замыкание оправдано для коротких inline-helper-ов (callback в `.map`).

## Сайд-эффекты

- В идеале выделяемая функция чистая: вход → выход, без I/O и мутаций.
- Если блок мутирует внешний объект — принимай его явным параметром
  или возвращай новое значение и присваивай на стороне вызова.
- I/O видно из имени: `loadConfigFromDisk`, а не `getConfig`.
- Не смешивай чистое вычисление и I/O в одной функции — раздели на две.

## Before / After

```ts
// Before — длинная функция, два логических блока в одной
function processOrder(order: Order): Receipt {
  if (!order.items.length) throw new Error('empty')
  for (const it of order.items) {
    if (it.qty <= 0) throw new Error(`bad qty: ${it.sku}`)
  }
  let total = 0
  for (const it of order.items) total += it.price * it.qty
  if (order.coupon) total *= 1 - order.coupon.discount
  return { id: order.id, total }
}

// After — два pure-helper-а, основная функция читается линейно
function validateOrder(order: Order): void {
  if (!order.items.length) throw new Error('empty')
  for (const it of order.items) {
    if (it.qty <= 0) throw new Error(`bad qty: ${it.sku}`)
  }
}

function computeTotal(order: Order): number {
  const sum = order.items.reduce((a, it) => a + it.price * it.qty, 0)
  return order.coupon ? sum * (1 - order.coupon.discount) : sum
}

function processOrder(order: Order): Receipt {
  validateOrder(order)
  return { id: order.id, total: computeTotal(order) }
}
```

## Чек-лист

- [ ] Имя описывает намерение, а не реализацию.
- [ ] Параметров ≤4 или они сгруппированы в объект.
- [ ] Сайд-эффекты явные — либо нет вовсе, либо видны из имени.
- [ ] Все вызовы старого кода заменены — `npm run typecheck` зелёный.
- [ ] Если функция чистая — добавлен unit-тест на 1–2 примера.
