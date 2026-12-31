import crypto from 'node:crypto';
import { getEnvConfig } from '../config/env.ts';

export type PublicCheckoutMethod = 'mcx' | 'reference';
export interface PublicCheckoutTokenPayload {
  version: 1;
  merchantId: string;
  productName: string;
  amountAoa: number;
  allowCustomAmount: boolean;
  customFeePercent: number;
  feePayer: 'customer' | 'merchant';
  enabledMethods: PublicCheckoutMethod[];
  environment: 'live' | 'test';
  issuedAt: number;
  expiresAt: number;
  tokenId: string;
}

function signingSecret(): string {
  return getEnvConfig().webhookSigningSecret;
}
function base64url(value: Buffer | string): string {
  return Buffer.from(value).toString('base64url');
}
function signature(encodedPayload: string): Buffer {
  return crypto.createHmac('sha256', signingSecret()).update(encodedPayload).digest();
}
function safeCompare(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createPublicCheckoutToken(input: {
  merchantId: string;
  productName: string;
  amountAoa: number;
  allowCustomAmount?: boolean;
  customFeePercent?: number;
  feePayer?: 'customer' | 'merchant';
  enabledMethods?: PublicCheckoutMethod[];
  environment: 'live' | 'test';
  ttlDays?: number;
}): { token: string; payload: PublicCheckoutTokenPayload } {
  const now = Math.floor(Date.now() / 1000);
  const amountAoa = Math.round(input.amountAoa);
  const enabledMethods = (input.enabledMethods ?? ['mcx', 'reference'])
    .filter((method): method is PublicCheckoutMethod => method === 'mcx' || method === 'reference');
  if (!input.merchantId || input.merchantId.length > 120) throw new Error('CHECKOUT_MERCHANT_INVALID');
  if (!input.productName.trim() || input.productName.length > 120) throw new Error('CHECKOUT_PRODUCT_INVALID');
  if (!Number.isSafeInteger(amountAoa) || amountAoa < 2500 || amountAoa > 50_000_000) {
    throw new Error('CHECKOUT_AMOUNT_INVALID');
  }
  if (!enabledMethods.length) throw new Error('CHECKOUT_METHODS_INVALID');
  const payload: PublicCheckoutTokenPayload = {
    version: 1,
    merchantId: input.merchantId,
    productName: input.productName.trim().slice(0, 120),
    amountAoa,
    allowCustomAmount: Boolean(input.allowCustomAmount),
    customFeePercent: Math.max(0, Math.min(20, Number(input.customFeePercent) || 0)),
    feePayer: input.feePayer === 'merchant' ? 'merchant' : 'customer',
    enabledMethods: Array.from(new Set(enabledMethods)),
    environment: input.environment,
    issuedAt: now,
    expiresAt: now + Math.max(1, Math.min(3650, Math.round(input.ttlDays || 365))) * 86400,
    tokenId: crypto.randomBytes(18).toString('base64url'),
  };
  const encoded = base64url(JSON.stringify(payload));
  const signed = `${encoded}.${signature(encoded).toString('base64url')}`;
  return { token: signed, payload };
}

export function verifyPublicCheckoutToken(token: string, nowSeconds = Math.floor(Date.now() / 1000)): PublicCheckoutTokenPayload | null {
  if (!token || token.length > 8192) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  let actualSignature: Buffer;
  let payload: PublicCheckoutTokenPayload;
  try {
    actualSignature = Buffer.from(parts[1], 'base64url');
    const expectedSignature = signature(parts[0]);
    if (!safeCompare(actualSignature, expectedSignature)) return null;
    payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as PublicCheckoutTokenPayload;
  } catch {
    return null;
  }
  if (!payload || payload.version !== 1 ||
      !payload.merchantId || !payload.tokenId ||
      !Number.isInteger(payload.issuedAt) || !Number.isInteger(payload.expiresAt) ||
      payload.issuedAt > nowSeconds + 60 || payload.expiresAt <= nowSeconds ||
      !['live', 'test'].includes(payload.environment) ||
      !['customer', 'merchant'].includes(payload.feePayer) ||
      !Array.isArray(payload.enabledMethods) ||
      !payload.enabledMethods.length ||
      payload.enabledMethods.some((method) => method !== 'mcx' && method !== 'reference')) {
    return null;
  }
  return payload;
}
