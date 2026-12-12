import { computed, nextTick, proxyRefs, shallowRef, watch } from 'vue';
import { moveControlCheckpoint } from '../../../../shared/controlSchedule.js';
import { DATE_LIMITS } from '../../../../shared/constants/dates.js';
import { isDate } from '../../../../shared/dates.js';
import { errorMessage } from '../../../infrastructure/errorMessage.js';
import { removeScheduleMove } from './controlScheduleDraft.js';
import { controlScheduleRows, inControlPeriod as isInControlPeriod, startingMonth } from './controlScheduleView.js';
import { useCheckpointMarks } from './useCheckpointMarks.js';
import { useControlScheduleSettings } from './useControlScheduleSettings.js';
import { useControlSchedulePeriods } from './useControlSchedulePeriods.js';

// Own transient editor state; only accepted schedule edits update the parent model.
export function useControlScheduleEditor(schedule, props, section) {
  const openDate = shallowRef(isDate(props.selectedDate) ? props.selectedDate : '');
  const plannedDate = shallowRef(openDate.value);
  const moveError = shallowRef('');
  const { marksByDate, editedHistoryDate, moveDraft, ...marks } = useCheckpointMarks(schedule, props);
  const month = shallowRef(openDate.value ? openDate.value.slice(0, 7) : startingMonth(schedule.value, props, props.today));
  const plannedDateBounds = computed(() => {
    const min = props.controlDate || DATE_LIMITS.MIN;
    const max = props.deadline || DATE_LIMITS.MAX;
    if (plannedDate.value !== openDate.value || !marksByDate.value.get(openDate.value)?.text.trim()) return { min, max };
    // Showing a completed move's saved date must not invalidate the instruction form.
    return { min: openDate.value < min ? openDate.value : min, max: openDate.value > max ? openDate.value : max };
  });
  const settings = useControlScheduleSettings(schedule, props, {
    showMonth,
    onRemoveDate(date) {
      if (openDate.value === date && !marksByDate.value.get(date)?.text.trim()) toggleMark(date);
    },
  });
  const periods = useControlSchedulePeriods(schedule, props, { recurring: settings.recurring, showMonth });
  const showPreview = computed(() => Boolean(settings.legacyRecurrence.value || settings.configuredDates.value.size
    || Object.values(schedule.value.periodDates ?? {}).some(Boolean) || schedule.value.marks.length || editedHistoryDate.value));

  const rows = computed(() => controlScheduleRows(schedule.value, {
    month: month.value, controlDate: props.controlDate, deadline: props.deadline, editedHistoryDate: editedHistoryDate.value, closed: props.closed,
  }, props.today));

  function inControlPeriod(date) {
    return isInControlPeriod(date, props);
  }

  function showMonth(value) {
    if (!isDate(`${value}-01`)) return;
    month.value = value;
    openDate.value = '';
    plannedDate.value = '';
    moveError.value = '';
    editedHistoryDate.value = '';
  }

  function selectMonth(event) {
    showMonth(event.target.value);
    event.target.value = month.value;
  }

  function toggleMark(date) {
    openDate.value = openDate.value === date ? '' : date;
    plannedDate.value = openDate.value;
    moveError.value = '';
    editedHistoryDate.value = '';
  }

  function updatePlannedDate(date) {
    if (props.disabled) return;
    plannedDate.value = date;
    moveError.value = '';
  }

  async function moveCheckpoint(row, date = plannedDate.value) {
    if (props.disabled || !row.movable || date === row.date) return;
    try {
      const updated = moveControlCheckpoint(schedule.value, row.date, date, { controlDate: props.controlDate, deadline: props.deadline });
      moveDraft(row.date, date, updated);
      schedule.value = updated;
      showMonth(date.slice(0, 7));
      openDate.value = date;
      plannedDate.value = date;
      await focusMark(date);
    } catch (error) {
      moveError.value = errorMessage(error, 'Не удалось перенести дату контроля.');
    }
  }

  async function cancelMove(row) {
    if (props.disabled || !row.originalDate) return;
    if (inControlPeriod(row.originalDate)) return moveCheckpoint(row, row.originalDate);
    schedule.value = removeScheduleMove(schedule.value, row.originalDate);
    moveError.value = '';
    if (marksByDate.value.get(row.date)?.text.trim()) await focusMark(row.date);
    else {
      openDate.value = '';
      plannedDate.value = '';
      editedHistoryDate.value = '';
    }
  }

  async function focusMark(date) {
    await nextTick();
    if (openDate.value !== date) return false;
    const input = section.value?.querySelector(`[data-checkpoint-date="${date}"] textarea`);
    input?.focus();
    return Boolean(input && input.ownerDocument.activeElement === input);
  }

  async function focusSelectedDate() {
    const date = props.selectedDate;
    if (!isDate(date)) return false;
    showMonth(date.slice(0, 7));
    openDate.value = date;
    plannedDate.value = date;
    return focusMark(date);
  }

  watch(() => props.selectedDate, focusSelectedDate);

  return {
    settings: proxyRefs(settings),
    periods: proxyRefs(periods),
    preview: proxyRefs({ visible: showPreview, month, rows, openDate, showMonth, selectMonth, toggleMark }),
    marks: proxyRefs({ byDate: marksByDate, ...marks }),
    moves: proxyRefs({ plannedDate, plannedDateBounds, error: moveError, inControlPeriod, updatePlannedDate, moveCheckpoint, cancelMove }),
    focusSelectedDate,
  };
}
