<script setup>
import { computed } from 'vue';
import { vResizableColumns } from '../../../ui/resizableColumns.js';
import { Archive, ArrowDown, ArrowUp, CircleAlert, Clock3 } from 'lucide-vue-next';
import { CONTROL_FREQUENCIES } from '../../../../shared/controlSchedule.js';
import { isControlOverdue } from '../../../../shared/controlRecord.js';
import { formatDate, getUrgency, localDate } from '../../../../shared/registry.js';

const props = defineProps({ items: { type: Array, required: true }, sort: { type: Object, required: true }, loading: Boolean,
  wide: Boolean, today: { type: String, required: true }, closed: Boolean, canCloseControl: Boolean,
  sectionTitle: { type: String, required: true }, columns: { type: Array, required: true }, groupRows: Function });
const emit = defineEmits(['sort', 'open', 'close-control']);

function deadlineAlert(item) {
  if (props.closed) return null;
  const urgency = getUrgency(item, props.today);
  return urgency.tone === 'warning' || urgency.tone === 'danger' ? urgency : null;
}

const columnLabels = { controlDate: 'Учёт с', incomingNumber: 'Вх. №', title: 'Название', deadline: 'Срок', executionMark: 'Отметка' };
const summaryKeys = new Set(['summary', 'executionMark', 'planItem', 'activity']);
const dateKeys = new Set(['controlDate', 'deadline', 'extendedUntil', 'closedAt']);

function columnView({ key, label }) {
  // Earlier versions stored the closed date's width under the checkpoint heading.
  if (props.closed && key === 'nextCheckpoint') {
    return { key: 'closedAt', widthKey: key, label: 'Дата закрытия', date: true, sortable: false };
  }
  return {
    key, label, sortable: key !== 'closedAt', date: dateKeys.has(key),
    grouped: key === 'instructionNumber' && Boolean(props.groupRows),
    textClass: [summaryKeys.has(key) ? 'registry-cell-summary' : 'registry-cell-text',
      { 'registry-number': key === 'id' || key === 'instructionNumber' }],
  };
}

const tableColumns = computed(() => {
  const columns = props.columns.map(columnView);
  if (!props.closed) columns.push({ key: 'actions', label: 'Действия', sortable: false });
  return columns;
});

const rows = computed(() => props.items.map(item => ({
  ...item,
  deadlineAlert: deadlineAlert(item),
  urgencyKey: item.extendedUntil ? 'extendedUntil' : 'deadline',
  dates: {
    controlDate: formatDate(item.controlDate),
    deadline: formatDate(item.deadline),
    extendedUntil: formatDate(item.extendedUntil),
    closedAt: props.closed && item.closedAt ? formatDate(localDate(new Date(item.closedAt))) : '',
  },
  checkpointLabel: formatDate(item.nextCheckpoint),
  checkpointOverdue: !item.checkpointMarked && isControlOverdue(item.nextCheckpoint, props.today, item.status, props.closed),
  frequencyLabel: item.controlFrequency ? CONTROL_FREQUENCIES[item.controlFrequency] : '',
})));
const groups = computed(() => props.groupRows ? props.groupRows(rows.value) : [{ key: '', rows: rows.value }]);
const ariaSort = key => props.sort.field === key ? (props.sort.direction === 'asc' ? 'ascending' : 'descending') : 'none';
</script>

<template>
  <div class="registry-table-scroll" :class="{ 'registry-table-scroll-wide': props.wide }" role="region" :aria-label="`${props.sectionTitle}, прокрутка списка${props.wide ? ' и широких столбцов' : ''}`" tabindex="0" :aria-busy="props.loading">
    <table v-resizable-columns="props.wide ? 'control-wide' : 'control'" class="registry-table" :class="{ 'registry-table-wide': props.wide, 'registry-table-with-actions': !props.closed, 'control-grouped-table': props.groupRows }">
      <caption class="registry-visually-hidden">{{ props.sectionTitle }}. Откройте название записи для просмотра и редактирования.</caption>
      <thead>
        <tr>
          <th v-for="column in tableColumns" :key="column.key" :data-column="column.key" :data-width-key="column.widthKey" scope="col"
            :aria-sort="column.sortable ? ariaSort(column.key) : undefined" :title="column.label">
            <span v-if="!column.sortable" :class="column.key === 'actions' ? 'registry-visually-hidden' : 'registry-static-heading'">{{ column.label }}</span>
            <button v-else type="button" class="registry-sort" :aria-label="`Сортировать: ${column.label}`" @click="emit('sort', column.key)">
              <span v-if="column.key === 'nextCheckpoint'" class="registry-checkpoint-heading">
                <span class="registry-checkpoint-heading-full">{{ column.label }}</span>
                <span class="registry-checkpoint-heading-short">Контроль</span>
              </span>
              <span v-else-if="column.key === 'controlFrequency'" class="registry-frequency-heading">
                <span class="registry-frequency-heading-full">{{ column.label }}</span>
                <span class="registry-frequency-heading-short">Период</span>
              </span>
              <span v-else-if="column.key === 'documentType'">
                <span class="registry-document-type-heading-full">{{ column.label }}</span>
                <span class="registry-document-type-heading-short">Вид</span>
              </span>
              <span v-else>{{ columnLabels[column.key] ?? column.label }}</span>
              <ArrowUp v-if="props.sort.field === column.key && props.sort.direction === 'asc'" :size="12" aria-hidden="true" />
              <ArrowDown v-else-if="props.sort.field === column.key" :size="12" aria-hidden="true" />
            </button>
          </th>
        </tr>
      </thead>
      <tbody v-for="group in groups" :key="group.key">
        <tr v-for="(item, index) in group.rows" :key="item.id" class="registry-row" @click="emit('open', item.id)">
          <template v-for="{ key, grouped, date, textClass } in tableColumns" :key="key">
            <template v-if="grouped">
              <th v-if="index === 0" class="control-group-number" :data-column="key" scope="rowgroup" :rowspan="group.rows.length" @click.stop>
                <span :title="item[key]">{{ item[key] }}</span>
              </th>
            </template>
            <td v-else :data-column="key">
              <button v-if="key === 'title'" class="registry-record-link" type="button" @click.stop="emit('open', item.id)">
                <span class="registry-cell-text" :title="item.title">{{ item.title }}</span>
              </button>
              <template v-else-if="date">
                <time v-if="item[key]" class="registry-cell-date" :class="{ 'registry-date': key === 'deadline' || key === 'extendedUntil' }"
                  :datetime="item[key]" :title="item.dates[key]" :aria-label="item.dates[key]">
                  <span class="registry-date-full">{{ item.dates[key] }}</span><span class="registry-date-short" aria-hidden="true">{{ item.dates[key].slice(0, 5) }}</span>
                </time>
                <span v-else>—</span>
                <span v-if="key === item.urgencyKey && item.deadlineAlert" class="registry-urgency" :class="`registry-tone-${item.deadlineAlert.tone}`" :title="item.deadlineAlert.label">
                  <component :is="item.deadlineAlert.tone === 'danger' ? CircleAlert : Clock3" :size="12" aria-hidden="true" />
                  <span>{{ item.deadlineAlert.label }}</span>
                </span>
              </template>
              <template v-else-if="key === 'nextCheckpoint'">
                <button v-if="item.nextCheckpoint" type="button" class="registry-record-link registry-checkpoint-link"
                  :title="`Открыть отметку за ${item.checkpointLabel}`"
                  :aria-label="`Открыть отметку об исполнении за ${item.checkpointLabel}${item.checkpointOverdue ? ' · Просрочено' : ''}`"
                  @click.stop="emit('open', item.id, item.nextCheckpoint)">
                  <time class="registry-cell-date" :class="{ 'registry-checkpoint-overdue': item.checkpointOverdue }" :datetime="item.nextCheckpoint">
                    <span class="registry-date-full">{{ item.checkpointLabel }}</span><span class="registry-date-short" aria-hidden="true">{{ item.checkpointLabel.slice(0, 5) }}</span>
                  </time>
                </button>
                <span v-else>—</span>
                <span v-if="item.checkpointOverdue" class="registry-urgency registry-tone-danger" aria-hidden="true" title="Просрочено"><CircleAlert :size="12" aria-hidden="true" /><span>Просрочено</span></span>
              </template>
              <template v-else-if="key === 'actions'">
                <button v-if="!item.closedAt" class="registry-inline-action registry-row-close-control" type="button" aria-label="Закрытие контроля" title="Закрытие контроля" :disabled="!props.canCloseControl" @click.stop="emit('close-control', item)">
                  <Archive :size="16" aria-hidden="true" />
                </button>
              </template>
              <span v-else-if="key === 'controlFrequency'" class="registry-cell-text" :title="item.frequencyLabel">{{ item.frequencyLabel || '—' }}</span>
              <span v-else :class="textClass" :title="item[key]">{{ item[key] || '—' }}</span>
            </td>
          </template>
        </tr>
      </tbody>
    </table>
  </div>
</template>
