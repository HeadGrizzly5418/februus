---
name: api-handler
category: backend
tags: [api, handler, rest, http, validation, errors, logging]
description: Практические паттерны написания HTTP/REST API-обработчиков с валидацией, маппингом ошибок и идемпотентностью
when: [api endpoint, http handler, REST API, validation, error handling, новый эндпоинт, обработчик запроса, request validation]
---

# HTTP API-обработчик

Паттерны для написания нового HTTP/REST-обработчика. Применяй, когда
добавляешь endpoint в backend-сервис: route handler, controller-метод
или serverless-функцию.

## Структура обработчика

Каждый handler делает ровно четыре шага в этом порядке:

1. **Validate input** — спарсить и провалидировать тело/query/params.
2. **Authorize** — проверить, что caller имеет право на операцию.
3. **Execute** — вызвать domain-логику (service/repository).
4. **Map result** — превратить успех или известную ошибку в HTTP-ответ.

Каждый шаг — отдельная функция. Handler сам не лезет в БД, не парсит
JSON руками, не форматирует даты.

## Валидация входа

- Используй schema-валидатор (zod, io-ts, joi, pydantic) — никаких
  ручных `if (!body.email)`.
- Валидируй ВСЁ: body, query, path params, headers (где это важно).
- На provalidated input типизируйся — handler должен видеть готовый
  типизированный объект, а не `unknown`.
- Невалидный вход → `400 Bad Request` со списком конкретных полей и
  причин, не общим «invalid request».

## HTTP status codes

| Код | Когда |
|---|---|
| 200 | Успех с body |
| 201 | Created — после POST с созданием ресурса, верни `Location` header |
| 204 | Успех без body (DELETE, PUT с пустым ответом) |
| 400 | Невалидный вход (schema fail, malformed JSON) |
| 401 | Нет/невалидные credentials |
| 403 | Авторизован, но нет прав на ресурс |
| 404 | Ресурс не найден |
| 409 | Конфликт состояния (duplicate, version mismatch) |
| 422 | Семантически невалидный вход (бизнес-правило) |
| 429 | Rate limit |
| 500 | Внутренняя ошибка — НИКОГДА не возвращай детали из `error.message` |

## Error mapping

- Domain-слой кидает типизированные ошибки (`NotFoundError`,
  `ConflictError`, `ValidationError`), а не голые `Error`.
- Handler ловит их в одном месте (middleware/decorator) и мапит в HTTP.
- Тело ошибки — фиксированная форма: `{ error: { code, message, details? } }`.
  `code` — машиночитаемый идентификатор (`USER_NOT_FOUND`), `message` —
  безопасный для пользователя текст.
- Stack traces и internal paths НЕ уходят в response.

## Идемпотентность

- `GET`, `PUT`, `DELETE` обязаны быть идемпотентны: повтор того же
  запроса даёт тот же результат без побочных эффектов.
- `POST` идемпотентным делай через `Idempotency-Key` header: храни
  `(key → response)` 24 часа, при повторе верни кэшированный ответ.
- Внутри handler никаких side-effects до того, как вход прошёл валидацию.

## Структурированное логирование

- Один лог на запрос: `{ requestId, method, path, status, durationMs, userId? }`.
- На ошибке — отдельный entry с `error.code` и stack trace, но НЕ в body.
- `requestId` приходит из middleware и пробрасывается в downstream через
  header `X-Request-Id`.
- Никогда не логируй секреты: пароли, токены, номера карт, PII без
  маскирования.

## Что НЕ делать

- Не возвращай 200 на ошибку с `{ ok: false }` в body — используй
  правильный код.
- Не лови `catch (e)` молча — либо мапь в известную ошибку, либо
  пробрасывай в общий error-handler.
- Не клади бизнес-логику в handler. Handler — тонкий слой.
- Не доверяй клиенту: ID пользователя бери из токена, не из body.
