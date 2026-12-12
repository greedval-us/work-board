import { computed, nextTick, onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';

export function useControlEditor({ app, route, workspace, labels, confirmation }) {
  const { selected, ready, canMutate, loading, listError, opening, closeRecord, closeControl, closeSelectedControl } = workspace;
  const editor = useTemplateRef('editor');
  const resultsHeading = useTemplateRef('resultsHeading');
  const canCloseFromList = computed(() => canMutate.value && !loading.value && !listError.value && !opening.value);
  const displayedRecord = shallowRef(null);
  const displayedGeneration = shallowRef(null);
  const displayedKey = shallowRef(0);
  let surfaceVersion = 0;
  let disposed = false;
  let focusResultsAfterClosure = false;

  watch([selected, () => app.database?.generation], async ([record, generation]) => {
    const version = ++surfaceVersion;
    if (record) {
      const reuseSurface = displayedRecord.value === record && displayedGeneration.value === generation;
      displayedRecord.value = record;
      displayedGeneration.value = generation;
      if (!reuseSurface) displayedKey.value++;
      else {
        await nextTick();
        if (!disposed && version === surfaceVersion) editor.value?.enterSurface();
      }
      return;
    }
    await editor.value?.leaveSurface();
    if (!disposed && version === surfaceVersion && !selected.value) {
      displayedRecord.value = null;
      displayedGeneration.value = null;
      if (focusResultsAfterClosure) {
        focusResultsAfterClosure = false;
        await nextTick();
        if (!disposed && version === surfaceVersion) resultsHeading.value?.focus();
      }
    }
  }, { immediate: true });

  async function confirmCloseControl(record) {
    const path = route.fullPath;
    const choice = await confirmation.value.ask({ title: 'Закрыть контроль?',
      message: labels.confirmClose(record),
      primaryLabel: 'Закрыть контроль' });
    return choice === 'primary' && !disposed && route.fullPath === path;
  }

  async function closeControlFromList(record) {
    if (!canCloseFromList.value || record.closedAt) return;
    const generation = app.database?.generation;
    if (await confirmCloseControl(record) && await closeControl({ id: record.id, generation })) resultsHeading.value?.focus();
  }

  async function closeControlFromCard() {
    const record = selected.value;
    if (!record || !await confirmCloseControl(record) || selected.value !== record) return;
    focusResultsAfterClosure = true;
    if (!await closeSelectedControl()) focusResultsAfterClosure = false;
  }

  function guardDraft() {
    if (editor.value) return editor.value.requestClose();
    // Navigation can leave the selected card while its editor is still loading.
    if (selected.value) closeRecord();
    return true;
  }
  const unregisterGuard = app.registerUnsavedGuard(guardDraft);
  onBeforeRouteLeave(guardDraft);
  onBeforeUnmount(() => { disposed = true; surfaceVersion++; unregisterGuard(); });

  const canEdit = computed(() => Boolean(selected.value) && displayedGeneration.value === app.database?.generation
    && ready.value && !app.databaseSwitching);
  return { displayedRecord, displayedKey, canEdit, canCloseFromList, closeControlFromList, closeControlFromCard, requestClose: guardDraft };
}
