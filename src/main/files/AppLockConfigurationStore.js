import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { APP_LOCK_TIMEOUT_MINUTES, DEFAULT_APP_LOCK_TIMEOUT_MINUTES } from '../../shared/appLock.js';
import { isAppLockCredential } from '../security/AppLockCredentialVerifier.js';
import { writeAtomicFile } from './atomicFile.js';

const VERSION = 1;

export class AppLockConfigurationStore {
  constructor(filePath) { this.filePath = filePath; }

  load() {
    let content;
    try { content = readFileSync(this.filePath, 'utf8'); }
    catch (error) {
      if (error.code === 'ENOENT') return { timeoutMinutes: DEFAULT_APP_LOCK_TIMEOUT_MINUTES, credential: null };
      throw error;
    }
    let saved;
    try { saved = JSON.parse(content); }
    catch { throw new Error('Не удалось прочитать настройки блокировки приложения.'); }
    if (saved?.version !== VERSION || !APP_LOCK_TIMEOUT_MINUTES.includes(saved.timeoutMinutes)
      || !(saved.credential === null || isAppLockCredential(saved.credential))) {
      throw new Error('Некорректные настройки блокировки приложения.');
    }
    return { timeoutMinutes: saved.timeoutMinutes, credential: saved.credential };
  }

  async save({ timeoutMinutes, credential }, { assertUnlocked }) {
    const configuration = { version: VERSION, timeoutMinutes, credential };
    await mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    await writeAtomicFile(this.filePath, JSON.stringify(configuration), { assertCurrent: assertUnlocked, mode: 0o600 });
  }
}
