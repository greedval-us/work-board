import { isPlanNotification, parseNotificationOccurrence } from '../../shared/notificationReference.js';

export function mergeNotificationReceipts({ today, planningEnabled, items: candidates }, previous, { items, read, popup }) {
  const requested = new Map(items.map(item => [item.id, item.occurrence]));
  // A hidden plan can reappear on the same day with its existing receipts.
  const receipts = planningEnabled ? new Map() : new Map([...previous].filter(([id, receipt]) =>
    isPlanNotification(id.split(':', 1)[0]) && parseNotificationOccurrence(receipt.occurrence)?.today === today));
  let matched = false;
  let newlyShown = false;
  for (const item of candidates) {
    const saved = previous.get(item.id);
    const receipt = saved?.occurrence === item.occurrence
      ? { ...saved } : { id: item.id, occurrence: item.occurrence, read: false, popup: false };
    if (requested.get(item.id) === item.occurrence) {
      matched = true;
      if (read) receipt.read = true;
      if (popup && !receipt.popup) {
        receipt.popup = true;
        newlyShown = true;
      }
    }
    if (receipt.read || receipt.popup) receipts.set(item.id, receipt);
  }
  return { receipts, matched, newlyShown };
}
