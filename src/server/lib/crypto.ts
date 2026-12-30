import crypto from 'node:crypto';
import { getEnvConfig } from '../config/env.ts';

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(12).toString('hex')}`;
}

export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function hmacSha256Hex(secret: string, data: string | Buffer): string {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Memory-hard password hashing via Node.js scrypt (OWASP-safe, zero native binary build issues on Vercel)
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      },
    );
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, nStr, rStr, pStr, salt, expectedHex] = parts;
  const N = Number(nStr);
  const r = Number(rStr);
  const p = Number(pStr);
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return false;

  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, { N, r, p }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });

  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

// Cryptographic API Key generation and peppered HMAC-SHA256 hashing
export function generateMerchantKeyPair(environment: 'test' | 'live'): {
  publicKey: string;
  secretKey: string;
  keyPrefix: string;
  lastFour: string;
  secretHash: string;
} {
  const pubToken = crypto.randomBytes(18).toString('hex');
  const secToken = crypto.randomBytes(24).toString('hex');
  const publicKey = `pk_${environment}_${pubToken}`;
  const secretKey = `sk_${environment}_${secToken}`;
  const keyPrefix = secretKey.slice(0, 14);
  const lastFour = secretKey.slice(-4);
  const secretHash = hashApiKey(secretKey);

  return { publicKey, secretKey, keyPrefix, lastFour, secretHash };
}

export function hashApiKey(rawKey: string): string {
  const { apiKeyPepper } = getEnvConfig();
  return hmacSha256Hex(apiKeyPepper, rawKey.trim());
}

export function maskSecretKey(prefix: string, lastFour: string): string {
  return `${prefix}${'•'.repeat(20)}${lastFour}`;
}

export function hashSessionToken(rawToken: string): string {
  const { sessionSecret } = getEnvConfig();
  return hmacSha256Hex(sessionSecret, rawToken);
}

export function hashOAuthToken(rawToken: string): string {
  const { oauthTokenSecret } = getEnvConfig();
  return hmacSha256Hex(oauthTokenSecret, rawToken);
}

// AES-256-GCM encryption for merchant webhook signing secrets stored at rest
function getAesKey(): Buffer {
  const { encryptionKey } = getEnvConfig();
  return crypto.createHash('sha256').update(encryptionKey, 'utf8').digest();
}

export function encryptSecretAtRest(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecretAtRest(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('INVALID_ENCRYPTED_SECRET');
  }
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const encrypted = Buffer.from(parts[3], 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getAesKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

// Webhook HMAC-SHA256 signing & verification with timestamp replay protection
export function signOutboundWebhook(secret: string, timestampSec: string, rawBody: string): string {
  return hmacSha256Hex(secret, `${timestampSec}.${rawBody}`);
}

export function verifyOutboundWebhookSignature(
  secret: string,
  timestampSec: string,
  rawBody: string,
  receivedSignature: string,
  toleranceSec = 300,
): boolean {
  const ts = Number(timestampSec);
  if (!Number.isFinite(ts)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > toleranceSec) return false;
  const expected = signOutboundWebhook(secret, timestampSec, rawBody);
  const clean = receivedSignature.replace(/^sha256=/i, '').trim().toLowerCase();
  return timingSafeStringEqual(expected, clean);
}

// OAuth 2.0 PKCE S256 verifier
export function computePkceS256Challenge(codeVerifier: string): string {
  return crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
}

export function verifyPkceS256(codeVerifier: string, codeChallenge: string): boolean {
  if (!codeVerifier || codeVerifier.length < 43 || codeVerifier.length > 128) return false;
  const computed = computePkceS256Challenge(codeVerifier);
  return timingSafeStringEqual(computed, codeChallenge);
}

export function formatAngolaDateTime(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('pt-AO', {
      timeZone: 'Africa/Luanda',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value || '00';
    return `${get('day')}/${get('month')}/${get('year')} · ${get('hour')}:${get('minute')}:${get('second')}`;
  } catch {
    const iso = date.toISOString();
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} · ${iso.slice(11, 19)}`;
  }
}
