import { notificationKey, notificationReference } from '../../../shared/notificationReference.js';

const MAX_RETAINED_NOTIFICATIONS = 32;

// A hidden banner can still be clicked in the Windows notification center.
export class NativeNotificationDeliveries {
  #active = new Set();

  constructor(attempts) { this.attempts = attempts; }

  begin({ toast, generation, today, redacted, items }, now) {
    const delivery = { toast, generation, today, redacted, items: items.map(notificationReference), clicked: false };
    this.attempts.begin(items, now);
    this.#active.add(delivery);
    if (this.#active.size > MAX_RETAINED_NOTIFICATIONS) this.dispose(this.#active.values().next().value);
    return delivery;
  }

  has(delivery) { return this.#active.has(delivery); }

  retain(items) {
    const keys = new Set(items.map(notificationKey));
    this.attempts.retain(keys);
    for (const delivery of this.#active) {
      if (delivery.items.some(item => !keys.has(notificationKey(item)))) this.dispose(delivery);
    }
  }

  hidePreviews(replaceAt) {
    for (const delivery of this.#active) {
      if (!delivery.redacted) this.dispose(delivery, replaceAt);
    }
  }

  dispose(delivery, replaceAt) {
    if (!this.#active.delete(delivery)) return;
    this.attempts.release(delivery.items, replaceAt);
    delivery.toast.dispose();
  }

  clear() {
    for (const delivery of this.#active) this.dispose(delivery);
    this.attempts.clear();
  }
}
