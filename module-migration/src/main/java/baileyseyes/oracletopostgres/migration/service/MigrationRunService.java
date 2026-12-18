package baileyseyes.oracletopostgres.migration.service;

import baileyseyes.oracletopostgres.migration.dto.MigrationReport;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/**
 * Точка синхронного запуска миграции данных Oracle → PostgreSQL.
 * <br>
 * Миграция данных выполняется через {@code barge-spring-boot-starter};
 * сервис делегирует загрузку адаптеру {@link InitialLoadMigrationService}.
 */
@Slf4j
@Service
public class MigrationRunService {

    private final InitialLoadMigrationService initialLoadMigration;

    public MigrationRunService(InitialLoadMigrationService initialLoadMigration) {
        this.initialLoadMigration = initialLoadMigration;
    }

    /**
     * Запускает initial-load синхронно.
     */
    public MigrationReport run() {
        return initialLoadMigration.migrateAll();
    }
}
