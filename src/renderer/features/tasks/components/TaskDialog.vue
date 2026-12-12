<script setup>
import { useTemplateRef } from 'vue';
import { Trash2, X } from 'lucide-vue-next';
import { TASK_PRIORITIES } from '../../../../shared/registry.js';
import { DATE_LIMITS } from '../../../../shared/constants/dates.js';
import { formatDate } from '../../../../shared/dates.js';
import TaskConfirmationDialog from './TaskConfirmationDialog.vue';
import TaskOccurrenceMove from './TaskOccurrenceMove.vue';
import TaskRecurrenceEditor from './TaskRecurrenceEditor.vue';
import { useTaskEditor } from '../useTaskEditor.js';
import '../taskControls.css';
import '../taskEditor.css';
import { useTaskDialogClose } from '../useTaskDialogClose.js';

const props = defineProps({
  task: { type: Object, default: null }, date: { type: String, required: true },
  generation: { required: true }, saveTask: { type: Function, required: true }, removeTask: { type: Function, required: true },
  moveTaskOccurrence: { type: Function, required: true },
});
const emit = defineEmits(['close']);
const { draft, recurring, occurrenceDate, firstOccurrence, completionDate, occurrenceCompleted, occurrenceAvailable,
  movableOccurrence, dirty, busy, error, save, remove, moveOccurrence } = useTaskEditor(props);
const form = useTemplateRef('form');
const { fieldsDisabled, interactionBusy, requestClose, cancelConfirmation, discard,
  saveAndClose, moveAndClose, confirmDelete, deleteAndClose } = useTaskDialogClose({
  dirty, busy, save, remove, moveOccurrence,
  validate: () => form.value.reportValidity(),
  onClose: nextDate => emit('close', nextDate),
});
defineExpose({ requestClose });
</script>

<template>
  <dialog ref="dialog" class="calendar-task-dialog" aria-labelledby="calendar-task-title"
    :aria-describedby="task?.recurrence?.frequency ? 'calendar-task-help' : undefined" @cancel.prevent="requestClose">
    <header class="calendar-dialog-header">
      <div><h2 id="calendar-task-title">{{ task ? 'Карточка задачи' : 'Новая задача' }}</h2>
        <p v-if="task?.recurrence?.frequency" id="calendar-task-help">Изменения расписания применяются ко всей серии.</p>
      </div>
      <button class="calendar-icon-button" :disabled="interactionBusy" aria-label="Закрыть карточку задачи" @click="requestClose"><X :size="19" aria-hidden="true" /></button>
    </header>
    <form ref="form" class="calendar-task-form" @submit.prevent="saveAndClose">
      <div class="calendar-task-body">
        <fieldset :disabled="fieldsDisabled">
          <div class="calendar-task-columns">
            <div class="calendar-task-details">
              <label class="calendar-field">Название задачи <span aria-hidden="true">*</span><input v-model="draft.title" name="task-title" required autofocus autocomplete="off" placeholder="Что нужно сделать" /></label>
              <div class="calendar-form-row">
                <label class="calendar-field">{{ recurring ? 'Начало графика' : 'Дата' }} <span aria-hidden="true">*</span><input v-model="draft.date" name="task-date" type="date" :min="DATE_LIMITS.MIN" :max="DATE_LIMITS.MAX" required /></label>
                <label class="calendar-field">Срочность<select v-model="draft.priority" name="task-priority"><option v-for="(label, value) in TASK_PRIORITIES" :key="value" :value="value">{{ label }}</option></select></label>
              </div>
              <label class="calendar-field">Описание<textarea v-model="draft.description" name="task-description" rows="3" placeholder="Подробности и заметки" /></label>
            </div>
            <div class="calendar-task-schedule">
              <TaskRecurrenceEditor :model-value="draft.recurrence" :start-date="draft.date" :first-occurrence="firstOccurrence" :disabled="fieldsDisabled"
                @update:model-value="Object.assign(draft.recurrence, $event)" />
              <label v-if="!recurring" class="calendar-completion-field"><input v-model="draft.completed" name="task-completed" type="checkbox" />Задача выполнена</label>
              <label v-else-if="occurrenceAvailable" class="calendar-completion-field">
                <input v-model="occurrenceCompleted" name="task-completed" type="checkbox" />Выполнено за {{ formatDate(completionDate) }}
              </label>
            </div>
          </div>
          <TaskOccurrenceMove v-if="movableOccurrence" :occurrence-date="occurrenceDate" :original-date="task.originalDate"
            :busy="interactionBusy" :dirty="dirty" @move="moveAndClose" />
        </fieldset>
      </div>
      <p v-if="error" ref="errorRegion" class="calendar-task-error" role="alert" tabindex="-1">{{ error }}</p>
      <div class="calendar-dialog-footer">
        <button v-if="task" type="button" class="calendar-button calendar-delete-button" :disabled="interactionBusy" @click="confirmDelete"><Trash2 :size="15" aria-hidden="true" />Удалить</button>
        <span v-if="busy" class="calendar-save-status" role="status">Сохранение…</span>
        <div class="calendar-dialog-actions"><button type="button" class="calendar-button" :disabled="interactionBusy" @click="requestClose">Отмена</button><button type="submit" class="calendar-button calendar-button-primary" :disabled="interactionBusy">{{ busy ? 'Сохранение…' : 'Сохранить' }}</button></div>
      </div>
    </form>
  </dialog>
  <TaskConfirmationDialog ref="confirmation" :title="draft.title" :series="Boolean(task?.recurrence?.frequency)"
    :busy="busy" :disabled="interactionBusy" @cancel="cancelConfirmation" @discard="discard"
    @save="saveAndClose" @remove="deleteAndClose" />
</template>
