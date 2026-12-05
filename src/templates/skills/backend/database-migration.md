---
name: database-migration
category: backend
tags: [migration, sql, schema, database, ddl, backfill]
description: Практические паттерны написания безопасных миграций схемы БД с откатом, бэкфиллом и онлайн-изменениями без даунтайма
when: [database migration, schema change, alter table, add column, drop column, foreign key, backfill, rollback миграции, новая миграция, migrate up, migrate down]
---

# Миграция схемы БД

Применяй, когда нужно изменить схему таблиц, добавить индекс или
перелить данные. Каждая миграция — атомарная, идемпотентная, с рабочим
reverse-скриптом.

## Структура и версионирование

- Имя: `NNNN_short_description.sql` или `*.up.sql` / `*.down.sql`,
  где `NNNN` — монотонный timestamp (`20250114_103000_add_email`).
- Один файл = одно логическое изменение, иначе блокируется частичный rollback.
- Версия трекается в таблице `schema_migrations(version PK, applied_at)`.

## Forward + reverse — оба обязательны

```sql
-- up
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email
  ON users (email) WHERE email IS NOT NULL;

-- down
DROP INDEX IF EXISTS idx_users_email;
ALTER TABLE users DROP COLUMN IF EXISTS email;
```

- `IF [NOT] EXISTS` везде, где движок позволяет — миграция должна
  переживать повторный запуск.
- Reverse удаляет ровно то, что создал forward, в обратном порядке.

## Онлайн-изменения без блокировки

- **NOT NULL колонка** — три шага: `ADD COLUMN x TEXT` nullable →
  бэкфилл батчами → `ALTER COLUMN x SET NOT NULL` отдельной миграцией.
- **Большой индекс** — `CREATE INDEX CONCURRENTLY` (Postgres) или
  `ONLINE` (MySQL 8); не комбинируй с другим DDL в одной транзакции.
- **FK на большой таблице** — `ADD CONSTRAINT ... NOT VALID`, затем
  `VALIDATE CONSTRAINT` отдельным шагом, иначе full table lock.
- **Rename колонки** — добавь новую, скопируй данные, обнови код на
  обе, дропни старую следующим релизом.
- **FK** — `ON DELETE` явно (`CASCADE` / `RESTRICT` / `SET NULL`);
  добавляй FK после бэкфилла, иначе упадёт на orphan-строках.

## Бэкфилл батчами

```sql
DO $$
DECLARE rows_updated INT;
BEGIN
  LOOP
    UPDATE users SET display_name = COALESCE(display_name, name)
     WHERE id IN (
       SELECT id FROM users WHERE display_name IS NULL LIMIT 1000
     );
    GET DIAGNOSTICS rows_updated = ROW_COUNT;
    EXIT WHEN rows_updated = 0;
    PERFORM pg_sleep(0.1);
  END LOOP;
END $$;
```

- Батч 1k–10k строк, sleep между итерациями.
- Бэкфилл — отдельная миграция, отдельный rollback (обычно no-op).

## Что НЕ делать

- Не редактируй уже применённую миграцию — создавай новую поверх.
- Не используй `DROP TABLE` без `IF EXISTS` и без down-скрипта.
- Не комбинируй DDL и долгий `UPDATE` — лок-эскалация.
- Не полагайся на ORM-автомиграции в проде; держи raw SQL под git.

## Чек-лист

- [ ] Есть `up` и `down`, оба прогнаны на dev-БД.
- [ ] Идемпотентность (`IF [NOT] EXISTS`) — повторный run не падает.
- [ ] На больших таблицах: `CONCURRENTLY` / `NOT VALID` / батчевый backfill.
- [ ] Запись в `schema_migrations` атомарна с DDL.
- [ ] Прогнан на копии прод-данных или staging.
