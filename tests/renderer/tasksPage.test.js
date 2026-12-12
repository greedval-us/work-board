import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { createPinia, disposePinia } from 'pinia';
import { markRaw, shallowRef } from 'vue';
import { matchedRouteKey, RouterLink } from 'vue-router';
import { migrate } from '../../src/main/database/migrations.js';
import { TaskRepository } from '../../src/main/repositories/TaskRepository.js';
import { useAppStore } from '../../src/renderer/app/appStore.js';
import { transportFixture } from '../helpers/desktopTransport.js';
import { loadSfc } from '../helpers/vueSfc.js';
import { createTreeRenderer, findNode } from '../helpers/vueTreeRenderer.js';

const TasksPage = await loadSfc(new URL('../../src/renderer/features/tasks/TasksPage.vue', import.meta.url), {
  id: 'tasks-page-test',
  transform: source => source.replace(/^import ['"][^'"]+\.css['"];?$/gm, ''),
});

test('the tasks screen requests one page, retains the full count and filters across all pages', async t => {
  const connection = new DatabaseSync(':memory:');
  t.after(() => connection.close());
  migrate(connection);
  connection.exec(`WITH RECURSIVE sequence(n) AS (
    SELECT 1 UNION ALL SELECT n + 1 FROM sequence WHERE n < 10000
  ) INSERT INTO calendar_tasks (id, title, date, completed, created_at, updated_at)
    SELECT n, 'Задача ' || n, '2026-11-20', n = 10000, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM sequence`);
  const tasks = new TaskRepository({ connection });
  const pinia = createPinia();
  const root = { children: [] };
  const renderer = createTreeRenderer({
    createElement: type => markRaw({ type, props: {}, children: [] }),
  });
  const app = renderer.createApp(TasksPage);
  app.use(pinia);
  app.component('RouterLink', RouterLink);
  app.provide(matchedRouteKey, shallowRef({ leaveGuards: new Set() }));
  useAppStore(pinia).database = { ready: true, generation: 1 };
  const previousWindow = globalThis.window;
  const sizes = [];
  globalThis.window = { desktopAPI: transportFixture({ tasks: { list(request) {
    const result = tasks.list(request);
    sizes.push(result.items.length);
    return result;
  } } }) };
  t.after(() => { app.unmount(); disposePinia(pinia); globalThis.window = previousWindow; });
  app.mount(root);
  await flush();

  const rows = () => findNode(root, node => node.props?.class === 'tasks-list').children.filter(node => node.type === 'li');
  const count = () => findNode(root, node => node.props?.class === 'tasks-count').text;
  const button = label => findNode(root, node => node.type === 'button' && node.text === label);
  const click = async label => { button(label).props.onClick(); await flush(); };
  assert.equal(rows().length, 100);
  assert.equal(count(), '10000');
  const scroller = findNode(root, node => node.props?.class === 'tasks-results');
  scroller.scrollTop = 500;
  await click('Далее');
  assert.equal(scroller.scrollTop, 0);
  assert.equal(rows().length, 100);
  assert.equal(rows()[0].props['data-task-id'], 101);
  await click('Выполненные');
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].props['data-task-id'], 10000);
  assert.equal(count(), '1');
  assert.equal(button('Далее'), undefined);
  await click('Все');
  assert.equal(rows()[0].props['data-task-id'], 1);
  assert.deepEqual(sizes, [100, 100, 1, 100]);
});
