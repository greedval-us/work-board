import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppLockLifecycle } from '../../src/main/desktop/AppLockLifecycle.js';

const disabled = { enabled: false, locked: false, timeoutMinutes: 5 };
const unlocked = { ...disabled, enabled: true };
const locked = { ...unlocked, locked: true };

test('polls only while protection is active and unlocked, then cancels polling on shutdown', () => {
  const intervals = new Map();
  const changes = [];
  let id = 0;
  let checks = 0;
  const timers = {
    setInterval(callback, delay) {
      intervals.set(id, { callback, delay });
      return id++;
    },
    clearInterval(handle) { intervals.delete(handle); },
  };
  const lifecycle = new AppLockLifecycle({
    initialStatus: disabled, timers,
    getStatus: () => { checks++; return unlocked; },
    publishStatus: status => changes.push(status),
  });
  assert.equal(intervals.size, 0);
  lifecycle.handleStatusChanged(unlocked);
  lifecycle.handleStatusChanged({ ...unlocked, timeoutMinutes: 60 });
  assert.equal(intervals.size, 1);
  const poll = intervals.get(0);
  assert.equal(poll.delay, 1_000);
  poll.callback();
  assert.equal(checks, 1);

  lifecycle.handleStatusChanged(locked);
  assert.equal(intervals.size, 0);
  lifecycle.handleStatusChanged(unlocked);
  lifecycle.handleStatusChanged(disabled);
  assert.equal(intervals.size, 0);
  lifecycle.handleStatusChanged(unlocked);
  const pendingPoll = intervals.get(2).callback;
  lifecycle.shutdown();
  lifecycle.shutdown();
  assert.equal(intervals.size, 0);
  pendingPoll();
  lifecycle.handleStatusChanged(locked);
  lifecycle.handleStatusChanged(unlocked);
  assert.equal(checks, 1);
  assert.equal(changes.length, 6);
  assert.equal(intervals.size, 0);
});

for (const hideLegacyNotificationPreviews of [false, true]) {
  test(`redacts notifications on lock and on first enabling protection under the legacy previews policy (${hideLegacyNotificationPreviews})`, () => {
    const effects = [];
    const lifecycle = new AppLockLifecycle({
      initialStatus: locked,
      getStatus: () => locked,
      timers: { setInterval: () => 0, clearInterval() {} },
      hideLegacyNotificationPreviews,
      onAppLock: () => effects.push('redact previews'),
      publishStatus: status => effects.push(status),
    });
    lifecycle.handleStatusChanged(unlocked);
    lifecycle.handleStatusChanged(locked);
    lifecycle.handleStatusChanged(unlocked);
    lifecycle.handleStatusChanged(disabled);
    lifecycle.handleStatusChanged(unlocked);
    lifecycle.handleStatusChanged({ ...unlocked, timeoutMinutes: 60 });
    assert.deepEqual(effects, [
      unlocked, 'redact previews', locked, unlocked, disabled,
      ...(hideLegacyNotificationPreviews ? ['redact previews'] : []),
      unlocked, { ...unlocked, timeoutMinutes: 60 },
    ]);
    lifecycle.shutdown();
  });
}

test('logs status publication failure without interrupting lock handling', () => {
  const failure = new Error('Renderer unavailable');
  const errors = [];
  let redacted = false;
  const lifecycle = new AppLockLifecycle({
    initialStatus: unlocked,
    getStatus: () => unlocked,
    timers: { setInterval: () => 0, clearInterval() {} },
    onAppLock: () => { redacted = true; },
    publishStatus: () => { throw failure; },
    logger: { error: (...args) => errors.push(args) },
  });
  lifecycle.handleStatusChanged(locked);
  assert.equal(redacted, true);
  assert.deepEqual(errors, [['Cannot publish application lock status.', failure]]);
  lifecycle.shutdown();
});

test('only flags locked reminders that need in-app delivery', () => {
  let status = unlocked;
  let delivery = { mode: 'in-app', error: '' };
  const lifecycle = new AppLockLifecycle({
    initialStatus: locked,
    getStatus: () => status,
    hideLegacyNotificationPreviews: true,
  });
  const database = { connectionState: { ready: false } };
  let items = [{ popupPending: true }];
  let scans = 0;
  const notifications = {
    getDeliveryStatus: () => delivery,
    list() { scans++; return { items }; },
  };
  const hasPending = () => lifecycle.hasPendingNotifications({ database, notifications });
  assert.equal(lifecycle.shouldHideNotificationPreviews(), true);
  assert.equal(hasPending(), false);
  status = disabled;
  assert.equal(lifecycle.shouldHideNotificationPreviews(), false);
  status = locked;
  assert.equal(hasPending(), false);
  database.connectionState.ready = true;
  delivery = { mode: 'system', error: '' };
  assert.equal(hasPending(), false);
  assert.equal(scans, 0);

  delivery = { mode: 'system', error: 'Cannot show notifications' };
  assert.equal(hasPending(), true);
  items = [{ popupPending: false }];
  assert.equal(hasPending(), false);
});
