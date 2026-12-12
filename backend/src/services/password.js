import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function isPasswordHash(value) {
  return String(value || '').startsWith('scrypt:');
}

export function verifyPassword(password, saved) {
  if (!isPasswordHash(saved)) return String(password) === String(saved || '');
  const [, salt, expectedHex] = saved.split(':');
  if (!salt || !expectedHex) return false;
  const actual = scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
