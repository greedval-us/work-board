import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { DatabaseService } from '../../src/main/database/DatabaseService.js';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../../src/main/database/migrations.js';
import { runTransaction } from '../../src/main/database/transaction.js';
import { InstructionRepository } from '../../src/main/repositories/InstructionRepository.js';
import { PlanRepository } from '../../src/main/repositories/PlanRepository.js';
import { PlanningService } from '../../src/main/services/PlanningService.js';
import { TaskRepository } from '../../src/main/repositories/TaskRepository.js';
import { RecordService, TaskService } from '../../src/main/services/RecordService.js';
import { ENTITY_TYPES } from '../../src/shared/constants/entities.js';
import { BusinessHandler } from '../../src/main/ipc/BusinessHandler.js';
import { IPC_CHANNELS } from '../../src/shared/ipc/channels.js';

for (const [kind, Repository, Service] of [
  ['instruction', InstructionRepository, RecordService],
  ['plan', PlanRepository, PlanningService],
]) {
  test(`${kind} merges independent edits and rejects stale changes atomically`, t => {
    const connection = new DatabaseSync(':memory:');
    t.after(() => connection.close());
    migrate(connection);
    const database = { connection, transaction: fn => runTransaction(connection, fn) };
    const repository = new Repository(database);
    const service = new Service({ database, repository });
    const { id, createdAt, closedAt, title, controlSchedule } = repository.create({
      title: 'Сверка', instructionNumber: '1', executor: 'Иванов',
      controlDate: '2026-12-01', deadline: '2026-12-20',
    });
    const expected = { createdAt, closedAt, title };
    repository.renameRegistryOption({
      field: 'executor', previousValue: 'Иванов', value: 'Петров', updatedAt: new Date().toISOString(),
    });
    const updated = service.update({ id, data: { title: 'Сверка счетов' }, expected });
    assert.equal(updated.executor, 'Петров');
    assert.equal(updated.title, 'Сверка счетов');
    assert.throws(() => service.update({
      id, data: { title: 'Старое изменение', summary: 'Не сохранять' }, expected: { ...expected, summary: '' },
    }), /изменена/);
    assert.deepEqual(repository.get(id), updated);
    const schedule = { ...controlSchedule, frequency: 'custom', customDates: ['2026-12-09'] };
    service.update({ id, data: { controlSchedule: schedule }, expected: { createdAt, closedAt, controlSchedule } });
    assert.throws(() => service.update({
      id, data: { controlSchedule: { ...schedule, customDates: ['2026-12-10'] } },
      expected: { createdAt, closedAt, controlSchedule },
    }), /изменена/);
    assert.deepEqual(repository.get(id).controlSchedule, schedule);
    assert.throws(() => service.update({
      id, data: { title: 'Другая запись' }, expected: { ...expected, createdAt: 'other', title: updated.title },
    }), /изменена/);
    service.closeControl({ id });
    assert.throws(() => service.update({
      id, data: { title: 'Уже закрыта' }, expected: { ...expected, title: updated.title },
    }), /изменена/);
  });
}

test('task commands apply to the requested occurrence and stay separate from control commands', t => {
  const connection = new DatabaseSync(':memory:');
  t.after(() => connection.close());
  migrate(connection);
  const database = { connection, transaction: fn => runTransaction(connection, fn) };
  const tasks = new TaskService({ database, repository: new TaskRepository(database) });
  const controls = new RecordService({ database, repository: new InstructionRepository(database) });
  assert.equal(tasks.closeControl, undefined);
  assert.equal(controls.moveOccurrence, undefined);
  assert.equal(controls.setOccurrenceCompleted, undefined);
  const date = '2026-12-08';
  const { id } = tasks.create({ data: { title: 'Задача', date: '2026-12-01', recurrence: { frequency: 'weekly' } } });
  tasks.update({ id, data: { title: 'Изменено' }, occurrence: { date, completed: true } });
  assert.equal(tasks.get({ id, date }).completed, true);
  assert.equal(tasks.get({ id, date: '2026-12-01' }).completed, false);
});

test('record service writes record data and ignores former attachment changes', t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'work-board-record-service-'));
  const filePath = path.join(directory, 'records.sqlite');
  const database = new DatabaseService({ filePath });
  t.after(() => { database.close(); rmSync(directory, { recursive: true, force: true }); });
  database.open();
  const { connection } = database;
  const service = new TaskService({ database, repository: new TaskRepository(database) });
  const attachments = { add: [{ token: 'old-selection' }], remove: [1] };
  const created = service.create({
    data: { title: 'Task', date: '2026-10-26', attachments }, generation: 1, id: 999, entityType: 'untrusted',
  });
  const storage = `${filePath}.files`;
  assert.equal(existsSync(storage), false);
  assert.equal(connection.prepare('SELECT COUNT(*) AS n FROM attachments').get().n, 0);
  const relativePath = `tasks/${created.id}/0d18511f-9c79-4f94-bcf2-1939f7bd7ed8`;
  const oldFile = path.join(storage, relativePath);
  mkdirSync(path.dirname(oldFile), { recursive: true });
  writeFileSync(oldFile, 'preserve old file');
  connection.prepare('INSERT INTO attachments (task_id, name, relative_path, size, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(created.id, 'old-file.txt', relativePath, 17, '2026-10-26');
  assert.equal(service.get({ id: created.id }).title, 'Task');
  assert.equal(service.list({ from: '2026-10-26' }).length, 1);
  service.update({ id: created.id, data: { completed: true, attachments } });
  assert.equal(service.get({ id: created.id }).title, 'Task');
  assert.equal(service.get({ id: created.id }).completed, true);
  assert.deepEqual(connection.prepare('SELECT name FROM attachments').all().map(row => row.name), ['old-file.txt']);
  assert.equal(readFileSync(oldFile, 'utf8'), 'preserve old file');
  assert.throws(() => service.update({ id: null, data: {} }), /идентификатор/);
  service.remove({ id: created.id });
  assert.deepEqual(service.list(), []);
  assert.equal(readFileSync(oldFile, 'utf8'), 'preserve old file');
});

test('IPC guard rejects stale generations before a business command can mutate data', () => {
  let called = false;
  let occurrence;
  let move;
  const handler = new BusinessHandler({
    database: { assertGeneration: generation => { if (generation !== 2) throw new Error('stale generation'); } },
    recordServices: { [ENTITY_TYPES.TASKS]: {
      create: () => { called = true; },
      setOccurrenceCompleted: payload => { occurrence = payload; },
      moveOccurrence: payload => { move = payload; },
    } },
  });
  const requests = handler.requests();
  assert.equal(Object.keys(requests).some(channel => channel.startsWith('attachments:')), false);
  const create = requests[IPC_CHANNELS.tasks.create];
  assert.throws(() => create({ generation: 1, data: {} }), /stale generation/);
  assert.equal(called, false);
  create({ generation: 2, data: {} }); assert.equal(called, true);

  const complete = requests[IPC_CHANNELS.tasks.setOccurrenceCompleted];
  const payload = { id: 1, date: '2026-11-17', completed: true, generation: 2 };
  assert.throws(() => complete({ ...payload, generation: 1 }), /stale generation/);
  assert.equal(occurrence, undefined);
  complete(payload);
  assert.deepEqual(occurrence, payload);

  const relocate = requests[IPC_CHANNELS.tasks.moveOccurrence];
  const dates = { id: 1, from: '2026-11-17', to: '2026-11-20', generation: 2 };
  assert.throws(() => relocate({ ...dates, generation: 1 }), /stale generation/);
  assert.equal(move, undefined);
  relocate(dates);
  assert.deepEqual(move, dates);
});
