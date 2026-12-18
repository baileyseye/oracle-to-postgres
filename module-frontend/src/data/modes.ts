import type { ModeCard, StrategyCard } from '../types/modes';

export const MODE_CARDS: readonly ModeCard[] = [
  {
    id: 'initial-load',
    title: 'initial-load',
    badge: 'выполняется',
    summary:
      'Остановка писателей Oracle, план и COPY через barge-spring-boot-starter с сохранением ' +
      'source id, отдельный commit на чанк и validation gate перед cutover.',
    facts: [
      'barge starter: OracleSourceGuard + TablePlanner',
      'COPY: users → orders → generic',
      'source id сохраняется',
      'resume-enabled продолжает с MAX(pk)',
    ],
  },
];

export const STRATEGY_CARDS: readonly StrategyCard[] = [
  {
    id: 'stop',
    title: 'Полная остановка',
    status: 'implemented',
    statusLabel: 'initial-load · реализовано',
    summary:
      'Остановить писателей, перенести схему и данные, дождаться validation, ' +
      'затем открыть приложение на PostgreSQL.',
    metrics: [
      { label: 'Простой', value: 'полное окно' },
      { label: 'Сложность', value: 'низкая' },
      { label: 'Консистентность', value: 'SCN + validation' },
      { label: 'Откат', value: 'truncate / resume' },
    ],
    note:
      'Единственный реализованный сценарий переноса данных: COPY через barge starter, ' +
      'source guard, агрегаты, SHA-256 checksums и sequences.',
  },
  {
    id: 'cdc',
    title: 'CDC real-time',
    status: 'external',
    statusLabel: 'вне scope проекта',
    summary:
      'Log-based capture изменений Oracle и непрерывный поток в PostgreSQL. ' +
      'Требует Debezium/LogMiner и отдельной инфраструктуры.',
    metrics: [
      { label: 'Простой', value: '≈0' },
      { label: 'Сложность', value: 'очень высокая' },
      { label: 'Консистентность', value: 'ordering + replay' },
      { label: 'Откат', value: 'сложный' },
    ],
    note:
      'CDC в проекте не реализован. Карточка показывает альтернативу и не ' +
      'обещает функциональность, которой нет в коде.',
  },
];
