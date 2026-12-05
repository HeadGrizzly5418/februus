---
name: vitest-property
category: testing
tags: [vitest, fast-check, property, testing, pbt]
description: Писать property-based тесты на Vitest + fast-check с разумным numRuns, осмысленными generator-ами и предсказуемым shrinking-ом
when: [property test, property-based, fast-check, vitest property, invariant, roundtrip, pbt, generator, shrink]
---

# Vitest + fast-check property tests

Практические паттерны для PBT-тестов на чистых leaf-модулях: codec-ов,
парсеров, нормализаторов, любых функций с алгебраическими свойствами.

## Расположение и заголовок

- Файл рядом с модулем: `<module>/__tests__/<name>.prop.test.ts`.
- Первой строкой — комментарий-tag для трассировки feature-id и
  валидируемых требований: `// Feature: <id>, Property <N>: <text>`.

## Скелет теста

```ts
import fc from 'fast-check'
import { it, expect } from 'vitest'
import { serialize, parse } from '../codec'

it('parse(serialize(x)) === x', () => {
  fc.assert(
    fc.property(arbInput, (x) => {
      expect(parse(serialize(x))).toEqual(x)
    }),
    { numRuns: 100 },
  )
})
```

## Arbitrary composition

- Компонуй через `fc.tuple`, `.map`, `fc.record`. Избегай
  `fc.stringMatching` — не во всех версиях fast-check присутствует.
- Для regex-ключей собирай из `fc.constantFrom(...chars)` + `fc.array`
  + `.map(join)` — хороший shrinker без падений.
- `.filter` — редко: высокий отброс снижает coverage. Лучше построить
  генератор так, чтобы по конструкции попадал в домен.

## numRuns tuning

- Дефолт `100` для leaf-модулей: быстро, ловит регрессии.
- CI smoke / I/O-heavy properties — `25–50`.
- Локальный hunt редкого бага — `1000`, не коммить.
- Никогда `1` — это уже example-тест, не property.

## Shrinking

- Дефолтные shrinkers покрывают 95% случаев — custom только при
  доказанной необходимости.
- Counter-example печатается с `seed` и `path`. Воспроизводи через
  `{ seed, path, endOnFailure: true }` в опциях `fc.assert`.

## Roundtrip pattern

Для codec-ов: `parse(serialize(x))` deep-equal `x`.

```ts
fc.property(arbValid, (x) => expect(parse(serialize(x))).toEqual(x))
```

## Invariant pattern

Для функций с бюджетом / нормализацией:
`estimate(compact(input, budget)) <= budget` для любого input и budget ≥ 0.

```ts
fc.property(arbInput, fc.nat(), (input, budget) => {
  const out = compact({ input, budgetTokens: budget, estimate })
  expect(estimate(out)).toBeLessThanOrEqual(budget)
})
```

## Чего НЕ делать

- Не моки-ть чистые функции — PBT для чистоты и существует.
- Не использовать `Math.random()` / `Date.now()` в теле теста: property
  должно быть детерминировано при фиксированном seed.
- Не смешивать example и property в одном `it` — рядом, но отдельно.
