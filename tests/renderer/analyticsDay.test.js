import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';
import { createAnalyticsStore } from '../../src/renderer/features/analytics/analyticsStore.js';

function fixture(t, { planning = false, respond } = {}) {
  setActivePinia(createPinia());
  let today = '2026-12-31';
  const requests = [];
  const app = reactive({ database: { ready: true, generation: 1 }, revision: 0, planningEnabled: true });
  const store = createAnalyticsStore({
    planning, getApp: () => app, initialDate: () => today,
    service: { summary(request) {
      requests.push(request);
      return respond ? respond(today) : { asOf: today };
    } },
  })();
  t.after(() => store.$dispose());
  return { app, store, requests, setDay: date => { today = date; } };
}

test('analytics waits for unlock and advances the active report once without applying an unfinished edit', async t => {
  for (const planning of [false, true]) {
    const { app, store, requests, setDay } = fixture(t, { planning });
    await store.selectExecutor('иванов');
    await store.setPage(2);
    t.after(store.acquire());
    store.draftFilters.from = '2026-11-01';
    app.workspaceLocked = true;
    setDay('2027-01-01');
    await store.refreshDay();
    assert.equal(requests.length, 2);
    assert.equal(store.data.asOf, '2026-12-31');

    setDay('2027-01-02');
    app.workspaceLocked = false;
    await flush();
    await store.refreshDay();
    assert.equal(requests.length, 3);
    assert.deepEqual(requests.at(-1).filters, {
      from: planning ? '' : '2027-01-01', to: planning ? '' : '2027-01-02', executor: 'иванов',
    });
    assert.equal(requests.at(-1).page, 2);
    assert.equal(store.data.asOf, '2027-01-02');
    assert.equal(store.draftFilters.from, '2026-11-01');
    assert.equal(store.error, '');
  }
});

test('locking during an analytics read discards its late failure and reloads only the active selection', async t => {
  const pending = Promise.withResolvers();
  const { app, store, requests, setDay } = fixture(t, {
    respond: day => day === '2026-12-31' ? pending.promise : { asOf: day },
  });
  const release = store.acquire();
  await Promise.resolve();
  app.workspaceLocked = true;
  setDay('2027-01-01');
  app.revision++;
  await flush();
  assert.equal(requests.length, 1);
  app.workspaceLocked = false;
  pending.reject(new Error('Locked'));
  await flush();
  assert.equal(store.data.asOf, '2027-01-01');
  assert.equal(store.error, '');
  release();
  app.workspaceLocked = true;
  setDay('2027-01-02');
  app.workspaceLocked = false;
  await flush();
  assert.equal(requests.length, 2);
});

test('the selected period advances at midnight, retaining the executor and unfinished dates', async t => {
  const { store, requests, setDay } = fixture(t);
  await store.selectExecutor('иванов');
  await store.refreshDay();
  assert.equal(requests.length, 1);
  setDay('2027-01-01');
  await store.refreshDay();
  assert.deepEqual(store.appliedFilters, { from: '2027-01-01', to: '2027-01-01', executor: 'иванов' });
  assert.deepEqual(store.draftFilters, store.appliedFilters);
  assert.equal(store.data.asOf, '2027-01-01');

  await store.applyPeriod('week');
  store.draftFilters.from = '2026-11-01';
  setDay('2027-01-02');
  await store.refreshDay();
  assert.deepEqual(requests.at(-1).filters, { from: '2026-12-26', to: '2027-01-02', executor: 'иванов' });
  assert.deepEqual(store.draftFilters, { from: '2026-11-01', to: '2027-01-01', executor: 'иванов' });
  assert.equal(store.filtersChanged, true);
});

test('returning to either section refreshes fixed dates even when the selection did not change', async t => {
  for (const planning of [false, true]) {
    const { store, requests, setDay } = fixture(t, { planning });
    // An explicitly applied range can coincide with the previous default month.
    if (!planning) await store.applyFilters();
    const previous = { ...store.appliedFilters };
    const release = store.acquire();
    await store.refresh();
    release();
    setDay('2027-01-01');
    t.after(store.acquire());
    await store.refresh();
    assert.equal(requests.length, 2);
    assert.deepEqual(requests.at(-1).filters, previous);
    assert.deepEqual(store.draftFilters, previous);
    assert.equal(store.data.asOf, '2027-01-01');
  }
});

test('a delayed summary from yesterday cannot replace today’s overdue counts', async t => {
  const delayed = Promise.withResolvers();
  const { store, setDay } = fixture(t, { planning: true,
    respond: day => day === '2026-12-31' ? delayed.promise : { totals: { overdue: 5 } } });
  const pending = store.refresh();
  await Promise.resolve();
  setDay('2027-01-01');
  await store.refreshDay();
  delayed.resolve({ totals: { overdue: 2 } });
  assert.equal(await pending, false);
  assert.equal(store.data.totals.overdue, 5);
  assert.equal(store.loading, false);
});
