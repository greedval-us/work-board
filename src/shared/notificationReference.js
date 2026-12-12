import { isDate } from './dates.js';
import { NOTIFICATION_KIND } from './constants/notifications.js';

// Persisted in notification receipts and shared between main and renderer.
const OCCURRENCE_SEPARATOR = ':';

export function notificationOccurrence(date, today) {
  return `${date}${OCCURRENCE_SEPARATOR}${today}`;
}

export function parseNotificationOccurrence(value) {
  if (typeof value !== 'string') return null;
  const [date, today, extra] = value.split(OCCURRENCE_SEPARATOR, 3);
  return extra === undefined && isDate(date) && isDate(today) ? { date, today } : null;
}

export function notificationReference({ id, occurrence }) {
  return { id, occurrence };
}

export function notificationKey({ id, occurrence }) {
  // Length-prefix the variable part since IDs and occurrences both contain colons.
  return `${id.length}:${id}${occurrence}`;
}

export function isPlanNotification(kind) {
  return kind === NOTIFICATION_KIND.PLAN || kind === NOTIFICATION_KIND.PLAN_CHECKPOINT;
}

export function notificationTitle(item) {
  return item.planItem ? `${item.title} · ${item.planItem}` : item.title;
}
