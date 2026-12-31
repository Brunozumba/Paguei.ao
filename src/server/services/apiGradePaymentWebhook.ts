import crypto from 'node:crypto';
import type { ApiRequest, ApiResponse } from '../../../api/_lib/paymentCore.ts';
import { getHeader } from '../lib/http.ts';
import { checkDatabaseHealth } from '../db/client.ts';
import {
  findPaymentByReferenceOrProviderId,
  reconcilePaymentFromProviderWebhook,
} from './paymentEngine.ts';
import { appendPlatformSystemLog } from './platformDataService.ts';

interface ApiGradePaymentCallback {
  event?: string;
  payment?: Record<string, unknown>;
  provider?: string;
  deliveredAt?: string;
}

function rawBuffer(req: ApiRequest): Buffer {
  const raw = (req as ApiRequest & { rawBody?: Buffer | string }).rawBody;
  if (Buffer.isBuffer(raw)) return raw;
  if (typeof raw === 'string') return Buffer.from(raw, 'utf8');
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
  return Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
}

function parseTimestampMs(value: string): number {
  const trimmed = value.trim();
  if (/^\d{10}$/.test(trimmed)) return Number(trimmed) * 1000;
  if (/^\d{13}$/.test(trimmed)) return Number(trimmed);
  return Date.parse(trimmed);
}

export function verifyApiGradePaymentCallback(
  rawBody: Buffer,
  timestamp: string,
  signature: string,
  secret: string,
  nowMs = Date.now(),
): boolean {
  if (!secret || secret.length < 32 || !timestamp || !signature || signature.length > 128) return false;
  const timestampMs = parseTimestampMs(timestamp);
  if (!Number.isFinite(timestampMs) || Math.abs(nowMs - timestampMs) > 300000) return false;
  const supplied = signature.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(supplied)) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  const received = Buffer.from(supplied, 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

export async function handleApiGradePaymentWebhook(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ received: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }
  const secret = (process.env.APIGRADE_WEBHOOK_SECRET || '').trim();
  if (secret.length < 32) {
    res.status(503).json({ received: false, error: 'APIGRADE_CALLBACK_SECRET_NOT_CONFIGURED' });
    return;
  }
  let rawBody: Buffer;
  try {
    rawBody = rawBuffer(req);
    if (!rawBody.length || rawBody.length > 1024 * 1024) {
      res.status(413).json({ received: false, error: 'INVALID_WEBHOOK_BODY' });
      return;
    }
  } catch {
    res.status(400).json({ received: false, error: 'WEBHOOK_BODY_READ_FAILED' });
    return;
  }

  const timestamp = getHeader(req, 'x-apigrade-timestamp');
  const signature = getHeader(req, 'x-apigrade-signature');
  if (!verifyApiGradePaymentCallback(rawBody, timestamp, signature, secret)) {
    await appendPlatformSystemLog({
      level: 'security',
      source: 'webhook',
      message: 'Callback de pagamento APIGrade rejeitado: assinatura inválida ou expirada.',
      detail: `paymentId=${getHeader(req, 'x-apigrade-payment-id') || 'n/a'}`,
    }).catch(() => {});
    res.status(401).json({ received: false, error: 'INVALID_APIGRADE_SIGNATURE' });
    return;
  }

  let callback: ApiGradePaymentCallback;
  try {
    callback = JSON.parse(rawBody.toString('utf8')) as ApiGradePaymentCallback;
    if (!callback || typeof callback !== 'object' || !callback.payment || typeof callback.payment !== 'object') {
      throw new Error('INVALID_CALLBACK');
    }
  } catch {
    res.status(400).json({ received: false, error: 'INVALID_APIGRADE_CALLBACK' });
    return;
  }

  const payment = callback.payment;
  const apiGradePaymentId = String(payment.id || '').trim();
  const reference = String(payment.reference || '').trim();
  const amountAoa = Number(payment.amountAoa);
  const status = String(payment.status || '').trim().toLowerCase();
  const headerPaymentId = getHeader(req, 'x-apigrade-payment-id');
  if (!apiGradePaymentId || !reference || !Number.isSafeInteger(amountAoa) || amountAoa <= 0 ||
      (headerPaymentId && headerPaymentId !== apiGradePaymentId)) {
    res.status(400).json({ received: false, error: 'APIGRADE_PAYMENT_FIELDS_INVALID' });
    return;
  }

  const dbHealth = await checkDatabaseHealth();
  if (!dbHealth.connected) {
    res.status(503).json({ received: false, error: 'PAGUEI_DATABASE_UNAVAILABLE', retry: true });
    return;
  }

  try {
    const stored = await findPaymentByReferenceOrProviderId({ reference });
    if (!stored) {
      res.status(404).json({ received: false, error: 'PAGUEI_PAYMENT_NOT_FOUND', retry: true });
      return;
    }
    if (stored.providerCode !== 'apigrade' || stored.providerTransactionId !== apiGradePaymentId) {
      res.status(409).json({ received: false, error: 'APIGRADE_PAYMENT_ID_MISMATCH' });
      return;
    }
    if (stored.amountAoa !== amountAoa) {
      res.status(409).json({ received: false, error: 'APIGRADE_PAYMENT_AMOUNT_MISMATCH' });
      return;
    }

    if (status !== 'succeeded' && status !== 'failed' && status !== 'cancelled') {
      res.status(200).json({
        received: true,
        matched: true,
        pending: true,
        paymentId: stored.id,
        event: callback.event || 'payment.pending',
      });
      return;
    }

    const reconciled = await reconcilePaymentFromProviderWebhook({
      reference,
      providerTransactionId: apiGradePaymentId,
      status: status === 'succeeded' ? 'succeeded' : 'failed',
      amountAoa,
      invoiceUrl: typeof payment.invoiceUrl === 'string' ? payment.invoiceUrl : undefined,
      splitStatus: payment.splitConfirmed === true ? 'completed' : undefined,
    });
    if (!reconciled.matched) {
      res.status(503).json({ received: false, error: 'PAGUEI_PAYMENT_RECONCILIATION_FAILED', retry: true });
      return;
    }

    res.status(200).json({
      received: true,
      matched: true,
      paymentId: reconciled.paymentId,
      event: callback.event || (status === 'succeeded' ? 'payment.succeeded' : 'payment.failed'),
      processedAt: new Date().toISOString(),
    });
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : 'APIGRADE_CALLBACK_PROCESSING_FAILED';
    const statusCode = error && typeof error === 'object' && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : 503;
    res.status(Number.isInteger(statusCode) && statusCode >= 400 && statusCode < 600 ? statusCode : 503)
      .json({ received: false, error: code, retry: true });
  }
}
