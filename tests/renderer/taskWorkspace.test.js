import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPinia, disposePinia, setActivePinia } from 'pinia';
import { effectScope, reactive, shallowRef } from 'vue';
import { useAppStore } from '../../src/renderer/app/appStore.js';
import { useCalendar } from '../../src/renderer/features/calendar/useCalendar.js';
import { useTaskWorkspace } from '../../src/renderer/features/tasks/useTaskWorkspace.js';
import { transportFixture } from '../helpers/desktopTransport.js';

function fixture(t, listTasks, options = {}) {
  const scope = effectScope();
  t.after(() => scope.stop());
  let appGuard;
  let routeGuard;
  const taskStore = reactive({ taskError: shallowRef(''), busyTaskId: shallowRef(null) });
  const app = reactive({
    database: { ready: true, generation: 1 }, revision: 0, databaseSwitching: false,
    registerUnsavedGuard(guard) { appGuard = guard; return () => { appGuard = undefined; }; },
  });
  const workspace = scope.run(() => useTaskWorkspace({
    app, taskStore, service: { listTasks }, now: () => new Date(2026, 10, 20, 12), trackDate: false,
    ...options,
    registerRouteLeave(guard) { routeGuard = guard; },
  }));
  return { app, workspace, scope, appGuard: () => appGuard, routeGuard: () => routeGuard };
}

test('the agenda and month queries ignore results from superseded selections, databases and revisions', async t => {
  const pending = [];
  const { app, workspace } = fixture(t, request => new Promise(resolve => pending.push({ request, resolve })));
  await Promise.resolve();
  assert.deepEqual(pending[0].request, { generation: 1, agendaDate: '2026-11-20' });

  workspace.month.value = '2026-12';
  await Promise.resolve();
  assert.deepEqual(pending[1].request, { generation: 1, month: '2026-12' });
  const oldSelection = [{ id: 1 }];
  pending[0].resolve(oldSelection);
  await Promise.resolve();
  assert.deepEqual(workspace.tasks.value, []);

  app.databaseSwitching = true;
  app.database = { ready: true, generation: 2 };
  app.databaseSwitching = false;
  await Promise.resolve();
  assert.deepEqual(pending[2].request, { generation: 2, month: '2026-12' });
  const currentTasks = [{ id: 2 }];
  const refresh = workspace.refresh();
  pending[2].resolve(currentTasks);
  await refresh;
  assert.deepEqual(workspace.tasks.value, currentTasks);

  pending[1].resolve(oldSelection);
  await Promise.resolve();
  assert.deepEqual(workspace.tasks.value, currentTasks);

  app.revision += 1;
  await Promise.resolve();
  app.revision += 1;
  await Promise.resolve();
  pending[3].resolve(oldSelection);
  await Promise.resolve();
  assert.deepEqual(workspace.tasks.value, currentTasks);
  const latestTasks = [{ id: 3 }];
  const latest = workspace.refresh();
  pending[4].resolve(latestTasks);
  await latest;
  assert.deepEqual(workspace.tasks.value, latestTasks);
});

test('the tasks editor uses the selected date and guards both navigation and database changes', t => {
  const { app, workspace, scope, appGuard, routeGuard } = fixture(t, async () => []);
  workspace.newTask();
  assert.deepEqual(workspace.editing.value, { task: null, date: '2026-11-20', generation: 1 });
  workspace.month.value = '2026-12';
  workspace.newTask();
  assert.equal(workspace.editing.value.date, '2026-12-01');
  workspace.editor.value = { requestClose: () => false };
  assert.equal(appGuard()(), false);
  assert.equal(routeGuard()(), false);

  app.database = { ready: true, generation: 2 };
  assert.equal(workspace.editing.value, null);
  assert.equal(appGuard()(), true);
  workspace.closeTask('2027-01-04');
  assert.equal(workspace.month.value, '2027-01');

  scope.stop();
  assert.equal(appGuard(), undefined);
});

test('temporarily blocking database actions keeps the current draft until the database is unavailable', t => {
  const { app, workspace, appGuard } = fixture(t, async () => []);
  workspace.newTask();
  const draft = workspace.editing.value;
  workspace.editor.value = { requestClose: () => false };

  app.databaseSwitching = true;
  workspace.editTask({ id: 3, date: '2026-11-29' });
  assert.equal(workspace.editing.value, draft);
  assert.equal(appGuard()(), false);

  app.database = { ready: false, generation: 1 };
  assert.equal(workspace.editing.value, null);
  assert.equal(appGuard()(), true);
});

test('resuming tasks refreshes the agenda date without moving a selected month', async t => {
  const previousWindow = globalThis.window;
  const focusTarget = new EventTarget();
  globalThis.window = focusTarget;
  t.after(() => { globalThis.window = previousWindow; });
  let now = new Date(2026, 10, 30, 23, 59);
  const requests = [];
  const { workspace } = fixture(t, async request => { requests.push(request); return []; }, {
    now: () => now, trackDate: true,
  });
  await workspace.refresh();
  assert.deepEqual(requests, [{ generation: 1, agendaDate: '2026-11-30' }]);

  now = new Date(2026, 11, 1, 9);
  focusTarget.dispatchEvent(new Event('focus'));
  await workspace.refresh();
  assert.equal(workspace.today.value, '2026-12-01');
  assert.deepEqual(requests[1], { generation: 1, agendaDate: '2026-12-01' });

  workspace.month.value = '2027-02';
  await workspace.refresh();
  assert.deepEqual(requests[2], { generation: 1, month: '2027-02' });
  now = new Date(2026, 11, 2, 9);
  focusTarget.dispatchEvent(new Event('focus'));
  await Promise.resolve();
  assert.equal(workspace.today.value, '2026-12-02');
  assert.equal(workspace.month.value, '2027-02');
  assert.equal(requests.length, 3);
});

test('the task list opens independently and shares pending writes with the calendar', async t => {
  const pinia = createPinia();
  setActivePinia(pinia);
  const scope = effectScope();
  const previousWindow = globalThis.window;
  t.after(() => { scope.stop(); disposePinia(pinia); globalThis.window = previousWindow; });
  const task = { id: 7, date: '2026-11-20', completed: false };
  const updated = Promise.withResolvers();
  const writes = [];
  globalThis.window = { desktopAPI: transportFixture({
    tasks: {
      list: () => [task],
      update: request => { writes.push(request); return updated.promise; },
    },
    calendar: { month: () => ({ days: [] }), day: () => ({ tasks: [task] }) },
  }) };
  const app = useAppStore();
  app.database = { ready: true, generation: 2 };
  const workspace = scope.run(() => useTaskWorkspace({ trackDate: false, registerRouteLeave() {} }));
  await workspace.refresh();
  assert.deepEqual(workspace.tasks.value, [task]);
  assert.equal(Object.hasOwn(pinia.state.value, 'calendar'), false);

  const pending = workspace.toggleTask(task);
  const calendar = scope.run(() => useCalendar({ trackDate: false }));
  assert.equal(calendar.busyTaskId.value, 7);
  await calendar.toggleTask(task);
  assert.deepEqual(writes, [{ id: 7, data: { completed: true }, generation: 2 }]);
  updated.resolve({ ...task, completed: true });
  await pending;
  assert.equal(calendar.busyTaskId.value, null);
  assert.equal(app.revision, 1);

  const message = 'Файл базы занят.';
  globalThis.window.desktopAPI.tasks.update = async () => ({ ok: false, error: { code: 'DATABASE_LOCKED', message } });
  await calendar.toggleTask(task);
  assert.equal(workspace.taskError.value, message);
  assert.equal(calendar.taskError.value, message);
  assert.equal(app.revision, 1);
});
