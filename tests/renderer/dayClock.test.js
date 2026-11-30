import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRenderer, effectScope, onBeforeUnmount, shallowRef } from 'vue';
import { localDate } from '../../src/shared/dates.js';
import { useDayClock } from '../../src/renderer/ui/useDayClock.js';

function environment(t, initialDate) {
  let current = initialDate.getTime();
  let nextTimer = 0;
  const timers = new Map();
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const focusTarget = new EventTarget();
  const visibilityTarget = new EventTarget();
  globalThis.window = focusTarget;
  globalThis.document = visibilityTarget;
  t.after(() => { globalThis.window = previousWindow; globalThis.document = previousDocument; });
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
    const id = nextTimer++;
    timers.set(id, { callback, at: current + delay });
    return id;
  });
  t.mock.method(globalThis, 'clearTimeout', id => timers.delete(id));
  const addFocus = t.mock.method(focusTarget, 'addEventListener');
  const removeFocus = t.mock.method(focusTarget, 'removeEventListener');
  const addVisibility = t.mock.method(visibilityTarget, 'addEventListener');
  const removeVisibility = t.mock.method(visibilityTarget, 'removeEventListener');
  return {
    now: () => new Date(current), timers, focusTarget, visibilityTarget,
    addFocus, removeFocus, addVisibility, removeVisibility,
    resumeAt(date) { current = date.getTime(); },
    advance(milliseconds) {
      const until = current + milliseconds;
      while (true) {
        const next = [...timers].sort((left, right) => left[1].at - right[1].at)[0];
        if (!next || next[1].at > until) break;
        const [id, timer] = next;
        timers.delete(id);
        current = timer.at;
        timer.callback();
      }
      current = until;
    },
  };
}

function mountScope(t, env, options = {}) {
  const scope = effectScope();
  const day = shallowRef('unchanged');
  const clock = scope.run(() => useDayClock(date => { day.value = localDate(date); }, { now: env.now, ...options }));
  t.after(() => scope.stop());
  return { scope, day, clock };
}

for (const [label, options, margin] of [['default', {}, 50], ['shell and control', { midnightGraceMs: 100 }, 100]]) {
  test(`${label} clock refreshes after local midnight with its scheduling margin`, t => {
    const env = environment(t, new Date(2026, 11, 31, 23, 59, 59, 900));
    const { day } = mountScope(t, env, options);
    assert.equal(day.value, '2026-12-31');
    assert.equal(env.timers.size, 1);
    env.advance(100 + margin - 1);
    assert.equal(day.value, '2026-12-31');
    env.advance(1);
    assert.equal(day.value, '2027-01-01');
    assert.equal(env.timers.size, 1);
    env.advance(86_400_000);
    assert.equal(day.value, '2027-01-02');
  });
}

test('focus refreshes after sleep and replaces the missed midnight timer', t => {
  const env = environment(t, new Date(2026, 10, 30, 23, 59, 59, 900));
  const { day } = mountScope(t, env);
  env.resumeAt(new Date(2026, 11, 1, 23, 59, 59, 900));
  env.visibilityTarget.dispatchEvent(new Event('visibilitychange'));
  assert.equal(day.value, '2026-11-30');
  assert.equal(env.addVisibility.mock.callCount(), 0);
  env.focusTarget.dispatchEvent(new Event('focus'));
  assert.equal(day.value, '2026-12-01');
  assert.equal(env.timers.size, 1);
  env.advance(149);
  assert.equal(day.value, '2026-12-01');
  env.advance(1);
  assert.equal(day.value, '2026-12-02');
});

test('opted-in visibility changes refresh the day even when the document becomes hidden', t => {
  const env = environment(t, new Date(2026, 10, 30, 12));
  const { day } = mountScope(t, env, { visibility: true });
  env.resumeAt(new Date(2026, 11, 1, 12));
  env.visibilityTarget.visibilityState = 'hidden';
  env.visibilityTarget.dispatchEvent(new Event('visibilitychange'));
  assert.equal(day.value, '2026-12-01');
  assert.equal(env.timers.size, 1);
  env.resumeAt(new Date(2026, 11, 2, 12));
  env.visibilityTarget.visibilityState = 'visible';
  env.visibilityTarget.dispatchEvent(new Event('visibilitychange'));
  assert.equal(day.value, '2026-12-02');
  assert.equal(env.timers.size, 1);
});

test('disabled tracking leaves refresh manual and never creates timers or subscriptions', t => {
  const env = environment(t, new Date(2026, 10, 30, 12));
  const { day, clock } = mountScope(t, env, { trackDate: false, visibility: true });
  assert.equal(day.value, 'unchanged');
  env.focusTarget.dispatchEvent(new Event('focus'));
  env.visibilityTarget.dispatchEvent(new Event('visibilitychange'));
  assert.equal(day.value, 'unchanged');
  clock.refresh();
  assert.equal(day.value, '2026-11-30');
  env.resumeAt(new Date(2026, 11, 1, 12));
  clock.refresh();
  assert.equal(day.value, '2026-12-01');
  assert.equal(env.timers.size, 0);
  assert.equal(env.addFocus.mock.callCount(), 0);
  assert.equal(env.addVisibility.mock.callCount(), 0);
});

test('manual refresh leaves an existing midnight schedule in place', t => {
  const env = environment(t, new Date(2026, 10, 30, 12));
  const { clock } = mountScope(t, env);
  const scheduled = [...env.timers];
  assert.equal(scheduled.length, 1);
  env.advance(1_000);
  clock.refresh();
  assert.deepEqual([...env.timers], scheduled);
});

test('scope disposal removes its timer and both event subscriptions', t => {
  const env = environment(t, new Date(2026, 10, 30, 12));
  const { scope, day } = mountScope(t, env, { visibility: true });
  scope.stop();
  assert.equal(env.timers.size, 0);
  assert.equal(env.removeFocus.mock.callCount(), 1);
  assert.equal(env.removeVisibility.mock.callCount(), 1);
  assert.deepEqual(env.removeFocus.mock.calls[0].arguments, env.addFocus.mock.calls[0].arguments);
  assert.deepEqual(env.removeVisibility.mock.calls[0].arguments, env.addVisibility.mock.calls[0].arguments);
  env.resumeAt(new Date(2026, 11, 1, 12));
  env.focusTarget.dispatchEvent(new Event('focus'));
  env.visibilityTarget.dispatchEvent(new Event('visibilitychange'));
  assert.equal(day.value, '2026-11-30');
  assert.equal(env.timers.size, 0);
});

test('component clocks defer subscriptions until mount and stop before unmount', t => {
  const env = environment(t, new Date(2026, 10, 30, 12));
  const day = shallowRef('unchanged');
  let beforeUnmount;
  const renderer = createRenderer({
    createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
  });
  const app = renderer.createApp({
    setup() {
      useDayClock(date => { day.value = localDate(date); }, { now: env.now, startOnMount: true, visibility: true });
      assert.equal(day.value, 'unchanged');
      assert.equal(env.timers.size, 0);
      assert.equal(env.addFocus.mock.callCount(), 0);
      assert.equal(env.addVisibility.mock.callCount(), 0);
      onBeforeUnmount(() => {
        beforeUnmount = [env.timers.size, env.removeFocus.mock.callCount(), env.removeVisibility.mock.callCount()];
      });
      return () => null;
    },
  });
  app.mount({});
  t.after(() => app.unmount());
  assert.equal(day.value, '2026-11-30');
  assert.equal(env.timers.size, 1);
  app.unmount();
  assert.deepEqual(beforeUnmount, [0, 1, 1]);
  env.resumeAt(new Date(2026, 11, 1, 12));
  env.focusTarget.dispatchEvent(new Event('focus'));
  assert.equal(day.value, '2026-11-30');
});
