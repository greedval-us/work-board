import { validateId, validateRecord } from '../../../shared/validation.js';
import { DATE_LIMITS } from '../../../shared/constants/dates.js';
import { INSTRUCTION_STATUS } from '../../../shared/constants/registry.js';
import { validateDate } from '../../../shared/dates.js';
import { normalizeSearch } from '../../../shared/registry.js';
import { EFFECTIVE_INSTRUCTION_DEADLINE_SQL } from '../../database/instructionDeadline.js';
import { AppError } from '../../errors/AppError.js';
import { controlListQuery } from './listQuery.js';
import { CONTROL_COLUMNS_SQL, controlRecord, withControlSchedule } from './row.js';

const CONTROL_OPTION_COLUMNS = Object.freeze({
  documentType: ['document_type', 'document_type_search'],
  source: ['source'],
  executor: ['executor', 'executor_search'],
});

function calendarScheduleCondition(closed) {
  // Marks survive changes to either bound, including when a schedule is archived.
  const activePeriod = closed ? '' : `(control_date <= $to AND ${EFFECTIVE_INSTRUCTION_DEADLINE_SQL} >= $from) OR`;
  return `control_schedule <> '' AND (
    ${activePeriod} EXISTS (SELECT 1 FROM json_each(NULLIF(control_schedule, ''), '$.marks') AS mark
      WHERE json_extract(mark.value, '$.date') BETWEEN $from AND $to)
  )`;
}

export class ControlRecordRepository {
  // SQL identifiers and mappings are fixed by each repository at construction.
  constructor(database, config) {
    this.database = database;
    const columns = [CONTROL_COLUMNS_SQL, config.extraColumns].filter(Boolean).join(', ');
    this.config = { toRecord: controlRecord, ...config, columns };
  }

  list(request) {
    return controlListQuery(this.database, this.config.normalizeList(request), this.config).page();
  }

  all(request) {
    return controlListQuery(this.database, this.config.normalizeList(request), this.config).all();
  }

  overdueCandidates(today) {
    validateDate(today);
    if (today === DATE_LIMITS.MIN) return [];
    const { table, extraColumns } = this.config;
    return this.database.connection.prepare(`SELECT id, instruction_number AS instructionNumber, title, executor,
      ${extraColumns ? extraColumns + ',' : ''} ${EFFECTIVE_INSTRUCTION_DEADLINE_SQL} AS deadline, control_schedule AS controlSchedule
      FROM ${table} WHERE closed_at IS NULL AND status <> ?
      AND (${EFFECTIVE_INSTRUCTION_DEADLINE_SQL} < ? OR control_schedule <> '')`).iterate(INSTRUCTION_STATUS.COMPLETED, today);
  }

  notificationCandidates(horizon) {
    validateDate(horizon);
    const { table, notificationColumns } = this.config;
    const deadline = EFFECTIVE_INSTRUCTION_DEADLINE_SQL;
    const rows = this.database.connection.prepare(`SELECT id, instruction_number AS instructionNumber, title, created_at AS createdAt,
      ${notificationColumns ? notificationColumns + ',' : ''} ${deadline} AS deadline, control_schedule AS controlSchedule
      FROM ${table} WHERE closed_at IS NULL AND status <> ?
      AND (${deadline} <= ? OR (control_schedule <> '' AND control_date <= ?))`)
      .iterate(INSTRUCTION_STATUS.COMPLETED, horizon, horizon);
    const deadlines = [];
    const schedules = [];
    for (const row of rows) {
      if (row.controlSchedule) {
        row.controlSchedule = JSON.parse(row.controlSchedule);
        schedules.push(row);
      }
      if (row.deadline <= horizon) deadlines.push(row);
    }
    return { deadlines, schedules };
  }

  scheduledForCalendar({ from = DATE_LIMITS.MIN, to = DATE_LIMITS.MAX } = {}) {
    const { table, extraColumns } = this.config;
    const columns = ['id, title, instruction_number AS instructionNumber, executor, status, deadline',
      'extended_until AS extendedUntil, control_schedule AS controlSchedule, created_at AS createdAt', extraColumns]
      .filter(Boolean).join(', ');
    return this.database.connection.prepare(`SELECT ${columns} FROM ${table}
      WHERE closed_at IS NULL AND ${calendarScheduleCondition(false)} ORDER BY id`)
      .all({ from, to }).map(withControlSchedule);
  }

  calendarRecords({ from, to, closed }) {
    const { table, extraColumns } = this.config;
    const deadline = EFFECTIVE_INSTRUCTION_DEADLINE_SQL;
    return this.database.connection.prepare(`SELECT id, title, instruction_number AS instructionNumber, executor, status,
      ${extraColumns ? extraColumns + ',' : ''} ${deadline} AS deadline, control_schedule AS controlSchedule
      FROM ${table} WHERE closed_at IS ${closed ? 'NOT NULL' : 'NULL'} AND (
        ${deadline} BETWEEN $from AND $to OR (${calendarScheduleCondition(closed)})
      )`).iterate({ from, to });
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

  update(id, changes) {
    const { validate, toRecord, table, notFound } = this.config;
    const existing = this.get(id);
    if (!existing) throw new AppError(notFound, 'NOT_FOUND');
    validateRecord(changes, 'Изменения записи');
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
