import { DATE_LIMITS } from '../../shared/constants/dates.js';
import { CONTROL_IN_RANGE_SQL } from './controlRecords/calendarQueries.js';

export class AnalyticsRepository {
  constructor(database, { planning = false } = {}) {
    this.database = database;
    this.table = planning ? 'plans' : 'instructions';
    this.itemColumns = planning ? 'plan_item AS planItem,' : '';
  }

  get dataVersion() {
    const stamp = this.database.changeStamp;
    return stamp ? [this.database.connectionState.generation, stamp.external, stamp.local] : null;
  }

  records(filters) {
    const values = {};
    const clauses = [];
    if (filters.executor) {
      clauses.push('executor_search = $executor');
      values.executor = filters.executor;
    }
    if (filters.from || filters.to) {
      clauses.push(CONTROL_IN_RANGE_SQL);
      values.from = filters.from || DATE_LIMITS.MIN;
      values.to = filters.to || DATE_LIMITS.MAX;
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const statement = this.database.connection.prepare(`SELECT id, instruction_number AS instructionNumber, title, deadline, status, ${this.itemColumns}
      extended_until AS extendedUntil, closed_at AS closedAt, control_schedule AS controlSchedule,
      executor AS executorLabel, executor_search AS executorKey FROM ${this.table} ${where} ORDER BY id`);
    return clauses.length ? statement.iterate(values) : statement.iterate();
  }

  executorOptions() {
    return this.database.connection.prepare(`SELECT executor_search AS key, executor AS label
      FROM ${this.table} WHERE id IN (SELECT MIN(id) FROM ${this.table} GROUP BY executor_search)
      ORDER BY id`).all().map(row => ({ ...row }));
  }
}
