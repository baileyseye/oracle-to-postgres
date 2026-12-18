package baileyseyes.oracletopostgres.migration.service;

import baileyseyes.oracletopostgres.migration.common.exception.MigrationCancelledException;
import baileyseyes.oracletopostgres.migration.common.exception.MigrationConflictException;
import baileyseyes.oracletopostgres.migration.common.exception.MigrationException;
import baileyseyes.oracletopostgres.migration.common.exception.MigrationJobNotFoundException;
import baileyseyes.oracletopostgres.migration.common.exception.MigrationValidationException;
import baileyseyes.oracletopostgres.migration.common.exception.SourceAccessException;
import baileyseyes.oracletopostgres.migration.common.exception.TargetAccessException;
import baileyseyes.oracletopostgres.migration.dto.MigrationJobResponse;
import baileyseyes.oracletopostgres.migration.dto.MigrationReport;
import baileyseyes.oracletopostgres.migration.dto.MigrationValidationReport;
import baileyseyes.oracletopostgres.migration.dto.TableLoadResult;
import baileyseyes.oracletopostgres.migration.dto.ValidationCheck;
import baileyseyes.oracletopostgres.migration.target.config.MigrationTargetProperties;
import io.github.baileyseye.migration.config.BargeMigrationProperties;
import io.github.baileyseye.migration.core.model.JobStatus;
import io.github.baileyseye.migration.core.model.TableReport;
import io.github.baileyseye.migration.job.JobSnapshot;
import io.github.baileyseye.migration.job.MigrationAuditRepository;
import io.github.baileyseye.migration.job.MigrationRunner;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Первичная загрузка Oracle → PostgreSQL через {@code barge-spring-boot-starter}.
 * <br>
 * Планирование, чтение чанками, COPY, ретраи, guard источника, validation,
 * sequences, аудит и advisory lock обслуживаются стартером. Этот сервис
 * адаптирует его отчёт и job-снимки к контракту REST API модуля.
 */
@Slf4j
@Service
public class InitialLoadMigrationService {

    private static final String USERS_TABLE = "users";
    private static final String ORDERS_TABLE = "orders";

    private final MigrationRunner migrationRunner;
    private final MigrationAuditRepository auditRepository;
    private final BargeMigrationProperties bargeProperties;
    private final MigrationTargetProperties targetProperties;
    private final JdbcTemplate targetJdbcTemplate;

    private final AtomicReference<String> activeJobId = new AtomicReference<>();

    public InitialLoadMigrationService(MigrationRunner migrationRunner,
                                       MigrationAuditRepository auditRepository,
                                       BargeMigrationProperties bargeProperties,
                                       MigrationTargetProperties targetProperties,
                                       @Qualifier("targetJdbcTemplate") JdbcTemplate targetJdbcTemplate) {
        this.migrationRunner = migrationRunner;
        this.auditRepository = auditRepository;
        this.bargeProperties = bargeProperties;
        this.targetProperties = targetProperties;
        this.targetJdbcTemplate = targetJdbcTemplate;
    }

    /**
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
    }

    private void ensureNoActiveJob() {
        String jobId = activeJobId.get();

        if (jobId == null) {
            return;
        }

        try {
            JobSnapshot snapshot = migrationRunner.getJob(jobId);

            if (snapshot.status() == JobStatus.RUNNING) {
                throw new MigrationConflictException("Уже выполняется другой запуск миграции");
            }
        } catch (io.github.baileyseye.migration.core.exception.MigrationJobNotFoundException ignored) {
            log.debug("Активный initial-load job {} не найден, сбрасываю блокировку", jobId);
        }

        activeJobId.compareAndSet(jobId, null);
    }

    private void handleCancelForUnknownOrFinishedJob(String jobId) {
        try {
            JobSnapshot snapshot = migrationRunner.getJob(jobId);
            throw new MigrationConflictException("Job уже завершён со статусом " + snapshot.status().name());
        } catch (io.github.baileyseye.migration.core.exception.MigrationJobNotFoundException exception) {
            throw new MigrationJobNotFoundException(jobId);
        } catch (RuntimeException exception) {
            throw translate(exception);
        }
    }

    private MigrationReport toMigrationReport(
        io.github.baileyseye.migration.core.model.MigrationReport report) {
        MigrationAuditRepository.AuditRecord audit = findAudit(report.jobId());
        List<TableLoadResult> genericTables = new ArrayList<>();
        long usersRead = 0;
        long ordersRead = 0;

        for (TableReport tableReport : report.tables()) {
            if (USERS_TABLE.equalsIgnoreCase(tableReport.table())) {
                usersRead = tableReport.rowsLoaded();
            } else if (ORDERS_TABLE.equalsIgnoreCase(tableReport.table())) {
                ordersRead = tableReport.rowsLoaded();
            } else {
                genericTables.add(new TableLoadResult(tableReport.table(), tableReport.rowsLoaded()));
            }
        }

        String validationSummary = audit == null ? null : audit.validationSummary();
        MigrationValidationReport validation = bargeProperties.isValidateAfterLoad()
            ? new MigrationValidationReport(
                report.validated(), validationChecks(report.validated(), validationSummary))
            : null;

        return MigrationReport.builder()
            .mode("INITIAL_LOAD")
            .sourceScn(audit == null ? null : audit.sourceScn())
            .sourceIdle(expectedSourceIdle())
            .validation(validation)
            .startedAt(toLocalDateTime(report.startedAt()))
            .finishedAt(toLocalDateTime(report.finishedAt()))
            .usersRead(usersRead)
            .usersInserted(usersRead)
            .ordersRead(ordersRead)
            .ordersInserted(ordersRead)
            .tables(genericTables)
            .build();
    }

    private MigrationReport validationFailureReport(
        io.github.baileyseye.migration.core.exception.MigrationValidationException exception) {
        List<ValidationCheck> checks = exception.getResults().stream()
            .map(result -> new ValidationCheck(
                result.table() + ".rows",
                String.valueOf(result.sourceRows()),
                String.valueOf(result.targetRows()),
                result.matches(),
                result.differences().isEmpty() ? null : String.join("; ", result.differences())))
            .toList();
        LocalDateTime now = LocalDateTime.now();

        return MigrationReport.builder()
            .mode("INITIAL_LOAD")
            .validation(new MigrationValidationReport(
                checks.stream().allMatch(ValidationCheck::passed), checks))
            .startedAt(now)
            .finishedAt(now)
            .tables(List.of())
            .build();
    }

    private MigrationJobResponse toJobResponse(JobSnapshot snapshot) {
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
    }

    private MigrationReport toJobReport(String jobId,
                                        Long sourceScn,
                                        Boolean validated,
                                        String validationSummary,
                                        LocalDateTime startedAt,
                                        LocalDateTime finishedAt) {
        List<TableLoadResult> genericTables = new ArrayList<>();
        long usersRead = 0;
        long ordersRead = 0;

        for (TableLoadResult table : loadAuditTables(jobId)) {
            if (USERS_TABLE.equalsIgnoreCase(table.table())) {
                usersRead = table.rows();
            } else if (ORDERS_TABLE.equalsIgnoreCase(table.table())) {
                ordersRead = table.rows();
            } else {
                genericTables.add(table);
            }
        }

        MigrationValidationReport validation = validated == null
            ? null
            : new MigrationValidationReport(validated, validationChecks(validated, validationSummary));

        return MigrationReport.builder()
            .mode("INITIAL_LOAD")
            .sourceScn(sourceScn)
            .sourceIdle(expectedSourceIdle())
            .validation(validation)
            .startedAt(startedAt)
            .finishedAt(finishedAt)
            .usersRead(usersRead)
            .usersInserted(usersRead)
            .ordersRead(ordersRead)
            .ordersInserted(ordersRead)
            .tables(genericTables)
            .build();
    }

    private List<ValidationCheck> validationChecks(boolean validated, String summary) {
        if (validated) {
            return List.of();
        }

        return List.of(new ValidationCheck("validation", null, null, false, summary));
    }

    private List<TableLoadResult> loadAuditTables(String jobId) {
        String schema = bargeProperties.getTarget().getSchema();
        String table = bargeProperties.getAudit().getTableName().trim() + "_table";
        String qualified = schema == null || schema.isBlank()
            ? quote(table)
            : quote(schema) + "." + quote(table);

        try {
            return targetJdbcTemplate.query(
                "SELECT table_name, rows_loaded FROM " + qualified + " WHERE job_id = ? ORDER BY table_name",
                (resultSet, rowNumber) -> new TableLoadResult(
                    resultSet.getString("table_name"), resultSet.getLong("rows_loaded")),
                jobId);
        } catch (DataAccessException exception) {
            log.debug("Не удалось прочитать таблицы job {} из аудита", jobId, exception);
            return List.of();
        }
    }

    private MigrationAuditRepository.AuditRecord findAudit(String jobId) {
        try {
            return auditRepository.find(jobId).orElse(null);
        } catch (RuntimeException exception) {
            log.debug("Не удалось прочитать audit job {}", jobId, exception);
            return null;
        }
    }

    private Boolean expectedSourceIdle() {
        BargeMigrationProperties.SourceGuard guard = bargeProperties.getSourceGuard();

        return guard.isEnabled() && guard.isRequireIdle() ? Boolean.TRUE : null;
    }

    private RuntimeException translate(RuntimeException exception) {
        if (exception instanceof MigrationException) {
            return exception;
        }

        if (exception instanceof io.github.baileyseye.migration.core.exception.MigrationValidationException
            validationException) {
            return new MigrationValidationException(
                validationException.getMessage(), validationFailureReport(validationException));
        }

        if (exception instanceof io.github.baileyseye.migration.core.exception.MigrationConflictException
            conflictException) {
            return new MigrationConflictException(conflictException.getMessage(), conflictException);
        }

        if (exception instanceof io.github.baileyseye.migration.core.exception.SourceAccessException
            sourceException) {
            return new SourceAccessException(sourceException.getMessage(), sourceException);
        }

        if (exception instanceof io.github.baileyseye.migration.core.exception.TargetAccessException
            targetException) {
            return new TargetAccessException(targetException.getMessage(), targetException);
        }

        if (exception instanceof io.github.baileyseye.migration.core.exception.MigrationJobNotFoundException
            notFoundException) {
            return new MigrationJobNotFoundException(extractJobId(notFoundException.getMessage()));
        }

        if (exception instanceof io.github.baileyseye.migration.core.exception.MigrationCancelledException
            cancelledException) {
            return new MigrationCancelledException(cancelledException.getMessage());
        }

        if (exception instanceof io.github.baileyseye.migration.core.exception.MigrationException
            migrationException) {
            return new MigrationException(migrationException.getMessage(), migrationException);
        }

        return exception;
    }

    private String extractJobId(String message) {
        if (message == null) {
            return "unknown";
        }

        int separator = message.lastIndexOf(": ");

        return separator >= 0 ? message.substring(separator + 2) : message;
    }

    private LocalDateTime toLocalDateTime(Instant instant) {
        return instant == null ? null : LocalDateTime.ofInstant(instant, ZoneId.systemDefault());
    }

    private String qualifiedTable(String table) {
        String schema = targetProperties.getSchema();

        if (schema == null || schema.isBlank()) {
            return quote(table);
        }

        return quote(schema) + "." + quote(table);
    }

    private String quote(String identifier) {
        return "\"" + identifier.replace("\"", "\"\"") + "\"";
    }
}
