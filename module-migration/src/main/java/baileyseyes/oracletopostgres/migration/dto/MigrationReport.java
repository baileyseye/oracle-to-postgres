package baileyseyes.oracletopostgres.migration.dto;

import static lombok.AccessLevel.PRIVATE;

import java.time.LocalDateTime;
import java.util.List;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.experimental.FieldDefaults;

/**
 * Итоги одного запуска initial-load.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = PRIVATE)
public class MigrationReport {

    /**
     * Режим выполнения: INITIAL_LOAD.
     */
    String mode;

    /**
     * SCN Oracle-источника на момент старта initial-load.
     */
    Long sourceScn;

    /**
     * Проверялся ли источник на отсутствие активных сессий.
     */
    Boolean sourceIdle;

    /**
     * Результат validation source vs target.
     */
    MigrationValidationReport validation;

    /**
     * Момент начала миграции.
     */
    LocalDateTime startedAt;

    /**
     * Момент окончания миграции.
     */
    LocalDateTime finishedAt;

    /**
     * Сколько пользователей прочитано из Oracle.
     */
    long usersRead;

    /**
     * Сколько пользователей добавлено в PostgreSQL.
     */
    long usersInserted;

    /**
     * Сколько заказов прочитано из Oracle.
     */
    long ordersRead;

    /**
     * Сколько заказов добавлено в PostgreSQL.
     */
    long ordersInserted;

    /**
     * Дополнительные таблицы, загруженные generic-путём.
     */
    List<TableLoadResult> tables;
}
