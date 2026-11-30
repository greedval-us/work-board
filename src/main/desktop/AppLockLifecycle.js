const LOCK_CHECK_INTERVAL_MS = 1_000;

export class AppLockLifecycle {
  #enabled;
  #interval = null;
  #stopped = false;

  constructor({ initialStatus, getStatus, onAppLock, publishStatus,
    hideLegacyNotificationPreviews = false, logger = console, timers = globalThis }) {
    Object.assign(this, { getStatus, onAppLock, publishStatus, hideLegacyNotificationPreviews, logger, timers });
    this.#enabled = initialStatus.enabled;
    this.#updateTimer(initialStatus);
  }

  handleStatusChanged(status) {
    if (this.#stopped) return;
    this.#updateTimer(status);
    const justEnabled = status.enabled && !this.#enabled;
    this.#enabled = status.enabled;
    if (status.locked || (justEnabled && this.hideLegacyNotificationPreviews)) this.onAppLock?.();
    try { this.publishStatus?.(status); }
    catch (error) { this.logger.error('Cannot publish application lock status.', error); }
  }

  shouldHideNotificationPreviews() {
    return this.hideLegacyNotificationPreviews && this.getStatus().enabled;
  }

  hasPendingNotifications({ database, notifications }) {
    if (!this.getStatus().locked || !database.connectionState.ready) return false;
    const delivery = notifications.getDeliveryStatus();
    if (delivery?.mode === 'system' && !delivery.error) return false;
    return notifications.list().items.some(item => item.popupPending);
  }

  #updateTimer({ enabled, locked }) {
    if (!enabled || locked) {
      this.#clearTimer();
    } else if (this.#interval === null) {
      this.#interval = this.timers.setInterval(() => {
        if (!this.#stopped) this.getStatus();
      }, LOCK_CHECK_INTERVAL_MS);
    }
  }

  #clearTimer() {
    if (this.#interval === null) return;
    const interval = this.#interval;
    this.#interval = null;
    this.timers.clearInterval(interval);
  }

  shutdown() {
    this.#stopped = true;
    this.#clearTimer();
  }
}
