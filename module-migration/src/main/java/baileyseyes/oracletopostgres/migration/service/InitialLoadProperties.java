package baileyseyes.oracletopostgres.migration.service;

import static lombok.AccessLevel.PRIVATE;

import lombok.Data;
import lombok.experimental.FieldDefaults;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Дополнительные настройки initial-load, не входящие в barge starter.
 */
@Data
@FieldDefaults(level = PRIVATE)
@ConfigurationProperties(prefix = "migration.initial-load")
public class InitialLoadProperties {

    /**
     * Заполнить {@code migration_entity_map} после загрузки
     * для последующего mirror-режима.
     */
    boolean populateMapping = false;
}
