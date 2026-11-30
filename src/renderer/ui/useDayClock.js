import { onBeforeUnmount, onMounted, onScopeDispose } from 'vue';
import { millisecondsUntilTomorrow } from './calendarDates.js';

// Date values stay with the caller; this scope owns only its local-day lifecycle.
export function useDayClock(updateDay, {
  now = () => new Date(), trackDate = true, startOnMount = false, visibility = false, midnightGraceMs,
} = {}) {
  const focusTarget = globalThis.window;
  const visibilityTarget = visibility ? globalThis.document : undefined;
  let timer;

  function refresh() { updateDay(now()); }

  function schedule() {
    clearTimeout(timer);
    const date = now();
    updateDay(date);
    timer = setTimeout(schedule, millisecondsUntilTomorrow(date, midnightGraceMs));
  }

  function start() {
    if (!trackDate) return;
    schedule();
    focusTarget?.addEventListener?.('focus', schedule);
    visibilityTarget?.addEventListener?.('visibilitychange', schedule);
  }

  function stop() {
    clearTimeout(timer);
    focusTarget?.removeEventListener?.('focus', schedule);
    visibilityTarget?.removeEventListener?.('visibilitychange', schedule);
  }

  if (startOnMount) {
    onMounted(start);
    onBeforeUnmount(stop);
  } else {
    start();
    onScopeDispose(stop);
  }

  // Manual refresh does not enable tracking or move an already scheduled timer.
  return { refresh };
}
