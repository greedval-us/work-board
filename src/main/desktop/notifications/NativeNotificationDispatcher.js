import { notificationKey } from '../../../shared/notificationReference.js';
import { NativeNotificationDeliveries } from './NativeNotificationDeliveries.js';
import { NotificationDeliveryAttempts } from './NotificationDeliveryAttempts.js';

// Owns the native toasts for one database and day, including late OS callbacks.
export class NativeNotificationDispatcher {
  #attempts = new NotificationDeliveryAttempts();
  #deliveries = new NativeNotificationDeliveries(this.#attempts);

  constructor({ database, notifications, onOpen, logger, now, createToast, invalidate }) {
    Object.assign(this, { database, notifications, onOpen, logger, now, createToast, invalidate });
  }

  get errorKind() { return this.#attempts.errorKind; }

  hidePreviews() { this.#deliveries.hidePreviews(this.now()); }

  clear() {
    this.#deliveries.clear();
  }

  dispatch({ items, today }, generation, redacted) {
    this.#deliveries.retain(items);
    this.#saveShownReceipts(items, generation);
    const pending = this.#attempts.due(items, this.now());
    if (pending.length) this.#show(pending, generation, today, redacted);
    return this.#attempts.hasPendingWork(items);
  }

  #show(items, generation, today, redacted) {
    const toast = this.createToast();
    const delivery = this.#deliveries.begin({ generation, today, items, toast, redacted }, this.now());
    toast.show(items, {
      redacted,
      onShow: () => this.#onShow(delivery),
      onClick: () => this.#onClick(delivery),
      onFailure: error => this.#fail(delivery, error),
    });
  }

  #isCurrentDelivery(delivery) {
    if (!this.#deliveries.has(delivery)) return false;
    const status = this.database.connectionState;
    return status.ready && status.generation === delivery.generation;
  }

  #currentItems(delivery) {
    if (!this.#isCurrentDelivery(delivery)) return [];
    const snapshot = this.notifications.list();
    this.database.assertGeneration(delivery.generation);
    if (snapshot.today !== delivery.today) return [];
    const current = new Set(snapshot.items.map(notificationKey));
    return delivery.items.filter(item => current.has(notificationKey(item)));
  }

  #onShow(delivery) {
    this.#attempts.setError(delivery.items, null);
    this.#attempts.shown(delivery.items);
    try {
      if (!this.#isCurrentDelivery(delivery) || !this.notifications.recordShown(delivery.items)) {
        this.#deliveries.dispose(delivery);
        return;
      }
    } catch (error) {
      this.#report(delivery.items, 'Cannot save native notification delivery.', error, 'receipt');
    }
  }

  #saveShownReceipts(items, generation) {
    const pending = this.#attempts.receipts(items);
    if (!pending.length) return;
    try {
      this.database.assertGeneration(generation);
      this.notifications.recordShown(pending);
      this.#attempts.setError(pending, null);
    } catch (error) { this.#report(pending, 'Cannot save native notification delivery.', error, 'receipt'); }
  }

  #onClick(delivery) {
    if (delivery.clicked) return;
    try {
      const items = this.#currentItems(delivery);
      if (!items.length) { this.#deliveries.dispose(delivery); return; }
      delivery.clicked = true;
      this.database.assertGeneration(delivery.generation);
      const opened = this.onOpen({ generation: delivery.generation, today: delivery.today, items });
      Promise.resolve(opened).catch(error => this.logger.error('Cannot open native notification.', error));
    } catch (error) { this.logger.error('Cannot open native notification.', error); }
  }

  #fail(delivery, error) {
    if (!this.#deliveries.has(delivery)) return;
    this.#attempts.failed(delivery.items);
    this.#report(delivery.items, 'Cannot show native deadline notification.', error);
    this.#deliveries.dispose(delivery);
  }

  #report(items, message, error, kind = 'delivery') {
    this.invalidate();
    this.#attempts.setError(items, kind);
    this.logger.error(message, error);
  }
}
