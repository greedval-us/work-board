import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue';

const COMPACT_QUERY = '(max-width: 1079px)';

export function useSidebarNavigation(compactQuery = window.matchMedia(COMPACT_QUERY)) {
  const compact = shallowRef(compactQuery.matches);
  const collapsed = shallowRef(compact.value);
  const overlayOpen = computed(() => compact.value && !collapsed.value);
  const frameCollapsed = computed(() => compact.value || collapsed.value);
  const navigationToggle = useTemplateRef('navigationToggle');
  const sidebarFrame = useTemplateRef('sidebarFrame');
  const navigationLabel = computed(() => collapsed.value ? 'Развернуть меню' : 'Свернуть меню');

  function resizeNavigation(event) {
    compact.value = event.matches;
    collapsed.value = event.matches;
  }

  function closeNavigation(restoreFocus = false) {
    if (!overlayOpen.value) return;
    collapsed.value = true;
    if (restoreFocus) nextTick(() => navigationToggle.value?.focus());
  }

  function toggleNavigation() {
    collapsed.value = !collapsed.value;
    if (overlayOpen.value) nextTick(() => sidebarFrame.value?.querySelector('.sidebar-close')?.focus());
  }

  function containNavigationFocus(event) {
    if (!overlayOpen.value || event.defaultPrevented) return;
    const frame = sidebarFrame.value;
    const active = frame.ownerDocument.activeElement;
    const elements = [...frame.querySelectorAll('.sidebar-floating a[href],.sidebar-floating button:not([disabled])')]
      .filter(element => element.getClientRects().length);
    const first = elements[0];
    const last = elements.at(-1);
    if ((!event.shiftKey && active === last) || (event.shiftKey && active === first)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }

  function prepareNavigationLeave(element) {
    element.inert = true;
    element.setAttribute('aria-hidden', 'true');
  }

  function prepareNavigationEnter(element) {
    element.inert = false;
    element.removeAttribute('aria-hidden');
  }

  onMounted(() => compactQuery.addEventListener('change', resizeNavigation));
  onBeforeUnmount(() => compactQuery.removeEventListener('change', resizeNavigation));

  return {
    compact, collapsed, frameCollapsed, overlayOpen, navigationLabel, closeNavigation, toggleNavigation,
    containNavigationFocus, prepareNavigationEnter, prepareNavigationLeave,
  };
}
