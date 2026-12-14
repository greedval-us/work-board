import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { migrate } from '../../src/main/database/migrations.js';
import { InstructionRepository } from '../../src/main/repositories/InstructionRepository.js';
import { PlanRepository } from '../../src/main/repositories/PlanRepository.js';

const today = '2026-11-15';

function fixture(t, Repository) {
  const connection = new DatabaseSync(':memory:');
  t.after(() => connection.close());
  migrate(connection);
  const register = connection.function.bind(connection);
  const functions = new Map();
  t.mock.method(connection, 'function', (name, options, fn) => {
    const tracked = t.mock.fn(fn);
    functions.set(name, tracked);
    return register(name, options, tracked);
  });
  const records = new Repository({ connection });
  const create = (instructionNumber, changes = {}) => records.create({
    instructionNumber, controlDate: '2026-11-01', deadline: '2026-11-20', executor: 'Иванов', title: 'Сверка',
    controlSchedule: { frequency: 'custom', customDates: [today] }, ...changes,
  });
  return { records, create, calls: name => functions.get(name)?.mock.callCount() ?? 0 };
}

test('today pages check each scheduled candidate once for both the total and the visible instructions', t => {
  const { records, create, calls } = fixture(t, InstructionRepository);
  create('А');
  const second = create('Б', { controlSchedule: { frequency: 'daily', firstDate: '2026-11-01' } });
  create('В', { controlSchedule: { frequency: 'custom', customDates: [today], marks: [{ date: today, text: 'Есть' }] } });
  create('Г', { controlSchedule: {} });
  records.closeControl(create('Д').id);
  const request = { today, filters: { checkpoint: 'today' }, limit: 1, offset: 1, sort: { field: 'id', direction: 'asc' } };
  const page = records.list(request);
  assert.equal(page.total, 2);
  assert.deepEqual(page.items.map(row => [row.id, row.nextCheckpoint, row.controlFrequency]), [[second.id, today, 'daily']]);
  assert.equal(calls('has_unmarked_instruction_checkpoint'), 3);
  assert.deepEqual(records.list({ ...request, offset: 2 }), { items: [], total: 2, documentTypes: [] });
  assert.equal(calls('has_unmarked_instruction_checkpoint'), 6);
});

test('today pages skip expired and future schedules but include both control boundaries and moved checks', t => {
  const { records, create, calls } = fixture(t, InstructionRepository);
  create('А', { deadline: '2026-11-14', controlSchedule: { frequency: 'daily', firstDate: '2026-11-01' } });
  create('Б', { controlDate: '2026-11-16', controlSchedule: { frequency: 'daily', firstDate: '2026-11-16' } });
  const starting = create('В', { controlDate: today });
  const ending = create('Г', {
    deadline: '2026-11-14', extendedUntil: today,
    controlSchedule: { frequency: 'weekly', firstDate: '2026-11-02', moves: [{ from: '2026-11-09', to: today }] },
  });
  const request = { today, filters: { checkpoint: 'today' }, sort: { field: 'title', direction: 'desc' } };
  const page = records.list(request);
  assert.equal(page.total, 2);
  assert.deepEqual(page.items.map(row => row.id), [ending.id, starting.id]);
  assert.equal(calls('has_unmarked_instruction_checkpoint'), 2);
});

test('today distinguishes weekly occurrences from manual dates, moves, period replacements and marks', t => {
  const { records, create } = fixture(t, InstructionRepository);
  const weekly = { frequency: 'weekly', firstDate: '2026-11-01' };
  const base = create('А', { controlSchedule: weekly });
  const manual = create('Б', { controlSchedule: { ...weekly, firstDate: '2026-11-02', customDates: [today] } });
  create('В', { controlSchedule: { ...weekly, moves: [{ from: today, to: '2026-11-16' }] } });
  create('Г', { controlSchedule: { ...weekly, periodDates: { '2026-11-09': '2026-11-14' } } });
  create('Д', { controlSchedule: { ...weekly, marks: [{ date: today, text: 'Проверено' }] } });
  const page = records.list({ today, filters: { checkpoint: 'today' } });
  assert.deepEqual(page.items.map(row => row.id), [manual.id, base.id]);
});

for (const Repository of [InstructionRepository, PlanRepository]) {
  const plans = Repository === PlanRepository;

  test(`${Repository.name} combines deadline and checkpoint periods with OR in pages and exports`, t => {
    const { records, create } = fixture(t, Repository);
    const checkpoint = create('А');
    const deadline = create('Б', { deadline: '2026-11-12', extendedUntil: today, controlSchedule: {} });
    const both = create('В', { deadline: today });
    create('Г', { deadline: today, extendedUntil: '2026-11-21', controlSchedule: {} });
    create('Д', { executor: 'Петров', deadline: today });
    const filters = { deadlineFrom: today, deadlineTo: today, checkpointFrom: today, checkpointTo: today, executor: 'иван' };
    const request = { today, filters, limit: 1, sort: { field: 'id', direction: 'asc' } };
    const page = records.list(request);
    assert.equal(page.total, 3);
    assert.equal(page.items[0].id, checkpoint.id);
    const ids = [checkpoint.id, deadline.id, both.id];
    assert.deepEqual(records.all(request).map(row => row.id), ids);
    assert.deepEqual(records.all({ ...request, reportType: 'short' }).map(row => row.id), ids);
    assert.deepEqual(records.all({ ...request, filters: { ...filters, deadlineFrom: '', checkpointTo: '' } }).map(row => row.id), ids);
  });

  test(`${Repository.name} filters actual scheduled dates inclusively and keeps the matching date in exports`, t => {
    const { records, create } = fixture(t, Repository);
    const from = '2026-11-14';
    const marked = create('А', { controlSchedule: { frequency: 'daily', firstDate: '2026-11-01', marks: [{ date: from, text: 'Есть' }] } });
    const moved = create('Б', { controlSchedule: { frequency: 'weekly', firstDate: '2026-11-02', moves: [{ from: '2026-11-09', to: today }] } });
    create('В', { controlSchedule: {} });
    create('Г', { controlSchedule: { frequency: 'custom', customDates: ['2026-11-13', '2026-11-16'] } });
    const filters = { checkpointFrom: from, checkpointTo: today, executor: 'иван' };
    const request = { today, filters, sort: { field: 'nextCheckpoint', direction: 'asc' }, limit: 1 };
    const page = records.list(request);
    assert.equal(page.total, 2);
    assert.equal(page.items[0].checkpointMarked, 1);
    assert.deepEqual(records.all(request).map(row => [row.id, row.nextCheckpoint]), [[marked.id, from], [moved.id, today]]);
    assert.deepEqual(records.all({ ...request, reportType: 'short' }).map(row => row.id), [marked.id, moved.id]);
    const count = changes => records.list({ ...request, filters: { ...filters, ...changes } }).total;
    assert.equal(count({ checkpoint: 'overdue' }), 0);
    assert.equal(count({ checkpoint: 'overdue', checkpointFrom: '2026-11-13' }), 2);
    assert.equal(count({ checkpoint: 'today', checkpointTo: from }), 0);
    assert.equal(count({ checkpointFrom: today }), 2);
    assert.equal(count({ checkpointTo: '' }), 3);
    assert.throws(() => count({ checkpointTo: '2026-11-13' }));
  });

  test(`${Repository.name} short snapshots only return report fields and skip unused checkpoint calculations`, t => {
    const { records, create, calls } = fixture(t, Repository);
    const fields = { incomingNumber: '001', summary: 'Проверить', executionMark: 'В работе', extendedUntil: '2026-11-22' };
    const extra = plans ? { planItem: '1', activity: 'Проверка' } : {};
    const first = create('А', { ...fields, ...extra, source: 'Б' });
    const second = create('Б', { source: 'А' });
    create('В', { executor: 'Петров' });
    const request = { reportType: 'short', filters: { executor: 'иван' }, sort: { field: 'source', direction: 'asc' }, limit: 1 };
    const rows = records.all(request);
    assert.deepEqual(rows.map(row => row.id), [second.id, first.id]);
    assert.equal(calls('next_instruction_checkpoint'), 0);
    assert.deepEqual(rows[1], {
      id: first.id, instructionNumber: 'А', title: 'Сверка', executor: 'Иванов', deadline: '2026-11-20', ...fields, ...extra,
    });
    records.closeControl(first.id);
    assert.deepEqual(records.all({ ...request, closed: true }), [rows[1]]);
    assert.deepEqual(records.all({ ...request, closed: true, filters: { checkpoint: 'today' }, today }), []);
  });

  test(`${Repository.name} short snapshots preserve checkpoint filters, computed ordering and signature groups`, t => {
    const { records, create, calls } = fixture(t, Repository);
    const first = create('А', { controlSchedule: { frequency: 'custom', customDates: ['2026-11-01', today] } });
    const second = create('Б', { controlSchedule: { frequency: 'daily', firstDate: '2026-11-02' } });
    const last = create('А', { controlSchedule: { frequency: 'weekly', firstDate: '2026-11-03' } });
    const ids = (field, checkpoint = '') => records.all({
      reportType: 'short', sort: { field, direction: 'asc' }, filters: { checkpoint }, today,
    }).map(row => row.id);
    assert.deepEqual(ids('controlFrequency'), [second.id, last.id, first.id]);
    assert.deepEqual(ids('nextCheckpoint', 'today'), [first.id, second.id]);
    assert.equal(calls('next_instruction_checkpoint'), 0);
    const expected = plans ? [first.id, last.id, second.id] : [first.id, second.id, last.id];
    assert.deepEqual(ids('nextCheckpoint'), expected);
    assert.deepEqual(ids('nextCheckpoint', 'overdue'), expected);
    assert.equal(calls('next_instruction_checkpoint'), 6);
  });
}
