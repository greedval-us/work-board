import assert from 'node:assert/strict';
import test from 'node:test';
import { h, markRaw, nextTick, shallowRef } from 'vue';
import { loadSfc } from '../helpers/vueSfc.js';
import { createTreeRenderer, findNode as find } from '../helpers/vueTreeRenderer.js';

async function mountCalendar(t) {
  const previousDocument = globalThis.document;
  const listeners = new Map();
  const ownerDocument = {
    activeElement: null,
    addEventListener(name, listener) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(listener);
    },
    removeEventListener(name, listener) { listeners.get(name)?.delete(listener); },
  };
  globalThis.document = ownerDocument;
  const fixtureKey = `yearTooltip${Math.random().toString(36).slice(2)}`;
  // Geometry and native event delivery are covered by the Electron smoke test.
  // Keep the child contract small while exercising the real calendar component.
  globalThis[fixtureKey] = {
    props: ['id', 'date', 'anchor', 'viewport', 'events', 'today', 'planning', 'closed'],
    emits: ['close', 'hover', 'open-record'],
    setup(props, { emit, expose }) {
      const panel = shallowRef(null);
      expose({
        contains: node => Boolean(node && find(panel.value, candidate => candidate === node)),
        focusFirst() { find(panel.value, node => node.type === 'a')?.focus(); return true; },
        scrollByKey() {},
      });
      return () => h('div', { ref: panel, role: 'dialog', 'data-tooltip-date': props.date }, [
        h('a', { href: '#record' }, 'Record'),
        h('button', { 'data-dismiss': true, onClick: restoreFocus => emit('close', restoreFocus) }, 'Dismiss'),
      ]);
    },
  };
  const component = new URL('../../src/renderer/features/control/year/ControlYearCalendar.vue', import.meta.url);
  const Calendar = await loadSfc(component, {
    id: fixtureKey,
    transform: code => code.replace(/import YearDateTooltip from ['"]\.\/YearDateTooltip\.vue['"];?/, `const YearDateTooltip = globalThis.${fixtureKey};`),
  });
  const root = { children: [] };
  const renderer = createTreeRenderer({
    createElement: type => markRaw({
      type, children: [], props: {}, ownerDocument,
      get isConnected() { return Boolean(this.parent); },
      focus() {
        if (ownerDocument.activeElement === this) return;
        const previous = ownerDocument.activeElement;
        ownerDocument.activeElement = this;
        previous?.props.onBlur?.({ type: 'blur', currentTarget: previous, relatedTarget: this });
        this.props.onFocus?.({ type: 'focus', currentTarget: this, relatedTarget: previous });
      },
    }),
  });
  const dates = ['2026-11-29', '2026-11-30'];
  const year = shallowRef(2026);
  const app = renderer.createApp({ render: () => h(Calendar, {
    year: year.value, today: '2026-11-30', onChangeYear: value => { year.value = value; },
    events: dates.map((date, index) => ({ id: index + 1, date, kind: 'deadline', title: 'Record', completed: false })),
  }) });
  app.mount(root);
  t.after(() => { app.unmount(); delete globalThis[fixtureKey]; globalThis.document = previousDocument; });
  const day = date => find(root, node => node.props?.['data-control-date'] === date);
  const tooltip = () => find(root, node => node.props?.role === 'dialog');
  const movePointer = (x, y) => {
    for (const listener of listeners.get('pointermove') ?? []) listener({ type: 'pointermove', pointerType: 'mouse', clientX: x, clientY: y });
  };
  const dispatchPointer = async (node, type, x, y) => {
    node.props[type === 'pointerenter' ? 'onPointerenter' : 'onPointerleave']({ type, pointerType: 'mouse', currentTarget: node, clientX: x, clientY: y });
    await nextTick();
  };
  const pointer = async (node, type, x = 100, y = 100) => {
    movePointer(x, y);
    await dispatchPointer(node, type, x, y);
  };
  const delayedPointerEntry = (node, x = 100, y = 100) => dispatchPointer(node, 'pointerenter', x, y);
  const focus = async node => { node.focus(); await nextTick(); };
  const dismiss = async (restoreFocus = false) => {
    assert.ok(tooltip(), 'the tooltip is open before dismissal');
    find(tooltip(), node => node.props?.['data-dismiss']).props.onClick(restoreFocus);
    await nextTick();
    assert.ok(!tooltip(), 'dismissal removes the tooltip');
  };
  return { root, year, first: day(dates[0]), second: day(dates[1]), ownerDocument, tooltip, pointer, delayedPointerEntry, movePointer, focus, dismiss };
}

test('changing the calendar year dismisses the tooltip and supports returning to the current year', async t => {
  const { root, year, first, tooltip, pointer } = await mountCalendar(t);
  const next = () => find(root, node => node.props?.['aria-label'] === 'Следующий год');
  const previous = () => find(root, node => node.props?.['aria-label'] === 'Предыдущий год');
  await pointer(first, 'pointerenter');
  assert.ok(tooltip());
  next().props.onClick();
  await nextTick();
  assert.equal(year.value, 2027);
  assert.ok(!tooltip());
  find(root, node => node.text === 'Текущий год').props.onClick();
  await nextTick();
  assert.equal(year.value, 2026);
  previous().props.onClick();
  await nextTick();
  assert.equal(year.value, 2025);
});

test('a delayed pointer entry after dialog focus restoration cannot reopen a dismissed year tooltip', async t => {
  const { first, tooltip, delayedPointerEntry, movePointer, focus, dismiss, ownerDocument } = await mountCalendar(t);
  // A stationary pointer is above the date, but native pointerenter is queued
  // behind restored focus and Escape when the record dialog disappears.
  movePointer(100, 100);
  await focus(first);
  await dismiss();
  await delayedPointerEntry(first);
  assert.ok(!tooltip(), 'Escape must survive the queued pointerenter at the stationary pointer');
  assert.equal(first.props['aria-expanded'], false);
  assert.equal(ownerDocument.activeElement, first);
});

test('leaving and entering a dismissed date again opens its year tooltip', async t => {
  const { first, tooltip, pointer, dismiss } = await mountCalendar(t);
  await pointer(first, 'pointerenter');
  await dismiss();
  await pointer(first, 'pointerleave', 0, 0);
  await pointer(first, 'pointerenter');
  assert.equal(tooltip()?.props['data-tooltip-date'], '2026-11-29');
  assert.equal(first.props['aria-expanded'], true);
});

test('a deferred close after stationary pointerleave preserves an already dismissed tooltip', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { first, tooltip, pointer, delayedPointerEntry, dismiss } = await mountCalendar(t);
  await pointer(first, 'pointerenter');
  await dismiss();
  // Layout changes can deliver a boundary event without moving the pointer.
  await pointer(first, 'pointerleave');
  t.mock.timers.tick(180);
  await nextTick();
  await delayedPointerEntry(first);
  assert.ok(!tooltip(), 'an idle close timer must not clear Escape dismissal');
});

test('keyboard dismissal away from the pointer does not consume the first later hover', async t => {
  const { first, tooltip, pointer, movePointer, focus, dismiss } = await mountCalendar(t);
  movePointer(0, 0);
  await focus(first);
  await dismiss();
  await pointer(first, 'pointerenter');
  assert.equal(tooltip()?.props['data-tooltip-date'], '2026-11-29');
});

test('deliberate click reopens a dismissed tooltip without moving the pointer', async t => {
  const { first, tooltip, pointer, dismiss } = await mountCalendar(t);
  await pointer(first, 'pointerenter');
  await dismiss();
  await first.props.onClick({ type: 'click', currentTarget: first, detail: 1 });
  await nextTick();
  assert.equal(tooltip()?.props['data-tooltip-date'], '2026-11-29');
});

test('renewed keyboard focus and hovering another date still open year tooltips', async t => {
  const { first, second, tooltip, pointer, focus, dismiss } = await mountCalendar(t);
  await pointer(first, 'pointerenter');
  await focus(first);
  await dismiss();
  await focus(second);
  assert.equal(tooltip()?.props['data-tooltip-date'], '2026-11-30');
  await focus(first);
  assert.equal(tooltip()?.props['data-tooltip-date'], '2026-11-29');
  await dismiss();
  await pointer(second, 'pointerenter');
  assert.equal(tooltip()?.props['data-tooltip-date'], '2026-11-30');
});

test('dismissing a tooltip link restores date focus without reopening on queued hover', async t => {
  const { first, tooltip, pointer, delayedPointerEntry, focus, dismiss, ownerDocument } = await mountCalendar(t);
  await pointer(first, 'pointerenter');
  await focus(find(tooltip(), node => node.type === 'a'));
  await dismiss(true);
  await delayedPointerEntry(first);
  assert.equal(ownerDocument.activeElement, first);
  assert.ok(!tooltip());
});

test('dismissal uses pointer movement above another surface before the pending date entry', async t => {
  const { first, tooltip, pointer, delayedPointerEntry, movePointer, focus, dismiss } = await mountCalendar(t);
  await pointer(first, 'pointerenter', 100, 100);
  // A covering dialog receives movement; no further date boundary event has run.
  movePointer(220, 180);
  await focus(first);
  await dismiss();
  await delayedPointerEntry(first, 220, 180);
  assert.ok(!tooltip(), 'the latest document pointer position identifies a stationary reentry');
});
