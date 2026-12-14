<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, shallowRef, useId, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { FileText, X } from 'lucide-vue-next';
import ActionIcon from '../../../ui/ActionIcon.vue';
import { CONTROL_CARD_OFFICE_LABEL, CONTROL_CARD_OPTION_LABELS } from '../../../../shared/constants/settings.js';
import { CONTROL_CARD_FIELD_LIMITS, controlCardFields, executorContactFor } from '../../../../shared/controlCard.js';
import { matchingOption } from '../../../../shared/search.js';
import { createDialogMotion } from '../../../ui/dialogMotion.js';
import { useAppStore } from '../../../app/appStore.js';
import { useControlCardStore } from '../state/controlCardStore.js';
import ExportOpenWarning from '../../../ui/ExportOpenWarning.vue';
import ExtensionDate from '../../control/components/ExtensionDate.vue';

const groups = [
  { title: 'Реквизиты документа', fields: [
    { name: 'instructionNumber', label: 'Подписной номер' },
    { name: 'incomingNumber', label: 'Входящий номер' },
    { name: 'office', label: CONTROL_CARD_OFFICE_LABEL },
    { name: 'source', label: 'Откуда поступил документ' },
  ] },
  { title: 'Содержание и срок исполнения', fields: [
    { name: 'title', label: 'Вид и краткое содержание СДМ', multiline: true },
    { name: 'summary', label: 'Резолюция', multiline: true },
    { name: 'deadline', label: 'Срок исполнения', type: 'date' },
    { name: 'extendedUntil', label: 'Продлён до', type: 'date' },
  ] },
  { title: 'Исполнитель', fields: [
    { name: 'executor', label: 'Исполнитель' },
    { name: 'department', label: CONTROL_CARD_OPTION_LABELS.department },
    { name: 'executorPhone', label: CONTROL_CARD_OPTION_LABELS.executorPhone },
  ] },
  { title: 'Отметки', fields: [
    { name: 'executionMark', label: 'Отметка об исполнении', multiline: true },
    { name: 'removalMark', label: 'Отметка о снятии с контроля', multiline: true },
    { name: 'removalDate', label: 'Дата снятия с контроля', type: 'date' },
  ] },
];

const props = defineProps({ record: { type: Object, required: true }, generation: { type: Number, required: true } });
const emit = defineEmits(['close']);
const app = useAppStore();
const report = useControlCardStore();
const { exporting, error, notice, unopenedExportPath } = storeToRefs(report);
report.reset();
const dialog = useTemplateRef('dialog');
const titleId = useId();
const helpId = useId();
const defaults = { ...controlCardFields(props.record, app.executorContacts, app.registryOptions.executor), office: app.office };
const fields = reactive({ ...defaults });
const closing = shallowRef(false);
const busy = computed(() => exporting.value || closing.value);
const motion = createDialogMotion(() => dialog.value);

watch(() => matchingOption(fields.executor.trim(), app.registryOptions.executor) ?? fields.executor.trim(), executor => {
  Object.assign(fields, executorContactFor(executor, app.executorContacts, app.registryOptions.executor));
});

async function save() {
  if (busy.value) return;
  await report.exportCard({ id: props.record.id, generation: props.generation, fields, defaults });
}

async function close() {
  if (busy.value) return;
  closing.value = true;
  if (await motion.close()) emit('close');
}

onMounted(() => {
  motion.open();
  dialog.value?.querySelector('[name="instructionNumber"]')?.focus();
});
onBeforeUnmount(() => { motion.dispose(); report.reset(); });
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="registry-dialog registry-control-card-dialog" :aria-labelledby="titleId" :aria-describedby="helpId" @cancel.prevent="close">
      <header class="registry-dialog-header">
        <span class="registry-dialog-symbol" aria-hidden="true"><FileText :size="20" /></span>
        <div class="registry-dialog-intro"><h2 :id="titleId">Контрольная карточка Ф‑21</h2><p :id="helpId" class="registry-help">Все поля необязательны. Изменения действуют только для отчёта. Отметки контроля берутся из сохранённого указания.</p></div>
        <button type="button" class="registry-button registry-close-button" aria-label="Закрыть форму Ф‑21" :disabled="busy" @click="close"><X :size="20" aria-hidden="true" /></button>
      </header>
      <form class="registry-control-card-form" :aria-busy="exporting" @submit.prevent="save">
        <div class="registry-dialog-body registry-control-card-body">
          <fieldset v-for="group in groups" :key="group.title" class="registry-control-card-group" :disabled="busy">
            <legend>{{ group.title }}</legend>
            <div class="registry-form-grid">
              <label v-for="field in group.fields" :key="field.name" class="registry-field" :class="{ 'registry-field-wide': field.name === 'executor' }">
                <span>{{ field.label }}</span>
                <textarea v-if="field.multiline" v-model="fields[field.name]" :name="field.name" :maxlength="CONTROL_CARD_FIELD_LIMITS[field.name]" rows="2" />
                <select v-else-if="field.name === 'office' || Object.hasOwn(CONTROL_CARD_OPTION_LABELS, field.name)"
                  v-model="fields[field.name]" :name="field.name">
                  <option value="">Не указано</option>
                  <option v-for="option in app.registryOptions[field.name]" :key="option" :value="option">{{ option }}</option>
                </select>
                <ExtensionDate v-else-if="field.name === 'extendedUntil'" v-model="fields.extendedUntil" />
                <input v-else v-model="fields[field.name]" :name="field.name" :type="field.type || 'text'" :maxlength="field.type === 'date' ? undefined : CONTROL_CARD_FIELD_LIMITS[field.name]" />
              </label>
            </div>
          </fieldset>
        </div>
        <div class="registry-dialog-actions registry-control-card-actions">
          <p v-if="error" class="registry-control-card-error" role="alert">{{ error }}</p>
          <ExportOpenWarning v-else-if="unopenedExportPath !== null" :message="notice" :file-path="unopenedExportPath" />
          <p v-else class="registry-control-card-notice" role="status">{{ notice }}</p>
          <button type="button" class="registry-button" :disabled="busy" @click="close">Закрыть</button>
          <button type="submit" class="registry-button registry-button-primary registry-control-card-save" :disabled="busy"><ActionIcon name="export" :size="16" />{{ exporting ? 'Сохранение…' : 'Сохранить Word' }}</button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>

<style>
.registry-control-card-dialog { width: 960px; }
.registry-control-card-form { display: flex; flex-direction: column; min-height: 0; }
.registry-control-card-body { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 18px 24px; }
.registry-control-card-group { min-width: 0; margin: 0; padding: 0; border: 0; }
.registry-control-card-group legend { width: 100%; padding-bottom: 5px; border-bottom: 1px solid var(--border); }
.registry-control-card-actions { gap: 8px; }
.registry-control-card-actions > .registry-export-warning { flex: 1 1 100%; }
.registry-control-card-notice, .registry-control-card-error { flex: 1 1 185px; margin: 0; font-size: calc(12px + var(--app-font-offset)); overflow-wrap: anywhere; }
.registry-control-card-notice { color: var(--registry-success); }
.registry-control-card-error { color: var(--error); }
.registry-control-card-dialog[open] { display: flex; flex-direction: column; overflow: hidden; }
.registry-control-card-group legend { margin: 0 0 10px; padding-inline: 0; color: var(--text); font-size: calc(14px + var(--app-font-offset)); font-weight: 625; letter-spacing: -.025em; }
@media (min-width: 621px) and (max-width: 840px) {
  .registry-control-card-body { column-gap: 14px; }
}
@media (max-height: 390px) {
  .registry-control-card-dialog[open] { display: block; overflow: auto; }
}
@media (max-width: 620px) {
  .registry-control-card-body { grid-template-columns: minmax(0, 1fr); }
}
</style>
