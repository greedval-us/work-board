import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { defaultErrorMessage, ERROR_CODES } from '../../shared/errors.js';
import { AppError } from '../errors/AppError.js';
import { DATABASE_CONFIG } from './databaseConfig.js';
import { SQLITE_PRIMARY_CODE_MASK, SQLITE_RESULT } from './sqliteErrors.js';

const writeAttempt = new AsyncLocalStorage();

function isBusy(error) {
  return error?.code === 'SQLITE_BUSY'
    || (Number.isInteger(error?.errcode) && (error.errcode & SQLITE_PRIMARY_CODE_MASK) === SQLITE_RESULT.BUSY);
}

// Only the first BEGIN in a write request can be retried. Keep the original driver
// error intact, including for background work outside the IPC retry scope.
export function beginTransaction(connection, deferred) {
  const attempt = writeAttempt.getStore();
  const first = attempt && !attempt.started;
  if (first) attempt.started = true;
  try { connection.exec(deferred ? 'BEGIN' : 'BEGIN IMMEDIATE'); }
  catch (error) {
    if (first && !deferred && isBusy(error)) attempt.busy = error;
    throw error;
  }
}

function tryWrite(invoke) {
  const attempt = {};
  // Only synchronous refusal to acquire the lock qualifies. A later rejection must never replay a request.
  try { return { value: writeAttempt.run(attempt, invoke) }; }
  catch (error) {
    if (!attempt.busy || error !== attempt.busy) throw error;
    return { busy: error };
  }
}

// One queue per IPC registration. Uncontended writes still execute immediately.
export function createWriteQueue({ now = () => performance.now(), wait = delay } = {}) {
  const controller = new AbortController();
  const { signal } = controller;
  let tail;

  async function resume(invoke, deadline, busy) {
    while (!signal.aborted) {
      const remaining = deadline - now();
      if (remaining <= 0) throw busy ?? new AppError(defaultErrorMessage(ERROR_CODES.DATABASE_LOCKED), ERROR_CODES.DATABASE_LOCKED);
      if (busy) {
        try { await wait(Math.min(DATABASE_CONFIG.BUSY_RETRY_INTERVAL_MS, remaining), undefined, { signal }); }
        catch (error) { throw signal.aborted ? signal.reason : error; }
        if (signal.aborted) break;
        if (now() >= deadline) throw busy;
      }
      const result = tryWrite(invoke);
      if (!result.busy) return result.value;
      busy = result.busy;
    }
    throw signal.reason;
  }

  function run(invoke, check) {
    if (signal.aborted) throw signal.reason;
    const deadline = now() + DATABASE_CONFIG.BUSY_TIMEOUT_MS;
    let busy;
    if (tail) check?.();
    else {
      const result = tryWrite(invoke);
      if (!result.busy) return result.value;
      busy = result.busy;
    }

    // Both success and failure release the next request. The queue wait shares the lock deadline.
    const start = () => resume(invoke, deadline, busy);
    const pending = tail ? tail.then(start) : start();
    const release = () => { if (tail === next) tail = undefined; };
    const next = pending.then(release, release);
    tail = next;
    return pending;
  }

  return { run, dispose: reason => controller.abort(reason) };
}
