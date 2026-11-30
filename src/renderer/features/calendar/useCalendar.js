import { storeToRefs } from 'pinia';
import { computed, onScopeDispose, shallowRef } from 'vue';
import { localDate } from '../../../shared/registry.js';
import { buildMonthGrid } from '../../ui/calendarDates.js';
import { useDayClock } from '../../ui/useDayClock.js';
import { useTaskActions } from '../tasks/taskStore.js';
import { useCalendarStore } from './calendarStore.js';

export function useCalendar({ store = useCalendarStore(), taskStore, now = () => new Date(), trackDate = true } = {}) {
  const taskActions = useTaskActions(taskStore);
  const state = storeToRefs(store);
  const today = shallowRef(localDate(now()));
  const grid = computed(() => {
    const counts = new Map(state.monthDays.value.map((day) => [day.date, day]));
    return buildMonthGrid(state.month.value).map((day) => ({
      controls: 0, tasks: 0, completedControls: 0, completedTasks: 0, checkpoints: 0, completedCheckpoints: 0,
      ...counts.get(day.date), ...day,
    }));
  });

  function goToday() { refreshToday(); store.selectDate(today.value); }
  const release = store.acquire();
  onScopeDispose(release);
  const { refresh: refreshToday } = useDayClock(date => { today.value = localDate(date); }, { now, trackDate });

  return {
    ...state, ...taskActions, today, grid, goToday, refreshToday,
    fetchMonth: store.fetchMonth, fetchDay: store.fetchDay, refresh: store.refresh,
    selectDate: store.selectDate, changeMonth: store.changeMonth,
  };
}
