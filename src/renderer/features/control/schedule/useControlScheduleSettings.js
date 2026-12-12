import { computed, shallowRef, watchEffect } from 'vue';
import {
  controlDatesRequiringBounds, getControlWeekday, isScheduledDate, isValidControlDayOfMonth, isValidControlDayOfWeek,
  isValidControlMonthOfYear, supportsControlDayOfMonth,
} from '../../../../shared/controlSchedule.js';
import { isDate } from '../../../../shared/dates.js';
import { addScheduleCustomDate, changeScheduleFirstDate, changeScheduleFrequency, changeScheduleOverride,
  effectiveCustomDates, removeScheduleCustomDate } from './controlScheduleDraft.js';
import { firstScheduledMonth, inControlPeriod, startingMonth } from './controlScheduleView.js';

export function useControlScheduleSettings(schedule, props, { showMonth, onRemoveDate }) {
  const customDateInput = shallowRef(null);
  const customDate = shallowRef('');
  const savedRule = shallowRef(Boolean(schedule.value.firstDate || !schedule.value.periodDates));
  const recurring = computed(() => schedule.value.frequency && schedule.value.frequency !== 'custom');
  const legacyRecurrence = computed(() => recurring.value && savedRule.value);
  const invalidFirstDate = computed(() => legacyRecurrence.value && !inControlPeriod(schedule.value.firstDate, props));
  const weekly = computed(() => schedule.value.frequency === 'weekly');
  const yearly = computed(() => schedule.value.frequency === 'yearly');
  const dayOfMonthSupported = computed(() => supportsControlDayOfMonth(schedule.value.frequency));
  const custom = computed(() => schedule.value.frequency === 'custom');
  const configuredDates = computed(() => new Set(effectiveCustomDates(schedule.value)));
  const invalidCheckpointDate = computed(() => {
    const assigned = new Set(Object.values(schedule.value.periodDates ?? {}).filter(Boolean));
    return controlDatesRequiringBounds(schedule.value).find(date => !assigned.has(date) && !inControlPeriod(date, props));
  });
  const duplicateDate = computed(() => isDate(customDate.value) && (isScheduledDate(schedule.value, customDate.value)
    || (schedule.value.moves ?? []).some(move => move.to === customDate.value)));
  const canAddDate = computed(() => Boolean(schedule.value.frequency) && !props.disabled
    && inControlPeriod(customDate.value, props) && !duplicateDate.value);

  function showFirstScheduledMonth(value) {
    if (isDate(value.firstDate)) showMonth(firstScheduledMonth(value, props.deadline));
  }

  function selectFrequency(frequency) {
    if (props.disabled || frequency === schedule.value.frequency) return;
    const updated = changeScheduleFrequency(schedule.value, frequency);
    savedRule.value = false;
    schedule.value = updated;
    customDate.value = '';
    showMonth(startingMonth(updated, props));
  }

  function selectFirstDate(date) {
    if (props.disabled || date === schedule.value.firstDate) return;
    const updated = changeScheduleFirstDate(schedule.value, date);
    schedule.value = updated;
    showFirstScheduledMonth(updated);
  }

  function selectDayOfMonth(input) {
    if (props.disabled || !dayOfMonthSupported.value || input.validity?.badInput) return;
    const day = input.value === '' ? undefined : Number(input.value);
    if (day !== undefined && !isValidControlDayOfMonth(day)) return;
    setRecurrenceOverride('dayOfMonth', day, Number(schedule.value.firstDate.slice(-2)));
  }

  function selectMonthOfYear(value) {
    if (props.disabled || !yearly.value) return;
    const monthNumber = value === '' ? undefined : Number(value);
    if (monthNumber !== undefined && !isValidControlMonthOfYear(monthNumber)) return;
    setRecurrenceOverride('monthOfYear', monthNumber, Number(schedule.value.firstDate.slice(5, 7)));
  }

  function selectDayOfWeek(value) {
    if (props.disabled || !weekly.value) return;
    const day = value === '' ? undefined : Number(value);
    if (day !== undefined && !isValidControlDayOfWeek(day)) return;
    setRecurrenceOverride('dayOfWeek', day, getControlWeekday(schedule.value.firstDate));
  }

  function setRecurrenceOverride(field, value, automaticValue) {
    const { schedule: updated, anchorChanged } = changeScheduleOverride(schedule.value, field, value, automaticValue);
    if (updated === schedule.value) return;
    schedule.value = updated;
    if (anchorChanged) showFirstScheduledMonth(updated);
  }

  function addCustomDate() {
    if (!canAddDate.value) return;
    const date = customDate.value;
    schedule.value = addScheduleCustomDate(schedule.value, date);
    customDate.value = '';
    showMonth(date.slice(0, 7));
    customDateInput.value?.focus();
  }

  function removeCustomDate(date) {
    if (props.disabled) return;
    schedule.value = removeScheduleCustomDate(schedule.value, date);
    onRemoveDate(date);
    customDateInput.value?.focus();
  }

  watchEffect(() => {
    let message = '';
    if (custom.value && !configuredDates.value.size) message = 'Добавьте хотя бы одну дату промежуточного контроля.';
    if (invalidCheckpointDate.value) message = custom.value ? 'Удалите даты вне периода контроля.' : 'Исправьте даты вне периода контроля.';
    customDateInput.value?.setCustomValidity(message);
  });

  return {
    setCustomDateInput(input) { customDateInput.value = input; },
    selectCustomDate(value) { customDate.value = value; },
    customDate, recurring, legacyRecurrence, invalidFirstDate, weekly, yearly, dayOfMonthSupported, custom, configuredDates,
    invalidCheckpointDate, duplicateDate, canAddDate, selectFrequency, selectFirstDate, selectDayOfMonth,
    selectMonthOfYear, selectDayOfWeek, addCustomDate, removeCustomDate,
  };
}
