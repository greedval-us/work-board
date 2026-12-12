import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import { localDate } from '../../../shared/dates.js';
import { useAppStore } from '../../app/appStore.js';
import { errorMessage } from '../../infrastructure/errorMessage.js';
import { createRequestChannel } from '../../infrastructure/requestScope.js';
import { useDayClock } from '../../ui/useDayClock.js';
import { taskService } from './TaskService.js';
import { useTaskActions } from './taskStore.js';
import { useTaskDialogSession } from './useTaskDialogSession.js';

const EMPTY_PAGE = { items: [], total: 0, page: 1, pageCount: 1, hasSeries: false };

export function useTaskWorkspace({
  app = useAppStore(), taskStore, service = taskService,
  now = () => new Date(), trackDate = true, registerRouteLeave,
} = {}) {
  const taskActions = useTaskActions(taskStore);
  const ready = computed(() => Boolean(app.database?.ready));
  const generation = computed(() => app.database?.generation);
  const today = shallowRef(localDate(now()));
  const month = shallowRef('');
  const status = shallowRef('all');
  const query = computed(() => ({
    status: status.value, ...(month.value ? { month: month.value } : { agendaDate: today.value }),
  }));
  const result = shallowRef(EMPTY_PAGE);
  let requestedPage = EMPTY_PAGE.page;
  let deferred = false;
  const tasks = computed(() => result.value.items);
  const loading = shallowRef(false);
  const error = shallowRef('');
  const requests = createRequestChannel();
  const { editing, editor, newTask, editTask, closeTask } = useTaskDialogSession({
    app, registerRouteLeave,
    newDate: () => month.value && month.value !== today.value.slice(0, 7) ? `${month.value}-01` : today.value,
    onMovedDate(date) { if (month.value) month.value = date.slice(0, 7); },
  });

  function canUseDatabase() { return ready.value && !app.databaseSwitching; }
  function requestKey(page) { return JSON.stringify([generation.value, app.revision, query.value, page]); }
  function refresh() { return loadPage(requestedPage); }

  async function loadPage(page) {
    if (!canUseDatabase()) return;
    requestedPage = page;
    deferred = Boolean(app.workspaceLocked);
    if (deferred) return;
    const payload = { generation: generation.value, ...query.value, page };
    const key = requestKey(page);
    const ticket = requests.issue(key);
    const matches = () => canUseDatabase() && key === requestKey(page);
    const current = () => ticket.isCurrent() && matches();
    loading.value = true;
    error.value = '';
    try {
      return await requests.run(key, async accepts => {
        if (!accepts() || !matches()) return;
        const response = await service.listTasks(payload);
        if (accepts() && matches()) {
          requestedPage = response.page;
          result.value = response;
        }
        return response;
      });
    } catch (cause) {
      if (current()) {
        // A row supplies the whole editor draft, so a failed reload must retire old rows.
        result.value = { ...EMPTY_PAGE, page };
        error.value = errorMessage(cause, 'Не удалось загрузить задачи.');
      }
    } finally {
      if (current()) loading.value = false;
    }
  }

  function resetList() {
    requests.invalidate();
    deferred = false;
    requestedPage = EMPTY_PAGE.page;
    result.value = EMPTY_PAGE;
    loading.value = false;
    error.value = '';
  }

  watch(() => app.workspaceLocked, locked => {
    if (!locked) {
      // Updating the agenda date can itself start the pending read.
      today.value = localDate(now());
      if (deferred) void refresh();
    } else if (loading.value) {
      requests.invalidate();
      loading.value = false;
      deferred = true;
    }
  }, { flush: 'sync' });

  watch([ready, generation, () => app.databaseSwitching, query, () => app.revision], (state, previous) => {
    const [available, source, switching, selection] = state;
    const [wasAvailable, previousSource, wasSwitching, previousSelection] = previous;
    if (available !== wasAvailable || source !== previousSource || switching !== wasSwitching || selection !== previousSelection) resetList();
    if (available && !switching) void refresh();
  }, { immediate: true, flush: 'sync' });

  onScopeDispose(() => requests.dispose());
  useDayClock(date => { today.value = localDate(date); }, { now, trackDate });

  return {
    ...taskActions, ready, generation, tasks, loading, error, today, month, status, result, editing, editor,
    refresh, loadPage, newTask, editTask, closeTask,
  };
}
