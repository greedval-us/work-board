import { defaultErrorMessage } from '../errors.js';

/** @typedef {keyof typeof import('../errors.js').ERROR_CODES} ErrorCode */
/** @typedef {{code: ErrorCode, message: string}} PublicError */
/**
 * @template T
 * @typedef {{ok: true, value: T} | {ok: false, error: PublicError}} IpcResult
 */

const MAX_MESSAGE_LENGTH = 500;

/** @param {unknown} value @returns {value is string} */
export function isPublicMessage(value) {
  return typeof value === 'string' && value.length <= MAX_MESSAGE_LENGTH && value.trim().length > 0;
}

/**
 * @param {PublicError} failure
 * @returns {IpcResult<never>}
 */
export function ipcFailure({ code, message }) {
  return { ok: false, error: { code, message: isPublicMessage(message) ? message : defaultErrorMessage(code) } };
}

/**
 * @template T
 * @param {T} value
 * @returns {IpcResult<T>}
 */
export function ipcSuccess(value) {
  return { ok: true, value };
}
