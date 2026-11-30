import { APP_LOCK_PASSWORD_MAX_LENGTH, APP_LOCK_TIMEOUT_MINUTES } from '../../shared/appLock.js';
import { ERROR_CODES, ValidationError, defaultErrorMessage } from '../../shared/errors.js';
import { AppError } from '../errors/AppError.js';
import { AppLockConfigurationStore } from '../files/AppLockConfigurationStore.js';
import { appLockCredentialVerifier } from '../security/AppLockCredentialVerifier.js';

const MINUTE_MS = 60_000;
const FAILED_ATTEMPT_LIMIT = 5;
const RETRY_DELAY_MS = 30_000;

function validatePassword(password, message) {
  if (typeof password !== 'string' || password.length > APP_LOCK_PASSWORD_MAX_LENGTH || !password.trim()) {
    throw new ValidationError(message);
  }
}

export class AppLockService {
  #configuration;
  #locked;
  #lastActivity = 0;
  #failedAttempts = 0;
  #retryAt = 0;
  #verifying = false;

  constructor({ filePath, configurationStore = new AppLockConfigurationStore(filePath),
    verifier = appLockCredentialVerifier, now = Date.now, onStatusChanged = () => {} }) {
    Object.assign(this, { configurationStore, verifier, now, onStatusChanged });
    this.#configuration = configurationStore.load();
    this.#locked = this.#configuration.credential !== null;
  }

  #status() {
    return { enabled: this.#configuration.credential !== null, locked: this.#locked, timeoutMinutes: this.#configuration.timeoutMinutes };
  }

  #publishStatus() {
    const status = this.#status();
    this.onStatusChanged(status);
    return status;
  }

  getStatus() {
    if (this.#configuration.credential && !this.#locked
      && this.now() - this.#lastActivity >= this.#configuration.timeoutMinutes * MINUTE_MS) return this.lock();
    return this.#status();
  }

  recordActivity() {
    const status = this.getStatus();
    if (status.enabled && !status.locked) this.#lastActivity = this.now();
    return status;
  }

  lock() {
    if (this.#locked || !this.#configuration.credential) return this.#status();
    this.#locked = true;
    return this.#publishStatus();
  }

  assertUnlocked() {
    if (this.getStatus().locked) {
      throw new AppError(defaultErrorMessage(ERROR_CODES.APPLICATION_LOCKED), ERROR_CODES.APPLICATION_LOCKED);
    }
  }

  async #credentialOperation(operation) {
    if (this.#verifying) throw new AppError('Дождитесь завершения проверки пароля.');
    this.#verifying = true;
    try { return await operation(); }
    finally { this.#verifying = false; }
  }

  #assertCanVerify() {
    const retryAfter = this.#retryAt - this.now();
    if (retryAfter > 0) {
      throw new AppError(`Слишком много попыток. Повторите через ${Math.ceil(retryAfter / 1000)} сек.`, ERROR_CODES.PERMISSION_DENIED);
    }
  }

  async #verifyPassword(password) {
    validatePassword(password, 'Введите пароль.');
    this.#assertCanVerify();
    if (await this.verifier.verify(password, this.#configuration.credential)) {
      this.#failedAttempts = 0;
      this.#retryAt = 0;
      return;
    }
    this.#failedAttempts++;
    if (this.#failedAttempts >= FAILED_ATTEMPT_LIMIT) {
      this.#failedAttempts = 0;
      this.#retryAt = this.now() + RETRY_DELAY_MS;
      this.#assertCanVerify();
    }
    throw new AppError('Неверный пароль.', ERROR_CODES.PERMISSION_DENIED);
  }

  async configure(payload) {
    const { currentPassword, password, timeoutMinutes } = payload ?? {};
    this.assertUnlocked();
    if (!APP_LOCK_TIMEOUT_MINUTES.includes(timeoutMinutes)) throw new ValidationError('Выберите время автоблокировки из списка.');
    const existing = this.#configuration.credential;
    if (!existing || (password !== undefined && password !== '')) {
      validatePassword(password, `Введите пароль длиной до ${APP_LOCK_PASSWORD_MAX_LENGTH} символов.`);
    }
    return this.#credentialOperation(async () => {
      if (existing) await this.#verifyPassword(currentPassword);
      let credential = existing;
      if (password !== undefined) credential = password === '' ? null : await this.verifier.create(password);
      const configuration = { timeoutMinutes, credential };
      await this.configurationStore.save(configuration, { assertUnlocked: () => this.assertUnlocked() });
      this.#configuration = configuration;
      this.#lastActivity = this.now();
      return this.#publishStatus();
    });
  }

  async unlock(payload) {
    const status = this.getStatus();
    if (!status.locked) return status;
    return this.#credentialOperation(async () => {
      await this.#verifyPassword(payload?.password);
      this.#lastActivity = this.now();
      this.#locked = false;
      return this.#publishStatus();
    });
  }
}
