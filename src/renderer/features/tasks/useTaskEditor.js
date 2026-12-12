import { computed, reactive, shallowRef, toRef, watch } from 'vue';
import { TASK_PRIORITY, validateTask } from '../../../shared/registry.js';
import { supportsControlDayOfMonth } from '../../../shared/controlSchedule.js';
import { validateDate } from '../../../shared/dates.js';
import { firstTaskOccurrence, isTaskOccurrence } from '../../../shared/taskRecurrence.js';
import { errorMessage } from '../../infrastructure/errorMessage.js';

function scheduleFromDraft({ frequency, dayOfWeek, dayOfMonth, monthOfYear, customDates }) {
  const recurrence = { frequency };
  if (frequency === 'weekly' && dayOfWeek !== '') recurrence.dayOfWeek = dayOfWeek;
  if (supportsControlDayOfMonth(frequency) && dayOfMonth !== '') recurrence.dayOfMonth = dayOfMonth;
  if (frequency === 'yearly' && monthOfYear !== '') recurrence.monthOfYear = monthOfYear;
  if (frequency === 'custom') recurrence.customDates = [...customDates];
  return recurrence;
}

function createRecurrenceDraft(recurrence) {
  return {
    frequency: recurrence?.frequency ?? '',
    dayOfWeek: recurrence?.dayOfWeek ?? '',
    dayOfMonth: recurrence?.dayOfMonth ?? '',
    monthOfYear: recurrence?.monthOfYear ?? '',
    customDates: [...(recurrence?.customDates ?? [])],
  };
}

function useTaskDraft(task, date) {
  const source = task ?? {};
  const editingStart = !source.seriesDate || source.seriesDate === source.date;
  const draft = reactive({
    title: source.title ?? '', date: source.seriesDate ?? source.date ?? date, description: source.description ?? '',
    priority: source.priority ?? TASK_PRIORITY.NORMAL,
    completed: editingStart && (source.completed ?? false),
    recurrence: createRecurrenceDraft(source.recurrence),
  });
  const recurring = computed(() => Boolean(draft.recurrence.frequency));
  const recurrence = computed(() => scheduleFromDraft(draft.recurrence));
  const firstOccurrence = computed(() => firstTaskOccurrence({ date: draft.date, recurrence: recurrence.value }) ?? '');
  const taskData = computed(() => ({
    ...draft, completed: (!task || !recurring.value) && draft.completed, recurrence: recurrence.value,
  }));
  return { draft, recurring, firstOccurrence, editingStart, taskData };
}

function useTaskCompletion(task, { draft, recurring, firstOccurrence, editingStart, taskData }) {
  const occurrenceDate = task?.date ?? '';
  const originalOccurrenceDate = task?.originalDate ?? occurrenceDate;
  const movableOccurrence = Boolean(task?.recurrence?.frequency && isTaskOccurrence(task, originalOccurrenceDate));
  const occurrenceCompleted = editingStart ? toRef(draft, 'completed') : shallowRef(task.completed ?? false);
  const completionDate = computed(() => task?.date ?? firstOccurrence.value);
  if (!task) {
    watch([completionDate, recurring], ([next, repeating], [previous, wasRepeating]) => {
      if (next !== previous && (repeating || wasRepeating)) draft.completed = false;
    }, { flush: 'sync' });
  }
  const occurrenceAvailable = computed(() => recurring.value && (task
    ? isTaskOccurrence(taskData.value, originalOccurrenceDate) : Boolean(completionDate.value)));
  const completionChange = computed(() => {
    if (!task || !occurrenceAvailable.value) return undefined;
    const previous = task.recurrence ? Boolean(task.completed) : false;
    if (occurrenceCompleted.value !== previous) return { date: occurrenceDate, completed: occurrenceCompleted.value };
    return undefined;
  });
  return { occurrenceDate, movableOccurrence, completionDate, occurrenceCompleted, occurrenceAvailable, completionChange };
}

export function useTaskEditor({ task, date, generation, saveTask, removeTask, moveTaskOccurrence }) {
  const state = useTaskDraft(task, date);
  const { draft, recurring, firstOccurrence, taskData } = state;
  const { occurrenceDate, movableOccurrence, completionDate, occurrenceCompleted,
    occurrenceAvailable, completionChange } = useTaskCompletion(task, state);
  const original = JSON.stringify(taskData.value);
  const dirty = computed(() => Boolean(completionChange.value) || JSON.stringify(taskData.value) !== original);
  const busy = shallowRef(false);
  const error = shallowRef('');

  async function perform(operation, fallback) {
    if (busy.value) return false;
    busy.value = true;
    error.value = '';
    try { await operation(); return true; }
    catch (cause) { error.value = errorMessage(cause, fallback); return false; }
    finally { busy.value = false; }
  }

  function save() {
    return perform(() => {
      const data = validateTask(taskData.value);
      if (task?.recurrence && !data.recurrence) data.recurrence = { frequency: '' };
      return saveTask(task?.id ?? null, data, generation, completionChange.value);
    }, 'Не удалось сохранить задачу.');
  }
  function remove() { return task ? perform(() => removeTask(task.id, generation), 'Не удалось удалить задачу.') : Promise.resolve(false); }
  function moveOccurrence(to) {
    if (!movableOccurrence || dirty.value || to === occurrenceDate) return Promise.resolve(false);
    return perform(() => moveTaskOccurrence(task.id, occurrenceDate, validateDate(to, 'Новая дата повторения'), generation),
      'Не удалось перенести повторение задачи.');
  }

  return { draft, recurring, occurrenceDate, firstOccurrence, completionDate, occurrenceCompleted, occurrenceAvailable,
    movableOccurrence, dirty, busy, error, save, remove, moveOccurrence };
}
