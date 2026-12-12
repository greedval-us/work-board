import { isPlanNotification, notificationKey, parseNotificationOccurrence } from '../../shared/notificationReference.js';

function preservedReceipts(previous, today, planningEnabled) {
  // A hidden plan can reappear on the same day with its existing receipts.
  const receipts = new Map();
  if (!planningEnabled) {
    for (const [key, receipt] of previous) {
      if (isPlanNotification(receipt.id.split(':', 1)[0]) && parseNotificationOccurrence(receipt.occurrence)?.today === today) {
        receipts.set(key, receipt);
      }
    }
  }
  return receipts;
}

export function mergeNotificationReceipts({ today, planningEnabled, items: candidates }, previous, { items, read, popup }) {
  const requested = new Set(items.map(notificationKey));
  const receipts = preservedReceipts(previous, today, planningEnabled);
  let matched = false;
  let newlyShown = false;
  for (const item of candidates) {
    const key = notificationKey(item);
    const saved = previous.get(key);
    if (!requested.has(key)) {
      if (saved) receipts.set(key, saved);
      continue;
    }
    matched = true;
    if (popup && !saved?.popup) newlyShown = true;
    const isRead = Boolean(saved?.read || read);
    const isShown = Boolean(saved?.popup || popup);
    if (isRead || isShown) receipts.set(key, { id: item.id, occurrence: item.occurrence, read: isRead, popup: isShown });
  }
  return { receipts, matched, newlyShown };
}
