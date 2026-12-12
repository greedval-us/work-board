import assert from 'node:assert/strict';
import test from 'node:test';
import { h, markRaw, nextTick, shallowRef } from 'vue';
import { createTreeRenderer, findNode } from '../helpers/vueTreeRenderer.js';
import { loadSfc } from '../helpers/vueSfc.js';

const Directories = await loadSfc(new URL('../../src/renderer/features/settings/RegistryOptionsSettings.vue', import.meta.url), {
  id: 'registry-options-test',
});

function mountDirectories(t) {
  const options = shallowRef({
    office: ['Центр'], documentType: [], source: [], department: ['Отдел'], executorPhone: ['111', '222'], executor: ['Иванов'],
  });
  const contacts = shallowRef([{ executor: 'Иванов', department: 'Отдел', executorPhone: '111' }]);
  const root = { children: [] };
  const renderer = createTreeRenderer({
    createElement: type => markRaw({
      type, props: {}, children: [], options: [], listeners: {},
      addEventListener(name, listener) { this.listeners[name] = listener; },
      input(value) { this.value = value; this.listeners.input({ target: this }); },
      selectOption(value) { this.options = [{ selected: true, value }]; this.listeners.change(); },
      closest() { return this.parent; },
      querySelector() { return null; },
    }),
  });
  const app = renderer.createApp({ render: () => h(Directories, {
    ready: true, options: options.value, executorContacts: contacts.value,
    saveOffice() {}, addOption() {}, updateOption() {}, removeOption() {},
  }) });
  app.mount(root);
  t.after(() => app.unmount());
  const field = name => findNode(root, node => node.props?.name === name);
  const form = name => findNode(root, node => node.props?.['data-registry-option'] === name);
  async function select(name) {
    field('registry-directory').selectOption(name);
    await nextTick();
  }
  return { root, select, field, form, contacts, options };
}

test('only the selected directory mounts and both input and default office drafts survive switching', async t => {
  const { root, select, field, form } = mountDirectories(t);
  assert.ok(form('office'));
  assert.ok(!form('source') && !form('executor'));
  const officeSave = () => findNode(findNode(root, node => node.props?.['data-control-card-office'] !== undefined),
    node => node.type === 'button');
  assert.equal(officeSave().props.disabled, true);
  field('office').selectOption('Центр');
  await nextTick();
  assert.equal(officeSave().props.disabled, false);
  await select('source');
  assert.ok(!form('office') && form('source'));
  field('value').input('Черновик');
  await select('office');
  assert.equal(officeSave().props.disabled, false);
  await select('source');
  assert.equal(field('value').value, 'Черновик');
});

test('cached executor edits follow a renamed department without replacing an edited phone', async t => {
  const { root, select, contacts, options } = mountDirectories(t);
  await select('executor');
  const button = findNode(root, node => node.props?.['data-option-action'] === 'edit');
  await button.props.onClick({ currentTarget: button });
  const editedField = name => findNode(findNode(root, node => node.props?.class === 'registry-option-edit'),
    node => node.props?.name === name);
  editedField('executorPhone').props.onChange({ target: { value: '222' } });
  await select('department');
  options.value = { ...options.value, department: ['Сектор'] };
  contacts.value = [{ ...contacts.value[0], department: 'Сектор' }];
  await select('executor');
  assert.equal(editedField('department').props.value, 'Сектор');
  assert.equal(editedField('executorPhone').props.value, '222');
});
