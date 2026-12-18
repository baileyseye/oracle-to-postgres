package baileyseyes.oracletopostgres.migration.service;

import baileyseyes.oracletopostgres.migration.dto.MigrationJobResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * Фасад асинхронных job миграции данных.
 * <br>
 * Состояние, прогресс, отмену и аудит job обслуживает {@code barge-spring-boot-starter};
 * сервис делегирует вызовы адаптеру {@link InitialLoadMigrationService}.
 */
@Service
@RequiredArgsConstructor
public class MigrationJobManager {

    private final InitialLoadMigrationService initialLoadMigrationService;

    /**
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
    }
}
