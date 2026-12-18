# Postman: проверка миграции Oracle → PostgreSQL

## Предусловия

1. Docker Desktop запущен, контейнеры healthy:

   ```powershell
   docker compose up -d --wait
   ```

2. Запущены три приложения:

   - `module-oracle`: http://localhost:8081
   - `module-postgres`: http://localhost:8082
   - `module-migration`: http://localhost:8083

3. Для эталонного прогона базы должны быть чистыми:

   ```powershell
   docker compose down -v
   docker compose up -d --wait
   ```

   После очистки БД приложения нужно запустить заново, чтобы Liquibase создал
   таблицы `users`, `orders`, `insurance_program_users`.

## Импорт

1. Postman → **Import** → файл `postman/oracle-to-postgres.postman_collection.json`.
2. Postman → **Environments** → **Import** → файл `postman/local.postman_environment.json`.
3. Выбери окружение `Oracle to Postgres - local`.

Адреса также заданы переменными коллекции, поэтому окружение опционально.

### Schema migration (`module-schema-migration`, порт 8084)

Для нового модуля есть отдельная коллекция:

1. **Import** → `postman/schema-migration.postman_collection.json`.
2. **Environments** → **Import** → `postman/schema-migration.local.postman_environment.json`.
3. Запусти коллекцию `Oracle → PostgreSQL: schema migration`.

Она проверяет:

- health schema-модуля;
- `GET /status` до apply;
- `GET /preview`: DDL не пустой;
- `POST /apply`: схема создана;
- `GET /status` после apply: `valid=true`;
- повторный `POST /apply`: идемпотентность;
- финальный `GET /status`.

Ожидаемо: **7 запросов, 25 assertions, 0 failed**.

Чтобы проверить создание схемы с нуля, удали её и запусти коллекцию:

```powershell
docker exec oracle-to-postgres-postgres psql -U postgres -d oracletopostgres `
  -c "DROP SCHEMA IF EXISTS auto_migration CASCADE;"
```

После `apply` схема `auto_migration` будет создана заново.

Для end-to-end data migration в `auto_migration` запусти data-модуль с:

```powershell
$env:TARGET_POSTGRES_SCHEMA='auto_migration'
```

и отдельным портом, например `--server.port=8086`. Затем используй основную data-коллекцию,
заменив `migrationBaseUrl` на `http://localhost:8086`.

## Запуск

Вариант 1, вручную: открывай папки по порядку и нажимай **Send**.

Вариант 2, автоматически: выдели коллекцию → **Run** → **Run Oracle → PostgreSQL: migration check**.

Папки:

| Папка | Что проверяет |
|---|---|
| `0. Health` | все три приложения отвечают `UP` |
| `1. Состояние до миграции` | seed-данные, метаданные Oracle, read-only API, 404 |
| `2. Миграция и проверка` | перенос users/orders, сохранение source id и FK, счётчики source/target |
| `3. Идемпотентность` | повторный запуск приводит target к тем же counts |
| `4. Обновление данных из Oracle` | повторная загрузка после изменений в Oracle обновляет PostgreSQL |
| `5. Schema diff` | таблицы, колонки и индексы Oracle присутствуют в PostgreSQL |

## Ожидаемые значения для чистой БД

До миграции:

- Oracle: `users = 2`, `orders = 4`;
- PostgreSQL: `users = 2` (`postgres_admin`, `postgres_reader`), `orders = 0`;
- migration status:
  `sourceUsers=2`, `targetUsers=2`,
  `sourceOrders=4`, `targetOrders=0`.

После миграции (демо-конфиг: `barge.migration.truncate-before-load=true`):

- target очищается и в PostgreSQL появляются `oracle_admin`, `oracle_reader`
  с сохранёнными source id `1` и `2`;
- `orders = 4`, `user_id` заказов ссылаются на id `1` или `2`;
- migration status:
  `targetUsers=2`, `targetOrders=4` (совпадает с Oracle);
- audit job лежит в `migration_job` и `migration_job_table`.

Повторный запуск:

- с `truncate-before-load=true` target снова очищается и перезагружается из Oracle;
- итоговые counts и source id остаются прежними, дубликатов нет.

## Schema diff

Запрос `GET /api/v1/migration/schema/diff` сравнивает Oracle и PostgreSQL через
`DatabaseMetaData`. На чистой согласованной схеме ожидается:

```json
{
  "checkedTables": 3,
  "missingTables": 0,
  "missingColumns": 0,
  "missingIndexes": 0,
  "errors": 0,
  "warnings": 0,
  "infos": 1,
  "valid": true
}
```

Сравниваются таблицы, колонки, типы, nullable, defaults, identity, PK, FK,
unique/индексы и CHECK-constraints. Имена constraints и индексов не сравниваются.
`infos` может быть больше нуля: например, диалектное CHECK-выражение Oracle и PostgreSQL
требует ручного review, но не блокирует validation.

## Read-only эндпоинт `/rows`

`GET /api/v1/migration/tables/{table}/rows` нормализует Oracle `TIMESTAMP`, `DATE`,
`CLOB` и `BLOB` в обычные Java-типы. Даты отдаются в ISO-формате, а не в виде
объекта `{"bytes": "...", "length": 11}`.
