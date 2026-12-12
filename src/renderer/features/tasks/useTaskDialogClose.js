import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue';
import { createDialogMotion } from '../../ui/dialogMotion.js';

export function useTaskDialogClose({ dirty, busy, save, remove, moveOccurrence, validate, onClose }) {
  const dialog = useTemplateRef('dialog');
  const confirmation = useTemplateRef('confirmation');
  const errorRegion = useTemplateRef('errorRegion');
  const motion = createDialogMotion(() => dialog.value);
  const closing = shallowRef(false);
  const actionPending = shallowRef(false);
  const fieldsDisabled = computed(() => busy.value || closing.value || Boolean(confirmation.value?.closing));
  const interactionBusy = computed(() => fieldsDisabled.value || actionPending.value);
  let pendingClose;
  let resolveClose;
  let finishingClose;
  let disposed = false;

  function settleClose(value) {
    resolveClose?.(value);
    resolveClose = undefined;
    pendingClose = undefined;
  }

  function finishClose(nextDate) {
    if (finishingClose) return finishingClose;
    if (disposed || fieldsDisabled.value) return Promise.resolve(false);
    closing.value = true;
    finishingClose = Promise.all([confirmation.value.close(), motion.close()]).then(results => {
      const closed = !disposed && results.every(Boolean);
      settleClose(closed);
      if (closed) onClose(nextDate);
      return closed;
    }).finally(() => { closing.value = false; finishingClose = undefined; });
    return finishingClose;
  }

  async function cancelConfirmation() {
    if (interactionBusy.value || disposed) return false;
    const closed = await confirmation.value.close();
    settleClose(false);
    return closed;
  }

  function requestClose() {
    if (finishingClose) return finishingClose;
    if (pendingClose) return pendingClose;
    if (interactionBusy.value || disposed) return Promise.resolve(false);
    if (!dirty.value) return finishClose();
    pendingClose = new Promise(resolve => { resolveClose = resolve; });
    void confirmation.value.open('unsaved');
    return pendingClose;
  }

  function discard() {
    if (!interactionBusy.value) return finishClose();
  }

  function confirmDelete() {
    if (!interactionBusy.value && !disposed) void confirmation.value.open('delete');
  }

  async function runAndClose(operation, { validateForm = false, nextDate } = {}) {
    if (interactionBusy.value || disposed) return false;
    actionPending.value = true;
    try {
      // Close the confirmation before validation so the browser can focus an invalid field.
      if (validateForm) {
        const closed = await confirmation.value.close();
        await nextTick();
        if (disposed || !closed || !validate()) {
          settleClose(false);
          return false;
        }
      }
      if (await operation()) return await finishClose(nextDate);
      settleClose(false);
      if (disposed || !await confirmation.value.close()) return false;
      await nextTick();
      errorRegion.value?.focus();
      return false;
    } finally { actionPending.value = false; }
  }

  function beforeUnload(event) {
    if (dirty.value) { event.preventDefault(); event.returnValue = ''; }
  }

  onMounted(() => {
    void motion.open();
    globalThis.window?.addEventListener('beforeunload', beforeUnload);
  });
  onBeforeUnmount(() => {
    disposed = true;
    motion.dispose();
    settleClose(false);
    globalThis.window?.removeEventListener('beforeunload', beforeUnload);
  });

  return {
    fieldsDisabled, interactionBusy, requestClose, cancelConfirmation, discard, confirmDelete,
    saveAndClose: () => runAndClose(save, { validateForm: true }),
    moveAndClose: destination => runAndClose(() => moveOccurrence(destination), { nextDate: destination }),
    deleteAndClose: () => runAndClose(remove),
  };
}
