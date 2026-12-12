import assert from 'node:assert/strict';
import test from 'node:test';
import { h, nextTick, shallowRef } from 'vue';
import { INSTRUCTION_COLUMNS } from '../../src/shared/registry.js';
import { PLAN_COLUMNS } from '../../src/shared/planning.js';
import { groupPlans } from '../../src/renderer/features/planning/groupPlans.js';
import { loadSfc, moduleSourceUrl } from '../helpers/vueSfc.js';
import { createTreeRenderer, findNode as find } from '../helpers/vueTreeRenderer.js';

const Table = await loadSfc(new URL('../../src/renderer/features/control/components/ControlTable.vue', import.meta.url), {
  id: 'control-table',
  resolveImport(specifier) {
    if (specifier.endsWith('/resizableColumns.js')) return moduleSourceUrl(`
      function resize(table, { value }) { table.resizeScope = value; }
      export const vResizableColumns = { mounted: resize, updated: resize };
    `);
  },
});

const record = {
  id: 7, instructionNumber: 'Р-1', title: 'Проверка', planItem: 'п. 1', activity: 'Сверка отчётов',
  controlDate: '2026-10-02', deadline: '2026-10-20', extendedUntil: '2026-10-22',
  nextCheckpoint: '2026-10-15', controlFrequency: 'weekly', status: 'pending', executor: 'Отдел',
};
const columnKeys = row => row.children.flatMap(node => node.props?.['data-column'] ? [node.props['data-column']] : []);
const cell = (row, key) => find(row, node => node.props?.['data-column'] === key);
const button = node => find(node, child => child.type === 'button');
const click = node => node.props.onClick({ stopPropagation() {} });

function mountTable(t, options) {
  const root = { children: [] };
  const events = [];
  const props = shallowRef(options);
  const app = createTreeRenderer().createApp({ render: () => h(Table, {
    sort: { field: 'title', direction: 'asc' }, today: '2026-10-22', sectionTitle: 'Контроль',
    items: [record], columns: INSTRUCTION_COLUMNS, canCloseControl: true, ...props.value,
    onSort: key => events.push(['sort', key]), onOpen: (...args) => events.push(['open', ...args]),
    onCloseControl: item => events.push(['close-control', item.id]),
  }) });
  app.mount(root);
  t.after(() => app.unmount());
  const table = find(root, node => node.type === 'table');
  const head = find(table, node => node.type === 'tr');
  const body = find(table, node => node.type === 'tbody');
  return { table, props, events, head, rows: body.children.filter(node => node.type === 'tr') };
}

test('registry cells follow the supplied column order and subset, retaining sort, date and action controls', async t => {
  const { table, props, head, rows: [row], events } = mountTable(t);
  const keys = [...INSTRUCTION_COLUMNS.map(column => column.key), 'actions'];
  assert.deepEqual(columnKeys(head), keys);
  assert.deepEqual(columnKeys(row), keys);
  assert.equal(table.resizeScope, 'control');
  assert.equal(cell(head, 'title').props['aria-sort'], 'ascending');
  const urgency = key => find(cell(row, key), node => node.props?.class?.includes('registry-urgency'));
  assert.equal(urgency('deadline'), undefined);
  assert.equal(urgency('extendedUntil').props.title, 'Срок сегодня');
  assert.equal(urgency('nextCheckpoint').props.title, 'Просрочено');
  click(button(cell(head, 'executor')));
  click(button(cell(row, 'title')));
  click(button(cell(row, 'nextCheckpoint')));
  click(button(cell(row, 'actions')));
  assert.deepEqual(events, [['sort', 'executor'], ['open', 7], ['open', 7, record.nextCheckpoint], ['close-control', 7]]);
  const subset = ['controlFrequency', 'title', 'source', 'id'];
  props.value = { wide: true, columns: subset.map(key => INSTRUCTION_COLUMNS.find(column => column.key === key)) };
  await nextTick();
  assert.equal(table.resizeScope, 'control-wide');
  assert.deepEqual(columnKeys(head), [...subset, 'actions']);
  assert.deepEqual(columnKeys(row), [...subset, 'actions']);
  assert.ok(find(cell(row, 'controlFrequency'), node => node.text === 'Еженедельно'));
  assert.ok(find(cell(row, 'source'), node => node.text === '—'));
});

test('closed plan headers and cells use closedAt, preserving a single spanning number in its chosen position', t => {
  const closedAt = '2026-10-23T10:00:00.000Z';
  const keys = ['activity', 'instructionNumber', 'nextCheckpoint', 'planItem', 'title'];
  const columns = keys.map(key => PLAN_COLUMNS.find(column => column.key === key));
  const { head, rows: [first, second] } = mountTable(t, {
    closed: true, groupRows: groupPlans, columns,
    items: [{ ...record, closedAt }, { ...record, closedAt, id: 8, planItem: 'п. 2' }],
  });
  const expected = ['activity', 'instructionNumber', 'closedAt', 'planItem', 'title'];
  assert.deepEqual(columnKeys(head), expected);
  assert.deepEqual(columnKeys(first), expected);
  assert.deepEqual(columnKeys(second), expected.filter(key => key !== 'instructionNumber'));
  const number = cell(first, 'instructionNumber');
  assert.equal(number.type, 'th');
  assert.equal(number.props.scope, 'rowgroup');
  assert.equal(number.props.rowspan, 2);
  assert.equal(cell(head, 'closedAt').props.title, 'Дата закрытия');
  assert.equal(cell(head, 'closedAt').props['data-width-key'], 'nextCheckpoint');
  assert.equal(cell(head, 'closedAt').props['aria-sort'], undefined);
  assert.equal(button(cell(head, 'closedAt')), undefined);
  assert.equal(find(cell(first, 'closedAt'), node => node.type === 'time').props.datetime, closedAt);
  assert.ok(find(cell(first, 'activity'), node => node.text === record.activity));
  assert.ok(find(cell(second, 'planItem'), node => node.text === 'п. 2'));
});
