import { githubBlobUrl } from '../lib/github';
import type { PipelineCodeSnippet } from '../types/pipeline';

export const PIPELINE_SNIPPETS = {
  plan: {
    id: 'pipeline-plan',
    fileName: 'TablePlanner.java',
    filePath:
      'barge-spring-boot-starter/src/main/java/io/github/baileyseye/migration/core/plan/TablePlanner.java',
    githubUrl:
      'https://github.com/baileyseye/barge-spring-boot-starter/blob/main/src/main/java/io/github/baileyseye/migration/core/plan/TablePlanner.java',
    language: 'java',
    startLine: 91,
    endLine: 176,
    code: String.raw`  public List<TablePlan> buildPlans(String requestedTable) {
    planningNotes.set(new ArrayList<>());
    Set<String> include = lowerSet(properties.getIncludeTables());
    List<String> excludePatterns = lowerPatterns(properties.getExcludeTables());
    String requested = requestedTable == null || requestedTable.isBlank()
      ? null
      : requestedTable.trim().toLowerCase(Locale.ROOT);

    Map<String, String> targetTablesByName = new LinkedHashMap<>();

    for (String targetTable : targetWriter.listTables()) {
      targetTablesByName.put(targetTable.toLowerCase(Locale.ROOT), targetTable);
    }

    List<String> sourceTables = metadataProvider.listTables();
    warnAboutUnknownTableMappings(sourceTables);
    Set<String> sourceTableNames = new LinkedHashSet<>();

    for (String sourceTable : sourceTables) {
      sourceTableNames.add(sourceTable.toLowerCase(Locale.ROOT));
    }

    for (String included : include) {
      if (!sourceTableNames.contains(included)) {
        throw new MigrationException("include-tables entry '" + included
          + "' does not match any source table");
      }
    }

    Map<String, TablePlan> plansByTarget = new LinkedHashMap<>();

    for (String sourceTable : sourceTables) {
      String sourceLower = sourceTable.toLowerCase(Locale.ROOT);
      String resolvedTarget = resolveTargetTable(sourceTable);

      if (requested != null) {
        if (!sourceLower.equals(requested) && !resolvedTarget.equals(requested)) {
          continue;
        }
      } else if (!include.isEmpty() && !include.contains(sourceLower)) {
        continue;
      }

      if (isSystemTable(sourceLower) || isExcluded(sourceLower, excludePatterns)) {
        continue;
      }

      String targetTable = targetTablesByName.get(resolvedTarget);

      if (targetTable == null) {
        String message = "Target table '" + resolvedTarget + "' for source table '"
          + sourceTable + "' does not exist. Create it, map it with table-mapping, "
          + "exclude the source table, or set fail-on-missing-target-table=false";

        if (requested != null || include.contains(sourceLower)
          || properties.isFailOnMissingTargetTable()) {
          throw new MigrationException(message);
        }

        log.warn(message);
        addPlanningNote("table " + sourceTable + " -> target table " + resolvedTarget
          + " does not exist; skipped");
        continue;
      }

      String targetKey = targetTable.toLowerCase(Locale.ROOT);
      TablePlan existing = plansByTarget.get(targetKey);

      if (existing != null) {
        throw new MigrationException("Source tables '" + existing.sourceTable() + "' and '"
          + sourceTable + "' both map to target table '" + targetTable + "'");
      }

      plansByTarget.put(targetKey, buildPlan(sourceTable, targetTable));
    }

    if (requested != null && plansByTarget.isEmpty()) {
      throw new MigrationException("Requested table '" + requestedTable
        + "' was not found in the source or target");
    }

    List<TablePlan> ordered = orderByForeignKeys(plansByTarget);
    log.info("Migration plans: {}", ordered.stream().map(TablePlan::targetTable).toList());

    return ordered;
  }`,
  },
  sourceGuard: {
    id: 'pipeline-sourceGuard',
    fileName: 'OracleSourceGuard.java',
    filePath:
      'barge-spring-boot-starter/src/main/java/io/github/baileyseye/migration/core/guard/OracleSourceGuard.java',
    githubUrl:
      'https://github.com/baileyseye/barge-spring-boot-starter/blob/main/src/main/java/io/github/baileyseye/migration/core/guard/OracleSourceGuard.java',
    language: 'java',
    startLine: 37,
    endLine: 99,
    code: String.raw`  public Snapshot capture() {
    BargeMigrationProperties.SourceGuard guard = properties.getSourceGuard();

    if (!guard.isEnabled()) {
      return new Snapshot(-1, null);
    }

    if (guard.isRequireIdle() && !guard.isFailOnScnChange()
      && scopeWarningLogged.compareAndSet(false, true)) {
      log.warn("source-guard.require-idle checks only active sessions in schema {}; writes from "
        + "other schemas are not detected and SCN changes are not fatal because "
        + "source-guard.fail-on-scn-change=false", schema());
    }

    long activeSessions = guard.isRequireIdle() ? activeSessions() : -1;

    if (guard.isRequireIdle() && activeSessions > 0) {
      throw new MigrationConflictException("Oracle source schema '" + schema() + "' has "
        + activeSessions + " active user session(s). Stop all source writes before initial-load "
        + "or disable barge.migration.source-guard.require-idle.");
    }

    Long scn = guard.isCaptureScn() ? currentScn() : null;
    log.info("Oracle source guard: schema={}, activeSessions={}, scn={}",
      schema(), activeSessions, scn);

    return new Snapshot(activeSessions, scn);
  }

  public void verify(Snapshot snapshot) {
    BargeMigrationProperties.SourceGuard guard = properties.getSourceGuard();

    if (!guard.isEnabled()) {
      return;
    }

    if (guard.isRequireIdle()) {
      long activeSessions = activeSessions();

      if (activeSessions > 0) {
        throw new MigrationConflictException("Oracle source schema '" + schema() + "' has "
          + activeSessions + " active user session(s) after the load. The source was not idle "
          + "during migration.");
      }
    }

    if (guard.isCaptureScn()) {
      Long scn = currentScn();

      if (snapshot.scn() != null && scn != null && !snapshot.scn().equals(scn)) {
        String message = "Oracle source SCN changed during migration: " + snapshot.scn()
          + " -> " + scn + ". Verify that no source writes occurred.";

        if (guard.isFailOnScnChange()) {
          throw new MigrationConflictException(message);
        }

        log.info(message);
      }

      log.info("Oracle source guard completed: scn={}", scn);
    }
  }`,
  },
  preLoad: {
    id: 'pipeline-preLoad',
    fileName: 'public-pre-load.sql',
    filePath:
      'module-migration/src/main/resources/initial-load/public-pre-load.sql',
    githubUrl: githubBlobUrl(
      'module-migration/src/main/resources/initial-load/public-pre-load.sql',
    ),
    language: 'sql',
    startLine: 1,
    endLine: 6,
    code: String.raw`-- initial-load: снятие вторичных ограничений public-схемы.
-- PK не трогаем: он нужен для идентификации и относительно дешёв при COPY.
ALTER TABLE IF EXISTS "public"."orders" DROP CONSTRAINT IF EXISTS "fk_orders_user";
ALTER TABLE IF EXISTS "public"."orders" DROP CONSTRAINT IF EXISTS "uk_orders_order_number";
ALTER TABLE IF EXISTS "public"."users" DROP CONSTRAINT IF EXISTS "uk_users_username";
ALTER TABLE IF EXISTS "public"."users" DROP CONSTRAINT IF EXISTS "uk_users_email";`,
  },
  usersCopy: {
    id: 'pipeline-usersCopy',
    fileName: 'OracleRowReader.java',
    filePath:
      'barge-spring-boot-starter/src/main/java/io/github/baileyseye/migration/core/reader/OracleRowReader.java',
    githubUrl:
      'https://github.com/baileyseye/barge-spring-boot-starter/blob/main/src/main/java/io/github/baileyseye/migration/core/reader/OracleRowReader.java',
    language: 'java',
    startLine: 38,
    endLine: 91,
    code: String.raw`  @Override
  public void forEachChunk(
    String table,
    List<String> columns,
    String keyColumn,
    Long afterKey,
    int chunkSize,
    Consumer<RowChunk> consumer) {
    if (columns.isEmpty()) {
      return;
    }

    int safeChunkSize = Math.max(chunkSize, 1);
    String sql = buildSql(table, columns, keyColumn, afterKey != null);
    int fetchSize = Math.max(properties.getFetchSize(), 1);
    List<Map<String, Object>> buffer = new ArrayList<>(safeChunkSize);
    long[] lastKey = {afterKey == null ? Long.MIN_VALUE : afterKey};

    try {
      jdbcTemplate.query(
        connection -> {
          PreparedStatement statement = connection.prepareStatement(
            sql, ResultSet.TYPE_FORWARD_ONLY, ResultSet.CONCUR_READ_ONLY);
          statement.setFetchSize(fetchSize);

          if (afterKey != null) {
            statement.setLong(1, afterKey);
          }

          return statement;
        },
        resultSet -> {
          Map<String, Object> row = readRow(resultSet, columns);
          buffer.add(row);

          if (keyColumn != null) {
            lastKey[0] = asLong(resultSet.getObject(keyColumn));
          }

          if (buffer.size() >= safeChunkSize) {
            consumer.accept(new RowChunk(List.copyOf(buffer), lastKey[0]));
            buffer.clear();
          }
        });

      if (!buffer.isEmpty()) {
        consumer.accept(new RowChunk(List.copyOf(buffer), lastKey[0]));
      }
    } catch (MigrationException exception) {
      throw exception;
    } catch (RuntimeException exception) {
      throw new SourceAccessException("Unable to read Oracle table '" + table + "'", exception);
    }
  }`,
  },
  ordersCopy: {
    id: 'pipeline-ordersCopy',
    fileName: 'PostgresTargetWriter.java',
    filePath:
      'barge-spring-boot-starter/src/main/java/io/github/baileyseye/migration/core/writer/PostgresTargetWriter.java',
    githubUrl:
      'https://github.com/baileyseye/barge-spring-boot-starter/blob/main/src/main/java/io/github/baileyseye/migration/core/writer/PostgresTargetWriter.java',
    language: 'java',
    startLine: 290,
    endLine: 303,
    code: String.raw`  @Override
  public long write(TablePlan plan, List<Map<String, Object>> rows) {
    if (rows.isEmpty()) {
      return 0;
    }

    Long copied = copy(plan, rows);

    if (copied != null) {
      return copied;
    }

    return batchInsert(plan, rows);
  }`,
  },
  genericLoad: {
    id: 'pipeline-genericLoad',
    fileName: 'OracleToPostgresTypeMapper.java',
    filePath:
      'barge-spring-boot-starter/src/main/java/io/github/baileyseye/migration/core/type/OracleToPostgresTypeMapper.java',
    githubUrl:
      'https://github.com/baileyseye/barge-spring-boot-starter/blob/main/src/main/java/io/github/baileyseye/migration/core/type/OracleToPostgresTypeMapper.java',
    language: 'java',
    startLine: 18,
    endLine: 77,
    code: String.raw`  public String map(ColumnMetadata column) {
    return map(column.typeName(), column.jdbcType(), column.size(), column.decimalDigits());
  }

  /** Maps a single Oracle type to a PostgreSQL type. */
  public String map(String typeName, int jdbcType, int size, int scale) {
    String oracleType = typeName == null ? "" : typeName.toUpperCase(Locale.ROOT);

    if (oracleType.startsWith("TIMESTAMP")) {
      if (!oracleType.contains("TIME ZONE")) {
        return "timestamp";
      }

      return oracleType.contains("LOCAL TIME ZONE") ? "timestamp" : "timestamptz";
    }

    if (oracleType.startsWith("INTERVAL")) {
      return "interval";
    }

    if (oracleType.equals("DATE")) {
      return "timestamp";
    }

    if (oracleType.contains("BINARY_FLOAT")) {
      return "real";
    }

    if (oracleType.contains("BINARY_DOUBLE")) {
      return "double precision";
    }

    if (oracleType.equals("FLOAT") || oracleType.startsWith("FLOAT(")
      || oracleType.equals("REAL") || oracleType.equals("DOUBLE PRECISION")) {
      return "numeric";
    }

    return switch (jdbcType) {
      case Types.NUMERIC, Types.DECIMAL -> mapNumber(size, scale);
      case Types.TINYINT, Types.SMALLINT -> "smallint";
      case Types.INTEGER -> "integer";
      case Types.BIGINT -> "bigint";
      case Types.FLOAT, Types.REAL -> "real";
      case Types.DOUBLE -> "double precision";
      case Types.CHAR, Types.NCHAR -> "char(" + positive(size, 1) + ")";
      case Types.VARCHAR, Types.NVARCHAR -> mapVarchar(size);
      case Types.LONGVARCHAR, Types.LONGNVARCHAR, Types.CLOB, Types.NCLOB -> "text";
      case Types.BINARY, Types.VARBINARY, Types.LONGVARBINARY, Types.BLOB -> "bytea";
      case Types.DATE -> "date";
      case Types.TIME -> "time";
      case Types.TIME_WITH_TIMEZONE -> "time with time zone";
      case Types.TIMESTAMP -> "timestamp";
      case Types.TIMESTAMP_WITH_TIMEZONE -> "timestamptz";
      case Types.BOOLEAN, Types.BIT -> "boolean";
      case Types.SQLXML -> "xml";
      case Types.ROWID -> "varchar(18)";
      case Types.ARRAY -> "text[]";
      default -> mapByName(oracleType, size, scale);
    };
  }`,
  },
  restartSequences: {
    id: 'pipeline-restartSequences',
    fileName: 'PostgresTargetWriter.java',
    filePath:
      'barge-spring-boot-starter/src/main/java/io/github/baileyseye/migration/core/writer/PostgresTargetWriter.java',
    githubUrl:
      'https://github.com/baileyseye/barge-spring-boot-starter/blob/main/src/main/java/io/github/baileyseye/migration/core/writer/PostgresTargetWriter.java',
    language: 'java',
    startLine: 305,
    endLine: 367,
    code: String.raw`  @Override
  public void restartSequences(String table) {
    String schemaFilter = schemaOrNull();

    List<SequenceColumn> columns = jdbcTemplate.query(
      "SELECT column_name, is_identity"
        + " FROM information_schema.columns"
        + " WHERE table_schema = COALESCE(?, current_schema()) AND table_name = ?"
        + " AND (is_identity = 'YES' OR column_default LIKE 'nextval(%')"
        + " ORDER BY ordinal_position",
      (resultSet, rowNumber) -> new SequenceColumn(
        resultSet.getString("column_name"),
        "YES".equalsIgnoreCase(resultSet.getString("is_identity"))),
      schemaFilter, table);

    for (SequenceColumn column : columns) {
      OptionalLong max = maxKey(table, column.columnName());

      if (max.isEmpty()) {
        continue;
      }

      if (max.getAsLong() == Long.MAX_VALUE) {
        throw new MigrationConfigurationException("MAX(" + column.columnName() + ") of table '"
          + table + "' is Long.MAX_VALUE; the sequence cannot be advanced. "
          + "Set it manually before the application starts.");
      }

      String sequence = serialSequence(table, column.columnName());

      if (sequence == null || sequence.isBlank()) {
        continue;
      }

      SequenceState state = sequenceState(sequence);
      BigInteger next = nextSequenceValue(max.getAsLong(), state, sequence);

      if (next.compareTo(BigInteger.valueOf(state.maxValue())) > 0) {
        throw new MigrationConfigurationException("MAX(" + column.columnName() + ") of table '"
          + table + "' requires sequence value " + next + ", which exceeds the maximum of '"
          + sequence + "' (" + state.maxValue() + "). Set it manually before the application starts.");
      }

      if (next.compareTo(BigInteger.valueOf(Long.MAX_VALUE)) > 0) {
        throw new MigrationConfigurationException("MAX(" + column.columnName() + ") of table '"
          + table + "' is Long.MAX_VALUE; the sequence '" + sequence
          + "' cannot be advanced. Set it manually before the application starts.");
      }

      long nextValue = next.longValueExact();
      long currentValue = state.lastValue() == null ? state.startValue() : state.lastValue();

      if (currentValue >= nextValue) {
        continue;
      }

      if (nextValue < state.minValue()) {
        jdbcTemplate.execute("ALTER SEQUENCE " + sequence + " MINVALUE " + nextValue);
      }

      jdbcTemplate.execute("ALTER SEQUENCE " + sequence + " RESTART WITH " + nextValue);
    }
  }`,
  },
  populateMapping: {
    id: 'pipeline-populateMapping',
    fileName: 'InitialLoadMigrationService.java',
    filePath:
      'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/InitialLoadMigrationService.java',
    githubUrl: githubBlobUrl(
      'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/InitialLoadMigrationService.java',
    ),
    language: 'java',
    startLine: 357,
    endLine: 382,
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
  postLoad: {
    id: 'pipeline-postLoad',
    fileName: 'public-post-load.sql',
    filePath:
      'module-migration/src/main/resources/initial-load/public-post-load.sql',
    githubUrl: githubBlobUrl(
      'module-migration/src/main/resources/initial-load/public-post-load.sql',
    ),
    language: 'sql',
    startLine: 1,
    endLine: 11,
    code: String.raw`-- initial-load: восстановление ограничений public-схемы после COPY.
-- FK создаётся NOT VALID и затем валидируется отдельным шагом.
-- Tune под железо; SET LOCAL действует в транзакции script runner.
SET LOCAL maintenance_work_mem = '512MB';
SET LOCAL max_parallel_maintenance_workers = 4;
ALTER TABLE "public"."users" ADD CONSTRAINT "uk_users_username" UNIQUE ("username");
ALTER TABLE "public"."users" ADD CONSTRAINT "uk_users_email" UNIQUE ("email");
ALTER TABLE "public"."orders" ADD CONSTRAINT "uk_orders_order_number" UNIQUE ("order_number");
ALTER TABLE "public"."orders" ADD CONSTRAINT "fk_orders_user"
  FOREIGN KEY ("user_id") REFERENCES "public"."users" ("id") NOT VALID;
ALTER TABLE "public"."orders" VALIDATE CONSTRAINT "fk_orders_user";`,
  },
  validation: {
    id: 'pipeline-validation',
    fileName: 'MigrationEngine.java',
    filePath:
      'barge-spring-boot-starter/src/main/java/io/github/baileyseye/migration/core/MigrationEngine.java',
    githubUrl:
      'https://github.com/baileyseye/barge-spring-boot-starter/blob/main/src/main/java/io/github/baileyseye/migration/core/MigrationEngine.java',
    language: 'java',
    startLine: 578,
    endLine: 626,
    code: String.raw`  private boolean validate(String jobId, List<TablePlan> plans, MigrationJobState state) {
    if (!properties.isValidateAfterLoad()) {
      auditRepository.recordValidationSkipped(jobId);

      return false;
    }

    state.phase("VALIDATING");
    state.checkCancelled();
    List<ValidationResult> results;

    try {
      results = validator.validate(plans);
    } catch (RuntimeException failure) {
      try {
        auditRepository.recordValidationFailure(jobId, failure.getMessage());
      } catch (RuntimeException auditFailure) {
        failure.addSuppressed(auditFailure);
        log.warn("Unable to store validation failure for migration job {}", jobId, auditFailure);
      }

      throw failure;
    }

    auditRepository.recordValidation(jobId, results);
    state.checkCancelled();
    List<ValidationResult> mismatches = results.stream().filter(result -> !result.matches()).toList();

    if (mismatches.isEmpty()) {
      log.info("Validation passed for {} tables", results.size());

      return true;
    }

    String details = mismatches.stream()
      .map(result -> result.table()
        + " rows source=" + result.sourceRows() + " target=" + result.targetRows()
        + (result.differences().isEmpty() ? "" : " differences=" + result.differences()))
      .reduce((left, right) -> left + "; " + right)
      .orElse("");

    if (properties.isFailOnValidationMismatch()) {
      throw new MigrationValidationException("Validation failed: " + details, results);
    }

    log.warn("Validation mismatches: {}", details);

    return false;
  }`,
  },
} as const satisfies Record<string, PipelineCodeSnippet>;
