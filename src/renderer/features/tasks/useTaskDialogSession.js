import { onScopeDispose, shallowRef, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';

export function useTaskDialogSession({
  app, newDate, onLocalAction, onMovedDate, registerRouteLeave = onBeforeRouteLeave,
}) {
  const editing = shallowRef(null);
  const editor = shallowRef(null);

  function canOpen(generation) {
    return app.database?.ready && app.database.generation === generation && !app.databaseSwitching;
  }

  function openTask(task, generation) {
    if (canOpen(generation)) editing.value = { task, date: task.date, generation };
  }

  function newTask() {
    const generation = app.database?.generation;
    if (!canOpen(generation)) return;
    onLocalAction?.();
    editing.value = { task: null, date: newDate(), generation };
  }

  function editTask(task) {
    const generation = app.database?.generation;
    if (!canOpen(generation)) return;
    onLocalAction?.();
    openTask(task, generation);
  }

  function reset() {
    editing.value = null;
    editor.value = null;
  }

  function closeTask(date) {
    onLocalAction?.();
    reset();
    if (date) onMovedDate?.(date);
  }

  function requestClose() {
    return editor.value?.requestClose() ?? true;
  }

  registerRouteLeave(requestClose);
  onScopeDispose(app.registerUnsavedGuard(requestClose));
  watch([() => app.database?.ready, () => app.database?.generation], ([ready, generation], [, previousGeneration]) => {
    if (!ready || generation !== previousGeneration) reset();
  }, { flush: 'sync' });

  return { editing, editor, newTask, editTask, closeTask, openTask, requestClose };
}
