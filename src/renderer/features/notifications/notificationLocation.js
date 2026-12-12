import { isPlanNotification } from '../../../shared/notificationReference.js';
import { planningLocation } from '../planning/planningLocation.js';
import { registryLocation } from '../registry/registryLocation.js';

export function notificationLocation(item, notification) {
  const query = { notification };
  if (item.kind === 'checkpoint' || item.kind === 'planCheckpoint') query.checkpoint = item.date;
  if (isPlanNotification(item.kind)) return planningLocation(false, { plan: item.recordId, ...query });
  if (item.kind === 'task') return { name: 'Calendar', query: { task: item.recordId, date: item.date, ...query } };
  return registryLocation(false, { instruction: item.recordId, ...query });
}
