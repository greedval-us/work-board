import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const SALT_BYTES = 16;
const HASH_BYTES = 32;
const deriveKey = promisify(scrypt);
// Version-one configurations use these verifier parameters and password encoding.
const SCRYPT_OPTIONS = Object.freeze({ N: 32_768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });

function isHex(value, bytes) {
  return typeof value === 'string' && value.length === bytes * 2 && !/[^a-f0-9]/.test(value);
}

export function isAppLockCredential(credential) {
  return isHex(credential?.salt, SALT_BYTES) && isHex(credential?.hash, HASH_BYTES);
}

function hashPassword(password, salt) {
  return deriveKey(Buffer.from(password, 'utf16le'), salt, HASH_BYTES, SCRYPT_OPTIONS);
}

export const appLockCredentialVerifier = Object.freeze({
  async create(password) {
    const salt = randomBytes(SALT_BYTES);
    const hash = await hashPassword(password, salt);
    return { salt: salt.toString('hex'), hash: hash.toString('hex') };
  },

  async verify(password, { salt, hash }) {
    const actual = await hashPassword(password, Buffer.from(salt, 'hex'));
    return timingSafeEqual(actual, Buffer.from(hash, 'hex'));
  },
});
