import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { getJwtSecret } from './auth-tokens';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function createTotpSecret() {
  const bytes = randomBytes(20);
  return (bytes.toString('hex').match(/.{10}/g) ?? []).map(chunk => {
    const value = Number.parseInt(chunk, 16);
    return Array.from({ length: 8 }, (_, index) => alphabet[Math.floor(value / 2 ** (35 - index * 5)) % 32]).join('');
  }).join('');
}

function encryptionKey() {
  return Buffer.from(hkdfSync('sha256', process.env.TOTP_ENCRYPTION_SECRET || getJwtSecret(), 'toeic', 'admin-totp-v1', 32));
}

export function sealTotp(secret: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  const encrypted = Buffer.concat([cipher.update(secret, 'ascii'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url');
}

export function unsealTotp(sealed: string) {
  const data = Buffer.from(sealed, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('ascii');
}

export function findTotpStep(secret: string, code: unknown, now = Date.now()): number | null {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const key = Buffer.from(Array.from(secret.match(/.{8}/g) ?? []).flatMap(chunk => {
    const value = Array.from(chunk).reduce((result, character) => result * 32 + alphabet.indexOf(character), 0);
    const bytes = Buffer.alloc(5);
    bytes.writeUIntBE(value, 0, 5);
    return [...bytes];
  }));
  const current = Math.floor(now / 30_000);
  for (const step of [current, current - 1, current + 1]) {
    if (step < 0) continue;
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const digest = createHmac('sha1', key).update(counter).digest();
    const offset = digest[digest.length - 1] & 15;
    const value = ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
    if (timingSafeEqual(Buffer.from(code), Buffer.from(value))) return step;
  }
  return null;
}
