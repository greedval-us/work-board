import { REGISTRY_OPTION_LIMITS } from './settings.js';

export const CONTROL_FIELD_LIMITS = Object.freeze({
  incomingNumber: 200, instructionNumber: 200, title: 500, summary: 20_000, executionMark: 10_000,
  documentType: REGISTRY_OPTION_LIMITS.documentType, source: REGISTRY_OPTION_LIMITS.source, executor: REGISTRY_OPTION_LIMITS.executor,
});

export const CONTROL_FILTER_LIMITS = Object.freeze({
  instructionNumber: CONTROL_FIELD_LIMITS.instructionNumber, executor: CONTROL_FIELD_LIMITS.executor, executionMark: 500,
});

export function controlColumns(titleLabel, afterTitle = []) {
  return Object.freeze([
    { key: 'id', label: 'ID' },
    { key: 'controlDate', label: 'Дата постановки на контроль' },
    { key: 'incomingNumber', label: 'Входящий номер' },
    { key: 'instructionNumber', label: 'Подписной номер' },
    { key: 'documentType', label: 'Вид документа' },
    { key: 'source', label: 'Откуда' },
    { key: 'title', label: titleLabel },
    ...afterTitle,
    { key: 'summary', label: 'Резолюция' },
    { key: 'deadline', label: 'Сроки исполнения' },
    { key: 'extendedUntil', label: 'Продлён до' },
    { key: 'nextCheckpoint', label: 'Ближайший промежуточный контроль' },
    { key: 'executor', label: 'Исполнитель' },
    { key: 'controlFrequency', label: 'Промежуточный контроль' },
    { key: 'executionMark', label: 'Отметка об исполнении' },
  ].map(Object.freeze));
}

export const CONTROL_FIELDS = Object.freeze([
  'controlDate', 'incomingNumber', 'instructionNumber', 'documentType', 'source', 'title', 'summary',
  'deadline', 'extendedUntil', 'executor', 'executionMark',
]);
