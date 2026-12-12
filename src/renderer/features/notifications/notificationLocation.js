import { isPlanNotification } from '../../../shared/notificationReference.js';
import { NOTIFICATION_KIND } from '../../../shared/constants/notifications.js';
import { planningLocation } from '../planning/planningLocation.js';
import { registryLocation } from '../registry/registryLocation.js';

export function notificationLocation(item, notification) {
  const query = { notification };
  if (item.kind === NOTIFICATION_KIND.CHECKPOINT || item.kind === NOTIFICATION_KIND.PLAN_CHECKPOINT) query.checkpoint = item.date;
  if (isPlanNotification(item.kind)) return planningLocation(false, { plan: item.recordId, ...query });
  if (item.kind === NOTIFICATION_KIND.TASK) return { name: 'Calendar', query: { task: item.recordId, date: item.date, ...query } };
  if (item.kind === NOTIFICATION_KIND.INSTRUCTION || item.kind === NOTIFICATION_KIND.CHECKPOINT) {
    return registryLocation(false, { instruction: item.recordId, ...query });
  }
  return null;
}
