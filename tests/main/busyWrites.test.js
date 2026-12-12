import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { DatabaseService } from '../../src/main/database/DatabaseService.js';
import { DATABASE_CONFIG } from '../../src/main/database/databaseConfig.js';
import { runTransaction } from '../../src/main/database/transaction.js';
import { createWriteQueue } from '../../src/main/database/writeRetry.js';
import { AppError } from '../../src/main/errors/AppError.js';
import { guardDatabaseRequest } from '../../src/main/ipc/guardDatabaseRequest.js';
import { registerIpcHandlers } from '../../src/main/ipc/registerIpcHandlers.js';
import { PlanningService } from '../../src/main/services/PlanningService.js';
import { RecordService, TaskService } from '../../src/main/services/RecordService.js';
import { IPC_CHANNELS as channels } from '../../src/shared/ipc/channels.js';

function register(channel, request, options = {}) {
  const handlers = new Map();
  const unregister = registerIpcHandlers({
    ipcMain: { handle: (key, callback) => handlers.set(key, callback), removeHandler: key => handlers.delete(key) },
    requests: { [channel]: request }, isTrusted: () => true, logger: { error() {} }, ...options,
  });
  return { invoke: (payload, key = channel) => handlers.get(key)({}, payload), unregister };
}

function busy() {
  return Object.freeze(Object.assign(new Error('private SQLite diagnostic'), { code: 'SQLITE_BUSY' }));
}

test('retries exhaust the five second budget without hiding the original SQLite diagnostic', async () => {
  const error = Object.freeze(Object.assign(new Error('busy snapshot'), { code: 'ERR_SQLITE_ERROR', errcode: 517 }));
  let elapsed = 0;
  let attempts = 0;
  const connection = { exec() { attempts++; throw error; } };
  const wait = async duration => {
    assert.ok(duration > 0 && duration <= DATABASE_CONFIG.BUSY_RETRY_INTERVAL_MS);
    elapsed += duration;
  };
  const queue = createWriteQueue({ wait, now: () => elapsed });
  await assert.rejects(queue.run(() => runTransaction(connection, () => assert.fail('cannot write'))), failure => failure === error);
  assert.equal(elapsed, 5_000);
  assert.ok(attempts > 1);
});

test('time spent behind a busy writer counts towards each request deadline', async t => {
  const gate = Promise.withResolvers();
  let elapsed = 0;
  const queue = createWriteQueue({ now: () => elapsed, wait: () => gate.promise });
  const failure = busy();
  const first = queue.run(() => runTransaction({ exec() { throw failure; } }, () => {}));
  const expired = t.mock.fn();
  const second = queue.run(expired);
  elapsed = 100;
  const third = queue.run(() => 3);
  elapsed = DATABASE_CONFIG.BUSY_TIMEOUT_MS;
  gate.resolve();
  await assert.rejects(first, error => error === failure);
  await assert.rejects(second, { code: 'DATABASE_LOCKED' });
  assert.equal(expired.mock.callCount(), 0);
  assert.equal(await third, 3);
});

test('an external writer can release its lock on the same event loop before the user write completes', async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'work-board-busy-'));
  const database = new DatabaseService({ filePath: path.join(directory, 'board.sqlite') });
  database.open();
  const other = new DatabaseSync(database.filePath);
  t.after(() => { other.close(); database.close(); rmSync(directory, { recursive: true, force: true }); });
  assert.equal(database.connection.prepare('PRAGMA busy_timeout').get().timeout, 0);
  other.exec('BEGIN IMMEDIATE');
  const write = t.mock.fn(() => database.connection.prepare('INSERT INTO app_settings VALUES (?, ?)').run('key', 'value').changes);
  const onSuccess = t.mock.fn();
  const { invoke } = register(channels.settings.setTheme, guardDatabaseRequest(database, () => database.transaction(write)), { onSuccess });
  const pending = invoke({ generation: database.connectionState.generation });
  assert.equal(write.mock.callCount(), 0);
  assert.throws(() => database.transaction(write), { errcode: 5 }); // Background work remains synchronous.
  setImmediate(() => other.exec('ROLLBACK'));
  assert.deepEqual(await pending, { ok: true, value: 1 });
  assert.equal(write.mock.callCount(), 1);
  assert.equal(onSuccess.mock.callCount(), 1);
  assert.equal(database.connection.prepare('SELECT value FROM app_settings').get().value, 'value');
});

test('a later task update cannot overtake a waiting update after the external lock clears', async () => {
  const writes = [];
  let locked = true;
  const connection = { exec() { if (locked) throw busy(); } };
  const service = new TaskService({
    database: { transaction: operation => runTransaction(connection, operation) },
    repository: { update: (id, data) => { writes.push([id, data.title]); return data.title; } },
  });
  const requests = {
    [channels.tasks.update]: request => service.update(request),
    [channels.tasks.list]: () => writes.slice(),
  };
  const { invoke } = register(channels.tasks.update, null, { requests });
  const first = invoke({ id: 7, data: { title: 'first' } });
  locked = false;
  const second = invoke({ id: 7, data: { title: 'second' } });
  const read = await invoke({}, channels.tasks.list);
  const results = await Promise.all([first, second]);
  assert.deepEqual(results, [{ ok: true, value: 'first' }, { ok: true, value: 'second' }]);
  assert.deepEqual(writes, [[7, 'first'], [7, 'second']]);
  assert.deepEqual(read, { ok: true, value: [] });
});

test('a queued write validates access immediately and never runs if initially denied', async () => {
  let locked = true;
  let trusted = true;
  let unlocked = true;
  let generation = 1;
  const database = { assertGeneration(value) {
    if (value !== generation) throw new AppError('База изменилась.', 'DATABASE_CHANGED');
  } };
  const writes = [];
  const request = guardDatabaseRequest(database, payload => runTransaction({
    exec() { if (locked) throw busy(); },
  }, () => writes.push(payload.id)));
  const { invoke } = register(channels.tasks.update, request, {
    isTrusted: () => trusted,
    authorize() { if (!unlocked) throw new AppError('Заблокировано.', 'APPLICATION_LOCKED'); },
  });
  const first = invoke({ id: 1, generation: 1 });
  locked = false;
  trusted = false;
  const sender = invoke({ id: 2, generation: 1 });
  trusted = true;
  unlocked = false;
  const lock = invoke({ id: 3, generation: 1 });
  unlocked = true;
  generation = 2;
  const stale = invoke({ id: 4, generation: 1 });
  generation = 1;
  const last = invoke({ id: 5, generation: 1 });
  assert.equal((await sender).error.code, 'PERMISSION_DENIED');
  assert.equal((await lock).error.code, 'APPLICATION_LOCKED');
  assert.equal((await stale).error.code, 'DATABASE_CHANGED');
  assert.equal((await first).ok, true);
  assert.equal((await last).ok, true);
  assert.deepEqual(writes, [1, 5]);
});

for (const [reason, code] of [['sender', 'PERMISSION_DENIED'], ['lock', 'APPLICATION_LOCKED'],
  ['generation', 'DATABASE_CHANGED'], ['shutdown', 'PERMISSION_DENIED']]) {
  test(`a waiting write rechecks ${reason} before acquiring the transaction`, async t => {
    let changed = false;
    const database = { assertGeneration() {
      if (changed && reason === 'generation') throw new AppError('База изменилась.', 'DATABASE_CHANGED');
    } };
    const exec = t.mock.fn(() => { if (!changed) throw busy(); });
    const write = t.mock.fn();
    const request = guardDatabaseRequest(database, () => runTransaction({ exec }, write));
    const { invoke, unregister } = register(channels.notifications.acknowledge, request, {
      isTrusted: () => !(changed && reason === 'sender'),
      authorize() { if (changed && reason === 'lock') throw new AppError('Заблокировано.', 'APPLICATION_LOCKED'); },
    });
    const pending = invoke({ generation: 1 });
    const queued = invoke({ generation: 1 });
    assert.equal(exec.mock.callCount(), 1);
    changed = true;
    if (reason === 'shutdown') unregister();
    assert.equal((await pending).error.code, code);
    assert.equal((await queued).error.code, code);
    assert.equal(exec.mock.callCount(), 1);
    assert.equal(write.mock.callCount(), 0);
  });
}

test('a lock failure retries only the first synchronous BEGIN IMMEDIATE of a write request', async t => {
  for (const phase of ['raw', 'operation', 'COMMIT', 'second transaction', 'deferred', 'locked', 'async']) {
    const failure = busy();
    let writes = 0;
    const exec = sql => {
      if (sql === 'BEGIN IMMEDIATE' && phase === 'locked') throw Object.assign(new Error(), { code: 'SQLITE_LOCKED' });
      if (sql === 'BEGIN IMMEDIATE' && phase === 'second transaction' && writes) throw failure;
      if (sql === 'BEGIN' || (sql === 'COMMIT' && phase === 'COMMIT')) throw failure;
    };
    const request = t.mock.fn(() => {
      if (phase === 'raw') throw failure;
      if (phase === 'async') return Promise.reject(failure);
      runTransaction({ exec }, () => {
        writes++;
        if (phase === 'operation') throw failure;
      }, { deferred: phase === 'deferred' });
      if (phase === 'second transaction') runTransaction({ exec }, () => { writes++; });
    });
    const result = await register(channels.tasks.create, request).invoke({});
    assert.equal(result.error.code, 'DATABASE_LOCKED', phase);
    assert.equal(request.mock.callCount(), 1, phase);
    assert.ok(writes <= 1, phase);
  }
});

test('reads, file dialogs and migrations never retry a busy transaction', async t => {
  for (const channel of [channels.tasks.list, channels.settings.get, channels.instructions.export, channels.database.open, channels.database.create]) {
    const request = t.mock.fn(() => runTransaction({ exec() { throw busy(); } }, () => {}));
    assert.equal((await register(channel, request).invoke({})).error.code, 'DATABASE_LOCKED');
    assert.equal(request.mock.callCount(), 1, channel);
  }
});

test('record and plan removal and closure use the same transaction guard as other edits', async t => {
  for (const Service of [RecordService, PlanningService]) {
    for (const operation of ['remove', 'closeControl']) {
      let held = true;
      const repository = { [operation]: t.mock.fn(id => id) };
      const database = { transaction: fn => runTransaction({ exec() {
        if (held) { held = false; throw busy(); }
      } }, fn) };
      const service = new Service({ database, repository });
      const section = Service === RecordService ? channels.instructions : channels.plans;
      const request = t.mock.fn(() => service[operation]({ id: 3 }));
      assert.deepEqual(await register(section[operation], request).invoke({}), { ok: true, value: 3 });
      assert.equal(request.mock.callCount(), 2);
      assert.equal(repository[operation].mock.callCount(), 1);
    }
  }
});
