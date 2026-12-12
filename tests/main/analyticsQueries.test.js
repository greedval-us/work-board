import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { DatabaseService } from '../../src/main/database/DatabaseService.js';
import { migrate } from '../../src/main/database/migrations.js';
import { AnalyticsRepository } from '../../src/main/repositories/AnalyticsRepository.js';
import { InstructionRepository } from '../../src/main/repositories/InstructionRepository.js';
import { PlanRepository } from '../../src/main/repositories/PlanRepository.js';
import { AnalyticsService } from '../../src/main/services/AnalyticsService.js';

const row = { title: 'Работы', executor: 'Отдел', instructionNumber: '1', planItem: 'п. 1',
  controlDate: '2026-11-01', deadline: '2026-11-30' };

test('analytics skips unrelated schedules but retains history outside the current period and after closure', t => {
  const connection = new DatabaseSync(':memory:');
  t.after(() => connection.close());
  migrate(connection);
  const database = { connection };
  const date = '2026-12-01';
  const schedule = { frequency: 'daily', firstDate: row.controlDate };
  const history = { marks: [{ date, text: 'Выполнено' }] };
  for (const planning of [false, true]) {
    const records = planning ? new PlanRepository(database) : new InstructionRepository(database);
    const repository = new AnalyticsRepository(database, { planning });
    records.create({ ...row, controlSchedule: schedule });
    records.closeControl(records.create({ ...row, extendedUntil: '2027-01-01', controlSchedule: schedule }).id);
    const archived = records.closeControl(records.create({ ...row, controlSchedule: history }).id);
    const future = records.create({ ...row, controlDate: '2027-01-01', deadline: '2027-02-01', controlSchedule: history });
    const ongoing = records.create({ ...row, extendedUntil: '2027-01-01', controlSchedule: schedule });
    const filters = { from: date, to: date, executor: 'отдел' };
    assert.deepEqual([...repository.records(filters)].map(item => item.id), [archived.id, future.id, ongoing.id]);
    const service = new AnalyticsService({ repository, today: () => date });
    assert.deepEqual(service.summary({ filters }).totals, { total: 3, closed: 2, active: 1, overdue: 0, closedRate: 67 });
    assert.equal(service.summary({ filters: { from: date } }).totals.closed, 3);
    assert.equal(service.summary({ filters: { to: '2026-10-31' } }).totals.total, 0);
  }
});

test('pages split dense days and months without losing the deadline before a same-day checkpoint', t => {
  const connection = new DatabaseSync(':memory:');
  t.after(() => connection.close());
  migrate(connection);
  const database = { connection };
  const records = new InstructionRepository(database);
  const repository = new AnalyticsRepository(database);
  const reads = t.mock.method(repository, 'records');
  const service = new AnalyticsService({ repository });
  const first = '2026-11-30';
  const second = '2026-12-01';
  const ids = Array.from({ length: 35 }, () => records.create({ ...row, extendedUntil: second,
    controlSchedule: { frequency: 'custom', customDates: [first, second] } }).id);
  const expected = [...ids.map(id => [id, first]), ...ids.flatMap(id => [[id, ''], [id, second]])];
  const actual = [];
  for (let page = 1; page <= 5; page++) {
    const result = service.summary({ filters: { executor: 'отдел' }, page });
    assert.equal(result.instructions.page, page);
    assert.equal(Object.hasOwn(result, 'days'), false);
    const range = reads.mock.calls.at(-1).arguments[0];
    assert.deepEqual([range.from, range.to], [page <= 2 ? first : second, page === 1 ? first : second]);
    actual.push(...result.instructions.items.map(item => [item.id, item.checkpointDate ?? '']));
  }
  assert.deepEqual(actual, expected);
});

test('paging reuses only the current summary and respects local writes, external commits, day, filters and database changes', t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'work-board-analytics-'));
  const filePath = path.join(directory, 'first.sqlite');
  const database = new DatabaseService({ filePath });
  t.after(() => { database.close(); rmSync(directory, { recursive: true, force: true }); });
  database.open();
  const instructions = new InstructionRepository(database);
  const repository = new AnalyticsRepository(database);
  let today = row.deadline;
  const service = new AnalyticsService({ repository, today: () => today });
  const reads = t.mock.method(repository, 'records');
  const options = t.mock.method(repository, 'executorOptions');
  const filters = { executor: 'отдел' };
  const series = { ...row, controlSchedule: { frequency: 'daily', firstDate: row.controlDate } };
  instructions.create(series);
  const first = service.summary({ filters });
  assert.equal(first.totals.total, 31);
  assert.equal(first.totals.overdue, 29);
  const second = service.summary({ filters, page: 2 });
  assert.deepEqual(second.totals, first.totals);
  assert.equal(second.instructions.items.length, 6);
  assert.equal(options.mock.callCount(), 1);
  assert.equal(reads.mock.calls.filter(call => !call.arguments[0].from).length, 1);

  today = '2026-12-01';
  assert.equal(service.summary({ filters }).totals.overdue, 31);
  assert.equal(service.summary({ filters: { ...filters, from: today } }).totals.total, 0);
  assert.equal(service.summary({ filters }).totals.total, 31);
  instructions.create(row);
  assert.equal(service.summary({ filters }).totals.total, 32);
  const other = new DatabaseSync(filePath);
  try { other.exec('DELETE FROM instructions'); }
  finally { other.close(); }
  assert.equal(service.summary({ filters }).totals.total, 0);

  // Two freshly created databases can have identical SQLite counters.
  database.replace({ filePath: path.join(directory, 'second.sqlite'), create: true });
  instructions.create(series);
  const stamp = database.changeStamp;
  assert.equal(service.summary({ filters }).totals.total, 31);
  database.replace({ filePath: path.join(directory, 'third.sqlite'), create: true });
  instructions.create(row);
  assert.deepEqual(database.changeStamp, stamp);
  assert.equal(service.summary({ filters }).totals.total, 1);
});
