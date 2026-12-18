import { githubBlobUrl } from '../lib/github';
import type { CodeModule } from '../types/code';

export const CODE_MODULES: readonly CodeModule[] = [
  {
    id: 'migration',
    label: 'module-migration',
    port: '8083',
    summary:
      'Data migration: initial-load, mirror, async jobs и schema diff.',
    files: [
      {
        id: 'initial-load-migration-service',
        name: 'InitialLoadMigrationService.java',
        path:
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/InitialLoadMigrationService.java',
        githubUrl: githubBlobUrl(
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/InitialLoadMigrationService.java',
        ),
        language: 'java',
        summary:
          "Адаптер barge-spring-boot-starter: initial-load, job-снимки и populate-mapping в контракте модуля.",
        snippets: [
          {
            id: 'initial-load-migration-service-snip',
            title: 'migrateAll() · startAsync() · getJob() · cancel()',
            startLine: 79,
            endLine: 137,
            note:
              "migrateAll() вызывает MigrationRunner.runAll(): стартер сам строит план, держит advisory lock, читает Oracle, пишет COPY, ретраит, валидирует и ведёт аудит. startAsync/cancel/getJob делегируют job-снимки стартера; исключения стартера переводятся в коды модуля (409/422/503).",
            code: String.raw`    /**
     * Синхронно запускает initial-load и возвращает отчёт в формате модуля.
     */
    public MigrationReport migrateAll() {
        try {
            io.github.baileyseye.migration.core.model.MigrationReport report = migrationRunner.runAll();

            if (initialLoadProperties.isPopulateMapping()) {
                populateMapping();
            }

            return toMigrationReport(report);
        } catch (io.github.baileyseye.migration.core.exception.MigrationValidationException exception) {
            throw new MigrationValidationException(exception.getMessage(), validationFailureReport(exception));
        } catch (RuntimeException exception) {
            throw translate(exception);
        }
    }

    /**
     * Запускает initial-load в фоне через job executor стартера.
     */
    public synchronized MigrationJobResponse startAsync() {
        ensureNoActiveJob();

        try {
            String jobId = migrationRunner.runAsync();
            activeJobId.set(jobId);
            return getJob(jobId);
        } catch (RuntimeException exception) {
            throw translate(exception);
        }
    }

    /**
     * Возвращает состояние job из памяти стартера или из audit-таблицы.
     */
    public MigrationJobResponse getJob(String jobId) {
        try {
            JobSnapshot snapshot = migrationRunner.getJob(jobId);
            return toJobResponse(snapshot);
        } catch (RuntimeException exception) {
            throw translate(exception);
        }
    }

    /**
     * Запрашивает отмену running job между чанками.
     */
    public MigrationJobResponse cancel(String jobId) {
        try {
            return toJobResponse(migrationRunner.cancel(jobId));
        } catch (io.github.baileyseye.migration.core.exception.MigrationJobNotFoundException exception) {
            handleCancelForUnknownOrFinishedJob(jobId);
            throw translate(exception);
        } catch (RuntimeException exception) {
            throw translate(exception);
        }
    }`,
          },
          {
            id: 'initial-load-populate-mapping-snip',
            title: 'populateMapping()',
            startLine: 357,
            endLine: 382,
            note:
              "Собственный шаг модуля поверх стартера: после успешной загрузки заполняет migration_entity_map как source_id = target_id. При truncate-before-load=true карта предварительно очищается; ON CONFLICT DO NOTHING делает шаг идемпотентным.",
            code: String.raw`    private void populateMapping() {
        String usersTable = qualifiedTable(USERS_TABLE);
        String ordersTable = qualifiedTable(ORDERS_TABLE);
        String mappingTable = qualifiedTable(MAPPING_TABLE);

        try {
            targetTransactionTemplate.executeWithoutResult(status -> {
                if (bargeProperties.isTruncateBeforeLoad()) {
                    targetJdbcTemplate.update("DELETE FROM " + mappingTable);
                }

                targetJdbcTemplate.update(
                    "INSERT INTO " + mappingTable
                        + " (entity_type, source_id, target_id, source_key, last_seen_run, updated_at)"
                        + " SELECT 'USER', id, id, username, NULL, CURRENT_TIMESTAMP FROM " + usersTable
                        + " ON CONFLICT (entity_type, source_id) DO NOTHING");
                targetJdbcTemplate.update(
                    "INSERT INTO " + mappingTable
                        + " (entity_type, source_id, target_id, source_key, last_seen_run, updated_at)"
                        + " SELECT 'ORDER', id, id, order_number, NULL, CURRENT_TIMESTAMP FROM " + ordersTable
                        + " ON CONFLICT (entity_type, source_id) DO NOTHING");
            });
        } catch (DataAccessException exception) {
            throw new TargetAccessException("Не удалось заполнить migration_entity_map", exception);
        }
    }`,
          },
        ],
      },
      {
        id: 'migration-run-service',
        name: 'MigrationRunService.java',
        path:
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/MigrationRunService.java',
        githubUrl: githubBlobUrl(
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/MigrationRunService.java',
        ),
        language: 'java',
        summary:
          "Выбор режима migration.mode: INITIAL_LOAD через barge starter или MIRROR через собственную транзакцию.",
        snippets: [
          {
            id: 'migration-run-service-snip',
            title: 'run() · switch(mode)',
            startLine: 48,
            endLine: 71,
            note:
              "INITIAL_LOAD уходит в InitialLoadMigrationService → MigrationRunner стартера, MIRROR остаётся в MigrationOrchestrationService. Одинаковый MigrationReport для обоих режимов сохраняет REST-контракт.",
            code: String.raw`    public MigrationReport run() {
        return run(MigrationRunContext.noop());
    }

    /**
     * Запускает миграцию с контекстом progress/cancel.
     */
    public MigrationReport run(MigrationRunContext context) {
        if (!executionGuard.tryAcquire()) {
            throw new MigrationConflictException("Уже выполняется другой запуск миграции");
        }

        try {
            MigrationReport report = switch (mode) {
                case MIRROR -> mirrorMigration.migrateAll();
                case INITIAL_LOAD -> initialLoadMigration.migrateAll();
            };

            report.setMode(mode.name());
            return report;
        } finally {
            executionGuard.release();
        }
    }`,
          },
        ],
      },
      {
        id: 'migration-job-manager',
        name: 'MigrationJobManager.java',
        path:
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/MigrationJobManager.java',
        githubUrl: githubBlobUrl(
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/MigrationJobManager.java',
        ),
        language: 'java',
        summary:
          "Async jobs: initial-load делегируется стартеру, mirror — состояние в памяти процесса.",
        snippets: [
          {
            id: 'migration-job-manager-snip',
            title: 'start() · get() · cancel()',
            startLine: 47,
            endLine: 119,
            note:
              "Для INITIAL_LOAD job-менеджер делегирует start/get/cancel в стартер (job хранится в migration_job, отмена между чанками). Для MIRROR остаётся однопоточный in-memory job: отмена mirror запрещена (409).",
            code: String.raw`    /**
     * Запускает миграцию в фоне и возвращает начальное состояние job.
     */
    public MigrationJobResponse start() {
        if (migrationRunService.mode() == MigrationMode.INITIAL_LOAD) {
            return initialLoadMigrationService.startAsync();
        }

        if (migrationRunService.isRunning()) {
            throw new MigrationConflictException("Уже выполняется другой запуск миграции");
        }

        MigrationJobState job = new MigrationJobState(
            UUID.randomUUID().toString(), migrationRunService.mode());

        if (!activeJob.compareAndSet(null, job)) {
            throw new MigrationConflictException("Уже выполняется другой запуск миграции");
        }

        cleanupFinishedJobs();
        jobs.put(job.jobId(), job);

        try {
            taskExecutor.execute(() -> execute(job));
        } catch (TaskRejectedException exception) {
            activeJob.compareAndSet(job, null);
            jobs.remove(job.jobId());
            throw new MigrationException(
                "Не удалось поставить job миграции в очередь", exception);
        }

        return job.toResponse();
    }

    /**
     * Возвращает состояние job.
     */
    public MigrationJobResponse get(String jobId) {
        if (migrationRunService.mode() == MigrationMode.INITIAL_LOAD) {
            return initialLoadMigrationService.getJob(jobId);
        }

        return find(jobId).toResponse();
    }

    /**
     * Запрашивает отмену initial-load job между чанками.
     */
    public MigrationJobResponse cancel(String jobId) {
        if (migrationRunService.mode() == MigrationMode.INITIAL_LOAD) {
            return initialLoadMigrationService.cancel(jobId);
        }

        MigrationJobState job = find(jobId);

        if (job.mode() == MigrationMode.MIRROR) {
            throw new MigrationConflictException("Отмена mirror-режима не поддерживается: "
                + "он выполняется в одной транзакции");
        }

        if (job.status() != MigrationJobStatus.RUNNING) {
            throw new MigrationConflictException("Job уже завершён со статусом " + job.status());
        }

        if ("FINALIZING".equals(job.phase()) || "POST_LOAD_SQL".equals(job.phase())
            || "VALIDATION".equals(job.phase()) || "ANALYZE".equals(job.phase())) {
            throw new MigrationConflictException("Отмена невозможна: загрузка уже завершена, "
                + "идёт финализация job");
        }

        job.requestCancel();
        return job.toResponse();
    }`,
          },
        ],
      },
      {
        id: 'user-migration-service',
        name: 'UserMigrationService.java',
        path:
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/UserMigrationService.java',
        githubUrl: githubBlobUrl(
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/UserMigrationService.java',
        ),
        language: 'java',
        summary:
          "Mirror users: keyset-страницы, staging и stale-удаление.",
        snippets: [
          {
            id: 'user-migration-service-snip',
            title: 'migrate() · deleteStaleUsers()',
            startLine: 39,
            endLine: 92,
            note:
              "Keyset-страницы по id, staging и set-based apply на каждый чанк. Stale users удаляются после orders, чтобы не нарушить FK.",
            code: String.raw`    public UserMigrationResult migrate(long runId) {
        targetGateway.requireTable(TABLE);
        targetGateway.requireMappingTable();
        chunkGateway.prepareUserStaging();

        int chunkSize = Math.max(properties.getChunkSize(), 1);
        long lastSourceId = Long.MIN_VALUE;
        long total = 0;
        long inserted = 0;
        long updated = 0;

        while (true) {
            List<Map<String, Object>> rows = rowReader.readRowsAfter(
                TABLE, KEY_COLUMN, lastSourceId, chunkSize);

            if (rows.isEmpty()) {
                break;
            }

            List<UserRow> chunk = rows.stream().map(rowMapper::toUser).toList();
            total += chunk.size();

            chunkGateway.stageUsers(chunk);
            ChunkResult result = chunkGateway.applyUserChunk(runId);
            inserted += result.inserted();
            updated += result.updated();

            long nextSourceId = chunk.getLast().sourceId();

            if (nextSourceId <= lastSourceId) {
                throw new MigrationException("Keyset-чтение users не продвинулось: "
                    + lastSourceId + " → " + nextSourceId);
            }

            lastSourceId = nextSourceId;

            if (rows.size() < chunkSize) {
                break;
            }
        }

        log.info("Зеркальный перенос пользователей завершён: всего={}, вставлено={}, обновлено={}",
            total, inserted, updated);

        return new UserMigrationResult(total, inserted, updated);
    }

    /**
     * Удаляет из PostgreSQL пользователей, которые ранее были перенесены,
     * но исчезли из Oracle. Вызывается после удаления устаревших заказов.
     */
    public long deleteStaleUsers(long runId) {
        return chunkGateway.deleteStaleUsers(runId);
    }`,
          },
        ],
      },
      {
        id: 'postgres-chunk-gateway',
        name: 'PostgresChunkGateway.java',
        path:
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/target/service/PostgresChunkGateway.java',
        githubUrl: githubBlobUrl(
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/target/service/PostgresChunkGateway.java',
        ),
        language: 'java',
        summary:
          "Set-based SQL зеркала: update, adoption, insert, mapping и last_seen_run.",
        snippets: [
          {
            id: 'postgres-chunk-gateway-snip',
            title: 'applyUserChunk()',
            startLine: 96,
            endLine: 147,
            note:
              "Set-based SQL: update mapped → adoption по username → insert new → заполнение карты → markSeenUserMappings. Никаких полных карт в Java.",
            code: String.raw`    /**
     * Применяет staging-чанк пользователей к целевой таблице.
     * <br>
     * Порядок шагов: сначала обновляются сопоставленные строки,
     * затем удаляются битые соответствия, затем выполняется adoption
     * по username, вставка новых строк и фиксация source id в текущем запуске.
     */
    public ChunkResult applyUserChunk(long runId) {
        try {
            deleteOrphanUserMappings();

            long updated = targetJdbcTemplate.update(
                "UPDATE " + usersTable + " u"
                    + " SET username = s.username, email = s.email,"
                    + " created_at = s.created_at, updated_at = s.updated_at"
                    + " FROM " + mappingTable + " m"
                    + " JOIN " + USER_STAGE_TABLE + " s ON s.source_id = m.source_id"
                    + " WHERE m.entity_type = 'USER' AND m.target_id = u.id");

            updated += targetJdbcTemplate.update(
                "UPDATE " + usersTable + " u"
                    + " SET username = s.username, email = s.email,"
                    + " created_at = s.created_at, updated_at = s.updated_at"
                    + " FROM " + USER_STAGE_TABLE + " s"
                    + " WHERE u.username = s.username"
                    + " AND NOT EXISTS (SELECT 1 FROM " + mappingTable + " m"
                    + " WHERE m.entity_type = 'USER' AND m.source_id = s.source_id)"
                    + " AND NOT EXISTS (SELECT 1 FROM " + mappingTable + " m2"
                    + " WHERE m2.entity_type = 'USER' AND m2.target_id = u.id)");

            long inserted = targetJdbcTemplate.update(
                "INSERT INTO " + usersTable + " (username, email, created_at, updated_at)"
                    + " SELECT s.username, s.email, s.created_at, s.updated_at"
                    + " FROM " + USER_STAGE_TABLE + " s"
                    + " WHERE NOT EXISTS (SELECT 1 FROM " + mappingTable + " m"
                    + " WHERE m.entity_type = 'USER' AND m.source_id = s.source_id)"
                    + " AND NOT EXISTS (SELECT 1 FROM " + usersTable + " u WHERE u.username = s.username)");

            insertMissingUserMappings(runId);
            requireAllUsersMapped();
            markSeenUserMappings(runId);

            return new ChunkResult(inserted, updated);
        } catch (DataIntegrityViolationException exception) {
            throw new MigrationConflictException(
                "Чанк пользователей конфликтует с ограничениями PostgreSQL "
                    + "(уникальность username/email или внешний ключ)", exception);
        } catch (DataAccessException exception) {
            throw new TargetAccessException(
                "Не удалось применить чанк пользователей в PostgreSQL", exception);
        }
    }`,
          },
        ],
      },
      {
        id: 'source-datasource-config',
        name: 'SourceDataSourceConfig.java',
        path:
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/source/config/SourceDataSourceConfig.java',
        githubUrl: githubBlobUrl(
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/source/config/SourceDataSourceConfig.java',
        ),
        language: 'java',
        summary:
          "DataSource источника и псевдоним для переиспользования пула barge starter.",
        snippets: [
          {
            id: 'source-datasource-config-snip',
            title: 'sourceDataSource() · oracleSourceDataSource()',
            startLine: 12,
            endLine: 49,
            note:
              "sourceDataSource остаётся @Primary. Псевдоним oracleSourceDataSource нужен barge starter, чтобы не создавать второй пул Oracle и использовать тот же Hikari.",
            code: String.raw`/**
 * Явная конфигурация DataSource источника.
 * <br>
 * Нужна потому, что в приложении два DataSource:
 * Oracle-источник и PostgreSQL-приёмник.
 */
@Configuration
public class SourceDataSourceConfig {

    @Bean
    @Primary
    @ConfigurationProperties("spring.datasource.hikari")
    public HikariDataSource sourceDataSource(SourceDataSourceProperties properties) {
        HikariDataSource dataSource = new HikariDataSource();
        dataSource.setJdbcUrl(properties.getUrl());
        dataSource.setUsername(properties.getUsername());
        dataSource.setPassword(properties.getPassword());
        dataSource.setDriverClassName(properties.getDriverClassName());
        return dataSource;
    }

    @Bean
    @Primary
    public JdbcTemplate sourceJdbcTemplate(@Qualifier("sourceDataSource") DataSource sourceDataSource,
                                           MigrationSourceProperties migrationSourceProperties) {
        JdbcTemplate jdbcTemplate = new JdbcTemplate(sourceDataSource);
        jdbcTemplate.setFetchSize(migrationSourceProperties.getFetchSize());
        return jdbcTemplate;
    }

    /**
     * Псевдоним источника для barge starter: стартер ищет bean с этим именем,
     * чтобы переиспользовать существующий пул соединений.
     */
    @Bean(name = "oracleSourceDataSource")
    public DataSource oracleSourceDataSource(@Qualifier("sourceDataSource") DataSource sourceDataSource) {
        return sourceDataSource;
    }`,
          },
        ],
      },
      {
        id: 'oracle-row-reader',
        name: 'OracleRowReader.java',
        path:
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/source/oracle/OracleRowReader.java',
        githubUrl: githubBlobUrl(
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/source/oracle/OracleRowReader.java',
        ),
        language: 'java',
        summary:
          "Keyset-чтение Oracle с ROWNUM для preview и mirror-режима.",
        snippets: [
          {
            id: 'oracle-row-reader-snip',
            title: 'readRows() · readRowsAfter()',
            startLine: 51,
            endLine: 92,
            note:
              "Keyset через WHERE key > ? ORDER BY key и ROWNUM <= ?. Используется REST-preview и mirror-режимом; initial-load читает данные своим OracleRowReader из barge starter.",
            code: String.raw`    @Override
    public List<Map<String, Object>> readRows(String table, int limit) {
        String qualifiedTable = metadataProvider.qualifiedTableName(table);
        int safeLimit = Math.max(limit, 1);

        String sql = "SELECT * FROM " + qualifiedTable + " WHERE ROWNUM <= ?";
        log.debug("Чтение строк таблицы {} с ограничением {}", qualifiedTable, safeLimit);

        return executeQuery(sql, table, safeLimit);
    }

    @Override
    public List<Map<String, Object>> readRowsAfter(String table, String keyColumn, long afterKey, int limit) {
        String qualifiedTable = metadataProvider.qualifiedTableName(table);
        String key = requireSimpleIdentifier(keyColumn);
        int safeLimit = Math.max(limit, 1);

        String sql = "SELECT * FROM (SELECT * FROM " + qualifiedTable + " WHERE " + key + " > ? ORDER BY " + key
            + ") WHERE ROWNUM <= ?";
        log.debug("Чтение страницы таблицы {} после {} с ограничением {}",
            qualifiedTable, afterKey, safeLimit);

        return executeQuery(sql, table, afterKey, safeLimit);
    }

    @Override
    public List<Map<String, Object>> readRowsAfter(String table, String keyColumn, long afterKey, long maxKey,
                                                   int limit, List<String> columns) {
        String qualifiedTable = metadataProvider.qualifiedTableName(table);
        String key = requireSimpleIdentifier(keyColumn);
        int safeLimit = Math.max(limit, 1);
        String select = selectList(columns);

        String sql = "SELECT * FROM (SELECT " + select + " FROM " + qualifiedTable
            + " WHERE " + key + " > ? AND " + key + " <= ? ORDER BY " + key
            + ") WHERE ROWNUM <= ?";
        log.debug("Чтение страницы таблицы {} после {} до {} с ограничением {}",
            qualifiedTable, afterKey, maxKey, safeLimit);

        return executeQuery(sql, table, afterKey, maxKey, safeLimit);
    }
`,
          },
        ],
      },
    ],
  },
  {
    id: 'schema-migration',
    label: 'module-schema-migration',
    port: '8084',
    summary:
      'Schema migration: Oracle metadata → PostgreSQL DDL и type fidelity.',
    files: [
      {
        id: 'postgres-type-mapper',
        name: 'PostgresTypeMapper.java',
        path:
          'module-schema-migration/src/main/java/baileyseyes/oracletopostgres/schema/generator/PostgresTypeMapper.java',
        githubUrl: githubBlobUrl(
          'module-schema-migration/src/main/java/baileyseyes/oracletopostgres/schema/generator/PostgresTypeMapper.java',
        ),
        language: 'java',
        summary:
          'Преобразование Oracle-типов, defaults и fidelity warnings.',
        snippets: [
          {
            id: 'postgres-type-mapper-snip',
            title: 'map() · defaultClause() · mapNumber()',
            startLine: 16,
            endLine: 148,
            note:
              'NUMBER(1)→BOOLEAN, precision→INTEGER/BIGINT/NUMERIC, BYTE/timestamp/LONG/INTERVAL warnings. Identity только для integer-типов.',
            code: String.raw`    public MappedType map(OracleColumn column) {
        String typeName = upper(column.typeName());
        String pgType;
        String warning = null;

        if (typeName.startsWith("NUMBER")) {
            pgType = mapNumber(column);
        } else if (typeName.startsWith("VARCHAR2") || typeName.startsWith("NVARCHAR2")) {
            pgType = column.size() > 0 ? "VARCHAR(" + column.size() + ")" : "TEXT";
        } else if (typeName.startsWith("CHAR") || typeName.startsWith("NCHAR")) {
            pgType = "CHAR(" + Math.max(column.size(), 1) + ")";
        } else if (typeName.contains("JSON")) {
            pgType = "JSONB";
        } else if (typeName.contains("CLOB")) {
            pgType = "TEXT";
        } else if (typeName.contains("BLOB") || typeName.startsWith("RAW") || typeName.contains("LONG RAW")) {
            pgType = "BYTEA";
        } else if (typeName.startsWith("LONG")) {
            pgType = "TEXT";
            warning = "Oracle LONG для колонки " + column.name() + " преобразован в TEXT";
        } else if (typeName.startsWith("DATE")) {
            pgType = "TIMESTAMP";
        } else if (typeName.startsWith("TIMESTAMP")) {
            pgType = typeName.contains("WITH TIME ZONE") && !typeName.contains("LOCAL")
                ? "TIMESTAMPTZ"
                : "TIMESTAMP";
        } else if (typeName.startsWith("BINARY_DOUBLE") || typeName.startsWith("DOUBLE")) {
            pgType = "DOUBLE PRECISION";
        } else if (typeName.startsWith("BINARY_FLOAT")) {
            pgType = "REAL";
        } else if (typeName.startsWith("FLOAT")) {
            pgType = "DOUBLE PRECISION";
        } else if (typeName.startsWith("BOOLEAN")) {
            pgType = "BOOLEAN";
        } else {
            pgType = "TEXT";
            warning = "Неизвестный Oracle-тип " + column.typeName() + " для колонки " + column.name()
                + "; использован TEXT";
        }

        warning = appendWarning(warning, semanticWarning(typeName, column));

        boolean identity = column.identity();

        if (identity && !isIntegerType(pgType)) {
            identity = false;
            warning = "Identity-колонка " + column.name() + " имеет нецелевой тип " + pgType
                + "; identity не создаётся";
        }

        if (identity) {
            pgType = pgType + " GENERATED BY DEFAULT AS IDENTITY";
        }

        return new MappedType(pgType, identity, warning);
    }

    public String defaultClause(OracleColumn column, MappedType mapped, List<String> warnings) {
        if (column.identity()) {
            return null;
        }

        String value = column.defaultValue();

        if (value == null || value.isBlank() || "NULL".equalsIgnoreCase(value.trim())) {
            return null;
        }

        value = value.trim();
        String normalized = value.toUpperCase(Locale.ROOT);

        if (normalized.contains("NEXTVAL") || normalized.contains("CURRVAL")
            || normalized.contains("NEXT VALUE FOR")) {
            warnings.add("Default sequence.nextval для " + column.name() + " не перенесён автоматически");
            return null;
        }

        if (normalized.contains("TO_DATE") || normalized.contains("TO_TIMESTAMP")
            || normalized.contains("TO_CHAR") || normalized.contains("TO_NUMBER")
            || normalized.contains("SYS_GUID") || normalized.contains("SYS_CONTEXT")
            || normalized.contains("DBMS_RANDOM") || normalized.contains("DECODE")
            || normalized.contains("NVL") || normalized.contains("UID")
            || normalized.equals("USER")) {
            warnings.add("Default " + value + " для " + column.name() + " требует ручного преобразования");
            return null;
        }

        if (mapped.targetType().toUpperCase(Locale.ROOT).startsWith("BOOLEAN")) {
            String booleanValue = value.replace("'", "").replace("\"", "").trim();

            if ("0".equals(booleanValue) || "false".equalsIgnoreCase(booleanValue)) {
                return "FALSE";
            }

            if ("1".equals(booleanValue) || "true".equalsIgnoreCase(booleanValue)) {
                return "TRUE";
            }
        }

        if (normalized.contains("LOCALTIMESTAMP") || normalized.contains("SYSDATE")
            || normalized.contains("SYSTIMESTAMP") || normalized.contains("CURRENT_TIMESTAMP")) {
            return "CURRENT_TIMESTAMP";
        }

        return value;
    }

    private String mapNumber(OracleColumn column) {
        int precision = column.size();
        int scale = column.decimalDigits();

        if (precision <= 0) {
            return "NUMERIC";
        }

        if (scale > 0) {
            return "NUMERIC(" + precision + "," + scale + ")";
        }

        if (precision <= 1) {
            return "BOOLEAN";
        }

        if (precision <= 9) {
            return "INTEGER";
        }

        if (precision <= 19) {
            return "BIGINT";
        }

        return "NUMERIC(" + precision + ",0)";
    }`,
          },
        ],
      },
      {
        id: 'postgres-ddl-generator',
        name: 'PostgresDdlGenerator.java',
        path:
          'module-schema-migration/src/main/java/baileyseyes/oracletopostgres/schema/generator/PostgresDdlGenerator.java',
        githubUrl: githubBlobUrl(
          'module-schema-migration/src/main/java/baileyseyes/oracletopostgres/schema/generator/PostgresDdlGenerator.java',
        ),
        language: 'java',
        summary:
          'Генерация SchemaMigrationPlan и PostgreSQL DDL.',
        snippets: [
          {
            id: 'postgres-ddl-generator-snip',
            title: 'generate()',
            startLine: 41,
            endLine: 114,
            note:
              'Фазы SCHEMA/SEQUENCE/TABLE/FK/INDEX/COMMENT, drift только через nullable-колонки. Warnings и unsupportedObjects попадают в SchemaMigrationPlan.',
            code: String.raw`    public SchemaMigrationPlan generate(OracleSchema source, PostgresTargetSnapshot target) {
        String targetSchema = target.schema();
        List<SchemaDdlStatement> statements = new ArrayList<>();
        List<String> warnings = new ArrayList<>();
        Set<String> usedNames = new HashSet<>();
        Set<String> existingTables = target.tables();
        Set<String> newTables = new LinkedHashSet<>();

        add(statements, "SCHEMA", "SCHEMA", targetSchema,
            "CREATE SCHEMA IF NOT EXISTS " + quote(targetSchema));

        for (OracleSequence sequence : source.sequences()) {
            add(statements, "SEQUENCE", "SEQUENCE", sequence.name(),
                "CREATE SEQUENCE IF NOT EXISTS " + quote(targetSchema) + "." + quote(name(sequence.name()))
                    + " START WITH " + Math.max(sequence.startWith(), 1)
                    + " INCREMENT BY " + sequence.incrementBy());
        }

        addMappingTable(statements, targetSchema);

        for (OracleTable table : source.tables()) {
            String targetTable = table.name().toLowerCase(Locale.ROOT);

            if (!existingTables.contains(targetTable)) {
                newTables.add(targetTable);
                add(statements, "TABLE", "TABLE", table.name(), createTable(targetSchema, table, usedNames, warnings));
            } else {
                addMissingColumns(statements, targetSchema, table, target.columns().getOrDefault(targetTable, Set.of()),
                    warnings);
            }
        }

        for (OracleTable table : source.tables()) {
            String targetTable = table.name().toLowerCase(Locale.ROOT);

            if (!newTables.contains(targetTable)) {
                continue;
            }

            for (OracleForeignKey key : table.foreignKeys()) {
                add(statements, "FOREIGN_KEY", "FOREIGN_KEY", key.name(),
                    foreignKey(targetSchema, table, key, usedNames));
            }

            for (OracleIndex index : table.indexes()) {
                if (!index.unique()) {
                    add(statements, "INDEX", "INDEX", index.name(),
                        index(targetSchema, table, index, usedNames));
                }
            }
        }

        for (OracleTable table : source.tables()) {
            addComments(statements, targetSchema, table);
        }

        for (var unsupported : source.unsupportedObjects()) {
            warnings.add("Не переносится автоматически: " + unsupported.type() + " (" + unsupported.count() + ")");
        }

        log.info("Сгенерирован DDL: source={}, target={}, tables={}, statements={}, newTables={}",
            source.schema(), targetSchema, source.tables().size(), statements.size(), newTables.size());

        return SchemaMigrationPlan.builder()
            .sourceSchema(source.schema())
            .targetSchema(targetSchema)
            .targetEmpty(existingTables.isEmpty())
            .tables(source.tables().size())
            .statements(statements.size())
            .ddl(statements)
            .warnings(warnings)
            .unsupportedObjects(source.unsupportedObjects())
            .build();
    }`,
          },
        ],
      },
    ],
  },
];
