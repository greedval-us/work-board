import { shallowRef } from 'vue';
import { notificationKey } from '../../../shared/notificationReference.js';

export function useNotificationPopup(acknowledge) {
  const popup = shallowRef(null);
  const shown = new Set();
  let writing = false;

  function retain(items) {
    if (!shown.size && !popup.value) return;
    const active = new Map(items.map(item => [notificationKey(item), item]));
    for (const key of shown) if (!active.has(key)) shown.delete(key);
    if (popup.value) {
      const remaining = popup.value.items.map(item => active.get(notificationKey(item))).filter(Boolean);
      popup.value = remaining.length ? { items: remaining } : null;
    }
  }

  function offer(items) {
    const pending = items.filter(item => item.popupPending);
    const fresh = pending.filter(item => !shown.has(notificationKey(item)));
    if (fresh.length) {
      for (const item of fresh) shown.add(notificationKey(item));
      popup.value = { items: [...(popup.value?.items ?? []), ...fresh] };
    }
    // Retry a failed receipt on the next refresh without presenting it again.
    if (pending.length && !writing) {
      writing = true;
      void acknowledge(pending, { popup: true }).finally(() => { writing = false; });
    }
  }

  function dismissPopup() { popup.value = null; }
  function reset() { dismissPopup(); shown.clear(); }

  return { popup, retain, offer, dismissPopup, reset };
}
