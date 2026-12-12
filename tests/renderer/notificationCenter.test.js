import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { h, markRaw, nextTick, reactive, ref } from 'vue';
import { createPinia, defineStore, disposePinia } from 'pinia';
import { loadSfc, moduleSourceUrl } from '../helpers/vueSfc.js';
import { createTreeRenderer, findNode as find } from '../helpers/vueTreeRenderer.js';

async function mountCenter(t, options = {}) {
  const component = new URL('../../src/renderer/features/notifications/NotificationCenter.vue', import.meta.url);
  assert.ok(existsSync(component), 'the header has a notification center');
  const fixtureKey = `notificationUi${Math.random().toString(36).slice(2)}`;
  const pinia = createPinia();
  const calls = [];
  const item = { id: 'checkpoint:4:2026-11-12', occurrence: 'due', kind: 'checkpoint', recordId: 4, date: '2026-11-12', title: 'Проверить отчёт', instructionNumber: '12', unread: true };
  const appState = reactive({ database: { ready: true, generation: 1 }, databaseSwitching: false });
  const store = defineStore(fixtureKey, () => ({
    items: ref(options.items ?? [item]), today: ref('2026-11-12'), unreadCount: ref(options.unreadCount ?? 1),
    loading: ref(false), error: ref(options.error ?? ''), saving: ref(false), popup: ref(options.popup ? { items: [item] } : null),
    openRequest: ref(0),
    refresh() {}, markAllRead() {},
    markRead(value) { calls.push(['read', value]); },
    dismissPopup() { calls.push(['dismiss']); this.popup = null; },
  }))(pinia);
  const router = { async push(value) { calls.push(['navigate', value]); return options.navigate ? options.navigate() : options.navigationResult; } };
  globalThis[fixtureKey] = { store, appState, router };
  const boundary = moduleSourceUrl(`export const useNotifications = () => globalThis.${fixtureKey}.store; export const useAppStore = () => globalThis.${fixtureKey}.appState; export const useRouter = () => globalThis.${fixtureKey}.router; export const isNavigationFailure = result => Boolean(result);`);
  const Center = await loadSfc(component, {
    id: fixtureKey,
    resolveImport: specifier => /useNotifications|appStore|^vue-router$/.test(specifier) ? boundary : undefined,
  });
  const listeners = new Map();
  const previousDocument = globalThis.document;
  const ownerDocument = {
    activeElement: null,
    addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: (name, listener) => { if (listeners.get(name) === listener) listeners.delete(name); },
  };
  globalThis.document = ownerDocument;
  const root = { children: [] };
  const renderer = createTreeRenderer({
    createElement: type => markRaw({ type, children: [], props: {}, ownerDocument,
      focus() { ownerDocument.activeElement = this; },
      contains(target) { return Boolean(find(this, node => node === target)); },
      closest() { return null; },
    }),
  });
  const app = renderer.createApp({ render: () => h(Center) });
  app.mount(root);
  t.after(() => { app.unmount(); disposePinia(pinia); delete globalThis[fixtureKey]; globalThis.document = previousDocument; });
  const element = name => find(root, node => node.props?.['data-notification-action'] === name);
  return { root, item, store, appState, calls, listeners, ownerDocument, element };
}

test('notification bell exposes the full unread count, caps its badge and restores focus on Escape', async t => {
  const { element, root, ownerDocument, listeners } = await mountCenter(t, { unreadCount: 123 });
  const bell = element('toggle');
  assert.match(bell.props['aria-label'], /123/);
  assert.equal(find(root, node => node.props?.class === 'notification-count')?.text, '99+');
  await bell.props.onClick();
  await nextTick();
  assert.equal(bell.props['aria-expanded'], true);
  assert.equal(ownerDocument.activeElement, element('panel'));
  listeners.get('keydown')({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  await nextTick();
  assert.equal(bell.props['aria-expanded'], false);
  assert.equal(ownerDocument.activeElement, bell);
});

test('checkpoint navigation includes its date and a new token before marking it read', async t => {
  const { element, calls } = await mountCenter(t);
  await element('toggle').props.onClick();
  await nextTick();
  await element('open-item').props.onClick();
  assert.equal(calls[0][0], 'navigate');
  assert.equal(calls[0][1].name, 'Registry');
  assert.equal(calls[0][1].query.instruction, 4);
  assert.equal(calls[0][1].query.checkpoint, '2026-11-12');
  assert.ok(calls[0][1].query.notification);
  assert.equal(calls[1][0], 'read');
  const firstToken = calls[0][1].query.notification;
  await element('toggle').props.onClick();
  await nextTick();
  await element('open-item').props.onClick();
  assert.notEqual(calls[2][1].query.notification, firstToken);
});

test('an unknown reminder kind cannot open an unrelated instruction or mark itself read', async t => {
  const { element, calls, root } = await mountCenter(t, {
    items: [{ id: 'future:4', kind: 'future', recordId: 4, date: '2026-11-12', title: 'Срок', unread: true }],
  });
  await element('toggle').props.onClick();
  await nextTick();
  await element('open-item').props.onClick();
  await nextTick();
  assert.deepEqual(calls, []);
  assert.ok(find(root, node => node.props?.role === 'alert'));
});

test('cancelled navigation keeps the panel open and reminders unread', async t => {
  const { element, calls } = await mountCenter(t, { navigationResult: { type: 4 } });
  await element('toggle').props.onClick();
  await nextTick();
  await element('open-item').props.onClick();
  assert.equal(calls.filter(call => call[0] === 'read').length, 0);
  assert.equal(element('toggle').props['aria-expanded'], true);
});

for (const kind of ['plan', 'planCheckpoint']) test(`${kind} opens the planning card and identifies the plan item`, async t => {
  const { root, element, calls, appState } = await mountCenter(t, {
    items: [{ id: 'plan-reminder', kind, recordId: 4, date: '2026-11-12', title: 'Проверки', planItem: 'Пункт 3', unread: true }],
  });
  appState.planningEnabled = true;
  await element('toggle').props.onClick();
  await nextTick();
  assert.ok(find(root, node => node.text?.includes('Пункт 3')));
  await element('open-item').props.onClick();
  const { name, query } = calls[0][1];
  assert.equal(name, 'PlanningControl');
  assert.equal(query.plan, 4);
  assert.equal(query.checkpoint, kind === 'planCheckpoint' ? '2026-11-12' : undefined);
  assert.ok(query.notification);
  assert.equal(calls[1][0], 'read');
});

test('opening the popup acknowledges only its presentation and focuses the notification list', async t => {
  const { element, calls, ownerDocument, appState } = await mountCenter(t, { popup: true });
  await element('show-list').props.onClick();
  await nextTick();
  assert.equal(ownerDocument.activeElement, element('panel'));
  assert.deepEqual(calls.map(call => call[0]), ['dismiss']);
  appState.database = { ready: true, generation: 2 };
  await nextTick();
  assert.equal(element('panel'), undefined);
});

test('a long overdue history keeps today visible while rendering a bounded initial list', async t => {
  const overdue = Array.from({ length: 60 }, (_, index) => ({ id: `old-${index}`, kind: 'task', recordId: index + 1, date: '2026-11-01', title: `Старая задача ${index}`, unread: true }));
  const { root, element } = await mountCenter(t, { items: [...overdue, { id: 'today', kind: 'task', recordId: 99, date: '2026-11-12', title: 'Сегодняшняя запись', unread: true }] });
  await element('toggle').props.onClick();
  await nextTick();
  assert.ok(find(root, node => node.type === 'strong' && node.text === 'Сегодняшняя запись'));
  assert.ok(!find(root, node => node.type === 'strong' && node.text === 'Старая задача 59'), 'later overdue records wait for show more');
  const more = element('show-more');
  assert.ok(more);
  await more.props.onClick();
  await nextTick();
  assert.ok(find(root, node => node.type === 'strong' && node.text === 'Старая задача 20'));
});

test('a notification refresh failure remains discoverable on a closed bell with no unread items', async t => {
  const { root, element } = await mountCenter(t, { unreadCount: 0, error: 'Не удалось загрузить уведомления.' });
  assert.match(element('toggle').props['aria-label'], /не удалось/i);
  assert.ok(find(root, node => node.props?.class === 'notification-error-indicator'));
});

test('a task notification routes to its date and a database switch during navigation prevents marking read', async t => {
  let completeNavigation;
  const navigating = new Promise(resolve => { completeNavigation = resolve; });
  const { element, calls, appState } = await mountCenter(t, {
    items: [{ id: 'task:3', kind: 'task', recordId: 3, date: '2026-11-13', title: 'Позвонить', unread: true }],
    navigate: () => navigating,
  });
  await element('toggle').props.onClick();
  await nextTick();
  const pending = element('open-item').props.onClick();
  assert.equal(calls[0][1].name, 'Calendar');
  assert.equal(calls[0][1].query.task, 3);
  assert.equal(calls[0][1].query.date, '2026-11-13');
  appState.database = { ready: true, generation: 2 };
  completeNavigation();
  await pending;
  assert.equal(calls.filter(call => call[0] === 'read').length, 0);
});

test('a native click waits for a modal draft to close before focusing the bell panel', async t => {
  const { store, element, ownerDocument, listeners } = await mountCenter(t);
  let modalOpen = true;
  ownerDocument.querySelector = () => modalOpen ? {} : null;
  store.openRequest++;
  await nextTick(); await nextTick();
  assert.ok(!element('panel'));
  modalOpen = false;
  listeners.get('close')();
  await nextTick(); await nextTick();
  assert.ok(element('panel'));
  assert.equal(ownerDocument.activeElement, element('panel'));
});
