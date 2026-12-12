import { nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue';

const TOOLTIP_CLOSE_DELAY_MS = 180;

export function useYearTooltip(props, eventsByDate, emit) {
  const tooltip = useTemplateRef('tooltip');
  const selected = shallowRef(null);
  let pinned = false;
  let insideTooltip = false;
  let closeTimer;
  let pointerPosition;
  let dismissedHover;

  function close() {
    clearTimeout(closeTimer);
    selected.value = null;
    pinned = false;
    insideTooltip = false;
    dismissedHover = null;
  }

  function trackPointer(event) {
    if (event.pointerType === 'touch') return;
    pointerPosition = { x: event.clientX, y: event.clientY };
    if (dismissedHover && (dismissedHover.x !== event.clientX || dismissedHover.y !== event.clientY)) dismissedHover = null;
  }

  function show(event, date) {
    if (event.type === 'pointerenter') {
      trackPointer(event);
      if (dismissedHover?.anchor === event.currentTarget || tooltip.value?.contains(document.activeElement)) return;
    }
    dismissedHover = null;
    clearTimeout(closeTimer);
    if (selected.value?.date !== date) {
      pinned = false;
      selected.value = { date, anchor: event.currentTarget };
    }
  }

  function closePanel(restoreFocus = false) {
    const anchor = selected.value?.anchor;
    if (restoreFocus && anchor?.isConnected) anchor.focus({ preventScroll: true });
    close();
    // Native dialog closure can queue pointerenter after focus restoration and
    // Escape. Keep that stationary entry from reopening the dismissed date.
    if (anchor && pointerPosition) dismissedHover = { anchor, ...pointerPosition };
  }

  function openRecord(id, checkpoint) {
    closePanel(true);
    emit('open-record', id, checkpoint);
  }

  async function toggle(event, date) {
    if (event.detail !== 0 && pinned && selected.value?.date === date) { close(); return; }
    show(event, date);
    pinned = true;
    if (event.detail === 0) { await nextTick(); tooltip.value?.focusFirst(); }
  }

  function triggerKeydown(event) {
    if (event.currentTarget !== selected.value?.anchor) return;
    if (event.key === 'Tab' && !event.shiftKey && tooltip.value?.focusFirst()) {
      event.preventDefault();
      return;
    }
    tooltip.value?.scrollByKey(event);
  }

  function deferClose() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (selected.value && !pinned && !insideTooltip && selected.value.anchor !== document.activeElement && !tooltip.value?.contains(document.activeElement)) close();
    }, TOOLTIP_CLOSE_DELAY_MS);
  }

  function blur(event) {
    if (selected.value?.anchor !== event.currentTarget || tooltip.value?.contains(event.relatedTarget)) return;
    pinned = false;
    deferClose();
  }

  function hoverTooltip(entered) {
    insideTooltip = entered;
    if (entered) clearTimeout(closeTimer);
    else deferClose();
  }

  watch(() => [props.year, props.loading, props.error], close);
  watch(eventsByDate, groups => { if (selected.value && !groups.has(selected.value.date)) close(); });
  onMounted(() => document.addEventListener('pointermove', trackPointer, true));
  onBeforeUnmount(() => {
    document.removeEventListener('pointermove', trackPointer, true);
    close();
  });

  return { selected, show, blur, toggle, deferClose, hoverTooltip, triggerKeydown, closePanel, openRecord };
}
