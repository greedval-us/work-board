export const APP_LOCK_TIMEOUT_LABELS = Object.freeze({ 5: '5 минут', 60: '1 час', 180: '3 часа' });
export const APP_LOCK_TIMEOUT_MINUTES = Object.freeze(Object.keys(APP_LOCK_TIMEOUT_LABELS).map(Number));
export const DEFAULT_APP_LOCK_TIMEOUT_MINUTES = APP_LOCK_TIMEOUT_MINUTES[0];
export const APP_LOCK_PASSWORD_MAX_LENGTH = 128;
