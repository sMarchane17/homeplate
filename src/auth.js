import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
export const newToken = () => crypto.randomBytes(24).toString('base64url');
export const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
export const same = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
export async function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  if (!hash) return false;
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), await scrypt(password, salt, 64));
}

// Limite simple en mémoire : au plus `max` essais par clé et par période.
export function limiter(max, ms) {
  const seen = new Map();
  return key => {
    const now = Date.now(), times = (seen.get(key) || []).filter(t => now - t < ms);
    if (times.length >= max) return false;
    seen.set(key, [...times, now]);
    return true;
  };
}
