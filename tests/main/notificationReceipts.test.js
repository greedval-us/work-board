import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeNotificationReceipts } from '../../src/main/domain/notificationReceipts.js';
import { notificationKey, notificationOccurrence, parseNotificationOccurrence } from '../../src/shared/notificationReference.js';

const receiptMap = (...items) => new Map(items.map(item => [notificationKey(item), item]));

test('notification keys preserve both tuple boundaries and distinct occurrences of the same ID', () => {
  const key = notificationKey({ id: 'a:b', occurrence: 'c:d' });
  assert.notEqual(key, notificationKey({ id: 'a', occurrence: ':bc:d' }));
  assert.notEqual(key, notificationKey({ id: 'a:b', occurrence: 'c:e' }));
});

test('receipt occurrences keep their persisted format and require exactly two calendar dates', () => {
  const date = '2024-02-29';
  const today = '2024-03-01';
  const occurrence = notificationOccurrence(date, today);
  assert.equal(occurrence, '2024-02-29:2024-03-01');
  assert.deepEqual(parseNotificationOccurrence(occurrence), { date, today });
  for (const invalid of [null, 123, '', date, `${occurrence}:`, `${occurrence}:extra`, `2023-02-29:${today}`, `${date}:2024-04-31`]) {
    assert.equal(parseNotificationOccurrence(invalid), null);
  }
});

test('acknowledging a current popup preserves its read receipt and reports the first showing', () => {
  const item = { id: 'task:1:2026-11-01T00:00:00.000Z', occurrence: '2026-11-12:2026-11-12' };
  const saved = Object.freeze({ ...item, read: true, popup: false });
  const previous = receiptMap(saved);
  const candidates = { today: '2026-11-12', planningEnabled: true, items: [item] };
  const request = { items: [item], popup: true };

  const result = mergeNotificationReceipts(candidates, previous, request);
  assert.deepEqual(result, {
    receipts: receiptMap({ ...item, read: true, popup: true }), matched: true, newlyShown: true,
  });
  assert.deepEqual(previous, receiptMap(saved));

  const repeated = mergeNotificationReceipts(candidates, result.receipts, request);
  assert.deepEqual(repeated, { receipts: result.receipts, matched: true, newlyShown: false });
});

test('acknowledging a stale occurrence neither keeps its receipt nor acknowledges a moved due date', () => {
  const stale = { id: 'task:1:2026-11-01T00:00:00.000Z', occurrence: '2026-11-12:2026-11-12' };
  const current = { ...stale, occurrence: '2026-11-13:2026-11-12' };
  const previous = receiptMap({ ...stale, read: true, popup: true });
  const candidates = { today: '2026-11-12', planningEnabled: true, items: [current] };

  assert.deepEqual(mergeNotificationReceipts(candidates, previous, { items: [stale], read: true, popup: true }), {
    receipts: new Map(), matched: false, newlyShown: false,
  });
});

test('disabling planning preserves hidden plan receipts only for the current day', () => {
  const plan = { id: 'plan:1:2026-11-01T00:00:00.000Z', occurrence: '2026-11-13:2026-11-12', read: true, popup: false };
  const checkpoint = { id: 'planCheckpoint:1:2026-11-01T00:00:00.000Z:2026-11-12', occurrence: '2026-11-12:2026-11-12', read: false, popup: true };
  const expiredPlan = { ...plan, id: 'plan:2:2026-11-01T00:00:00.000Z', occurrence: '2026-11-13:2026-11-11' };
  const invalidPlan = { ...plan, id: 'plan:3:2026-11-01T00:00:00.000Z', occurrence: 'bad:2026-11-12' };
  const removedTask = { ...plan, id: 'task:1:2026-11-01T00:00:00.000Z' };
  const previous = receiptMap(plan, checkpoint, expiredPlan, invalidPlan, removedTask);
  const candidates = { today: '2026-11-12', planningEnabled: false, items: [] };

  assert.deepEqual(mergeNotificationReceipts(candidates, previous, { items: [plan], popup: true }), {
    receipts: receiptMap(plan, checkpoint), matched: false, newlyShown: false,
  });
  assert.deepEqual(mergeNotificationReceipts({ ...candidates, planningEnabled: true }, previous, { items: [] }), {
    receipts: new Map(), matched: false, newlyShown: false,
  });
});
