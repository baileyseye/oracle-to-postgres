# oracle-to-postgres

[Русский](README.md) · **[English](README.en.md)**

<p align="left">
  <a href="https://github.com/baileyseye/oracle-to-postgres/actions/workflows/deploy-pages.yml"><img src="https://github.com/baileyseye/oracle-to-postgres/actions/workflows/deploy-pages.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/License-GPL--3.0-blue.svg" alt="License: GPL-3.0">
  <img src="https://img.shields.io/badge/Java-25-orange?logo=openjdk&logoColor=white" alt="Java 25">
</p>

Demo project: **two independent Spring Boot applications** with an identical layer structure and
identical business logic (CRUD over `User` and `Order`), but different DBMS: **Oracle** and **PostgreSQL**.
The fourth module is schema migration, which builds a PostgreSQL schema from Oracle. The third is
data migration, which moves data into an already prepared schema.

The point of the project is to compare how the same JPA code behaves on two dialects with fully
separated schemas, configurations and Liquibase migrations, and then perform a real transfer of
the schema and the data. There are two target modes:

- **Liquibase-owned**: the `public` schema is created by `module-postgres`;
- **schema-migration-owned**: the `auto_migration` schema is created by `module-schema-migration`.

The data migration mode is selected by the `MIGRATION_MODE` env:

- `initial-load` (**default**): migration with a stopped environment: `COPY`, preservation of
  source ids, chunked commits, no upsert and no stale logic;
- `mirror`: an alternative for mirror synchronization without downtime, driven by `migration_entity_map`,
  with upsert/adoption/stale.

> ⚠️ **This file is a project map for developers and AI agents.** If you change the structure,
> update the map in the same commit.

---

## 1. Stack

| Component | Version / decision |
|---|---|
| Java | 25 (toolchain `JavaLanguageVersion.of(25)`, set in every module) |
| Spring Boot | 4.2.0 (at the root, `apply false`; required by `barge-spring-boot-starter:1.0.0`) |
| `io.spring.dependency-management` | 1.1.7 (at the root, `apply false`) |
| Spring Framework | 7.x: Web MVC, not WebFlux; the starter is `spring-boot-starter-webmvc` (that is its name in SB4, `spring-boot-starter-web` is not used) |
| Hibernate ORM, Liquibase, Lombok | versions **from the Spring Boot BOM**, not declared explicitly in `build.gradle.kts` |
| Build | Gradle 9.8.2 (`gradle/wrapper/gradle-wrapper.properties`), Kotlin DSL |
| Migrations | Liquibase, XML changelog, starter `spring-boot-starter-liquibase` |
| Mapping | MapStruct 1.6.3 (explicit version) + `lombok-mapstruct-binding:0.2.0` |
| AOP (`module-migration`) | `org.aspectj:aspectjweaver` without a version, from the BOM |
| Data migration (`module-migration`) | `io.github.baileyseye:barge-spring-boot-starter:1.0.0`: initial-load engine (planning, COPY, retry, validation, audit) |
| Drivers | `com.oracle.database.jdbc:ojdbc17` (`runtimeOnly`); `org.postgresql:postgresql` (`implementation` in `module-migration`, `CopyManager` is required) |

---

## 2. Top-level map

```
oracle-to-postgres/
├── settings.gradle.kts          # include oracle, postgres, migration, schema-migration
├── build.gradle.kts             # только общие group/version/repositories; плагины apply false
├── gradle/wrapper/              # Gradle 9.8.2
├── docker-compose.yaml          # gvenzl/oracle-free:23-slim (1521) + postgres:17-alpine (5432)
├── module-frontend/             # standalone React 19 + Vite витрина и LIVE-панель
│
├── README.md                    # этот файл (карта проекта)
│
├── module-oracle/               # SOURCE (legacy), порт 8081, префикс /api/v1/oracle
├── module-postgres/             # TARGET (новая система), порт 8082, префикс /api/v1/postgres
├── module-migration/            # DATA MIGRATION, порт 8083, префикс /api/v1/migration
└── module-schema-migration/     # SCHEMA MIGRATION, порт 8084, префикс /api/v1/schema-migration
```

**There is no root `src/`.** Entry points live inside the modules. Don't look for
`OracleToPostgresApplication`: it was removed when the project moved to a multi-module build
(it is still listed as deleted in the git index, but there is no physical file). `HELP.md` exists at
the root; it is a Spring Initializr artifact (see section 11).

### 2.1 Semantic model: who is who

| Module | Role in the migration | Data | Port |
|---|---|---|---|
| `module-oracle` | **SOURCE**: the old system | yes: `users`, `orders` (4 rows), `insurance_program_users` (10 rows) | 8081 |
| `module-postgres` | **TARGET**: the new system, the schema is created by Liquibase | `public`; `orders` is empty before migration, `insurance_program_users` is not migrated | 8082 |
| `module-migration` | **DATA MIGRATION**: reads Oracle and writes into the already prepared PostgreSQL schema | no data of its own; requires ready tables and `migration_entity_map` | 8083 |
| `module-schema-migration` | **SCHEMA MIGRATION**: reads Oracle and creates a PostgreSQL schema from scratch | `auto_migration` | 8084 |

**Ownership policy:**

- the `public` schema belongs to Liquibase in `module-postgres`;
- the `auto_migration` schema belongs to `module-schema-migration`;
- `module-migration` **does not create** user tables and does not own the schema: it only moves data
  and works with the target schema it was pointed at through `TARGET_POSTGRES_SCHEMA`; for initial-load
  audit, the barge starter creates the service tables `migration_job`, `migration_job_table` and
  `migration_job_schema` in that schema (the base table name is configurable through
  `barge.migration.audit.table-name`);
- `module-schema-migration` additionally creates the auxiliary `migration_entity_map`, so that the data module
  can work with the new schema without Liquibase; in `module-migration`, populating this map after
  initial-load (`migration.initial-load.populate-mapping=true`) remains a module-owned step.

Direction: **Oracle → PostgreSQL**.


---

## 3. Module map (the structure is identical in both CRUD modules)

Below is the map for `module-oracle`. In `module-postgres` everything is the same, except
`oracle` → `postgres` in packages and exception class names.

```
module-oracle/
├── build.gradle.kts
└── src/main/
    ├── java/baileyseyes/oracletopostgres/oracle/
    │   │
    │   ├── OracleModuleApplication.java        ← @SpringBootApplication, main()
    │   │
    │   ├── common/exception/                   ← сквозная обработка ошибок
    │   │   ├── OracleModuleException.java      ← базовое RuntimeException модуля
    │   │   ├── UserNotFoundException.java      ← 404, пользователь не найден
    │   │   ├── DuplicateUserException.java     ← 409, конфликт username/email
    │   │   ├── OrderNotFoundException.java     ← 404, заказ не найден
    │   │   ├── DuplicateOrderException.java    ← 409, конфликт order_number
    │   │   └── OracleGlobalExceptionHandler.java ← @RestControllerAdvice, единый JSON ошибок
    │   │
    │   ├── user/                               ← вертикальный срез фичи "пользователи"
    │   │   ├── entity/UserEntity.java          ← @Entity, таблица users
    │   │   ├── repository/UserRepository.java  ← JpaRepository + existsBy*/findBy*
    │   │   ├── dto/UserRequestDto.java         ← вход, jakarta.validation
    │   │   ├── dto/UserResponseDto.java        ← выход, audit-поля
    │   │   ├── mapper/UserMapper.java          ← MapStruct, @Mapper(SPRING)
    │   │   ├── service/UserService.java        ← @Service, БЕЗ интерфейса, CRUD
    │   │   └── controller/UserController.java  ← @RestController, /api/v1/oracle
    │   │
    │   └── order/                              ← вертикальный срез фичи "заказы"
    │       ├── entity/OrderEntity.java         ← @Entity, таблица orders, @ManyToOne → users
    │       ├── entity/OrderStatus.java         ← enum NEW/PAID/SHIPPED/CANCELLED
    │       ├── repository/OrderRepository.java ← JpaRepository + findByOrderNumber
    │       ├── dto/OrderRequestDto.java        ← вход, jakarta.validation
    │       ├── dto/OrderResponseDto.java       ← выход + userId/username
    │       ├── mapper/OrderMapper.java         ← MapStruct, user → userId/username
    │       ├── service/OrderService.java       ← @Service, CRUD + проверка пользователя
    │       └── controller/OrderController.java ← @RestController, /api/v1/oracle
    │
    └── resources/
        ├── application.yaml                    ← datasource, dialect, ddl-auto=validate, liquibase
        └── db/changelog/                       ← см. раздел 6
```

### 3.1 Purpose of each file

| File | Role | When to edit |
|---|---|---|
| `XModuleApplication` | entry point, component scan from the module package | never (except new `@Enable*`) |
| `entity/UserEntity` | mapping to the `users` table; fields `id, username, email, createdAt, updatedAt` | when the schema changes (together with the migration!) |
| `repository/UserRepository` | Spring Data JPA, `Long` as PK type | for new queries |
| `dto/UserRequestDto` | POST/PUT body + validation | when the API contract changes |
| `dto/UserResponseDto` | response body | when the API contract changes |
| `mapper/UserMapper` | DTO ↔ Entity, **explicit `@Mapping` for every field** | when a field is added to a DTO/Entity |
| `service/UserService` | business logic, `@Transactional` **on methods** | for new business logic |
| `controller/UserController` | REST, Javadoc examples for Postman | for a new endpoint |
| `entity/OrderEntity` + `OrderStatus` | the `orders` table, `@ManyToOne` → `users`, enum status | when the order schema changes |
| `dto/Order*` + `mapper/OrderMapper` | order contract; `user` is expanded into `userId`/`username` | when the contract changes |
| `service/OrderService` | order CRUD + user existence check | for new order business logic |
| `controller/OrderController` | order REST, Javadoc examples | for a new order endpoint |
| `common/exception/*` | custom exceptions + `@RestControllerAdvice` | for a new error type |
| `application.yaml` | DB connection, port, Liquibase | when connection settings change |

### 3.2 Map of `module-migration` (the structure differs from the CRUD modules)

The module **does not use JPA**: only `JdbcTemplate`, `DatabaseMetaData` and two `DataSource`s.

```
module-migration/
├── build.gradle.kts
└── src/main/
    ├── java/baileyseyes/oracletopostgres/migration/
    │   │
    │   ├── MigrationModuleApplication.java      ← @SpringBootApplication + @ConfigurationPropertiesScan
    │   │
    │   ├── common/
    │   │   ├── aspect/LoggingAspect.java        ← @Aspect: контроллеры и сервисы миграции
    │   │   ├── support/
    │   │   │   ├── CheckConstraintMetadata.java  ← CHECK-constraint: имя + выражение
    │   │   │   ├── ColumnMetadata.java           ← тип, размер, nullable, default, identity
    │   │   │   ├── ForeignKeyMetadata.java       ← колонки, ссылка и ON UPDATE/DELETE
    │   │   │   ├── IndexMetadata.java            ← описание индекса: уникальность + колонки
    │   │   │   ├── IndexMetadataReader.java      ← чтение индексов через DatabaseMetaData
    │   │   │   ├── JdbcTableMetadataReader.java  ← колонки, PK и FK через DatabaseMetaData
    │   │   │   ├── MigrationEntity.java          ← тип сущности: USER / ORDER
    │   │   │   ├── PrimaryKeyMetadata.java       ← имя и состав колонок PK
    │   │   │   ├── RowValues.java                ← извлечение колонок Oracle без учёта регистра
    │   │   │   └── SourceRowMapper.java          ← Oracle row → UserRow/OrderRow вне AOP-логирования
    │   │   └── exception/
    │   │       ├── MigrationException.java      ← базовое RuntimeException модуля
    │   │       ├── TableNotFoundException.java  ← 404, таблицы нет в метаданных
    │   │       ├── SourceAccessException.java   ← 503, источник недоступен
    │   │       ├── TargetAccessException.java   ← 503, приёмник недоступен
    │   │       ├── MigrationConflictException.java ← 409, конфликт данных в приёмнике
    │   │       └── MigrationGlobalExceptionHandler.java ← @RestControllerAdvice
    │   │
    │   ├── controller/MigrationController.java  ← чтение источника + /run + /status
    │   ├── dto/
    │   │   ├── MigrationReport.java             ← режим, counts, validation, generic tables
    │   │   ├── MigrationStatus.java             ← COUNT(*) и количество управляемых строк
    │   │   ├── SchemaDiffReport.java            ← итог сравнения: errors/warnings/infos
    │   │   ├── SchemaIssue.java                 ← одно расхождение с severity
    │   │   └── TableDiff.java                   ← расхождения по одной таблице
    │   │
    │   ├── service/                             ← бизнес-логика переноса
    │   │   ├── MigrationMode.java               ← MIRROR / INITIAL_LOAD
    │   │   ├── MigrationRunService.java         ← выбор режима через @Value migration.mode
    │   │   ├── InitialLoadMigrationService.java ← адаптер barge starter: отчёт, job, populate-mapping
    │   │   ├── InitialLoadProperties.java       ← populate-mapping для последующего mirror
    │   │   ├── UserMigrationService.java        ← mirror users: keyset-чанки + stale
    │   │   ├── OrderMigrationService.java       ← mirror orders: FK через карту в PostgreSQL
    │   │   ├── MigrationOrchestrationService.java ← mirror: lock → users → orders → cleanup
    │   │   ├── MigrationJobManager.java         ← async jobs, progress, cancel
    │   │   ├── MigrationJobState.java           ← состояние async job (mirror / общий DTO)
    │   │   ├── MigrationStatisticsService.java  ← COUNT(*) в Oracle и PostgreSQL
    │   │   ├── SchemaDiffService.java           ← сравнение таблиц, колонок, PK/FK, индексов, CHECK
    │   │   ├── SchemaTypeCompatibility.java     ← Oracle→PostgreSQL type compatibility
    │   │   ├── SchemaValidationProperties.java  ← fail-on-warnings, check comparison
    │   │   ├── row/                             ← UserRow / OrderRow: одна строка чанка
    │   │   └── result/                          ← record-результаты шагов mirror
    │   │
    │   ├── source/                              ← слой доступа к источнику (Oracle)
    │   │   ├── config/
    │   │   │   ├── MigrationSourceProperties.java ← @ConfigurationProperties("migration.source")
    │   │   │   ├── SourceDataSourceProperties.java ← @ConfigurationProperties("spring.datasource")
    │   │   │   └── SourceDataSourceConfig.java  ← @Primary sourceDataSource + sourceJdbcTemplate
    │   │   ├── contract/
    │   │   │   ├── MetadataProvider.java        ← listTables, listColumns, listIndexes, qualifiedTableName
    │   │   │   └── RowReader.java               ← readRows, readRowsAfter (keyset), forEachRow
    │   │   ├── oracle/
    │   │   │   ├── OracleMetadataProvider.java  ← DatabaseMetaData + схема + wildcard-исключения
    │   │   │   └── OracleRowReader.java         ← keyset-страницы, ROWNUM, нормализация JDBC-типов
    │   │   └── service/MigrationSourceService.java ← оркестрация read-only эндпоинтов
    │   │
    │   └── target/                              ← слой записи в PostgreSQL
    │       ├── config/
    │       │   ├── MigrationTargetProperties.java ← @ConfigurationProperties("migration.target")
    │       │   └── TargetDataSourceConfig.java  ← targetDataSource, targetJdbcTemplate, targetTransactionManager
    │       └── service/
    │           ├── ChunkResult.java             ← inserted/updated одного чанка
    │           ├── PostgresChunkGateway.java    ← mirror: staging + set-based upsert/adoption/stale
    │           └── PostgresTargetGateway.java   ← метаданные, таблицы, advisory lock, счётчики
    │
    └── resources/application.yaml               ← два datasource, migration.source.*, migration.target.*, barge.migration.*
```

Initial-load (planning, reading, COPY, retry, validation, sequences, guard and audit) is performed
by `barge-spring-boot-starter`; the module keeps a thin `InitialLoadMigrationService` adapter to
its REST contract and `populate-mapping` for `migration_entity_map`.

**Key idea behind extending the source:** the controller depends **only** on `MetadataProvider` / `RowReader`.
A new source DBMS = a new `source/<db>/` package with two implementations; the controller and the service stay unchanged.

**Read request flow:**

```
HTTP
 ▼
MigrationController              /api/v1/migration
 ▼
MigrationSourceService           row-limit из MigrationSourceProperties
 ▼
MetadataProvider / RowReader     ← интерфейсы-контракты
 ▼
OracleMetadataProvider           DatabaseMetaData + схема источника
OracleRowReader                  SELECT * FROM "SCHEMA"."TABLE" WHERE ROWNUM <= ?
 ▼
Oracle (SOURCE)
```

**Mirror migration flow:**

```
POST /api/v1/migration/run
 ▼
MigrationController
 ▼
MigrationOrchestrationService    @Transactional("targetTransactionManager")
 ├─ advisory xact lock           защита от параллельных запусков
 ├─ runId = txid_current()       идентификатор запуска для last_seen_run
 ├─ UserMigrationService         keyset-страницы users по id
 │    ├─ OracleRowReader         WHERE id > ? ORDER BY id, ROWNUM <= chunk-size
 │    ├─ temp staging users      batch INSERT только текущего чанка
 │    └─ set-based SQL           update mapped / adopt by username / insert new / mark seen
 ├─ OrderMigrationService        keyset-страницы orders по id
 │    ├─ temp staging orders     batch INSERT только текущего чанка
 │    └─ set-based SQL           user_id через join с migration_entity_map
 └─ UserMigrationService         DELETE ... WHERE last_seen_run <> runId
 ▼
PostgresChunkGateway             память ограничена одним чанком
```

**Memory:** the source is read page by page (`migration.source.chunk-size`, 5000 by default),
and each page goes straight into PostgreSQL. There are no maps covering the whole table in Java; the
`source_id → target_id` matching, adoption by `username`/`order_number` and the search for stale rows are
done by SQL in the target. That is why the heap does not depend on the number of records in Oracle.

**Mirroring:** for every entity type the `source_id → target_id` correspondence is stored
in the `migration_entity_map` table (created by Liquibase of the `module-postgres` module). The
`last_seen_run` column records that a row was seen in the current run. Therefore:

- when `username` or `order_number` changes, **the same** target row is updated;
- rows deleted from Oracle are deleted from PostgreSQL;
- orders are deleted before users, so that the FK is not violated;
- native PostgreSQL rows that do not exist in Oracle (for example, `postgres_admin`/`postgres_reader`)
  have no entry in `migration_entity_map` and are left untouched.

**Idempotency:** a repeated `/run` updates the managed rows and does not create duplicates.
In mirror mode the source Oracle ids are not copied into PostgreSQL: they are stored only
in `migration_entity_map`. All target writes happen in a single transaction: an error
at any step rolls back the entire transfer. A parallel `/run` is rejected by the advisory lock (409).

**Initial-load flow (`MIGRATION_MODE=initial-load`):**

```
POST /api/v1/migration/run
 ▼
MigrationController
 ▼
MigrationRunService              @Value("${migration.mode}")
 ▼
InitialLoadMigrationService      адаптер к DTO модуля + populate-mapping
 ▼
MigrationRunner (barge-spring-boot-starter)
 ├─ advisory lock (session-level, ключ 7346287123456789)
 ├─ OracleSourceGuard           v$session idle-check + SCN (повторная проверка после validation)
 ├─ TablePlanner                metadata Oracle/target, типы, FK-порядок, strict coverage
 ├─ pre-load.sql                опционально снять unique/FK
 ├─ truncate-before-load / resume (reload-non-resumable-tables)
 ├─ users, orders, generic      keyset/range чанки → COPY (id сохраняется)
 ├─ restartSequences + ANALYZE  identity/sequence и статистика
 ├─ post-load.sql               вернуть unique/FK
 └─ validation                  агрегаты, SHA-256 checksums, sequences; audit migration_job
 ▼
PostgresTargetWriter / OracleRowReader / MigrationAuditRepository стартера
```

`initial-load` does not use upsert, adoption or stale logic: the target must be empty,
cleared via `truncate-before-load=true`, or the load must continue with `resume-enabled=true`.
Every chunk is committed separately, so a crash does not roll back the data already loaded, and
a retry continues from `MAX(pk)`. The plan is strict: a missing target table/column, an
unsupported type, a narrowing type mapping or an empty include-list is a planning error, not a
silent skip.

`MAX(pk)` is a checkpoint **inside a single initial-load**, not a requirement to keep the target
empty all the time. After a successful load the target is full and the application works with it.
It only has to be empty before the first load run (or it is cleared explicitly via
`truncate-before-load=true`). If the load crashed halfway through, `MAX(pk)` shows how far it got,
and `resume-enabled=true` continues from that point; for tables without a single numeric PK,
resume uses `reload-non-resumable-tables`.

Before loading, the starter checks that Oracle has no active sessions in the source schema
(`source-guard.require-idle`) and captures the SCN (`source-guard.capture-scn`); an SCN change
during the load is fatal by default (`source-guard.fail-on-scn-change=true`). After loading,
validation runs: counts, aggregates, SHA-256 multiset checksums and sequences. On a mismatch the
job becomes `FAILED`, and the application must not be opened. Job audit is written to
`migration_job`, `migration_job_table` and `migration_job_schema` in the target schema.

**Generic tables:** `barge.migration.include-tables` sets the allow-list of source tables
(in the demo: `users`, `orders`, `insurance_program_users`; empty = all except system tables and
`exclude-tables`). Columns are matched by name; `table-mapping` and `column-mapping` allow
renaming a table/column. For a single numeric PK, keyset, range parallelism and resume by
`MAX(pk)` are used; the remaining tables are streamed without resume. The materialized LOB page
budget is limited by `max-lob-page-bytes` (64 MiB by default, `0` disables it), and `chunk-size`
sets the chunk size. COPY chunks are retried on transient SQLState 08/40/53 with exponential
backoff and jitter; keyset chunks are reconciled against the target before a retry.

An additional module step: with `migration.initial-load.populate-mapping=true`, after a successful
load and validation `migration_entity_map` is populated as `source_id = target_id` (with
`truncate-before-load=true` the map is cleared first).

**SQL injection protection:** a table name coming from a path parameter goes through
`qualifiedTableName()`, which matches it against the list from `DatabaseMetaData`, adds the schema
and escapes the identifiers. On a miss `TableNotFoundException` (404) and a `WARN` in the log.
Target table names are hard-coded, the schema comes from the configuration and is escaped.

**Logging layers:** `LoggingAspect` covers the `controller..*`, `source.service..*`
and `service..*` pointcuts. `INFO` logs successful completion with a duration, `DEBUG` only argument
and result types (no values, so that personal data never reaches the log), `WARN` logs exceptions.

### 3.3 Map of `module-schema-migration`

The module **does not use JPA or Liquibase**: it reads Oracle through JDBC, generates PostgreSQL DDL
and applies it via `JdbcTemplate` in a target transaction.

```
module-schema-migration/
└── src/main/
    ├── java/baileyseyes/oracletopostgres/schema/
    │   ├── SchemaMigrationModuleApplication.java
    │   ├── common/exception/                 ← 503 source/target, 500 schema error
    │   ├── controller/SchemaMigrationController.java
    │   ├── dto/
    │   │   ├── SchemaMigrationPlan.java      ← DDL + warnings + unsupported
    │   │   ├── SchemaMigrationReport.java    ← результат apply
    │   │   ├── SchemaMigrationStatus.java    ← target tables/columns
    │   │   └── SchemaDdlStatement.java
    │   ├── model/                            ← Oracle table/column/PK/FK/index/check/sequence
    │   ├── source/
    │   │   ├── config/                       ← Oracle DataSource
    │   │   └── oracle/OracleSchemaReader.java
    │   ├── generator/
    │   │   ├── PostgresTypeMapper.java       ← Oracle→PostgreSQL types/defaults
    │   │   └── PostgresDdlGenerator.java     ← CREATE/ALTER/INDEX/COMMENT DDL
    │   ├── target/
    │   │   ├── config/                       ← PostgreSQL DataSource + transaction manager
    │   │   └── service/                      ← target snapshot + DDL applier
    │   └── service/SchemaMigrationService.java
    └── resources/application.yaml            ← port 8084, target schema auto_migration
```

**Schema migration flow:**

```
GET  /preview → OracleSchemaReader → PostgresDdlGenerator → SchemaMigrationPlan (DDL, без apply)
POST /apply   → preview → PostgresSchemaApplier → DDL в одной target-транзакции
GET  /status  → source schema vs target snapshot → missing tables/columns
```

**What is migrated automatically:** tables, columns, types, defaults, identity, PK, unique,
FK, ordinary indexes, CHECK constraints (simple expressions), comments and user-defined sequences.
For sequences, Oracle `LAST_NUMBER` is used as `START WITH`.

**Fidelity warnings:** `NUMBER(1) → BOOLEAN`, BYTE semantics of `VARCHAR2/CHAR`, loss of
timezone semantics for `TIMESTAMP WITH LOCAL TIME ZONE`, timestamp precision beyond 6,
`LONG/INTERVAL/JSON`, as well as Oracle-specific CHECK/default expressions. Such places
end up in warnings and require review instead of being migrated silently.

**What is not migrated automatically and ends up in `unsupportedObjects`/warnings:** views, triggers,
PL/SQL (procedures/functions/packages/types), synonyms, grants/roles, partitioning, tablespaces.
For production these objects need a separate decision or a manual review.

**Drift:** for tables that already exist, the module only adds missing columns (nullable)
and does not change types/constraints automatically. The remaining drift has to be handled manually after
`GET /status`/the schema validator.

---

## 4. Request flow (end-to-end slice)

```
HTTP
 │
 ▼
UserController            @RestController, @RequestMapping("/api/v1/oracle")
 │  @Valid @RequestBody UserRequestDto        ← jakarta.validation
 ▼
UserService               @Service, @Transactional на методах
 │  ├─ validateUnique()   → DuplicateUserException (409)
 │  └─ findEntity()       → UserNotFoundException (404)
 ▼
UserMapper (MapStruct)    toEntity / toResponseDto, реализация генерируется в build/generated
 ▼
UserRepository            JpaRepository<UserEntity, Long>
 ▼
Hibernate (OracleDialect / PostgreSQLDialect)
 ▼
Oracle / PostgreSQL       схема создаётся ТОЛЬКО Liquibase, ddl-auto=validate
```

The order slice is built the same way: `OrderController → OrderService → OrderMapper → OrderRepository`,
plus a check that the user exists (`UserNotFoundException`, 404) and that
`order_number` is unique (`DuplicateOrderException`, 409).

`XGlobalExceptionHandler` intercepts errors and returns JSON:

```json
{
  "timestamp": "2026-11-02T19:30:00",
  "status": 404,
  "error": "Not Found",
  "message": "Пользователь с идентификатором 5 не найден"
}
```

For validation errors an `errors: { "поле": "сообщение" }` block is added and the status is 400.

---

## 5. REST API

### 5.1 CRUD modules (`module-oracle` / `module-postgres`)

Both modules expose the same set of endpoints. Only the prefix and the port differ.

| Method | Oracle (8081) | PostgreSQL (8082) | Success |
|---|---|---|---|
| POST | `/api/v1/oracle/users` | `/api/v1/postgres/users` | 201 + body |
| GET | `/api/v1/oracle/users/{id}` | `/api/v1/postgres/users/{id}` | 200 / 404 |
| GET | `/api/v1/oracle/get-users` | `/api/v1/postgres/get-users` | 200 + `Page` |
| PUT | `/api/v1/oracle/users/{id}` | `/api/v1/postgres/users/{id}` | 200 / 404 / 409 |
| DELETE | `/api/v1/oracle/users/{id}` | `/api/v1/postgres/users/{id}` | 204 / 404 |

`get-users` supports `page`, `size`, `sort` (`size=20`, `sort=id` by default).

Orders (`orders`) repeat the same set of operations. The response contains the owner's `userId` and `username`.

| Method | Oracle (8081) | PostgreSQL (8082) | Success |
|---|---|---|---|
| POST | `/api/v1/oracle/orders` | `/api/v1/postgres/orders` | 201 + body |
| GET | `/api/v1/oracle/orders/{id}` | `/api/v1/postgres/orders/{id}` | 200 / 404 |
| GET | `/api/v1/oracle/get-orders` | `/api/v1/postgres/get-orders` | 200 + `Page` |
| PUT | `/api/v1/oracle/orders/{id}` | `/api/v1/postgres/orders/{id}` | 200 / 404 / 409 |
| DELETE | `/api/v1/oracle/orders/{id}` | `/api/v1/postgres/orders/{id}` | 204 / 404 |

`get-orders` additionally accepts `userId` to filter by owner.

```bash
# создание пользователя
curl -X POST http://localhost:8081/api/v1/oracle/users \
  -H "Content-Type: application/json" \
  -d '{"username":"ivan_petrov","email":"ivan.petrov@example.com"}'

# список с пагинацией
curl "http://localhost:8082/api/v1/postgres/get-users?page=0&size=20&sort=id,desc"

# обновление
curl -X PUT http://localhost:8081/api/v1/oracle/users/1 \
  -H "Content-Type: application/json" \
  -d '{"username":"ivan_updated","email":"ivan.updated@example.com"}'

# удаление
curl -X DELETE http://localhost:8082/api/v1/postgres/users/1

# создание заказа
curl -X POST http://localhost:8081/api/v1/oracle/orders \
  -H "Content-Type: application/json" \
  -d '{"userId":1,"orderNumber":"ORD-ORACLE-2001","amount":1499.90,"status":"NEW"}'

# заказы пользователя
curl "http://localhost:8082/api/v1/postgres/get-orders?userId=3&page=0&size=20&sort=id,desc"
```

### 5.2 Migration service (`module-migration`, port 8083)

Reads the Oracle source and writes into the PostgreSQL target. Prefix `/api/v1/migration`.

| Method | Path | Output |
|---|---|---|
| GET | `/api/v1/migration/tables` | `String[]`: tables of the source schema (system and Liquibase tables excluded) |
| GET | `/api/v1/migration/tables/{tableName}/columns` | `String[]`: table columns from `DatabaseMetaData` |
| GET | `/api/v1/migration/tables/{tableName}/rows` | `List<Map<String,Object>>`: `SELECT *` with a limit from the config |
| POST | `/api/v1/migration/run` | synchronous `MigrationReport` |
| POST | `/api/v1/migration/run/async` | `202 + MigrationJobResponse`: background run |
| GET | `/api/v1/migration/run/{jobId}` | `MigrationJobResponse`: status, progress, report |
| POST | `/api/v1/migration/run/{jobId}/cancel` | cancels initial-load between chunks |
| GET | `/api/v1/migration/status` | `MigrationStatus`: `COUNT(*)` and the number of managed rows |
| GET | `/api/v1/migration/schema/diff` | `SchemaDiffReport`: tables, columns, types, PK/FK, indexes, CHECK |

```bash
# 1. список таблиц источника
curl "http://localhost:8083/api/v1/migration/tables"

# 2. колонки конкретной таблицы
curl "http://localhost:8083/api/v1/migration/tables/insurance_program_users/columns"

# 3. первые N строк (N = migration.source.row-limit, по умолчанию 100)
curl "http://localhost:8083/api/v1/migration/tables/insurance_program_users/rows"

# 4. сравнить количество строк до миграции
curl "http://localhost:8083/api/v1/migration/status"

# 5. сравнить схему Oracle и PostgreSQL
curl "http://localhost:8083/api/v1/migration/schema/diff"

# 6. запустить перенос в режиме из MIGRATION_MODE (по умолчанию initial-load)
curl -X POST "http://localhost:8083/api/v1/migration/run"

# 7. миграция с остановкой окружения
MIGRATION_MODE=initial-load \
  MIGRATION_INITIAL_LOAD_TRUNCATE_TARGET=true \
  java -jar module-migration/build/libs/module-migration-0.0.1-SNAPSHOT.jar
curl -X POST "http://localhost:8083/api/v1/migration/run"

# 8. альтернатива без остановки: зеркальная синхронизация
MIGRATION_MODE=mirror java -jar module-migration/build/libs/module-migration-0.0.1-SNAPSHOT.jar
curl -X POST "http://localhost:8083/api/v1/migration/run"

# 9. длинная initial-load через async job
curl -X POST "http://localhost:8083/api/v1/migration/run/async"
curl "http://localhost:8083/api/v1/migration/run/{jobId}"
curl -X POST "http://localhost:8083/api/v1/migration/run/{jobId}/cancel"
```

`mode` in the response shows the mode actually selected (`MIRROR` or `INITIAL_LOAD`).
`MIGRATION_MODE` is read when the application starts; an invalid value stops the startup
with a clear error.

For initial-load, async job history is stored in the starter's audit tables (`migration_job`,
`migration_job_table`, `migration_job_schema`), so `GET /run/{jobId}` finds a job even after a
restart; an interrupted load is continued with a new run using `MIGRATION_INITIAL_LOAD_RESUME=true`.
Only one active initial-load job is allowed per process: a second start gets `409` (plus the
starter's PostgreSQL advisory lock). Mirror jobs still live only in process memory.

`MigrationJobResponse` contains `phase`, `table`, `lastId`, `rowsLoaded` (total),
`sourceMaxId`, `sourceScn`, `sourceIdle`, `tablesTotal`, `tablesCompleted`,
`rowsPerSecond`, `etaSeconds`, the final `report` and `error`. For initial-load, some progress
fields (`lastId`, `sourceMaxId`, `sourceIdle`, `etaSeconds`) may be `null`: the starter reports
table progress and `rowsLoaded`. `MigrationReport.tables` lists the generic tables and the number
of loaded rows.

`GET /schema/diff` reads `DatabaseMetaData` from Oracle and PostgreSQL and compares:

- the presence of tables and columns;
- type compatibility, taking Oracle→PostgreSQL conversions into account;
- `nullable`, default values and identity/auto-increment;
- the primary key by column composition;
- the foreign key by columns, referenced table and `ON UPDATE` / `ON DELETE` rules;
- unique and ordinary indexes by column composition and uniqueness;
- CHECK constraints (dialect expressions require manual review).

Constraint and index names are not compared: they differ between Oracle and PostgreSQL.
Extra objects in the target are not treated as an error.

The report has three levels:

- `ERROR`: validation does not pass;
- `WARNING`: needs attention, but does not block validation;
- `INFO`: material for manual review, for example a difference in the CHECK expression text.

`valid=true` means there are no `ERROR`s. The behaviour can be tightened:

```yaml
migration.schema.validation.fail-on-warnings: true
migration.schema.validation.compare-check-constraints: true
```

Limitations: the validator does not generate DDL, does not check views/sequences/PLSQL and does not replace
a manual review of dialect CHECK expressions.

The startup order depends on ownership:

- **Liquibase-owned `public`:** first `module-oracle` and `module-postgres` (Liquibase creates
  `users`, `orders`, `insurance_program_users` and `migration_entity_map`), then `module-migration`.
- **schema-migration-owned `auto_migration`:** first `module-oracle`, then
  `module-schema-migration` and `POST /apply`; `module-postgres` is not needed. After that
  `module-migration` is started with `TARGET_POSTGRES_SCHEMA=auto_migration` and performs `POST /run`.

`POST /run` requires that the `users`, `orders` and `migration_entity_map` tables already exist
in the selected target schema; otherwise `503` is returned, and the exact reason will be in the `module-migration` log.

`/run` inserts and updates rows, and also deletes from PostgreSQL the managed rows
that have disappeared from Oracle. Native PostgreSQL rows without an entry in `migration_entity_map`
are preserved.

Response codes: `200` success; `404` the table is not in the source metadata;
`409` data conflict in the target (uniqueness, FK, check constraint);
`503` the source, the target or the auxiliary schema is unavailable (network, credentials, the DBMS is down,
`module-postgres` has not created the tables yet).

### 5.3 Schema migration service (`module-schema-migration`, port 8084)

Creates a PostgreSQL schema from the Oracle schema. The target schema is `auto_migration` by default.

| Method | Path | Output |
|---|---|---|
| GET | `/api/v1/schema-migration/preview` | `SchemaMigrationPlan`: DDL, warnings, unsupported |
| POST | `/api/v1/schema-migration/apply` | `SchemaMigrationReport`: how many statements were applied |
| GET | `/api/v1/schema-migration/status` | `SchemaMigrationStatus`: target tables/columns |

```bash
# 1. Посмотреть DDL, ничего не применяя
curl "http://localhost:8084/api/v1/schema-migration/preview"

# 2. Создать схему auto_migration
curl -X POST "http://localhost:8084/api/v1/schema-migration/apply"

# 3. Проверить, что все таблицы/колонки созданы
curl "http://localhost:8084/api/v1/schema-migration/status"
```

Example of a complete "schema + data" scenario:

```bash
# 1. Создать схему из Oracle
curl -X POST "http://localhost:8084/api/v1/schema-migration/apply"

# 2. Запустить module-migration с TARGET_POSTGRES_SCHEMA=auto_migration
#    (через IDE env или переменную окружения), затем:
curl -X POST "http://localhost:8083/api/v1/migration/run"
```

---

## 6. Liquibase migration map

The directory layout is the same in both modules; only the SQL inside the migration files differs.

```
src/main/resources/db/changelog/
├── database-changelog-master.xml              ← ЕДИНСТВЕННАЯ точка входа для Spring Boot
│                                                 (spring.liquibase.change-log)
├── ddl/
│   ├── changelog-ddl-cumulative.xml           ← агрегатор всех версий DDL
│   └── 202611/
│       ├── 202611-changelog-ddl.xml           ← агрегатор файлов версии
│       ├── create-users-table.xml             ← CREATE TABLE users
│       ├── create-orders-table.xml            ← CREATE TABLE orders + FK на users
│       ├── create-insurance-program-users-table.xml  ← CREATE TABLE insurance_program_users
│       ├── create-migration-entity-map-table.xml    ← карта source id → target id (только TARGET)
│       └── add-migration-entity-map-last-seen-run.xml ← last_seen_run для stale-строк
└── dml/
    ├── changelog-dml-cumulative.xml           ← агрегатор всех версий DML
    └── 202611/
        ├── 202611-changelog-dml.xml           ← агрегатор файлов версии
        ├── insert-initial-users.xml           ← тестовые строки users
        ├── insert-orders.xml                  ← 4 заказа (только Oracle, SOURCE)
        └── insert-insurance-program-users.xml ← 10 строк (только Oracle, SOURCE)
```

Chain of includes (order = application order):

```
database-changelog-master.xml
 ├─ /db/changelog/ddl/changelog-ddl-cumulative.xml        абсолютный classpath-путь
 │    └─ /db/changelog/ddl/202611/202611-changelog-ddl.xml
 │         ├─ create-users-table.xml                      relativeToChangelogFile="true"
 │         ├─ create-orders-table.xml
 │         ├─ create-insurance-program-users-table.xml
 │         └─ create-migration-entity-map-table.xml       только в module-postgres
 └─ /db/changelog/dml/changelog-dml-cumulative.xml        DML строго после DDL
      └─ /db/changelog/dml/202611/202611-changelog-dml.xml
           ├─ insert-initial-users.xml
           ├─ insert-orders.xml
           └─ insert-insurance-program-users.xml
```

### 6.1 The `users` table and dialect differences

| Column | Oracle | PostgreSQL |
|---|---|---|
| `id` | `NUMBER(19,0) GENERATED BY DEFAULT AS IDENTITY` | `BIGINT GENERATED BY DEFAULT AS IDENTITY` |
| `username` | `VARCHAR2(100) NOT NULL` | `VARCHAR(100) NOT NULL` |
| `email` | `VARCHAR2(255) NOT NULL` | `VARCHAR(255) NOT NULL` |
| `created_at` | `TIMESTAMP NOT NULL` | `TIMESTAMP NOT NULL` |
| `updated_at` | `TIMESTAMP NOT NULL` | `TIMESTAMP NOT NULL` |
| unique | `uk_users_username`, `uk_users_email` | the same names |

In the DML: Oracle uses `LOCALTIMESTAMP`, PostgreSQL uses `CURRENT_TIMESTAMP`.
Initial data: `oracle_admin` / `oracle_reader` and `postgres_admin` / `postgres_reader`.

### 6.1.1 The `insurance_program_users` table: a demo read object

| Column | Oracle (SOURCE) | PostgreSQL (TARGET) | Note |
|---|---|---|---|
| `id` | `NUMBER(19,0) ... AS IDENTITY` | `BIGINT ... AS IDENTITY` | PK added for stable row identification |
| `name` | `VARCHAR2(255) NOT NULL` | `VARCHAR(255) NOT NULL` | |
| `membership` | `NUMBER(10,0) NOT NULL` | `INTEGER NOT NULL` | |
| `extra_opts` | `NUMBER(1,0) DEFAULT 0 NOT NULL` | `BOOLEAN DEFAULT FALSE NOT NULL` | Oracle has no table-level BOOLEAN |
| `created` | `TIMESTAMP DEFAULT LOCALTIMESTAMP NOT NULL` | `TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL` | |

The 10-row seed exists **only in Oracle** (`insert-insurance-program-users.xml`). In PostgreSQL the table
is created empty. This table is currently **not migrated** by `module-migration`: it remains
a demo read object.

### 6.1.2 The `orders` table

| Column | Oracle (SOURCE) | PostgreSQL (TARGET) | Note |
|---|---|---|---|
| `id` | `NUMBER(19,0) GENERATED BY DEFAULT AS IDENTITY` | `BIGINT GENERATED BY DEFAULT AS IDENTITY` | PK |
| `user_id` | `NUMBER(19,0) NOT NULL` | `BIGINT NOT NULL` | FK `fk_orders_user` → `users.id` |
| `order_number` | `VARCHAR2(50) NOT NULL` | `VARCHAR(50) NOT NULL` | unique `uk_orders_order_number` |
| `amount` | `NUMBER(12,2) NOT NULL` | `NUMERIC(12,2) NOT NULL` | order amount |
| `status` | `VARCHAR2(20) DEFAULT 'NEW' NOT NULL` | `VARCHAR(20) DEFAULT 'NEW' NOT NULL` | `ck_orders_status`: NEW/PAID/SHIPPED/CANCELLED |
| `created_at` | `TIMESTAMP DEFAULT LOCALTIMESTAMP NOT NULL` | `TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL` | |

The 4-order seed exists **only in Oracle** (`insert-orders.xml`, bound to `oracle_admin` and `oracle_reader`).
In PostgreSQL the table is created empty; the rows appear after `POST /api/v1/migration/run`.
During the migration `user_id` is not copied directly: the source user id is replaced with the target
one using the `migration_entity_map` map; orders deleted from Oracle are also deleted from PostgreSQL.

### 6.1.3 The `migration_entity_map` table: the auxiliary map of the mirror

Created **only in PostgreSQL** by the `module-postgres` module:

| Column | Type | Purpose |
|---|---|---|
| `entity_type` | `VARCHAR(20)` | `USER` or `ORDER` |
| `source_id` | `BIGINT` | id of the row in Oracle |
| `target_id` | `BIGINT` | id of the corresponding row in PostgreSQL |
| `source_key` | `VARCHAR(255)` | the last known `username` / `order_number` |
| `last_seen_run` | `BIGINT` | XID of the run in which the source id was seen; stale rows have a different value |
| `updated_at` | `TIMESTAMP` | time of the last synchronization |

PK: `(entity_type, source_id)`, uniqueness: `(entity_type, target_id)`.
The `last_seen_run` column is added by a separate changeSet; for `auto_migration` it is created by
the schema migrator (including `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` for a table that already exists).
The table is not a domain table of the CRUD modules, so there is no copy of it in Oracle.

### 6.2 How to add a migration

1. Determine the month → `YYYYMM` folder in `ddl/` and/or `dml/`.
2. Create the `YYYYMM-changelog-ddl.xml` aggregator (if the folder does not exist yet) and include it
   in `changelog-ddl-cumulative.xml` with an absolute path.
3. Create the migration file (kebab-case: `create-*`, `add-*`, `update-*`, `insert-*`).
4. Include it **at the end** of the `<include>` list in the version aggregator.
5. `<changeSet author="FStavcev" id="unique-name">` + `<sql>` + **mandatory `<rollback>`**.
6. Repeat for the second module: the SQL will differ by dialect.
   The exception is the migrator's auxiliary tables (`migration_entity_map`): they exist only
   in the PostgreSQL target.

Never edit changeSets that have already been applied, and never change their `id`/`author`.

---

## 7. Configuration

`module-oracle/src/main/resources/application.yaml`

```yaml
spring.datasource.url:      jdbc:oracle:thin:@//localhost:1521/FREEPDB1
spring.jpa.hibernate.ddl-auto: validate
spring.jpa.properties.hibernate.jdbc.fetch_size: 100
spring.liquibase.change-log: classpath:/db/changelog/database-changelog-master.xml
server.port: 8081
```

`module-postgres/src/main/resources/application.yaml`

```yaml
spring.datasource.url:      jdbc:postgresql://localhost:5432/oracletopostgres
spring.jpa.hibernate.ddl-auto: validate
spring.jpa.properties.hibernate.jdbc.fetch_size: 100
spring.liquibase.change-log: classpath:/db/changelog/database-changelog-master.xml
server.port: 8082
```

`module-migration/src/main/resources/application.yaml`: no JPA, two JDBC connections and HikariCP;
initial-load is configured through `barge.migration.*`, module data through `migration.*`

```yaml
spring.datasource.url:      jdbc:oracle:thin:@//localhost:1521/FREEPDB1
spring.datasource.hikari.pool-name: migration-source-hikari
spring.datasource.hikari.connection-test-query: SELECT 1 FROM DUAL
migration.mode: ${MIGRATION_MODE:initial-load}  # alternative: mirror, synchronization without downtime
migration.initial-load.populate-mapping: ${MIGRATION_INITIAL_LOAD_POPULATE_MAPPING:false}
migration.source.row-limit: 100
migration.source.chunk-size: 5000
migration.source.fetch-size: 1000
migration.source.excluded-tables:
  - DATABASECHANGELOG
  - DATABASECHANGELOGLOCK
  - AQ$_*
  - HELP
  - MVIEW$_*
  - OL$*
  - REDO_*
  - SCHEDULER_*
  - SQLPLUS_PRODUCT_PROFILE

migration.schema.validation.fail-on-warnings: false
migration.schema.validation.compare-check-constraints: true

migration.target.url:       jdbc:postgresql://localhost:5432/oracletopostgres
migration.target.schema:    public   # or auto_migration
migration.target.hikari.pool-name: migration-target-hikari
migration.target.hikari.connection-test-query: SELECT 1
migration.target.rewrite-batched-inserts: true

barge.migration:
  chunk-size: 50000                        # env MIGRATION_INITIAL_LOAD_CHUNK_SIZE
  fetch-size: 1000                         # env MIGRATION_SOURCE_FETCH_SIZE
  parallelism: 1
  table-parallelism: 1
  range-parallelism: 4                     # env MIGRATION_INITIAL_LOAD_WORKERS
  max-lob-page-bytes: 67108864             # env MIGRATION_INITIAL_LOAD_MAX_LOB_PAGE_BYTES
  include-tables: [users, orders, insurance_program_users]
  exclude-tables: []
  table-mapping: {}
  column-mapping: {}
  truncate-before-load: ${MIGRATION_INITIAL_LOAD_TRUNCATE_TARGET:true}
  resume-enabled: ${MIGRATION_INITIAL_LOAD_RESUME:false}
  reload-non-resumable-tables: false
  validate-after-load: ${MIGRATION_INITIAL_LOAD_VALIDATE:true}
  validate-checksums: ${MIGRATION_INITIAL_LOAD_VALIDATE_CHECKSUMS:true}
  validate-sequences: true
  validate-distinct-counts: true
  fail-on-validation-mismatch: true
  analyze-after-load: ${MIGRATION_INITIAL_LOAD_ANALYZE:true}
  vacuum-after-load: ${MIGRATION_INITIAL_LOAD_VACUUM:false}
  pre-load-sql: ${MIGRATION_INITIAL_LOAD_PRE_LOAD_SQL:}
  post-load-sql: ${MIGRATION_INITIAL_LOAD_POST_LOAD_SQL:}
  failure-sql: ${MIGRATION_INITIAL_LOAD_FAILURE_SQL:}
  source-guard:
    enabled: ${MIGRATION_INITIAL_LOAD_SOURCE_GUARD_ENABLED:true}
    require-idle: ${MIGRATION_INITIAL_LOAD_REQUIRE_SOURCE_IDLE:true}
    capture-scn: ${MIGRATION_INITIAL_LOAD_CAPTURE_SOURCE_SCN:true}
    fail-on-scn-change: ${MIGRATION_INITIAL_LOAD_FAIL_ON_SCN_CHANGE:true}
    require-scn: ${MIGRATION_INITIAL_LOAD_REQUIRE_SCN:false}
  retry:
    max-attempts: ${MIGRATION_INITIAL_LOAD_RETRY_MAX_ATTEMPTS:3}
    initial-backoff: ${MIGRATION_INITIAL_LOAD_RETRY_INITIAL_BACKOFF:500ms}
    max-backoff: ${MIGRATION_INITIAL_LOAD_RETRY_MAX_BACKOFF:5s}
  source:
    url: ${SOURCE_ORACLE_URL:jdbc:oracle:thin:@//localhost:1521/FREEPDB1}
    username: ${SOURCE_ORACLE_USERNAME:system}
    password: ${SOURCE_ORACLE_PASSWORD:oracle}
    schema: ${SOURCE_ORACLE_SCHEMA:}
    max-pool-size: 10
    min-idle: 2
  target:
    datasource-bean-name: targetDataSource
    schema: ${TARGET_POSTGRES_SCHEMA:public}
    max-pool-size: 10
    min-idle: 2
  audit:
    table-name: migration_job
    recover-stale-jobs: true
    stale-after: 24h
    heartbeat-interval: 30s
  bootstrap:
    enabled: true
  lock:
    enabled: true
server.port: 8083
```

`migration.source.chunk-size` sets the size of the keyset page in mirror mode and, accordingly,
the upper memory bound per chunk. `barge.migration.chunk-size` is the COPY chunk size of the
initial-load mode (50,000 by default). `row-limit` applies only to the preview endpoint
`/tables/{name}/rows`. In `barge.migration.source`, the URL/credentials are duplicated for
starter configuration validation, but the connection pool is reused: `SourceDataSourceConfig`
exposes the existing `sourceDataSource` under the name `oracleSourceDataSource`, and the target
is reused through `barge.migration.target.datasource-bean-name=targetDataSource`. Therefore
`migration.target.schema` and `barge.migration.target.schema` must point to the same schema.

Initial-load env switches: `MIGRATION_INITIAL_LOAD_CHUNK_SIZE`,
`MIGRATION_INITIAL_LOAD_TRUNCATE_TARGET`, `MIGRATION_INITIAL_LOAD_RESUME`,
`MIGRATION_INITIAL_LOAD_POPULATE_MAPPING`, `MIGRATION_INITIAL_LOAD_VALIDATE`,
`MIGRATION_INITIAL_LOAD_VALIDATE_CHECKSUMS`, `MIGRATION_INITIAL_LOAD_REQUIRE_SOURCE_IDLE`,
`MIGRATION_INITIAL_LOAD_CAPTURE_SOURCE_SCN`, `MIGRATION_INITIAL_LOAD_FAIL_ON_SCN_CHANGE`,
`MIGRATION_INITIAL_LOAD_ANALYZE`, `MIGRATION_INITIAL_LOAD_VACUUM`,
`MIGRATION_INITIAL_LOAD_WORKERS`, `MIGRATION_INITIAL_LOAD_MAX_LOB_PAGE_BYTES`,
`MIGRATION_INITIAL_LOAD_PRE_LOAD_SQL`, `MIGRATION_INITIAL_LOAD_POST_LOAD_SQL`,
`MIGRATION_INITIAL_LOAD_FAILURE_SQL`, `MIGRATION_INITIAL_LOAD_RETRY_MAX_ATTEMPTS`,
`MIGRATION_INITIAL_LOAD_RETRY_INITIAL_BACKOFF`, `MIGRATION_INITIAL_LOAD_RETRY_MAX_BACKOFF`.
The starter's standard `BARGE_MIGRATION_*` env names also work when the corresponding YAML
expression is not explicitly overridden.

`include-tables` lists `users`, `orders` and `insurance_program_users` by default. In production
it is better to list the tables explicitly: an empty list means all source tables except system
tables and `exclude-tables`, which on an Oracle system schema can be unexpectedly many; an unknown
name in `include-tables` is now a planning error.

`range-parallelism` (env `MIGRATION_INITIAL_LOAD_WORKERS`) sets the number of parallel ranges per
table. It needs headroom in the source/target Hikari pools (the YAML sets both pools to 10). With
`1`, loading is strictly sequential. Parallel ranges use the `MIN/MAX` key range and a checkpoint;
a separate range table is not needed. `max-lob-page-bytes` limits the memory for one materialized
LOB page during range loading.

If `mirror` is planned after the cutover, enable `populate-mapping=true` and do it in the same
window: the set-based `source_id = target_id` for users/orders is noticeably cheaper than the
first mirror run, which updates every row and builds the mapping through adoption. If mirror is
not needed, leave it `false`: that saves writing the mapping for 100–200 million rows. With
`truncate-before-load=true`, the `populate-mapping` step clears `migration_entity_map` before
populating; the starter itself truncates only the tables from the plan.

For `public` there are already safe example scripts:
`classpath:initial-load/public-pre-load.sql`: drops unique/FK before COPY;
`classpath:initial-load/public-post-load.sql`: restores them after loading.
For `auto_migration`: `auto-migration-pre-load.sql` / `auto-migration-post-load.sql`.
The pre-script must be idempotent (`DROP CONSTRAINT IF EXISTS`): after a crash it will be
executed again. Scripts run in one target-DB transaction: do not put `CREATE INDEX CONCURRENTLY`
or `VACUUM` in them; `failure-sql` is available to restore objects on failure.

`module-schema-migration/src/main/resources/application.yaml`: schema migration, port 8084

```yaml
spring.datasource.url:      jdbc:oracle:thin:@//localhost:1521/FREEPDB1
migration.schema.source.schema: ""
migration.schema.target.url:     jdbc:postgresql://localhost:5432/oracletopostgres
migration.schema.target.schema:  auto_migration
server.port: 8084
```

`migration.target.schema` can be changed directly in `application.yaml`, no env is required.
To switch between `public` and `auto_migration`, change the value and restart the application.
The `TARGET_POSTGRES_SCHEMA` env (if set) takes priority over YAML.

`migration.source.excluded-tables` supports exact names and patterns with a trailing `*`
(for example, `AQ$_*`), so that Oracle system objects are not shown.

`sourceDataSource` is marked `@Primary`, so `spring.datasource` remains the primary connection.
The target is configured separately through `migration.target.*` and has its own
`targetTransactionManager`; `@Transactional` in `MigrationOrchestrationService` names it explicitly.
The auxiliary `migration_entity_map` table is created by Liquibase of the `module-postgres` module; without it
`/run` and `/status` return `503`.

All credentials can be overridden by environment variables:
`ORACLE_URL`, `ORACLE_USERNAME`, `ORACLE_PASSWORD`,
`POSTGRES_URL`, `POSTGRES_USERNAME`, `POSTGRES_PASSWORD`,
`SOURCE_ORACLE_URL`, `SOURCE_ORACLE_USERNAME`, `SOURCE_ORACLE_PASSWORD`, `SOURCE_ORACLE_SCHEMA`,
`TARGET_POSTGRES_URL`, `TARGET_POSTGRES_USERNAME`, `TARGET_POSTGRES_PASSWORD`, `TARGET_POSTGRES_SCHEMA`.
The schema module uses the same variable names; for the data module against the auto schema set
`TARGET_POSTGRES_SCHEMA=auto_migration`.

**Ownership:** `public` is created by Liquibase of `module-postgres`; `auto_migration` is created by
`module-schema-migration`. Do not run both mechanisms against the same schema: either Liquibase
or the schema migrator.

`docker-compose.yaml` brings up Oracle with `ORACLE_PASSWORD=oracle` and without `APP_USER`: the application
connects as the built-in `SYSTEM`, as set by default in `ORACLE_USERNAME`/`SOURCE_ORACLE_USERNAME`.

It is **forbidden** to change `ddl-auto` to `update` / `create` / `create-drop`: the schema is managed by Liquibase only.

---

## 8. Build and run

```bash
# 1. Поднять СУБД
docker compose up -d

# 2. Собрать все модули
./gradlew clean build

# 3. Собрать исполняемые jar
./gradlew :module-oracle:bootJar :module-postgres:bootJar \
    :module-migration:bootJar :module-schema-migration:bootJar
# → module-oracle/build/libs/module-oracle-0.0.1-SNAPSHOT.jar
# → module-postgres/build/libs/module-postgres-0.0.1-SNAPSHOT.jar
# → module-migration/build/libs/module-migration-0.0.1-SNAPSHOT.jar
# → module-schema-migration/build/libs/module-schema-migration-0.0.1-SNAPSHOT.jar
```

The applications are started through **IntelliJ IDEA Run/Debug configurations** (see the global `AGENTS.md`, the "Build and run" section).
`JAVA_HOME` must point to JDK 25: Gradle 9.8.2 will not start on Java 8, and the project
toolchain requires 25. Check `java -version` and the Gradle JVM before building.

Liveness check: `GET http://localhost:8081/actuator/health`,
`http://localhost:8082/actuator/health`, `http://localhost:8083/actuator/health`,
`http://localhost:8084/actuator/health`.

**Mode A: Liquibase-owned `public`.** start `module-oracle` and `module-postgres`,
wait for `UP`, then start `module-migration` and call
`POST http://localhost:8083/api/v1/migration/run`.

**Mode B: schema-migration-owned `auto_migration`.** start `module-oracle`,
start `module-schema-migration`, call `POST http://localhost:8084/api/v1/schema-migration/apply`,
then start `module-migration` with `TARGET_POSTGRES_SCHEMA=auto_migration` and call
`POST http://localhost:8083/api/v1/migration/run`.

### 8.1 Runbook: initial-load with a stopped environment

1. Before the window, create the target schema. For maximum speed enable the pre/post SQL
   that drop secondary unique/FK constraints and restore them after COPY. Keep the PK.
2. Stop the application and all Oracle writers, verify that there are no active sessions.
   `barge.migration.source-guard.require-idle=true` does this automatically and prevents startup
   while sessions are alive; an SCN change during loading is fatal by default.
3. Start `module-migration` with the initial-load mode and the pre/post scripts:

```bash
export MIGRATION_MODE=initial-load
export MIGRATION_INITIAL_LOAD_TRUNCATE_TARGET=true
export MIGRATION_INITIAL_LOAD_PRE_LOAD_SQL=classpath:initial-load/public-pre-load.sql
export MIGRATION_INITIAL_LOAD_POST_LOAD_SQL=classpath:initial-load/public-post-load.sql
java -jar module-migration/build/libs/module-migration-0.0.1-SNAPSHOT.jar
```

4. Start the async job and watch the progress:

```bash
JOB_ID=$(curl -s -X POST http://localhost:8083/api/v1/migration/run/async | jq -r .jobId)
curl "http://localhost:8083/api/v1/migration/run/$JOB_ID"
```

5. If the process crashed, restart it with `MIGRATION_INITIAL_LOAD_RESUME=true`
   and explicitly `MIGRATION_INITIAL_LOAD_TRUNCATE_TARGET=false` (in the demo config truncate
   defaults to `true`). The load continues tables with a single numeric PK from `MAX(pk)` in the
   target; for tables without such a PK enable `reload-non-resumable-tables=true` if needed.
   The pre-load script runs again and must be idempotent.
6. If mirror mode is planned after the cutover, set `MIGRATION_INITIAL_LOAD_POPULATE_MAPPING=true`:
   the map is filled as `source_id = target_id`.
7. Wait until validation becomes `valid=true` (aggregates + checksums + sequences); on `FAILED`,
   do not start the application. Then start the application and run the smoke tests.

Initial-load requires an empty target. In the demo config `truncate-before-load` defaults to
`true` (env `MIGRATION_INITIAL_LOAD_TRUNCATE_TARGET`), so the starter clears the plan tables
(`users`, `orders`, `insurance_program_users` with `RESTART IDENTITY`); `migration_entity_map` is
cleared by the `populate-mapping` step when `MIGRATION_INITIAL_LOAD_POPULATE_MAPPING` is enabled.
This also deletes native target rows, which is why during the cutover window it is used only for
a dedicated target. For production or when continuing with `resume=true`, set
`MIGRATION_INITIAL_LOAD_TRUNCATE_TARGET=false` explicitly.

`MAX(pk)` is the checkpoint of the current load, not a requirement to always keep the target empty.
After a successful cutover the target stays full and is used by the application. Job audit
(status, validation, SCN, skipped objects) lives in `migration_job` and `migration_job_table` in
the target schema; stale `RUNNING` jobs older than `audit.stale-after` are marked `FAILED` at startup.

**PostgreSQL tuning for the window.** For the index/FK phase the post-load SQL already sets
`SET LOCAL maintenance_work_mem` and `max_parallel_maintenance_workers`; tune them to your hardware.
On the server it makes sense to check `max_wal_size`, `wal_compression`, `shared_buffers`
and `work_mem` in advance. `synchronous_commit=off` speeds up commits, but on an OS crash it can
lose the last transactions; for a cutover with resume that is acceptable only deliberately,
which is why it is not enabled by default in the application. After loading, `VACUUM (ANALYZE)` is useful
(`barge.migration.vacuum-after-load=true`), or a plain `ANALYZE` (already executed).

**Parallel ranges.** For keyset tables, `barge.migration.range-parallelism`
(env `MIGRATION_INITIAL_LOAD_WORKERS`) splits `MIN(id)..MAX(id)` into non-overlapping ranges. Each
worker reads only its own columns, writes COPY chunks and commits separate transactions; a
range's resume point is `MAX(id)` within the range. For tables without a single integer PK,
sequential streaming reads remain.

### 8.2 Frontend (DEMO / LIVE)

`module-frontend/` is a separate npm application that is not part of the Gradle build. The showcase
shows the architecture, modes, code, types and API contract; DEMO works without a backend,
LIVE connects to the modules through the Vite proxy.

```bash
cd module-frontend
npm ci
npm run dev
# http://localhost:5173
```

- DEMO: a deterministic simulation without requests to 8081–8084.
- LIVE: health, status, schema diff, tables and async jobs; with partial unavailability it
  stays enabled, with full unavailability it automatically returns to DEMO.
- Mutating operations in `#api` require armed mode and confirmation with the word `MIGRATE`.
- The commands that launch the `public` and `auto_migration` scenarios are collected in section `#start`.
- In dev mode `#api` has a `demo dataset` button that, through
  `scripts/seed-large-oracle.ps1`, fills Oracle with up to 2,000,000 users and
  4,000,000 orders. The target schema is not changed; production/preview do not get this button.

Full documentation, env variables and the proxy table:
[`module-frontend/README.md`](module-frontend/README.md).

---

## 9. Rules every contributor must follow

The source of truth for style and migrations is the global `AGENTS.md` (Java style section and section 16 "Liquibase: migration structure"). Local copies of the rules are not present in the repository: `KODA.md` and `LIQUIBASE-ARCHITECTURE.md` were removed. The rules in section 9 below describe this repository and do not override the global ones.

**Code**
- Indentation 2 spaces, continuation 4, maximum 130 characters, braces are mandatory in `if/for/while`.
- Lombok is mandatory: `@Data`, `@Builder`, `@RequiredArgsConstructor`, `@FieldDefaults(level = PRIVATE)`.
- A service is **a class without an interface** (one implementation → no interface is created).
  The exception is the `MetadataProvider` / `RowReader` contracts in `module-migration`: there the interface is needed
  as an extension point for other DBMS, and more than one implementation is intended by design.
- `@Transactional` only on methods, never on the class.
- MapStruct with an **explicit `@Mapping` for every field**; DTOs must have `@NoArgsConstructor`.
- Field comments are Javadoc only (`/** */`); `//` is forbidden. The point is the technical essence of the field.
- Every controller method gets Javadoc with a request example for Postman (URL in `{@code ...}`).
- Logging lives in a separate layer (`LoggingAspect`), not in controllers and not in business logic.

**Migrations**
- XSD is always `dbchangelog-3.1.xsd`, indentation 2 spaces.
- DDL and DML are physically separated; DDL is included before DML.
- Between levels: an absolute path `/db/changelog/...`, inside a version: `relativeToChangelogFile="true"`.
- Every `changeSet` has a `<rollback>` and `author="FStavcev"`.
- `CREATE TABLE IF NOT EXISTS`; commas at the beginning of lines; explicit constraint names.

**Module boundaries**
- Oracle specifics only in `module-oracle` and `module-migration/source/oracle`,
  Postgres specifics: only in `module-postgres`.
- There is no shared `common` module and none is planned: the modules are deliberately independent, duplicated
  layers are a conscious decision, not a defect. Do not "optimize" it away by merging.
- `module-migration` writes to PostgreSQL through the mirror target gateways
  (`PostgresTargetGateway`, `PostgresChunkGateway`) and `targetJdbcTemplate`; initial-load writes
  through the barge starter beans (`PostgresTargetWriter`, `MigrationAuditRepository`). JPA and
  entities never appear here.
- `barge-spring-boot-starter:1.0.0` requires Spring Boot 4.2.x; the Boot version in the root
  `build.gradle.kts` is synchronized with this dependency.

**SQL safety**
- A table name from a path parameter is **never** interpolated into SQL directly: first it is matched
  against `DatabaseMetaData` (`MetadataProvider.qualifiedTableName`), then the canonical name from the DBMS
  is used, with the schema and quoted. Bypassing it is impossible.

---

## 10. Common tasks → where to go

| Task | Files |
|---|---|
| Add a field to `User` | `entity/UserEntity` → `dto/UserRequestDto` + `dto/UserResponseDto` → `mapper/UserMapper` (explicit `@Mapping`) → a new migration in `ddl/YYYYMM/` **in both modules** |
| Add a field to `Order` | `entity/OrderEntity` → `dto/OrderRequestDto` + `dto/OrderResponseDto` → `mapper/OrderMapper` → a migration **in both modules** → `PostgresTargetGateway` if needed |
| Add an endpoint | `controller/UserController` / `controller/OrderController` → the corresponding service (+ Javadoc with a curl example) |
| Add an error type | a new class in `common/exception/` → a branch in `XGlobalExceptionHandler` |
| Change the DB connection | `application.yaml` of the relevant module (or env variables) |
| Change the table structure | **only** a new changeSet in `db/changelog/ddl/YYYYMM/`; the entity follows the schema, not the other way round |
| Compare DBMS behaviour | identical files in `module-oracle` and `module-postgres`, differences only in SQL and `application.yaml` |
| Add a migration source | a new implementation of `MetadataProvider` + `RowReader` in `module-migration/source/<db>/`; the controller is untouched |
| Add a table to initial-load | the target table already exists; add the source name to `barge.migration.include-tables` |
| Rename a table/column during loading | `barge.migration.table-mapping` / `column-mapping` |
| A table with CLOB/BLOB | reduce `barge.migration.max-lob-page-bytes` or `chunk-size` |
| Change COPY chunk retry | `barge.migration.retry.max-attempts`, `initial-backoff`, `max-backoff` |
| Change the row read limit | `migration.source.row-limit` in `application.yaml` of the `module-migration` module |
| Change initial-load (guard, validation, audit, lock) | `barge.migration.*` in `application.yaml`; starter public API: `MigrationRunner` (`io.github.baileyseye.migration.job`) |
| Add a migration endpoint | `controller/MigrationController` → `source/service/MigrationSourceService` or `service/Migration*Service` (+ Javadoc) |

---

## 11. Known peculiarities and pitfalls

1. **Two identical twin packages.** `baileyseyes.oracletopostgres.oracle.*` and
   `baileyseyes.oracletopostgres.postgres.*` contain classes with the same names
   (`UserService`, `OrderService`, `UserEntity`, `OrderEntity`, `UserController`…).
   Always check the full file path when editing.
2. **`UserMapperImpl` / `OrderMapperImpl` are generated** in `build/generated/sources/annotationProcessor/...`:
   they are not in the sources; do not create them by hand.
3. **`ddl-auto=validate`**: if Hibernate complains about a column type, the migration is fixed (with a new
   changeSet), not `ddl-auto`.
4. **Oracle `NUMBER(19,0)`** was chosen for `Long`/`BIGINT`; the combination has been verified on a live Oracle 23 Free
   (container `gvenzl/oracle-free:23-slim`).
5. **There are no tests.** The `src/test` directories were removed on purpose; when adding tests create
   `src/test/java/<the same package>` and add test dependencies to the module's `build.gradle.kts`.
6. **`HELP.md`** is a Spring Initializr artifact and has nothing to do with the architecture.
7. **`module-migration` does not use JPA**: no entities and no Liquibase. In mirror mode
   `@Transactional` sits only on the orchestration method and explicitly names `targetTransactionManager`;
   in initial-load the barge starter engine writes COPY chunks through its own `TransactionTemplate`
   and commits each chunk separately. Schemas are created by `module-oracle` and `module-postgres`,
   each in its own DB; the starter itself creates the `migration_job*` audit tables in the target schema.
8. **There is no `spring-boot-starter-aop` in Spring Boot 4**: AOP is wired directly through
   `org.aspectj:aspectjweaver` (version from the BOM); `AopAutoConfiguration` activates by itself.
9. **Row limiting in Oracle**: `WHERE ROWNUM <= ?`, not `FETCH FIRST` (the latter requires
   Oracle 12c+, `ROWNUM` works everywhere).
10. **Two `DataSource`s in `module-migration`.** The source is marked `@Primary` and is called
    `sourceDataSource`; the target is `targetDataSource` with its own `targetJdbcTemplate` and
    `targetTransactionManager`. When adding beans, specify the qualifier explicitly, otherwise Spring
    picks the source. For barge starter, `SourceDataSourceConfig` exposes the alias
    `oracleSourceDataSource` over the same pool, and the target is reused through
    `barge.migration.target.datasource-bean-name=targetDataSource`. The module's own metadata/reader
    beans are named `migrationOracleMetadataProvider` and `migrationOracleRowReader` to avoid
    colliding with the starter auto-configuration bean names (`oracleMetadataProvider`,
    `oracleRowReader`).
11. **Mirror migration.** The `source_id → target_id` correspondence is stored in
    `migration_entity_map`, so changing `username`/`order_number` updates the same row,
    and a deletion in Oracle deletes the row in PostgreSQL. Native PostgreSQL rows without an entry
    in the map (`postgres_admin`/`postgres_reader`) are preserved: only the set managed by
    the migration is mirrored. `last_seen_run` = the XID of the current run; rows with a different value
    are deleted after orders, so that the FK is not violated.
11.1. **Memory does not depend on volume.** Source tables are read in keyset pages
    (`migration.source.chunk-size`), the page is written to `TEMP` staging and applied by
    set-based SQL. There are no full source→target maps or source id lists in Java.
11.2. **Two modes.** By default `MIGRATION_MODE=initial-load`: migration with downtime through the
    barge starter: COPY preserving source ids, `truncate-before-load`/`resume-enabled`, strict
    type/coverage planning and a separate commit per chunk. The alternative
    `MIGRATION_MODE=mirror`: the module's own mirror synchronization without downtime through
    `PostgresChunkGateway`. `SourceRowMapper` lives outside the `service..*` package, otherwise
    `LoggingAspect` would write a log line for every record.
11.3. **Async job.** `POST /run/async` returns a `jobId`; `GET /run/{jobId}` returns
    phase/rowsLoaded/tablesProgress/sourceScn/report; `POST /run/{jobId}/cancel` cancels
    initial-load between chunks. For initial-load, job state and history live in the starter's
    audit tables; for mirror, in process memory. Only one active job is allowed per process
    (409 on the second), plus the starter's PostgreSQL advisory lock.
11.4. **Source consistency and validation.** Before loading, active Oracle sessions in the
    source schema (`v$session`) are checked and the SCN is captured; an SCN change during loading
    is fatal by default (`fail-on-scn-change=true`). After loading, counts, aggregates, SHA-256
    multiset checksums and sequences are compared. A mismatch moves the job to `FAILED` (or returns
    `422`), and the application must not be opened.
11.5. **Pre/post SQL.** Indexes and FKs are dropped and restored by external scripts
    (`barge.migration.pre-load-sql`/`post-load-sql`, plus `failure-sql` for compensation on failure),
    not by automatic application DDL. Ready-made examples live in
    `module-migration/src/main/resources/initial-load/`; scripts are transactional, without
    `CREATE INDEX CONCURRENTLY` and `VACUUM`.
11.6. **Tables and types.** The plan is built from `barge.migration.include-tables` (in the demo:
    users, orders, insurance_program_users). Columns are matched by name, `table-mapping`/
    `column-mapping` allow renames. A missing target table/column, an unsupported type (`XMLTYPE`,
    `TIMESTAMP WITH LOCAL TIME ZONE`, `LONG`, `BFILE` etc.), a narrowing type mapping or an empty
    plan is a planning error. The keyset key is a single integer PK (including a verified `NUMBER`);
    the remaining tables are streamed without resume. The LOB page budget is limited by
    `max-lob-page-bytes`.
11.7. **Retries and monitoring.** COPY chunks are retried on SQLState 08/40/53 with backoff and
    jitter; keyset chunks are reconciled by target key count before a retry; uniqueness/FK/CHECK
    errors are not retried. The async job exposes `tablesTotal`, `tablesCompleted`, `rowsLoaded`,
    `phase`, `sourceScn`; `lastId`/`sourceMaxId`/`etaSeconds` may be `null` for initial-load.
11.8. **Schema fidelity.** The generator adds warnings for `NUMBER(1) → BOOLEAN`,
    BYTE semantics of VARCHAR2/CHAR, `TIMESTAMP WITH LOCAL TIME ZONE`, timestamp precision loss
    and Oracle-specific CHECK/defaults. Views, triggers, PL/SQL, synonyms,
    grants, partitioning and tablespaces are still migrated manually.
12. **Source schema.** `migration.source.schema` is used both for metadata and for
    SQL queries through `qualifiedTableName()`. When it is empty, the current connection schema
    is used. Oracle system tables are filtered out by the `excluded-tables` patterns.
13. **Oracle JDBC types.** `OracleRowReader` normalizes `TIMESTAMP`, `DATE`, `CLOB` and `BLOB`
    into ordinary Java types, so `/rows` returns ISO dates instead of the driver's internal objects.
    For the migration, `RowValues` additionally supports Oracle-specific values.
14. **Write errors.** A uniqueness, FK or check-constraint violation on INSERT/UPDATE
    is returned as `409`; an unavailable DB or missing tables are reported as `503`.
    The set-based steps verify map completeness after every chunk: if a source row cannot be
    matched unambiguously to a target row, the run fails with a clear error instead of losing data.
15. **Schema diff is diagnostic, not migrational.** `GET /schema/diff` checks tables,
    columns, type compatibility, nullable, defaults, identity, PK, FK, unique/indexes and CHECK.
    Errors block validation; warnings and info are reported separately. The validator does not generate DDL
    and does not migrate PL/SQL, sequences or views.
16. **Schema migration is a separate module.** `module-schema-migration` creates/extends the schema
    `auto_migration`; `module-postgres` Liquibase keeps owning `public`. Both mechanisms must not
    be run against one schema.
17. **Schema drift.** The schema module adds missing tables and nullable columns, creates
    indexes/FKs for new tables. Types of existing columns and PK/unique/FK of existing tables
    are not changed automatically: deliberately, to avoid destructive DDL.
18. **Unsupported Oracle objects.** Views, triggers, PL/SQL, synonyms, grants, partitioning
    and tablespaces are not migrated automatically and end up in `unsupportedObjects`/warnings.
19. **SYSTEM as the source.** In the demo the Oracle application uses `SYSTEM`, so system
    views/synonyms/grants may show up in the unsupported report. Production needs
    a dedicated Oracle schema user.

---

## 12. Quick checklist for an AI agent

- [ ] Read the global `AGENTS.md` (Java style and §16 on Liquibase) and the Obsidian project map.
- [ ] Know which module I am working in: changes are not mixed between modules.
- [ ] Remember the migration direction: **Oracle (SOURCE) → PostgreSQL (TARGET)**.
- [ ] If I change the schema: I created a new changeSet in `ddl/YYYYMM/` and duplicated it in the second CRUD module.
- [ ] If I change the CRUD API: I updated the second CRUD module synchronously (the structure must stay identical),
      including `User` and `Order`.
- [ ] If I add a DBMS source to the migration: only new contract implementations, the controller is untouched.
- [ ] If I add a table to initial-load: I created the target table and added the source name to
      `barge.migration.include-tables`.
- [ ] If I change mirror users/orders: I updated `MigrationOrchestrationService`, `MigrationStatus`
      and `PostgresTargetGateway`.
- [ ] `ddl-auto` is still `validate`.
- [ ] The source table name in SQL goes through `qualifiedTableName()`: no direct interpolation.
- [ ] Writes to PostgreSQL go only through `targetJdbcTemplate` and `targetTransactionManager`.
- [ ] I ran `./gradlew clean build` and the build is green.
- [ ] I did not `git commit` without an explicit request from the user.


