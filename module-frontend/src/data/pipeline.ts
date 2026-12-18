import { PIPELINE_SNIPPETS } from './pipeline-snippets';
import type { PipelineStep } from '../types/pipeline';

export const PIPELINE_STEPS: readonly PipelineStep[] = [
  {
    id: 'plan',
    kicker: 'PLAN',
    title: 'План таблиц и FK-порядок',
    summary:
      'TablePlanner из barge starter читает metadata Oracle и target, строит план колонок ' +
      'и сортирует таблицы по FK-зависимостям.',
    details: [
      'barge.migration.include-tables, exclude-tables, table-mapping и column-mapping.',
      'Строгий план: отсутствующая target-таблица/колонка, неизвестный тип, сужающий mapping или пустой план — ошибка.',
      'Таблицы с одиночным integer PK идут через keyset/range; остальные — потоковым чтением.',
      'Parent-таблицы загружаются раньше child, чтобы не нарушить FK.',
    ],
    note:
      'План не создаёт схему. Все target-таблицы должны быть созданы Liquibase ' +
      'или module-schema-migration до запуска; dry-run доступен через MigrationRunner.plan().',
    snippet: PIPELINE_SNIPPETS.plan,
  },
  {
    id: 'source-guard',
    kicker: 'SOURCE_CHECK',
    title: 'Preflight источника и SCN',
    summary:
      'OracleSourceGuard стартера проверяет активные сессии в схеме источника, ' +
      'фиксирует SCN и повторно проверяет изменение SCN после validation.',
    details: [
      'source-guard.require-idle=true: активные USER-сессии дают 409 и останавливают запуск.',
      'SCN берётся через DBMS_FLASHBACK; fallback — CURRENT_SCN из v$database.',
      'fail-on-scn-change=true (по умолчанию) переводит job в FAILED при изменении SCN.',
    ],
    note:
      'Без остановленных writers нельзя гарантировать snapshot. SCN фиксирует ' +
      'точку отсечения initial-load.',
    snippet: PIPELINE_SNIPPETS.sourceGuard,
  },
  {
    id: 'pre-load',
    kicker: 'PRE_LOAD_SQL',
    title: 'Pre-load SQL: снять вторичные ограничения',
    summary:
      'Идемпотентно снимает FK и unique перед COPY, чтобы не платить за проверки ' +
      'на каждой вставке. PK остаётся.',
    details: [
      'Скрипт задаётся через barge.migration.pre-load-sql и выполняется SqlScriptRunner стартера.',
      'Для public используется public-pre-load.sql; для auto_migration — auto-migration-pre-load.sql.',
      'DROP CONSTRAINT IF EXISTS позволяет безопасно повторить шаг после падения; failure-sql компенсирует сбой.',
    ],
    note:
      'PK не удаляется: он нужен для идентификации и относительно дешёв при COPY. ' +
      'После загрузки ограничения возвращает post-load SQL.',
    snippet: PIPELINE_SNIPPETS.preLoad,
  },
  {
    id: 'users',
    kicker: 'USERS',
    title: 'users: keyset + COPY',
    summary:
      'OracleRowReader стартера читает users keyset-чанками по id; PostgresTargetWriter ' +
      'пишет COPY с сохранением source id. Каждый чанк коммитится отдельно.',
    details: [
      'Диапазон MIN(id)..MAX(id) делится на range-parallelism диапазонов; по умолчанию 4.',
      'Keyset-чтение: WHERE id > ? ORDER BY id с Oracle fetch-size.',
      'COPY получает явный список колонок с id; resume-enabled продолжает с MAX(pk) в target.',
    ],
    note:
      'Source id сохраняются как есть. Это checkpoint initial-load и основа для ' +
      'последующего populate-mapping.',
    snippet: PIPELINE_SNIPPETS.usersCopy,
  },
  {
    id: 'orders',
    kicker: 'ORDERS',
    title: 'orders: COPY с user_id',
    summary:
      'Планировщик ставит orders после users по FK; writer пишет строки через COPY ' +
      'с сохранением id и source user_id.',
    details: [
      'Колонки план-билдера: id, user_id, order_number, amount, status, created_at.',
      'При truncate-before-load очищаются таблицы из плана; migration_entity_map очищает populate-mapping.',
      'При resume-enabled загрузка продолжается с MAX(pk) в target.',
    ],
    note:
      'В initial-load target-транзакция не одна: каждый COPY-чанк коммитится отдельно, ' +
      'поэтому упавшая загрузка не откатывает уже перенесённые строки.',
    snippet: PIPELINE_SNIPPETS.ordersCopy,
  },
  {
    id: 'generic',
    kicker: 'TABLES',
    title: 'Типы, таблицы и LOB',
    summary:
      'TablePlanner проверяет типы Oracle → PostgreSQL по allow-list и правилам совместимости, ' +
      'а writer пишет остальные таблицы тем же COPY-конвейером.',
    details: [
      'Демо include-tables: users, orders, insurance_program_users; неизвестное имя — ошибка.',
      'NUMBER/VARCHAR2/TIMESTAMP/BOOLEAN и LOB проходят через OracleToPostgresTypeMapper и strict compatibility.',
      'Память LOB-страницы ограничивает max-lob-page-bytes (64 МиБ по умолчанию, 0 отключает).',
      'После каждой таблицы стартер двигает sequences и выполняет ANALYZE.',
    ],
    note:
      'Validation сравнивает агрегаты и SHA-256 multiset-чексуммы; BLOB/byte[] в text ' +
      'хешируется hex-совместимо с COPY.',
    snippet: PIPELINE_SNIPPETS.genericLoad,
  },
  {
    id: 'restart-sequences',
    kicker: 'FINALIZING',
    title: 'Identity и sequences',
    summary:
      'PostgresTargetWriter.restartSequences двигает identity/sequence на MAX(pk)+1, ' +
      'чтобы приложение могло вставлять новые строки после cutover.',
    details: [
      'Ищет identity и nextval-default sequences по точному имени target-таблицы.',
      'Для identity и обычных sequences выполняет ALTER SEQUENCE ... RESTART WITH next.',
      'Sequence двигается только вперёд; MAX=Long.MAX_VALUE даёт понятную ошибку.',
    ],
    note:
      'Без этого шага первая же вставка приложения может получить PK, который уже ' +
      'существует после COPY.',
    snippet: PIPELINE_SNIPPETS.restartSequences,
  },
  {
    id: 'populate-mapping',
    kicker: 'MAPPING',
    title: 'migration_entity_map',
    summary:
      'Опционально заполняет карту source_id = target_id, если после cutover ' +
      'планируется mirror-режим.',
    details: [
      'Управляется migration.initial-load.populate-mapping; по умолчанию false.',
      'Шаг адаптера InitialLoadMigrationService выполняется в одной транзакции после успешной validation.',
      'При truncate-before-load=true карта очищается; ON CONFLICT DO NOTHING делает вставку идемпотентной.',
    ],
    note:
      'Включайте только при планируемом mirror. Если mirror не нужен, шаг экономит ' +
      'запись mapping-строк на весь объём таблиц.',
    optional: true,
    snippet: PIPELINE_SNIPPETS.populateMapping,
  },
  {
    id: 'post-load',
    kicker: 'POST_LOAD_SQL',
    title: 'Post-load SQL: вернуть ограничения',
    summary:
      'SqlScriptRunner стартера восстанавливает unique и FK после COPY, валидирует FK ' +
      'отдельным шагом и настраивает maintenance_work_mem.',
    details: [
      'Для public используется public-post-load.sql; для auto_migration — auto-migration-post-load.sql.',
      'FK создаётся NOT VALID и затем VALIDATE CONSTRAINT, чтобы не блокировать загрузку.',
      'SET LOCAL maintenance_work_mem и max_parallel_maintenance_workers действуют в транзакции script runner.',
    ],
    note:
      'Скрипт идемпотентен и выполняется в одной транзакции: без CREATE INDEX CONCURRENTLY и VACUUM. ' +
      'При падении best-effort выполняется failure-sql.',
    snippet: PIPELINE_SNIPPETS.postLoad,
  },
  {
    id: 'validation',
    kicker: 'VALIDATION',
    title: 'Validation и gate на запуск',
    summary:
      'CompositeMigrationValidator стартера сверяет агрегаты, SHA-256 multiset-чексуммы ' +
      'и sequences. FAILED или 422 означают стоп.',
    details: [
      'TableStatisticsValidator: counts, min/max/sum, nulls, distinct counts (отключаемо).',
      'TableChecksumValidator: полный SHA-256-мультимножество по обеим сторонам; TIMESTAMP нормализуется до микросекунд.',
      'TableSequenceValidator: last_value sequence не отстаёт от MAX(column).',
      'Результаты пишутся в migration_job и migration_job_table; при mismatch job получает FAILED.',
    ],
    note:
      'Validation — последний gate перед cutover. Ошибку нельзя игнорировать: ' +
      'неполные или расходящиеся данные попадут в новую систему.',
    snippet: PIPELINE_SNIPPETS.validation,
  },
];
