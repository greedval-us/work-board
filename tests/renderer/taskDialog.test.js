import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { markRaw, nextTick } from 'vue';
import { loadSfc } from '../helpers/vueSfc.js';
import { createTreeRenderer, findNode } from '../helpers/vueTreeRenderer.js';

const component = new URL('../../src/renderer/features/tasks/components/TaskDialog.vue', import.meta.url);
const Dialog = await loadSfc(component, {
  id: 'task-dialog-test',
  transform: source => source.replace(/^import ['"][^'"]+\.css['"];?$/gm, ''),
});

function mountDialog(t) {
  const renderer = createTreeRenderer({
    createElement: type => markRaw({
      type, children: [], props: {}, dataset: {}, options: [], listeners: {},
      addEventListener(name, handler) { this.listeners[name] = handler; },
      input(value) { this.value = value; this.listeners.input({ target: this }); },
      showModal() { this.open = true; },
      close() { this.open = false; },
      reportValidity: () => true,
    }),
  });
  const root = { children: [] };
  const calls = [];
  const task = { id: 3, title: 'Сверить план', date: '2026-12-15', seriesDate: '2026-12-08', recurrence: { frequency: 'weekly' } };
  const app = renderer.createApp(Dialog, {
    task, date: task.date, generation: 1, removeTask() {},
    moveTaskOccurrence: (...args) => calls.push(['move', ...args]),
    saveTask: (id, data) => calls.push(['save', id, data.title]),
    onClose: date => calls.push(['close', date]),
  });
  app.mount(root);
  t.after(() => app.unmount());
  const field = name => findNode(root, node => node.props?.name === name);
  const form = findNode(root, node => node.type === 'form');
  return { calls, field, form };
}

for (const ctrlKey of [false, true]) {
  test(`${ctrlKey ? 'Ctrl+' : ''}Enter in the move field moves only the occurrence and closes on its new date`, async t => {
    const { calls, field } = mountDialog(t);
    const move = field('task-move-date');
    move.input('2026-12-18');
    await nextTick();
    let prevented = false;
    move.props.onKeydown({ key: 'Enter', ctrlKey, preventDefault() { prevented = true; } });
    await flush();
    assert.equal(prevented, true);
    assert.deepEqual(calls, [['move', 3, '2026-12-15', '2026-12-18', 1], ['close', '2026-12-18']]);
  });
}

test('a dirty task disables the move field and submits the regular edit', async t => {
  const { calls, field, form } = mountDialog(t);
  field('task-move-date').input('2026-12-18');
  field('task-title').input('Сверить документы');
  await nextTick();
  assert.equal(field('task-move-date').props.disabled, true);
  await form.props.onSubmit({ preventDefault() {} });
  assert.deepEqual(calls, [['save', 3, 'Сверить документы'], ['close', undefined]]);
});
