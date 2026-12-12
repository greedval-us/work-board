import { isDeepStrictEqual } from 'node:util';
import { validateId, validateRecord } from '../../../shared/validation.js';
import { normalizeSearch, REGISTRY_REPORT_TYPE } from '../../../shared/registry.js';
import { AppError } from '../../errors/AppError.js';
import { calendarRecords, deadlineCounts, scheduledForCalendar, schedulesForCounts } from './calendarQueries.js';
import { notificationCandidates, overdueCandidates } from './candidateQueries.js';
import { controlListQuery } from './listQuery.js';
import { CONTROL_COLUMNS_SQL, SHORT_CONTROL_COLUMNS_SQL, controlRecord, withControlSchedule } from './row.js';

const CONTROL_OPTION_COLUMNS = Object.freeze({
  documentType: ['document_type', 'document_type_search'],
  source: ['source'],
  executor: ['executor', 'executor_search'],
});

function checkOriginalFields(existing, changes, expected) {
  validateRecord(expected, 'Исходные данные записи');
  const keys = ['createdAt', 'closedAt', ...Object.keys(changes)];
  if (keys.some(key => !Object.hasOwn(expected, key) || !isDeepStrictEqual(existing[key], expected[key]))) {
    throw new AppError('Запись была изменена после открытия карточки. Скопируйте свои правки и откройте карточку заново.');
  }
}

export class ControlRecordRepository {
  // SQL identifiers and mappings are fixed by each repository at construction.
  constructor(database, config) {
    this.database = database;
    const columns = [CONTROL_COLUMNS_SQL, config.extraColumns].filter(Boolean).join(', ');
    const shortColumns = [SHORT_CONTROL_COLUMNS_SQL, config.extraColumns].filter(Boolean).join(', ');
    this.config = { toRecord: controlRecord, ...config, columns, shortColumns };
  }

  list(request) {
    return controlListQuery(this.database, this.config.normalizeList(request), this.config).page();
  }

  all(request) {
    const short = request?.reportType === REGISTRY_REPORT_TYPE.SHORT;
    return controlListQuery(this.database, this.config.normalizeList(request), this.config, { short }).all();
  }

  overdueCandidates(today) {
    return overdueCandidates(this.database.connection, this.config, today);
  }

  notificationCandidates(horizon) {
    return notificationCandidates(this.database.connection, this.config, horizon);
  }

  deadlineCounts(range) {
    return deadlineCounts(this.database.connection, this.config, range);
  }

  schedulesForCounts(range) {
    return schedulesForCounts(this.database.connection, this.config, range);
  }

  scheduledForCalendar(range) {
    return scheduledForCalendar(this.database.connection, this.config, range);
  }

  calendarRecords(range) {
    return calendarRecords(this.database.connection, this.config, range);
  }

  get(id) {
    validateId(id);
    const { columns, table } = this.config;
    const row = this.database.connection.prepare(`SELECT ${columns}, control_schedule AS controlSchedule FROM ${table} WHERE id = ?`).get(id);
    return row ? withControlSchedule(row) : null;
  }

  create(value) {
    const { validate, toRecord, table } = this.config;
    const data = validate(value);
    const now = new Date().toISOString();
    const record = { ...toRecord(data), created_at: now, updated_at: now };
    const columns = Object.keys(record);
    const placeholders = columns.map(() => '?').join(', ');
    const result = this.database.connection.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`)
      .run(...Object.values(record));
    return this.get(Number(result.lastInsertRowid));
  }

  update(id, changes, expected) {
    const { validate, toRecord, table, notFound } = this.config;
    const existing = this.get(id);
    if (!existing) throw new AppError(notFound, 'NOT_FOUND');
    validateRecord(changes, 'Изменения записи');
    if (expected !== undefined) checkOriginalFields(existing, changes, expected);
    if (!Object.keys(changes).length) return existing;
    const data = validate({ ...existing, ...changes }, existing);
    const record = { ...toRecord(data), updated_at: new Date().toISOString() };
    const assignments = Object.keys(record).map(column => `${column} = ?`).join(', ');
    this.database.connection.prepare(`UPDATE ${table} SET ${assignments} WHERE id = ?`).run(...Object.values(record), id);
    return this.get(id);
  }

  renameRegistryOption({ field, previousValue, value, updatedAt }) {
    if (previousValue === value || !Object.hasOwn(CONTROL_OPTION_COLUMNS, field)) return;
    const columns = CONTROL_OPTION_COLUMNS[field];
    const assignments = columns.map(column => `${column} = ?`).join(', ');
    const values = columns.length === 2 ? [value, normalizeSearch(value)] : [value];
    this.database.connection.prepare(`UPDATE ${this.config.table} SET ${assignments}, updated_at = ? WHERE ${columns[0]} = ?`)
      .run(...values, updatedAt, previousValue);
  }

  closeControl(id) {
    validateId(id);
    const now = new Date().toISOString();
    this.database.connection.prepare(`UPDATE ${this.config.table} SET closed_at = ?, updated_at = ?
      WHERE id = ? AND closed_at IS NULL`).run(now, now, id);
    const record = this.get(id);
    if (!record) throw new AppError(this.config.notFound, 'NOT_FOUND');
    return record;
  }

  remove(id) {
    validateId(id);
    const result = this.database.connection.prepare(`DELETE FROM ${this.config.table} WHERE id = ?`).run(id);
    if (!result.changes) throw new AppError(this.config.notFound, 'NOT_FOUND');
    return { removed: true };
  }
}
