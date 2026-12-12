import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { inspectConnection } from '../../src/main/database/inspectDatabase.js';
import { DATABASE_CONFIG } from '../../src/main/database/databaseConfig.js';
import { migrate, migrations } from '../../src/main/database/migrations.js';
import { runTransaction } from '../../src/main/database/transaction.js';
import { InstructionRepository } from '../../src/main/repositories/InstructionRepository.js';
import { PlanRepository } from '../../src/main/repositories/PlanRepository.js';
import { PlanningService } from '../../src/main/services/PlanningService.js';

function fixture(t) {
  const connection = new DatabaseSync(':memory:');
  t.after(() => connection.close());
  migrate(connection);
  const database = { connection, transaction: operation => runTransaction(connection, operation) };
  const repository = new PlanRepository(database);
  return { database, repository, plans: new PlanningService({ database, repository }), instructions: new InstructionRepository(database) };
}

function row(instructionNumber, planItem, extra = {}) {
  return { instructionNumber, planItem, controlDate: '2026-11-01', title: 'План проверок',
    deadline: '2026-12-01', executor: 'Иванов', ...extra };
}

test('planning migrates separately and a version 11 database requires the plan table', t => {
  const connection = new DatabaseSync(':memory:');
  t.after(() => connection.close());
  for (const migration of migrations.filter(m => m.version <= 10)) connection.exec(migration.sql);
  connection.exec('PRAGMA user_version = 10');
  migrate(connection);
  assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM plans').get().count, 0);
  assert.equal(inspectConnection(connection).needsWrite, false);
  connection.exec('DROP TABLE plans');
  assert.throws(() => inspectConnection(connection), { code: 'DATABASE_INVALID' });
});

test('batch plan edits, closures and deletions leave instructions with the same ID intact', t => {
  const { plans, instructions } = fixture(t);
  const instruction = instructions.create(row('Реестр', ''));
  const [first, second] = plans.create({ rows: [
    row('17/А', 'п. 1', { activity: 'Сверка' }), row('17/А', 'п. 2', { activity: 'Анализ' }),
  ] });
  assert.deepEqual(plans.list({ sort: { field: 'activity', direction: 'asc' } }).items.map(item => item.activity), ['Анализ', 'Сверка']);
  assert.equal(instruction.id, first.id);
  assert.equal(plans.get({ id: second.id }).planItem, 'п. 2');
  plans.update({ id: first.id, data: { planItem: 'п. 1.1' } });
  assert.equal(plans.get({ id: first.id }).activity, 'Сверка');
  plans.update({ id: first.id, data: { activity: 'Отчёт' } });
  assert.equal(plans.get({ id: first.id }).activity, 'Отчёт');
  assert.equal(plans.get({ id: first.id }).planItem, 'п. 1.1');
  plans.closeControl({ id: second.id });
  assert.deepEqual(plans.list({ closed: true }).items.map(item => item.id), [second.id]);
  plans.remove({ id: first.id });
  assert.equal(plans.list().total, 0);
  assert.deepEqual(instructions.get(instruction.id), instruction);
});

test('an existing signed v11 database keeps plan data and initializes activity during migration', t => {
  const connection = new DatabaseSync(':memory:');
  t.after(() => connection.close());
  for (const migration of migrations.filter(m => m.version <= 11)) connection.exec(migration.sql);
  connection.exec(`PRAGMA application_id = ${DATABASE_CONFIG.APPLICATION_ID}; PRAGMA user_version = 11;
    INSERT INTO plans (id, control_date, instruction_number, title, plan_item, deadline, executor,
      instruction_number_search, document_type_search, executor_search, execution_mark_search, created_at, updated_at)
    VALUES (12, '2026-11-01', '17/А', 'План', '2.1', '2026-12-01', 'Иванов', '17/а', '', 'иванов', '', '2026-11-01', '2026-11-01')`);
  assert.equal(inspectConnection(connection).needsWrite, true);
  migrate(connection);
  assert.equal(inspectConnection(connection).needsWrite, false);
  const plans = new PlanRepository({ connection });
  const previous = plans.get(12);
  assert.deepEqual([previous.planItem, previous.title, previous.activity], ['2.1', 'План', '']);
  assert.equal(plans.update(12, { activity: 'Подготовить отчёт' }).activity, 'Подготовить отчёт');
  migrate(connection);
  assert.equal(plans.get(12).activity, 'Подготовить отчёт');
  connection.exec('ALTER TABLE plans DROP COLUMN activity');
  assert.throws(() => inspectConnection(connection), { code: 'DATABASE_INVALID' });
});

test('a failed plan batch rolls back all its rows', t => {
  const { plans, database } = fixture(t);
  database.connection.exec(`CREATE TRIGGER reject_second BEFORE INSERT ON plans WHEN NEW.plan_item = 'п. 2'
    BEGIN SELECT RAISE(ABORT, 'test write failure'); END`);
  assert.throws(() => plans.create({ rows: [row('17/А', 'п. 1'), row('17/А', 'п. 2')] }), /test write failure/);
  assert.equal(plans.list().total, 0);
  assert.throws(() => plans.create({ rows: [] }), { code: 'VALIDATION' });
});

test('pagination returns complete signature groups across batches, and filters apply before pagination', t => {
  const { plans, repository } = fixture(t);
  const [first, other, later] = plans.create({ rows: [
    row('17/А', 'а', { documentType: 'Акт' }),
    row('18/Б', 'б', { documentType: 'Письмо' }),
    row('19/В', 'в', { documentType: 'Письмо' }),
  ] });
  const [last] = plans.create({ rows: [row(' 17/а ', 'г', { executor: 'Петров' })] });
  const request = { sort: { field: 'planItem', direction: 'asc' }, limit: 1 };
  const page = plans.list(request);
  assert.deepEqual(page.items.map(item => item.id), [first.id, last.id]);
  assert.deepEqual(page.documentTypes, ['Акт', 'Письмо']);
  assert.equal(page.total, 3);
  assert.deepEqual(plans.list({ ...request, offset: 1 }).items.map(item => item.id), [other.id]);
  assert.deepEqual(repository.all(request).map(item => item.id), [first.id, last.id, other.id, later.id]);
  const filtered = plans.list({ ...request, filters: { executor: 'петр' } });
  assert.equal(filtered.total, 1);
  assert.deepEqual(filtered.items.map(item => item.id), [last.id]);
});

test('ordinary plan pages compute display checkpoints only for their own group members', t => {
  const { database, plans } = fixture(t);
  const { connection } = database;
  const register = connection.function.bind(connection);
  const computed = [];
  t.mock.method(connection, 'function', (name, options, fn) => {
    if (name !== 'next_instruction_checkpoint') return register(name, options, fn);
    return register(name, options, (schedule, deadline) => {
      const date = fn(schedule, deadline);
      computed.push(date);
      return date;
    });
  });
  plans.create({ rows: ['А', 'Б', 'А', 'В'].map((number, index) => row(number, String(index),
    { controlSchedule: { frequency: 'custom', customDates: [`2026-11-0${index + 1}`] } })) });
  const page = plans.list({ limit: 1, offset: 1 });
  assert.deepEqual(page.items.map(item => item.nextCheckpoint), ['2026-11-03', '2026-11-01']);
  assert.deepEqual(computed.sort(), ['2026-11-01', '2026-11-03']);
});

test('overdue pages and exports compute each candidate once, including when sorting by checkpoint', t => {
  const { database: { connection }, repository, instructions } = fixture(t);
  const register = connection.function.bind(connection);
  let calls = 0;
  t.mock.method(connection, 'function', (name, options, fn) => {
    if (name !== 'next_instruction_checkpoint') return register(name, options, fn);
    return register(name, options, (schedule, deadline) => {
      calls++;
      return fn(schedule, deadline);
    });
  });
  const request = {
    today: '2026-11-15', filters: { checkpoint: 'overdue', executor: 'иван' },
    sort: { field: 'nextCheckpoint', direction: 'asc' }, limit: 1,
  };
  for (const records of [instructions, repository]) {
    const create = (number, date, extra) => records.create(row(number, '', {
      controlSchedule: { frequency: 'custom', customDates: [date] }, ...extra,
    }));
    const first = create('А', '2026-11-01');
    const second = create('Б', '2026-11-02');
    const last = create('а', '2026-11-03');
    create('В', request.today);
    create('Г', '2026-11-01', { status: 'completed' });
    create('Д', '2026-11-01', { executor: 'Петров' });
    records.create(row('Е', ''));
    const grouped = records === repository;
    calls = 0;
    const page = records.list(request);
    assert.equal(calls, 4);
    assert.equal(page.total, grouped ? 2 : 3);
    assert.deepEqual(page.items.map(item => item.id), grouped ? [first.id, last.id] : [first.id]);
    assert.equal(page.items[0].nextCheckpoint, '2026-11-01');
    calls = 0;
    assert.deepEqual(records.all(request).map(item => item.id),
      grouped ? [first.id, last.id, second.id] : [first.id, second.id, last.id]);
    assert.equal(calls, 4);
    calls = 0;
    assert.deepEqual(records.list({ ...request, offset: 3 }), { total: page.total, items: [], documentTypes: [] });
    assert.equal(calls, 4);
  }
});

test('computed sorts rank whole plan groups and apply checkpoint filters before grouping', t => {
  const { plans, repository } = fixture(t);
  const today = '2026-11-15';
  const [monthly, weekly, custom, blank] = plans.create({ rows: [
    row('А', '1', { controlSchedule: { frequency: 'monthly', firstDate: '2026-11-21' } }),
    row('Б', '2', { controlSchedule: { frequency: 'weekly', firstDate: today } }),
    row('А', '3', { controlSchedule: { frequency: 'custom', customDates: ['2026-11-11', today] } }),
    row('В', '4'),
  ] });
  const byDate = { sort: { field: 'nextCheckpoint', direction: 'asc' }, limit: 1 };
  const byFrequency = { sort: { field: 'controlFrequency', direction: 'asc' }, limit: 1 };
  assert.deepEqual(plans.list(byDate).items.map(item => item.id), [custom.id, monthly.id]);
  assert.deepEqual(repository.all(byDate).map(item => item.id), [custom.id, monthly.id, weekly.id, blank.id]);
  assert.deepEqual(plans.list({ ...byFrequency, offset: 1 }).items.map(item => item.id), [monthly.id, custom.id]);
  assert.deepEqual(repository.all(byFrequency).map(item => item.id), [weekly.id, monthly.id, custom.id, blank.id]);
  const filtered = plans.list({ ...byDate, filters: { checkpoint: 'today', executor: 'Иван' }, today, offset: 1 });
  assert.equal(filtered.total, 2);
  assert.deepEqual(filtered.items.map(item => [item.id, item.nextCheckpoint]), [[custom.id, today]]);
  for (const item of [monthly, weekly, custom]) plans.closeControl({ id: item.id });
  assert.deepEqual(plans.list({ ...byDate, closed: true }).items.map(item => [item.id, item.nextCheckpoint]),
    [[monthly.id, ''], [custom.id, '']]);
});
