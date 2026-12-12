import { AppError } from '../errors/AppError.js';
import { publicError } from '../errors/publicError.js';
import { ERROR_CODES } from '../../shared/errors.js';
import { ipcFailure, ipcSuccess } from '../../shared/ipc/results.js';
import { createWriteQueue } from '../database/writeRetry.js';
import { isTransactionWrite } from './writeChannels.js';

function denied() { return new AppError('Недопустимый источник запроса.', 'PERMISSION_DENIED'); }

export function registerIpcHandlers({ ipcMain, requests, isTrusted, logger, authorize, onSuccess }) {
  const registered = [];
  const writes = createWriteQueue();
  let stopped = false;
  const unregister = () => {
    stopped = true;
    writes.dispose(denied());
    for (const channel of registered.splice(0)) ipcMain.removeHandler(channel);
  };
  try {
    for (const [channel, handler] of Object.entries(requests)) {
      ipcMain.handle(channel, async (event, ...args) => {
        try {
          // Run all guards again after each wait, including the handler's database generation check.
          const checkCaller = () => {
            if (stopped || !isTrusted(event)) throw denied();
            authorize?.(channel);
          };
          const invoke = () => { checkCaller(); return handler(...args); };
          const beforeQueue = () => { checkCaller(); handler.assertRequest?.(...args); };
          const value = await (isTransactionWrite(channel) ? writes.run(invoke, beforeQueue) : invoke());
          // A background observer must never turn a committed write into a failed IPC result.
          try { onSuccess?.(channel); }
          catch (error) { logger.error('IPC completion observer failed', { channel }, error); }
          return ipcSuccess(value);
        }
        catch (error) {
          const failure = publicError(error);
          if (failure.code !== ERROR_CODES.APPLICATION_LOCKED) logger.error('IPC request failed', { channel, code: failure.code }, error);
          return ipcFailure(failure);
        }
      });
      registered.push(channel);
    }
  } catch (error) {
    unregister();
    throw error;
  }
  return unregister;
}
