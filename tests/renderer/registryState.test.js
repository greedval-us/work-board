import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPinia, disposePinia, setActivePinia } from 'pinia';
import { effectScope, nextTick, reactive, ref } from 'vue';
import { setImmediate as flush } from 'node:timers/promises';
import { createRegistryStore } from '../../src/renderer/features/registry/state/registryStore.js';
import { useRegistry } from '../../src/renderer/features/registry/useRegistry.js';
import { emptyFilters } from '../../src/shared/registry.js';
import { useControlYear } from '../../src/renderer/features/control/year/useControlYear.js';

const record = (id, executor = 'Иванов') => ({ id, controlDate: '2026-10-23', incomingNumber: '001', instructionNumber: '0007', title: `Указание ${id}`, summary: '', deadline: '2026-10-26', executor, status: 'pending', executionMark: '', createdAt: '', updatedAt: '' });

function fixture(t, overrides = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  t.after(() => disposePinia(pinia));
  const calls = [];
  const app = reactive({ database: { ready: true, generation: 1 }, revision: 0, databaseSwitching: false, pendingOperations: 0,
    touchData() { this.revision++; }, async withOperation(operation) { this.pendingOperations++; try { return await operation(); } finally { this.pendingOperations--; } } });
  const service = {
    list: async (request) => { calls.push(request); return { items: [record(1)], total: 120 }; },
    get: async ({ id }) => record(id), create: async ({ data }) => ({ ...data, id: 2 }),
    update: async ({ id, data }) => ({ ...data, id }), remove: async () => ({ removed: true }),
    export: async () => ({ cancelled: false, count: 120, filePath: 'C:/реестр.xlsx' }), ...overrides,
  };
  const useStore = createRegistryStore({ app, service });
  const store = useStore();
  return { pinia, useStore, app, service, store, calls };
}

test('registry query and results survive route scope disposal without a duplicate mount read', async (t) => {
  const { app, service, store, calls } = fixture(t);
  await store.ensureLoaded();
  store.draftFilters.executor = 'Петров';
  await store.applyFilters();
  await store.changeSort('deadline');
  await store.setPageSize(50);
  await store.setPage(2);
  const scope = effectScope();
  const first = scope.run(() => useRegistry(app, service));
  await nextTick();
  first.createRecord();
  scope.stop();
  const inactiveReads = calls.length;
  app.touchData();
  await nextTick();
  await nextTick();
  assert.equal(calls.length, inactiveReads);
  const secondScope = effectScope();
  const second = secondScope.run(() => useRegistry(app, service));
  t.after(() => secondScope.stop());
  await store.ensureLoaded();
  assert.equal(second.selected.value, null);
  assert.equal(second.page.value, 2);
  assert.equal(second.appliedFilters.value.executor, 'Петров');
  assert.deepEqual(second.sort.value, { field: 'deadline', direction: 'asc' });
  assert.equal(second.items.value[0].id, 1);
  assert.equal(calls.length, inactiveReads + 1);
});

test('a database switch clears both applied and draft filters before the first new list or export', async t => {
  const exports = [];
  const { app, store, calls } = fixture(t, { export: async request => { exports.push(request); return { count: 0 }; } });
  store.draftFilters.executor = 'Петров';
  store.draftFilters.documentType = 'Приказ';
  await store.applyFilters();
  await store.setPageSize(50);
  await store.setPage(2);
  Object.assign(store.draftFilters, { executor: 'Иванов', deadlineFrom: '2026-12-02', deadlineTo: '2026-12-01' });
  assert.equal(store.applyFilters(), false);
  assert.ok(store.filterError);
  app.database = { ready: true, generation: 2 };
  assert.deepEqual(store.draftFilters, emptyFilters());
  assert.deepEqual(store.appliedFilters, emptyFilters());
  assert.equal(store.filterError, '');
  assert.equal(store.filtersChanged, false);
  assert.equal(store.page, 1);
  assert.equal(store.pageSize, 50);
  assert.equal(await store.exportRecords(), true);
  assert.equal(calls.at(-1).generation, 2);
  assert.deepEqual(calls.at(-1).filters, emptyFilters());
  assert.deepEqual(exports[0].filters, emptyFilters());
});

test('the annual view defers list refreshes until returning to the table or exporting', async t => {
  const years = [], exports = [];
  const { app, store, calls, service } = fixture(t, {
    year: async request => { years.push(request); return { events: [] }; },
    export: async request => { exports.push(request); return { count: 1 }; },
  });
  const scope = effectScope();
  t.after(() => scope.stop());
  const calendar = scope.run(() => useControlYear({ app, closed: ref(false), section: 'instructions', service }));
  store.draftFilters.executor = 'Петров';
  await store.applyFilters();
  calendar.show(true);
  app.touchData();
  const state = scope.run(() => useRegistry(app, service, { yearCalendar: calendar }));
  await flush();
  assert.equal(calls.length, 1, 'mounting the calendar does not read the list');
  app.touchData();
  await flush();
  assert.equal(years.length, 3);
  assert.equal(calls.length, 1);
  assert.equal(await state.exportRecords('short'), true);
  assert.equal(calls.length, 2);
  assert.equal(exports[0].filters.executor, 'Петров');
  calendar.show(false);
  await flush();
  assert.equal(calls.length, 2, 'the exported list is still fresh');
  calendar.show(true);
  app.touchData();
  await flush();
  assert.equal(calls.length, 2, 'a previously visible list also releases its subscription');
  calendar.show(false);
  await flush();
  assert.equal(calls.length, 3);
  assert.equal(calls.at(-1).filters.executor, 'Петров');
});

test('control stores refresh while in use and defer invalidated reads after their last release', async t => {
  const { app, calls, store, useStore } = fixture(t);
  const first = store.acquire();
  const second = useStore().acquire();
  await store.ensureLoaded();
  assert.equal(calls.length, 1);
  first();
  first();
  app.touchData();
  await nextTick();
  await nextTick();
  assert.equal(calls.length, 2);
  app.touchData();
  second();
  await nextTick();
  await nextTick();
  assert.equal(calls.length, 2, 'a queued refresh does not outlive its last consumer');
  app.database = { ready: true, generation: 2 };
  app.touchData();
  await nextTick();
  await nextTick();
  assert.equal(calls.length, 2);
  assert.deepEqual(store.items, []);
  const release = store.acquire();
  await store.ensureLoaded();
  release();
  assert.equal(calls.length, 3);
  assert.equal(calls.at(-1).generation, 2);
});

test('only the newest open can select a checkpoint when reads share an instruction', async (t) => {
  const pending = Promise.withResolvers();
  const { app, service } = fixture(t, { get: () => pending.promise });
  const scope = effectScope();
  t.after(() => scope.stop());
  const state = scope.run(() => useRegistry(app, service));

  const earlier = state.openRecord(1, '2026-10-23');
  const later = state.openRecord(1, '2026-10-26');
  assert.equal(state.selectedCheckpoint.value, '');
  pending.resolve(record(1));

  assert.equal(await earlier, false);
  assert.equal(await later, true);
  assert.equal(state.selected.value.id, 1);
  assert.equal(state.selectedCheckpoint.value, '2026-10-26');
});

test('opening a row while its control closure is pending cannot show its old card', async (t) => {
  const pending = Promise.withResolvers();
  const { app, service } = fixture(t, { closeControl: () => pending.promise });
  const scope = effectScope();
  t.after(() => scope.stop());
  const state = scope.run(() => useRegistry(app, service));

  const closing = state.closeControl({ id: 1, generation: 1 });
  assert.equal(await state.openRecord(1), false);
  assert.equal(state.selected.value, null);
  pending.resolve({ ...record(1), closedAt: '2026-11-16T10:00:00.000Z' });
  assert.equal(await closing, true);
});

test('a checkpoint opened from a route is ignored if that route changes during the read', async (t) => {
  const pending = Promise.withResolvers();
  const { app, service } = fixture(t, { get: () => pending.promise });
  const scope = effectScope();
  t.after(() => scope.stop());
  const state = scope.run(() => useRegistry(app, service));
  let stillRequested = true;

  const opening = state.openRecord(1, '2026-10-26', () => stillRequested);
  stillRequested = false;
  pending.resolve(record(1));

  assert.equal(await opening, false);
  assert.equal(state.selected.value, null);
  assert.equal(state.selectedCheckpoint.value, '');
});

test('equal current reads share one pending IPC while a newer query defeats its late answer', async (t) => {
  const initial = Promise.withResolvers();
  const calls = [];
  const { store } = fixture(t, { list: (request) => {
    calls.push(request);
    return request.filters.executor ? Promise.resolve({ items: [record(2, 'Петров')], total: 1 }) : initial.promise;
  } });
  const first = store.refresh();
  const second = store.refresh();
  await nextTick();
  assert.equal(calls.length, 1);
  store.draftFilters.executor = 'Петров';
  await store.applyFilters();
  initial.resolve({ items: [record(1)], total: 99 });
  await Promise.all([first, second]);
  assert.equal(store.items[0].id, 2);
  assert.equal(store.total, 1);
  assert.equal(store.loading, false);
});

test('query A to B to A never reuses the now stale first A flight', async (t) => {
  const oldA = Promise.withResolvers();
  const newA = Promise.withResolvers();
  let aCalls = 0;
  const { store } = fixture(t, { list: ({ filters }) => filters.executor
    ? Promise.resolve({ items: [record(2)], total: 1 })
    : (++aCalls === 1 ? oldA.promise : newA.promise) });
  t.after(store.acquire());
  await nextTick();
  store.draftFilters.executor = 'Петров';
  await store.applyFilters();
  const final = store.resetFilters();
  await nextTick();
  assert.equal(aCalls, 2);
  newA.resolve({ items: [record(3)], total: 1 });
  await final;
  oldA.resolve({ items: [record(1)], total: 55 });
  await nextTick();
  assert.equal(store.items[0].id, 3);
});

test('generation and revision changes in one turn produce one fresh read and hide the late old error', async (t) => {
  const old = Promise.withResolvers();
  const calls = [];
  const { app, store } = fixture(t, { list: (request) => {
    calls.push(request);
    return request.generation === 1 ? old.promise : Promise.resolve({ items: [record(9)], total: 1 });
  } });
  t.after(store.acquire());
  await nextTick();
  app.database = { ready: true, generation: 2 };
  app.touchData();
  await nextTick();
  await store.ensureLoaded();
  assert.equal(calls.filter((request) => request.generation === 2).length, 1);
  old.reject(new Error('Ошибка прежней базы'));
  await nextTick();
  assert.equal(store.items[0].id, 9);
  assert.equal(store.error, '');
});

test('mutation revision starts one fresh read even if the old query is still pending', async (t) => {
  const old = Promise.withResolvers();
  const calls = [];
  const { app, store } = fixture(t, { list: (request) => {
    calls.push(request);
    return calls.length === 1 ? old.promise : Promise.resolve({ items: [record(7)], total: 1 });
  } });
  t.after(store.acquire());
  assert.equal(await store.saveRecord({ id: 7, data: record(7), generation: 1 }), true);
  await nextTick();
  assert.equal(app.revision, 1);
  assert.equal(calls.length, 2);
  old.resolve({ items: [record(1)], total: 99 });
  await nextTick();
  assert.equal(store.items[0].id, 7);
  assert.equal(app.pendingOperations, 0);
});
