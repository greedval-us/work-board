import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeNotificationReceipts } from '../../src/main/domain/notificationReceipts.js';

test('acknowledging a current popup preserves its read receipt and reports the first showing', () => {
  const item = { id: 'task:1:2026-11-01T00:00:00.000Z', occurrence: '2026-11-12:2026-11-12' };
  const saved = Object.freeze({ ...item, read: true, popup: false });
  const previous = new Map([[item.id, saved]]);
  const candidates = { today: '2026-11-12', planningEnabled: true, items: [item] };
  const request = { items: [item], popup: true };

  const result = mergeNotificationReceipts(candidates, previous, request);
  assert.deepEqual(result, {
    receipts: new Map([[item.id, { ...item, read: true, popup: true }]]), matched: true, newlyShown: true,
  });
  assert.deepEqual(previous, new Map([[item.id, saved]]));

  const repeated = mergeNotificationReceipts(candidates, result.receipts, request);
  assert.deepEqual(repeated, { receipts: result.receipts, matched: true, newlyShown: false });
});

test('acknowledging a stale occurrence neither keeps its receipt nor acknowledges a moved due date', () => {
  const stale = { id: 'task:1:2026-11-01T00:00:00.000Z', occurrence: '2026-11-12:2026-11-12' };
  const current = { ...stale, occurrence: '2026-11-13:2026-11-12' };
  const previous = new Map([[stale.id, { ...stale, read: true, popup: true }]]);
  const candidates = { today: '2026-11-12', planningEnabled: true, items: [current] };

  assert.deepEqual(mergeNotificationReceipts(candidates, previous, { items: [stale], read: true, popup: true }), {
    receipts: new Map(), matched: false, newlyShown: false,
  });
});

test('disabling planning preserves hidden plan receipts only for the current day', () => {
  const plan = { id: 'plan:1:2026-11-01T00:00:00.000Z', occurrence: '2026-11-13:2026-11-12', read: true, popup: false };
  const checkpoint = { id: 'planCheckpoint:1:2026-11-01T00:00:00.000Z:2026-11-12', occurrence: '2026-11-12:2026-11-12', read: false, popup: true };
  const expiredPlan = { ...plan, id: 'plan:2:2026-11-01T00:00:00.000Z', occurrence: '2026-11-13:2026-11-11' };
  const removedTask = { ...plan, id: 'task:1:2026-11-01T00:00:00.000Z' };
  const previous = new Map([plan, checkpoint, expiredPlan, removedTask].map(receipt => [receipt.id, receipt]));
  const candidates = { today: '2026-11-12', planningEnabled: false, items: [] };

  assert.deepEqual(mergeNotificationReceipts(candidates, previous, { items: [plan], popup: true }), {
    receipts: new Map([[plan.id, plan], [checkpoint.id, checkpoint]]), matched: false, newlyShown: false,
  });
  assert.deepEqual(mergeNotificationReceipts({ ...candidates, planningEnabled: true }, previous, { items: [] }), {
    receipts: new Map(), matched: false, newlyShown: false,
  });
});
