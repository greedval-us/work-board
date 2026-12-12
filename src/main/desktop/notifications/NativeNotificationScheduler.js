import { APP_NAME } from '../../../shared/constants/runtime.js';
import { NOTIFICATION_CHECK_INTERVAL_MS as CHECK_INTERVAL_MS } from '../../../shared/constants/notifications.js';
import { localDate } from '../../../shared/dates.js';
import { notificationKey, notificationReference } from '../../../shared/notificationReference.js';
import { NativeNotificationDeliveries } from './NativeNotificationDeliveries.js';
import { NativeToast } from './NativeToast.js';
import { NotificationDeliveryAttempts } from './NotificationDeliveryAttempts.js';

const STATUS_ERRORS = {
  delivery: `Windows не удалось показать напоминание. Проверьте разрешения уведомлений для ${APP_NAME}.`,
  receipt: 'Не удалось сохранить состояние показанных уведомлений. Повторите обновление.',
  check: 'Не удалось проверить сроки в базе данных. Повторите обновление уведомлений.',
};

// Electron is supplied by the composition root; this scheduler outlives any renderer window.
export class NativeNotificationScheduler {
  #running = false;
  #checking = false;
  #interval = null;
  #scope = null;
  #lastCheck = null;
  #attempts = new NotificationDeliveryAttempts();
  #deliveries = new NativeNotificationDeliveries(this.#attempts);
  #errorKind = null;
  #wake = () => this.check();

  constructor({ database, notifications, createNotification, isSupported, onOpen,
    powerMonitor = null, logger = console, timers = globalThis, now = Date.now,
    isAppLocked = () => false, hidePreviews = () => false }) {
    Object.assign(this, { database, notifications, createNotification, isSupported, onOpen,
      powerMonitor, logger, timers, now, isAppLocked, hidePreviews });
  }

  getStatus() { return { mode: this.#running ? 'system' : 'in-app', error: STATUS_ERRORS[this.#errorKind] ?? '' }; }

  start() {
    if (this.#running) return true;
    try { if (!this.isSupported()) return false; }
    catch (error) { this.logger.error('Cannot detect native notification support.', error); return false; }
    this.#running = true;
    this.#interval = this.timers.setInterval(() => this.check(), CHECK_INTERVAL_MS);
    this.powerMonitor?.on('resume', this.#wake);
    this.powerMonitor?.on('unlock-screen', this.#wake);
    this.check();
    return true;
  }

  stop() {
    this.#running = false;
    if (this.#interval !== null) this.timers.clearInterval(this.#interval);
    this.#interval = null;
    this.powerMonitor?.removeListener('resume', this.#wake);
    this.powerMonitor?.removeListener('unlock-screen', this.#wake);
    this.#clearScope();
  }

  onAppLock() {
    this.#deliveries.hidePreviews(this.now());
    this.#lastCheck = null;
    this.check();
  }

  check() {
    if (!this.#running || this.#checking) return;
    this.#checking = true;
    try {
      const { ready, generation } = this.database.connectionState;
      if (!ready) { this.#clearScope(); return; }
      if (this.#scope && this.#scope.generation !== generation) this.#clearScope();
      const today = localDate(new Date(this.now()));
      // Sample before reading reminders so an external commit during the scan is seen next time.
      const { external, local } = this.database.changeStamp;
      const last = this.#lastCheck;
      if (last?.generation === generation && last.today === today && last.external === external && last.local === local) return;
      this.#lastCheck = null;

      const snapshot = this.notifications.list();
      if (this.#errorKind === 'check') this.#errorKind = null;
      this.database.assertGeneration(generation);
      if (this.#scope?.today !== snapshot.today) {
        this.#clearScope();
        this.#scope = { generation, today: snapshot.today };
      }
      this.#deliveries.retain(snapshot.items);
      this.#saveShownReceipts(snapshot.items, generation);
      const redacted = this.isAppLocked() || this.hidePreviews();
      const pending = this.#attempts.due(snapshot.items, this.now());
      if (pending.length) this.#show(pending, generation, snapshot.today, redacted);
      if (!this.#attempts.hasPendingWork(snapshot.items)) {
        this.#lastCheck = { generation, today, external, local };
      }
    } catch (error) {
      this.#lastCheck = null;
      this.#report('Cannot check native deadline notifications.', error, 'check');
    }
    finally { this.#checking = false; }
  }

  #show(items, generation, today, redacted) {
    const toast = new NativeToast({ createNotification: this.createNotification, timers: this.timers, logger: this.logger });
    const delivery = this.#deliveries.begin({ generation, today, items, toast, redacted }, this.now());
    toast.show(items, {
      redacted,
      onShow: () => this.#onShow(delivery),
      onClick: () => this.#onClick(delivery),
      onFailure: error => this.#fail(delivery, error),
    });
  }

  #isCurrentDelivery(delivery) {
    if (!this.#running || !this.#deliveries.has(delivery)) return false;
    const status = this.database.connectionState;
    return status.ready && status.generation === delivery.generation;
  }

  #currentItems(delivery) {
    if (!this.#isCurrentDelivery(delivery)) return [];
    const snapshot = this.notifications.list();
    this.database.assertGeneration(delivery.generation);
    if (snapshot.today !== delivery.today) return [];
    const current = new Map(snapshot.items.map(item => [notificationKey(item), item]));
    return delivery.items.map(item => current.get(notificationKey(item))).filter(Boolean);
  }

  #onShow(delivery) {
    this.#attempts.shown(delivery.items);
    try {
      if (!this.#isCurrentDelivery(delivery) || !this.notifications.recordShown(delivery.items)) {
        this.#deliveries.dispose(delivery);
        return;
      }
      this.#errorKind = null;
    } catch (error) {
      this.#report('Cannot save native notification delivery.', error, 'receipt');
    }
  }

  #saveShownReceipts(items, generation) {
    const pending = this.#attempts.receipts(items);
    if (!pending.length) return;
    try {
      this.database.assertGeneration(generation);
      this.notifications.recordShown(pending);
      if (this.#errorKind === 'receipt') this.#errorKind = null;
    } catch (error) { this.#report('Cannot save native notification delivery.', error, 'receipt'); }
  }

  #onClick(delivery) {
    if (delivery.clicked) return;
    try {
      const items = this.#currentItems(delivery).map(notificationReference);
      if (!items.length) { this.#deliveries.dispose(delivery); return; }
      delivery.clicked = true;
      this.database.assertGeneration(delivery.generation);
      const opened = this.onOpen({ generation: delivery.generation, today: delivery.today, items });
      Promise.resolve(opened).catch(error => this.logger.error('Cannot open native notification.', error));
    } catch (error) { this.logger.error('Cannot open native notification.', error); }
  }

  #fail(delivery, error) {
    if (!this.#deliveries.has(delivery)) return;
    this.#lastCheck = null;
    this.#attempts.failed(delivery.items);
    this.#report('Cannot show native deadline notification.', error);
    this.#deliveries.dispose(delivery);
  }

  #report(message, error, kind = 'delivery') {
    if (kind === 'receipt') this.#lastCheck = null;
    this.#errorKind = kind;
    this.logger.error(message, error);
  }

  #clearScope() {
    this.#deliveries.clear();
    this.#scope = null;
    this.#lastCheck = null;
    this.#errorKind = null;
  }
}
