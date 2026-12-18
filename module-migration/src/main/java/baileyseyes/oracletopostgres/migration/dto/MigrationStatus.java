package baileyseyes.oracletopostgres.migration.dto;

import static lombok.AccessLevel.PRIVATE;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.experimental.FieldDefaults;

/**
 * Сравнение количества строк в источнике и приёмнике.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = PRIVATE)
public class MigrationStatus {

    /**
     * Количество пользователей в Oracle.
     */
    long sourceUsers;

    /**
     * Количество пользователей в PostgreSQL.
     */
    long targetUsers;

    /**
     * Количество заказов в Oracle.
     */
    long sourceOrders;

    /**
     * Количество заказов в PostgreSQL.
     */
    long targetOrders;
}
