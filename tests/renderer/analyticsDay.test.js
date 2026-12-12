import assert from 'node:assert/strict';
import { test } from 'node:test';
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
  return { store, requests, setDay: date => { today = date; } };
}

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
