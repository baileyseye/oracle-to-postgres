import { githubBlobUrl, githubTreeUrl } from '../lib/github';
import type {
  ArchitectureEdge,
  ArchitectureNode,
  SchemaOwnerOption,
} from '../types/architecture';

const ORACLE_USER_CONTROLLER =
  'module-oracle/src/main/java/baileyseyes/oracletopostgres/oracle/user/controller/UserController.java';
const ORACLE_ORDER_CONTROLLER =
  'module-oracle/src/main/java/baileyseyes/oracletopostgres/oracle/order/controller/OrderController.java';
const ORACLE_USER_SERVICE =
  'module-oracle/src/main/java/baileyseyes/oracletopostgres/oracle/user/service/UserService.java';
const ORACLE_ORDER_SERVICE =
  'module-oracle/src/main/java/baileyseyes/oracletopostgres/oracle/order/service/OrderService.java';

const POSTGRES_USER_CONTROLLER =
  'module-postgres/src/main/java/baileyseyes/oracletopostgres/postgres/user/controller/UserController.java';
const POSTGRES_ORDER_CONTROLLER =
  'module-postgres/src/main/java/baileyseyes/oracletopostgres/postgres/order/controller/OrderController.java';
const POSTGRES_USER_SERVICE =
  'module-postgres/src/main/java/baileyseyes/oracletopostgres/postgres/user/service/UserService.java';
const POSTGRES_ORDER_SERVICE =
  'module-postgres/src/main/java/baileyseyes/oracletopostgres/postgres/order/service/OrderService.java';

const MIGRATION_CONTROLLER =
  'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/controller/MigrationController.java';
const INITIAL_LOAD_SERVICE =
  'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/InitialLoadMigrationService.java';
const JOB_MANAGER =
  'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/service/MigrationJobManager.java';
const POSTGRES_TARGET_GATEWAY =
  'module-migration/src/main/java/baileyseyes/oracletopostgres/migration/target/service/PostgresTargetGateway.java';

const SCHEMA_CONTROLLER =
  'module-schema-migration/src/main/java/baileyseyes/oracletopostgres/schema/controller/SchemaMigrationController.java';
const SCHEMA_SERVICE =
  'module-schema-migration/src/main/java/baileyseyes/oracletopostgres/schema/service/SchemaMigrationService.java';
const DDL_GENERATOR =
  'module-schema-migration/src/main/java/baileyseyes/oracletopostgres/schema/generator/PostgresDdlGenerator.java';
const TYPE_MAPPER =
  'module-schema-migration/src/main/java/baileyseyes/oracletopostgres/schema/generator/PostgresTypeMapper.java';

const ORACLE_USERS_TABLE =
  'module-oracle/src/main/resources/db/changelog/ddl/202611/create-users-table.xml';
const ORACLE_ORDERS_TABLE =
  'module-oracle/src/main/resources/db/changelog/ddl/202611/create-orders-table.xml';
const ORACLE_INSURANCE_TABLE =
  'module-oracle/src/main/resources/db/changelog/ddl/202611/create-insurance-program-users-table.xml';

const POSTGRES_USERS_TABLE =
  'module-postgres/src/main/resources/db/changelog/ddl/202611/create-users-table.xml';
const POSTGRES_ORDERS_TABLE =
  'module-postgres/src/main/resources/db/changelog/ddl/202611/create-orders-table.xml';
const POSTGRES_INSURANCE_TABLE =
  'module-postgres/src/main/resources/db/changelog/ddl/202611/create-insurance-program-users-table.xml';

export const ARCHITECTURE_NODES: readonly ArchitectureNode[] = [
  {
    id: 'module-oracle',
    kind: 'service',
    title: 'module-oracle',
    subtitle: '/api/v1/oracle',
    role: 'приложение-источник',
    port: '8081',
    apiPrefix: '/api/v1/oracle',
    description:
      'SOURCE-приложение: CRUD над users и orders через JPA/Hibernate. ' +
      'Схема Oracle создаётся Liquibase этого модуля и не управляется мигратором.',
    footer: 'CRUD · JPA',
    keyItemsLabel: 'Ключевые классы',
    keyItems: [
      { name: 'UserController', href: githubBlobUrl(ORACLE_USER_CONTROLLER) },
      { name: 'OrderController', href: githubBlobUrl(ORACLE_ORDER_CONTROLLER) },
      { name: 'UserService', href: githubBlobUrl(ORACLE_USER_SERVICE) },
      { name: 'OrderService', href: githubBlobUrl(ORACLE_ORDER_SERVICE) },
    ],
    githubUrl: githubTreeUrl('module-oracle'),
    accent: 'oracle',
    x: 24,
    y: 28,
    width: 196,
    height: 112,
  },
  {
    id: 'oracle-db',
    kind: 'database',
    title: 'Oracle',
    subtitle: 'FREEPDB1 · SYSTEM',
    role: 'база-источник',
    port: '1521',
    description:
      'Источник данных. В демо-схеме живут users, orders и insurance_program_users. ' +
      'Перед initial-load OracleSourceGuard стартера проверяет активные сессии и фиксирует SCN.',
    footer: 'schema: SYSTEM',
    keyItemsLabel: 'Ключевые таблицы',
    keyItems: [
      { name: 'users', href: githubBlobUrl(ORACLE_USERS_TABLE) },
      { name: 'orders', href: githubBlobUrl(ORACLE_ORDERS_TABLE) },
      {
        name: 'insurance_program_users',
        href: githubBlobUrl(ORACLE_INSURANCE_TABLE),
      },
    ],
    githubUrl: githubTreeUrl(
      'module-oracle/src/main/resources/db/changelog',
    ),
    accent: 'oracle',
    x: 24,
    y: 232,
    width: 196,
    height: 134,
  },
  {
    id: 'module-migration',
    kind: 'service',
    title: 'module-migration',
    subtitle: '/api/v1/migration',
    role: 'миграция данных',
    port: '8083',
    apiPrefix: '/api/v1/migration',
    description:
      'Initial-load выполняет barge-spring-boot-starter: strict-план, OracleSourceGuard, COPY, ' +
      'retry, validation, sequences и audit-таблицы migration_job*. Модуль адаптирует его ' +
      'отчёт и job-кэш к REST API. Пользовательские таблицы не создаёт.',
    footer: 'barge starter · COPY',
    keyItemsLabel: 'Ключевые классы',
    keyItems: [
      { name: 'MigrationController', href: githubBlobUrl(MIGRATION_CONTROLLER) },
      {
        name: 'InitialLoadMigrationService',
        href: githubBlobUrl(INITIAL_LOAD_SERVICE),
      },
      { name: 'MigrationJobManager', href: githubBlobUrl(JOB_MANAGER) },
      {
        name: 'PostgresTargetGateway',
        href: githubBlobUrl(POSTGRES_TARGET_GATEWAY),
      },
    ],
    githubUrl: githubTreeUrl('module-migration'),
    accent: 'magenta',
    x: 330,
    y: 160,
    width: 240,
    height: 150,
  },
  {
    id: 'module-schema-migration',
    kind: 'service',
    title: 'module-schema-migration',
    subtitle: '/api/v1/schema-migration',
    role: 'миграция схемы',
    port: '8084',
    apiPrefix: '/api/v1/schema-migration',
    description:
      'Читает Oracle DatabaseMetaData, генерирует PostgreSQL DDL и применяет его ' +
      'в auto_migration. После apply module-migration загружает данные в готовую ' +
      'схему; существующие таблицы дополняются только nullable-колонками.',
    footer: 'auto_migration',
    keyItemsLabel: 'Ключевые классы',
    keyItems: [
      { name: 'SchemaMigrationController', href: githubBlobUrl(SCHEMA_CONTROLLER) },
      { name: 'SchemaMigrationService', href: githubBlobUrl(SCHEMA_SERVICE) },
      { name: 'PostgresDdlGenerator', href: githubBlobUrl(DDL_GENERATOR) },
      { name: 'PostgresTypeMapper', href: githubBlobUrl(TYPE_MAPPER) },
    ],
    githubUrl: githubTreeUrl('module-schema-migration'),
    accent: 'electric',
    activeForSchemaOwners: ['auto_migration'],
    x: 330,
    y: 390,
    width: 240,
    height: 130,
  },
  {
    id: 'module-postgres',
    kind: 'service',
    title: 'module-postgres',
    subtitle: '/api/v1/postgres',
    role: 'приложение-приёмник',
    port: '8082',
    apiPrefix: '/api/v1/postgres',
    description:
      'TARGET-приложение: CRUD над схемой public. Liquibase этого модуля создаёт ' +
      'users, orders и insurance_program_users; ddl-auto остаётся validate. ' +
      'При выборе auto_migration модуль не участвует.',
    footer: 'public · Liquibase',
    keyItemsLabel: 'Ключевые классы и файлы',
    keyItems: [
      {
        name: 'UserController',
        href: githubBlobUrl(POSTGRES_USER_CONTROLLER),
      },
      {
        name: 'OrderController',
        href: githubBlobUrl(POSTGRES_ORDER_CONTROLLER),
      },
      { name: 'UserService', href: githubBlobUrl(POSTGRES_USER_SERVICE) },
      { name: 'OrderService', href: githubBlobUrl(POSTGRES_ORDER_SERVICE) },
    ],
    githubUrl: githubTreeUrl('module-postgres'),
    accent: 'pg',
    activeForSchemaOwners: ['public'],
    x: 680,
    y: 28,
    width: 196,
    height: 112,
  },
  {
    id: 'postgres-db',
    kind: 'database',
    title: 'PostgreSQL',
    subtitle: 'public · auto_migration',
    role: 'база-приёмник',
    port: '5432',
    description:
      'Приёмник. public принадлежит Liquibase module-postgres, auto_migration ' +
      'создаёт module-schema-migration. Используется ровно одна схема; ' +
      'module-migration пишет только в уже существующую выбранную схему.',
    footer: 'public / auto_migration',
    keyItemsLabel: 'Ключевые таблицы',
    keyItems: [
      { name: 'users', href: githubBlobUrl(POSTGRES_USERS_TABLE) },
      { name: 'orders', href: githubBlobUrl(POSTGRES_ORDERS_TABLE) },
      {
        name: 'insurance_program_users',
        href: githubBlobUrl(POSTGRES_INSURANCE_TABLE),
      },
    ],
    githubUrl: githubTreeUrl(
      'module-postgres/src/main/resources/db/changelog',
    ),
    accent: 'pg',
    x: 680,
    y: 232,
    width: 196,
    height: 134,
  },
];

export const ARCHITECTURE_EDGES: readonly ArchitectureEdge[] = [
  {
    id: 'app-oracle',
    from: 'module-oracle',
    to: 'oracle-db',
    path: 'M 122 140 L 122 232',
    variant: 'app',
    labelX: 132,
    labelY: 190,
  },
  {
    id: 'app-postgres',
    from: 'module-postgres',
    to: 'postgres-db',
    path: 'M 778 140 L 778 232',
    variant: 'app',
    schemaOwners: ['public'],
    label: '1 · Liquibase',
    labelX: 788,
    labelY: 190,
  },
  {
    id: 'source-to-migration',
    from: 'oracle-db',
    to: 'module-migration',
    path: 'M 220 280 C 270 280, 290 244, 330 238',
    variant: 'route',
    label: 'JDBC · keyset',
    labelX: 224,
    labelY: 252,
  },
  {
    id: 'source-to-schema',
    from: 'oracle-db',
    to: 'module-schema-migration',
    path: 'M 220 335 C 270 350, 285 450, 330 455',
    variant: 'schema',
    schemaOwners: ['auto_migration'],
    label: '1 · metadata',
    labelX: 246,
    labelY: 401,
  },
  {
    id: 'migration-to-postgres',
    from: 'module-migration',
    to: 'postgres-db',
    path: 'M 570 238 C 620 238, 640 278, 680 280',
    variant: 'route',
    label: '2 · COPY',
    labelX: 610,
    labelY: 252,
  },
  {
    id: 'schema-to-postgres',
    from: 'module-schema-migration',
    to: 'postgres-db',
    path: 'M 570 455 C 615 455, 645 340, 680 330',
    variant: 'schema',
    schemaOwners: ['auto_migration'],
    label: '1 · DDL',
    labelX: 608,
    labelY: 392,
  },
];

export const INITIAL_LOAD_ROUTE = 'Oracle → barge initial-load → PostgreSQL';
export const INITIAL_LOAD_ROUTE_DETAIL =
  'source id сохраняется · strict-план · COPY · validation · audit migration_job';

export const SCHEMA_OWNER_OPTIONS: readonly SchemaOwnerOption[] = [
  {
    id: 'public',
    label: 'public',
    shortDescription: 'Liquibase',
    ownerModule: 'module-postgres',
    schemaStep: 'module-postgres → public',
    detail:
      'Liquibase создаёт users, orders и insurance_program_users. Schema-мигратор не участвует.',
  },
  {
    id: 'auto_migration',
    label: 'auto_migration',
    shortDescription: 'DDL',
    ownerModule: 'module-schema-migration',
    schemaStep: 'module-schema-migration → auto_migration',
    detail:
      'Сначала apply DDL, затем module-migration с TARGET_POSTGRES_SCHEMA=auto_migration загружает данные. Module-postgres не участвует.',
  },
];
