import { APP_NAME } from '../../../shared/constants/runtime.js';
import { NOTIFICATION_CHECK_INTERVAL_MS as CHECK_INTERVAL_MS } from '../../../shared/constants/notifications.js';
import { localDate } from '../../../shared/dates.js';
import { NativeNotificationDispatcher } from './NativeNotificationDispatcher.js';
import { NativeToast } from './NativeToast.js';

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
  #queuedCheck = null;
  #scope = null;
  #lastCheck = null;
  #dispatcher;
  #checkFailed = false;
  #wake = () => this.check();

  constructor({ database, notifications, createNotification, isSupported, onOpen,
    powerMonitor = null, logger = console, timers = globalThis, now = Date.now,
    isAppLocked = () => false, hidePreviews = () => false }) {
    Object.assign(this, { database, notifications, createNotification, isSupported,
      powerMonitor, logger, timers, now, isAppLocked, hidePreviews });
    this.#dispatcher = new NativeNotificationDispatcher({
      database, notifications, onOpen, logger, now,
      createToast: () => new NativeToast({ createNotification: this.createNotification, timers, logger }),
      invalidate: () => { this.#lastCheck = null; },
    });
  }

  getStatus() {
    const error = this.#checkFailed ? STATUS_ERRORS.check : STATUS_ERRORS[this.#dispatcher.errorKind] ?? '';
    return { mode: this.#running ? 'system' : 'in-app', error };
  }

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
    this.#cancelQueuedCheck();
    if (this.#interval !== null) this.timers.clearInterval(this.#interval);
    this.#interval = null;
    this.powerMonitor?.removeListener('resume', this.#wake);
    this.powerMonitor?.removeListener('unlock-screen', this.#wake);
    this.#clearScope();
  }

  onAppLock() {
    this.#dispatcher.hidePreviews();
    this.#lastCheck = null;
    this.check();
  }

  // Let IPC return the committed write first. A burst of writes needs one fresh scan.
  requestCheck() {
    if (!this.#running || this.#queuedCheck !== null) return;
    this.#queuedCheck = this.timers.setTimeout(() => this.check(), 0);
  }

  #cancelQueuedCheck() {
    if (this.#queuedCheck !== null) this.timers.clearTimeout(this.#queuedCheck);
    this.#queuedCheck = null;
  }

  #unchanged({ generation, today, external, local }) {
    const last = this.#lastCheck;
    return last?.generation === generation && last.today === today && last.external === external && last.local === local;
  }

  check() {
    this.#cancelQueuedCheck();
    if (!this.#running || this.#checking) return;
    this.#checking = true;
    try {
      const { ready, generation } = this.database.connectionState;
      if (!ready) { this.#clearScope(); return; }
      if (this.#scope && this.#scope.generation !== generation) this.#clearScope();
      const today = localDate(new Date(this.now()));
      // Sample before reading reminders so an external commit during the scan is seen next time.
      const { external, local } = this.database.changeStamp;
      const stamp = { generation, today, external, local };
      if (this.#unchanged(stamp)) return;
      this.#lastCheck = null;

      const snapshot = this.notifications.list();
      this.#checkFailed = false;
      this.database.assertGeneration(generation);
      if (this.#scope?.today !== snapshot.today) {
        this.#clearScope();
        this.#scope = { generation, today: snapshot.today };
      }
      const redacted = this.isAppLocked() || this.hidePreviews();
      const pending = this.#dispatcher.dispatch(snapshot, generation, redacted);
      if (!pending) this.#lastCheck = stamp;
    } catch (error) {
      this.#lastCheck = null;
      this.#checkFailed = true;
      this.logger.error('Cannot check native deadline notifications.', error);
    }
    finally { this.#checking = false; }
  }

  #clearScope() {
    this.#dispatcher.clear();
    this.#scope = null;
    this.#lastCheck = null;
    this.#checkFailed = false;
  }
}
