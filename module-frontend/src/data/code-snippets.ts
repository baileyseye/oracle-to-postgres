import { githubBlobUrl } from '../lib/github';
import type { CodeModule } from '../types/code';

export const CODE_MODULES: readonly CodeModule[] = [
  {
    id: 'migration',
    label: 'module-migration',
    port: '8083',
    summary:
      'Data migration: initial-load через barge-spring-boot-starter, async jobs и schema diff.',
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
          "Адаптер barge-spring-boot-starter: initial-load, job-снимки и перевод ошибок в контракт модуля.",
        snippets: [
          {
            id: 'initial-load-migration-service-snip',
            title: 'migrateAll() · startAsync() · getJob() · cancel()',
            startLine: 69,
            endLine: 122,
            note:
              "migrateAll() вызывает MigrationRunner.runAll(): стартер сам строит план, держит advisory lock, читает Oracle, пишет COPY, ретраит, валидирует и ведёт аудит. startAsync/cancel/getJob делегируют job-снимки стартера; исключения стартера переводятся в коды модуля (409/422/503).",
            code: String.raw`    /**
     * Синхронно запускает initial-load и возвращает отчёт в формате модуля.
     */
    public MigrationReport migrateAll() {
        try {
            io.github.baileyseye.migration.core.model.MigrationReport report = migrationRunner.runAll();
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
            id: 'initial-load-job-response-snip',
            title: 'toJobResponse()',
            startLine: 215,
            endLine: 259,
            note:
              "Снимок job стартера дополняется audit-записью migration_job и строками migration_job_table, затем маппится в существующий MigrationJobResponse: mode INITIAL_LOAD, phase, rowsLoaded, tablesProgress, report и error.",
            code: String.raw`    private MigrationJobResponse toJobResponse(JobSnapshot snapshot) {
        MigrationAuditRepository.AuditRecord audit = findAudit(snapshot.jobId());
        Long sourceScn = audit != null && audit.sourceScn() != null
            ? audit.sourceScn()
            : snapshot.sourceScn();
        Boolean validated = audit != null && audit.validated() != null
            ? audit.validated()
            : snapshot.validated();
        String validationSummary = audit != null && audit.validationSummary() != null
            ? audit.validationSummary()
            : snapshot.validationSummary();
        LocalDateTime startedAt = toLocalDateTime(snapshot.startedAt());
        Instant end = snapshot.finishedAt() == null ? Instant.now() : snapshot.finishedAt();
        LocalDateTime finishedAt = toLocalDateTime(snapshot.finishedAt());
        long durationSeconds = snapshot.startedAt() == null
            ? 0
            : Math.max(Duration.between(snapshot.startedAt(), end).toSeconds(), 0);
        Long rowsPerSecond = durationSeconds > 0 && snapshot.rowsLoaded() > 0
            ? snapshot.rowsLoaded() / durationSeconds
            : null;
        MigrationReport report = snapshot.finishedAt() == null
            ? null
            : toJobReport(snapshot.jobId(), sourceScn, validated, validationSummary, startedAt, finishedAt);

        return new MigrationJobResponse(
            snapshot.jobId(),
            "INITIAL_LOAD",
            snapshot.status().name(),
            snapshot.phase(),
            snapshot.currentTable() != null ? snapshot.currentTable() : snapshot.requestedTable(),
            null,
            snapshot.rowsLoaded(),
            null,
            sourceScn,
            null,
            snapshot.tablesTotal(),
            snapshot.tablesCompleted(),
            rowsPerSecond,
            null,
            startedAt,
            finishedAt,
            durationSeconds,
            report,
            snapshot.error());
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
          "Синхронный запуск initial-load через адаптер barge starter.",
        snippets: [
          {
            id: 'migration-run-service-snip',
            title: 'run()',
            startLine: 23,
            endLine: 28,
            note:
              "Единственный режим переноса данных: initial-load. Сервис делегирует загрузку InitialLoadMigrationService, который вызывает MigrationRunner стартера.",
            code: String.raw`    /**
     * Запускает initial-load синхронно.
     */
    public MigrationReport run() {
        return initialLoadMigration.migrateAll();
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
          "Фасад async job: делегирует start/get/cancel адаптеру стартера.",
        snippets: [
          {
            id: 'migration-job-manager-snip',
            title: 'start() · get() · cancel()',
            startLine: 19,
            endLine: 38,
            note:
              "Состояние, прогресс, отмена и аудит initial-load job обслуживает barge starter; фасад только делегирует вызовы адаптеру модуля.",
            code: String.raw`    /**
     * Запускает миграцию в фоне и возвращает начальное состояние job.
     */
    public MigrationJobResponse start() {
        return initialLoadMigrationService.startAsync();
    }

    /**
     * Возвращает состояние job из памяти стартера или из audit-таблицы.
     */
    public MigrationJobResponse get(String jobId) {
        return initialLoadMigrationService.getJob(jobId);
    }

    /**
     * Запрашивает отмену running job между чанками.
     */
    public MigrationJobResponse cancel(String jobId) {
        return initialLoadMigrationService.cancel(jobId);
    }`,
          },
        ],
      },
      {
        id: 'migration-statistics-service',
        name: 'MigrationStatisticsService.java',
        path:
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/MigrationStatisticsService.java',
        githubUrl: githubBlobUrl(
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/MigrationStatisticsService.java',
        ),
        language: 'java',
        summary:
          "COUNT(*) в Oracle и PostgreSQL для /status.",
        snippets: [
          {
            id: 'migration-statistics-service-snip',
            title: 'getStatus()',
            startLine: 33,
            endLine: 40,
            note:
              "GET /status сравнивает количество users и orders в Oracle-источнике и PostgreSQL-приёмнике.",
            code: String.raw`    public MigrationStatus getStatus() {
        return MigrationStatus.builder()
            .sourceUsers(countSource(USERS_TABLE))
            .targetUsers(targetGateway.countUsers())
            .sourceOrders(countSource(ORDERS_TABLE))
            .targetOrders(targetGateway.countOrders())
            .build();
    }`,
          },
        ],
      },
      {
        id: 'postgres-target-gateway',
        name: 'PostgresTargetGateway.java',
        path:
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/target/service/PostgresTargetGateway.java',
        githubUrl: githubBlobUrl(
          'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/target/service/PostgresTargetGateway.java',
        ),
        language: 'java',
        summary:
          "Метаданные, таблицы, advisory lock и счётчики PostgreSQL-приёмника.",
        snippets: [
          {
            id: 'postgres-target-gateway-snip',
            title: 'requireTable() · countUsers() · countOrders()',
            startLine: 139,
            endLine: 168,
            note:
              "Проверка наличия target-таблицы и счётчики строк для /status и /schema/diff. Имена таблиц фиксированы, схема берётся из migration.target.schema и экранируется.",
            code: String.raw`    /**
     * Проверяет, что Liquibase уже создал таблицу в PostgreSQL.
     */
    public void requireTable(String table) {
        String schema = properties.getSchema();
        String schemaFilter = schema == null || schema.isBlank() ? null : schema;

        try {
            Integer count = targetJdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.tables"
                    + " WHERE table_schema = COALESCE(?, current_schema()) AND table_name = ?",
                Integer.class, schemaFilter, table);

            if (count == null || count == 0) {
                throw new TargetAccessException("Таблица '" + table + "' отсутствует в PostgreSQL. "
                    + "Создайте схему через Liquibase module-postgres "
                    + "или POST /api/v1/schema-migration/apply.");
            }
        } catch (DataAccessException exception) {
            throw new TargetAccessException("Не удалось проверить наличие таблицы '" + table + "' в PostgreSQL", exception);
        }
    }

    public long countUsers() {
        return count(USERS_TABLE);
    }

    public long countOrders() {
        return count(ORDERS_TABLE);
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
          "JDBC-чтение Oracle с ROWNUM для preview-эндпоинтов и schema diff.",
        snippets: [
          {
            id: 'oracle-row-reader-snip',
            title: 'readRows() · readRowsAfter()',
            startLine: 51,
            endLine: 92,
            note:
              "Keyset-чтение с ROWNUM <= ? и списком колонок для REST-preview и диагностики. Initial-load читает данные своим OracleRowReader из barge starter.",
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
