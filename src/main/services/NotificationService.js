import { localDate, validateDate } from '../../shared/dates.js';
import { buildDeadlineNotifications, deadlineNotificationHorizon } from '../../shared/deadlineNotifications.js';
import { notificationKey, parseNotificationOccurrence } from '../../shared/notificationReference.js';
import { validateRecord } from '../../shared/validation.js';
import { ValidationError } from '../../shared/errors.js';

function validateAcknowledgement(value) {
  const request = validateRecord(value, 'Подтверждение уведомлений');
  if (!Array.isArray(request.items)) throw new ValidationError('Укажите список уведомлений.');
  for (const field of ['read', 'popup']) {
    if (request[field] !== undefined && typeof request[field] !== 'boolean') {
      throw new ValidationError('Отметка уведомления: укажите да или нет.');
    }
  }
  const items = request.items.map(value => {
    const { id, occurrence } = validateRecord(value, 'Уведомление');
    if (typeof id !== 'string' || !id.trim() || id.length > 512) throw new ValidationError('Некорректный идентификатор уведомления.');
    if (!parseNotificationOccurrence(occurrence)) throw new ValidationError('Некорректная дата уведомления.');
    return { id, occurrence };
  });
  return { items, read: request.read, popup: request.popup };
}

export class NotificationService {
  constructor({ instructions, tasks, plans, isPlanningEnabled = () => false, repository, today = localDate, getDeliveryStatus }) {
    Object.assign(this, { instructions, tasks, plans, isPlanningEnabled, repository, today, getDeliveryStatus });
  }

  list() {
    const { candidates, receipts } = this.#current();
    return this.#snapshot(candidates, receipts);
  }

  #current() {
    const today = validateDate(this.today());
    return this.repository.list(today, () => this.#candidates(today));
  }

  #candidates(today) {
    const planningEnabled = this.isPlanningEnabled();
    const horizon = deadlineNotificationHorizon(today);
    const instructions = this.instructions.notificationCandidates(horizon);
    const plans = planningEnabled ? this.plans.notificationCandidates(horizon) : null;
    const items = buildDeadlineNotifications({
      instructions: instructions.deadlines, scheduledInstructions: instructions.schedules,
      plans: plans?.deadlines, scheduledPlans: plans?.schedules,
      tasks: [...this.tasks.occurrences({ from: today, to: horizon }), ...this.tasks.overdueBefore(today)], today,
    });
    return { today, planningEnabled, items };
  }

  #snapshot({ today, items }, receipts) {
    return { today, ...(this.getDeliveryStatus ? { delivery: this.getDeliveryStatus() } : {}), items: items.map(item => {
      const receipt = receipts.get(notificationKey(item));
      return { ...item, unread: !receipt?.read, popupPending: !receipt?.popup };
    }) };
  }

  acknowledge(value) {
    const request = validateAcknowledgement(value);
    const { candidates, receipts } = this.repository.acknowledge(() => this.#current(), request);
    if (this.today() !== candidates.today) return this.list();
    return this.#snapshot(candidates, receipts);
  }

  recordShown(items) {
    const result = this.repository.acknowledge(() => this.#current(), { items, popup: true }, { onlyPendingPopups: true });
    return result.matched;
  }
}
