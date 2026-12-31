import crypto from 'node:crypto';
import {
  appendServerSystemLog,
  getWebhookSecretForProvider,
} from './paymentCore.ts';
import { getPgPool, isNeonConfigured } from '../../src/server/db/client.ts';
import { getStorageMode } from '../../src/server/storage/store.ts';
import { reconcilePaymentFromProviderWebhook } from '../../src/server/services/paymentEngine.ts';
import { getEnvConfig } from '../../src/server/config/env.ts';

/**
 * Shared production payment webhook receiver core.
 * Shared webhook receiver for the active payment provider.
 *
 * Signature format:
 *   HMAC-SHA256(secret, x-webhook-timestamp + "." + rawBody)
 * Includes replay protection (5 min window), timing-safe comparisons,
 * idempotency tracking via x-webhook-id, Neon PostgreSQL payment/ledger/transfer
 * reconciliation, and SSRF-safe signed forwarding to merchant webhook endpoints.
 */

export interface RawWebhookRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  rawBody?: Buffer | string;
  body?: unknown;
  readableEnded?: boolean;
  [Symbol.asyncIterator]?: () => AsyncIterator<Buffer | string>;
}

export interface RawWebhookResponse {
  status: (code: number) => RawWebhookResponse;
  json: (data: unknown) => void;
  setHeader?: (name: string, value: string) => void;
}

const MAX_BODY_BYTES = 1024 * 1024;
const TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000;
// Non-production fallback used only by isolated tests/local development. Production always requires durable Neon receipts.
const nonProductionWebhookReceipts = new Map<string, { payloadHash: string; status: 'processing' | 'processed' | 'failed'; updatedAt: number }>();

function getHeader(req: RawWebhookRequest, name: string): string {
  const key = Object.keys(req.headers).find((headerName) => headerName.toLowerCase() === name.toLowerCase());
  const value = key ? req.headers[key] : undefined;
  if (Array.isArray(value)) return String(value[0] ?? '').trim();
  return typeof value === 'string' ? value.trim() : '';
}

async function readRawBody(req: RawWebhookRequest): Promise<Buffer> {
  if (Buffer.isBuffer(req.rawBody)) {
    if (req.rawBody.length > MAX_BODY_BYTES) throw new Error('WEBHOOK_BODY_TOO_LARGE');
    return req.rawBody;
  }
  if (typeof req.rawBody === 'string') {
    const buf = Buffer.from(req.rawBody, 'utf8');
    if (buf.length > MAX_BODY_BYTES) throw new Error('WEBHOOK_BODY_TOO_LARGE');
    return buf;
  }
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > MAX_BODY_BYTES) throw new Error('WEBHOOK_BODY_TOO_LARGE');
    return req.body;
  }

  if (typeof req[Symbol.asyncIterator] === 'function' && !req.readableEnded) {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req as AsyncIterable<Buffer | string>) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      total += buffer.length;
      if (total > MAX_BODY_BYTES) {
        throw new Error('WEBHOOK_BODY_TOO_LARGE');
      }
      chunks.push(buffer);
    }
    const streamed = Buffer.concat(chunks);
    if (streamed.length > 0) return streamed;
  }

  if (typeof req.body === 'string') {
    const buf = Buffer.from(req.body, 'utf8');
    if (buf.length > MAX_BODY_BYTES) throw new Error('WEBHOOK_BODY_TOO_LARGE');
    return buf;
  }

  if (req.body && typeof req.body === 'object') {
    const buf = Buffer.from(JSON.stringify(req.body), 'utf8');
    if (buf.length > MAX_BODY_BYTES) throw new Error('WEBHOOK_BODY_TOO_LARGE');
    return buf;
  }

  return Buffer.alloc(0);
}

function safeHexEqual(expectedHex: string, receivedHex: string): boolean {
  const clean = receivedHex.replace(/^sha256=/i, '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(clean)) return false;

  const expected = Buffer.from(expectedHex.toLowerCase(), 'hex');
  const received = Buffer.from(clean, 'hex');

  return (
    expected.length === received.length &&
    crypto.timingSafeEqual(expected, received)
  );
}

function parseWebhookTimestampMs(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return Number.NaN;
  if (/^\d{10}$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  if (/^\d{13}$/.test(trimmed)) {
    return Number(trimmed);
  }
  return Date.parse(trimmed);
}

export function mapProviderPaymentStatus(
  eventType: string,
  operationStatus: string,
): { status: 'Liquidado' | 'Falhado' | null; event: string } {
  const normalizedStatus = operationStatus.trim().toLowerCase();
  const normalizedEvent = eventType.trim().toLowerCase();
  if (['3', '4', '5', 'failed', 'cancelled', 'canceled', 'expired', 'declined', 'rejected'].includes(normalizedStatus)) {
    return { status: 'Falhado', event: eventType || 'payment.failed' };
  }
  if (['1', '100', 'paid', 'completed', 'succeeded', 'confirmed'].includes(normalizedStatus)) {
    return { status: 'Liquidado', event: eventType || 'payment.confirmed' };
  }
  if (normalizedEvent.includes('paymentfailed') || normalizedEvent === 'payment.failed') return { status: 'Falhado', event: eventType };
  if (normalizedEvent.includes('paymentcompleted') || normalizedEvent === 'payment.confirmed') return { status: 'Liquidado', event: eventType };

  return { status: null, event: eventType };
}

export function verifySignedWebhook(
  secret: string,
  rawBody: Buffer,
  timestamp: string,
  signature: string,
): boolean {
  if (!secret || !signature || !timestamp || signature.length > 256) return false;

  // Generic timestamped HMAC-SHA256 contract for providers that use this signature format.
  const timestampMs = parseWebhookTimestampMs(timestamp);
  if (!Number.isFinite(timestampMs)) return false;
  if (Math.abs(Date.now() - timestampMs) > TIMESTAMP_TOLERANCE_MS) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex');
  return safeHexEqual(expected, signature);
}

export function verifyIziPayWebhook(secret: string, rawBody: Buffer, signatureBase64: string): boolean {
  if (!secret || !signatureBase64 || signatureBase64.length > 256) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  let received: Buffer;
  try { received = Buffer.from(signatureBase64, 'base64'); } catch { return false; }
  return received.length === expected.length && crypto.timingSafeEqual(expected, received);
}

export function verifyIziPayAccessKey(expectedAccessKey: string, receivedAccessKey: string): boolean {
  if (!expectedAccessKey || !receivedAccessKey || receivedAccessKey.length > 512) return false;
  const expected = Buffer.from(expectedAccessKey, 'utf8');
  const received = Buffer.from(receivedAccessKey, 'utf8');
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

export function verifyAppyPayWebhook(username: string, password: string, authorization: string): boolean {
  if (!username || !password || !authorization.startsWith('Basic ') || authorization.length > 2048) return false;
  const expected = Buffer.from(`${username}:${password}`, 'utf8');
  let received: Buffer;
  try { received = Buffer.from(authorization.slice(6).trim(), 'base64'); } catch { return false; }
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

function webhookSuccessBody(providerCode: string, payload: Record<string, unknown>): Record<string, unknown> {
  if (providerCode !== 'izi_pay') return payload;
  const responseId = payload.Id ?? payload.paymentId ?? payload.webhookId ?? payload.transactionId ?? '';
  return {
    ...payload,
    Success: true,
    Obs: payload.duplicate ? 'Notificação já processada' : 'Notificação processada com sucesso',
    Id: String(responseId),
  };
}

export async function handlePaymentWebhook(
  req: RawWebhookRequest,
  res: RawWebhookResponse,
  serviceName = 'PAGUEI! Payment Webhook Receiver',
): Promise<void> {
  if (req.method === 'GET') {
    const config = getEnvConfig();
    const secretConfigured = [config.paymentProviderCode, config.paymentProviderFallbackCode].some((code) =>
      code === 'appy_pay'
        ? Boolean(config.appyPayWebhookUsername && config.appyPayWebhookPassword)
        : code === 'izi_pay'
          ? Boolean(config.iziPayWebhookSecret || config.iziPayWebhookAccessKey)
          : Boolean(getWebhookSecretForProvider(code)),
    );
    res.status(200).json(webhookSuccessBody(config.paymentProviderCode || 'custom_http', {
      ok: true,
      service: serviceName,
      mode: 'production',
      signature: getEnvConfig().paymentProviderCode === 'izi_pay' ? 'HMAC-SHA256-BASE64' : getEnvConfig().paymentProviderCode === 'appy_pay' ? 'HTTP-BASIC-AUTH' : 'HMAC-SHA256',
      secretConfigured,
      databaseConfigured: isNeonConfigured(),
      storageMode: getStorageMode(),
      events: ['webhook.test', 'payment.confirmed', 'payment.failed', 'payment.pending'],
    }));
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ received: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const config = getEnvConfig();
  const iziSignatureHeader = getHeader(req, 'x-izi-signature');
  const iziAccessKeyHeader = getHeader(req, 'access-key');
  const genericSignatureHeader = getHeader(req, 'x-webhook-signature') || getHeader(req, 'x-paguei-signature');
  const authorizationHeader = getHeader(req, 'authorization');
  const iziPayEnabled = config.paymentProviderCode === 'izi_pay' || config.paymentProviderFallbackCode === 'izi_pay';
  const appyPayEnabled = config.paymentProviderCode === 'appy_pay' || config.paymentProviderFallbackCode === 'appy_pay';
  const providerCode = iziSignatureHeader || (iziAccessKeyHeader && iziPayEnabled)
    ? 'izi_pay'
    : authorizationHeader.startsWith('Basic ') && appyPayEnabled
      ? 'appy_pay'
      : genericSignatureHeader && config.paymentProviderCode === 'izi_pay' && config.paymentProviderFallbackCode === 'custom_http'
        ? 'custom_http'
        : config.paymentProviderCode || 'custom_http';
  const secret = getWebhookSecretForProvider(providerCode);
  const appyPayCredentialsConfigured = Boolean(config.appyPayWebhookUsername && config.appyPayWebhookPassword);
  const iziPayAuthConfigured = Boolean(secret || config.iziPayWebhookAccessKey);
  if (providerCode === 'appy_pay' ? !appyPayCredentialsConfigured : providerCode === 'izi_pay' ? !iziPayAuthConfigured : !secret) {
    res.status(503).json({
      received: false,
      error: 'WEBHOOK_AUTH_NOT_CONFIGURED',
      message: 'Configure a autenticação de webhook do fornecedor activo nas definições seguras do servidor.',
    });
    return;
  }

  let rawBody: Buffer;
  try {
    rawBody = await readRawBody(req);
  } catch (error) {
    const tooLarge = error instanceof Error && error.message === 'WEBHOOK_BODY_TOO_LARGE';
    res.status(tooLarge ? 413 : 400).json({
      received: false,
      error: tooLarge ? 'WEBHOOK_BODY_TOO_LARGE' : 'WEBHOOK_BODY_READ_FAILED',
    });
    return;
  }

  const timestamp = getHeader(req, 'x-webhook-timestamp');
  const iziSignature = iziSignatureHeader;
  const signature = genericSignatureHeader;
  const authenticated = providerCode === 'appy_pay'
    ? verifyAppyPayWebhook(config.appyPayWebhookUsername, config.appyPayWebhookPassword, authorizationHeader)
    : providerCode === 'izi_pay'
      ? iziSignature
        ? verifyIziPayWebhook(secret, rawBody, iziSignature)
        : verifyIziPayAccessKey(config.iziPayWebhookAccessKey, iziAccessKeyHeader)
      : verifySignedWebhook(secret, rawBody, timestamp, signature);

  if (!authenticated) {
    await appendServerSystemLog(
      'security',
      'webhook',
      'Tentativa de webhook rejeitada (assinatura inválida)',
      `Headers presentes: sig=${Boolean(signature)}, ts=${Boolean(timestamp)}`,
    );
    res.status(401).json({
      received: false,
      error: 'INVALID_WEBHOOK_SIGNATURE',
    });
    return;
  }

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawBody.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('INVALID_JSON_OBJECT');
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    res.status(400).json({ received: false, error: 'INVALID_WEBHOOK_PAYLOAD' });
    return;
  }

  const iziAccessKeyEvent = providerCode === 'izi_pay' && !iziSignature && Boolean(iziAccessKeyHeader);
  const eventType = String(payload.event || payload.type || getHeader(req, 'x-izi-event-type') || (iziAccessKeyEvent ? 'payment.reference.paid' : '')).trim();
  const metadata = payload.metadata && typeof payload.metadata === 'object' ? payload.metadata as Record<string, unknown> : {};
  const custom = metadata.custom && typeof metadata.custom === 'object' ? metadata.custom as Record<string, unknown> : {};
  const referenceObject = safeObject(payload.reference);
  const rawReference = typeof payload.reference === 'string'
    ? payload.reference
    : String(referenceObject.reference || referenceObject.referenceNumber || payload.refPagamento || payload.merchantReferenceNumber || '');
  const merchantTransactionId = String(custom.pagueiReference || payload.merchantTransactionId || payload.refPagamento || payload.merchantReferenceNumber || rawReference).trim();
  const operationId = String(payload.operationId || payload.internalId || payload.paymentId || payload.id || '').trim();
  const transactionId = String(
    providerCode === 'appy_pay'
      ? payload.merchantTransactionId || payload.id || operationId
      : iziAccessKeyEvent
        ? payload.refPagamento || payload.merchantReferenceNumber || payload.idTransacao || payload.id || ''
        : payload.providerTransactionId || payload.providerId || payload.transactionId ||
          payload.ekwanzaTransactionId || payload.id || referenceObject.id || payload.paymentId || operationId || '',
  ).trim();
  const responseStatus = payload.responseStatus && typeof payload.responseStatus === 'object'
    ? payload.responseStatus as Record<string, unknown>
    : {};
  const operationStatus = iziAccessKeyEvent
    ? 'Completed'
    : String(payload.operationStatus || responseStatus.code || responseStatus.status || payload.status || '').trim();
  const rawAmount = payload.amount ?? payload.montantePago ?? responseStatus.amount;
  const amountAoa = rawAmount === undefined || rawAmount === null ? undefined : Number(rawAmount);
  const externalReference = String(custom.pagueiReference || payload.externalReference || rawReference || merchantTransactionId).trim();
  const suppliedWebhookId = getHeader(req, 'x-webhook-id') || String(payload.eventId || payload.notificationId || payload.Id || '');
  const webhookId = suppliedWebhookId || crypto.createHash('sha256')
    .update(`${providerCode}:${eventType}:${operationStatus}:`)
    .update(rawBody)
    .digest('hex');
  const invoiceUrl =
    typeof payload.invoiceUrl === 'string' && payload.invoiceUrl.startsWith('https://')
      ? payload.invoiceUrl
      : undefined;
  const splitPayload = payload.split && typeof payload.split === 'object'
    ? payload.split as Record<string, unknown>
    : undefined;
  const rawSplitStatus = String(splitPayload?.status || '').toLowerCase();
  const splitStatus = ['pending', 'processing', 'completed', 'partial', 'failed'].includes(rawSplitStatus)
    ? rawSplitStatus as 'pending' | 'processing' | 'completed' | 'partial' | 'failed'
    : undefined;

  // Test events prove delivery and signature verification only — never touch ledger
  if (eventType === 'webhook.test' || payload.test === true || operationStatus === 'test') {
    await appendServerSystemLog(
      'info',
      'webhook',
      'Webhook de teste verificado com assinatura HMAC-SHA256',
      `webhookId=${webhookId || 'n/a'} · ref=${merchantTransactionId || 'TEST'}`,
    );
    res.status(200).json(webhookSuccessBody(providerCode, {
      received: true,
      test: true,
      event: 'webhook.test',
      webhookId,
      merchantTransactionId,
      processedAt: new Date().toISOString(),
    }));
    return;
  }

  // Require a stable delivery identifier; derive one from the signed payload when the provider omits it.
  if (!webhookId || webhookId.length > 200 || /[\r\n\0]/.test(webhookId)) {
    res.status(400).json({ received: false, error: 'WEBHOOK_ID_REQUIRED' });
    return;
  }

  // Durable idempotency: serverless instances share the same Neon receipt table.
  const pool = getPgPool();
  if (!pool && process.env.NODE_ENV === 'production') {
    res.status(503).json({ received: false, error: 'WEBHOOK_DATABASE_UNAVAILABLE' });
    return;
  }
  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  let receiptClaimed = false;
  try {
    if (!pool) {
      // CI/dev runs use isolated process memory; never enabled in production.
      const key = `${providerCode}:${webhookId}`;
      const prior = nonProductionWebhookReceipts.get(key);
      if (prior && Date.now() - prior.updatedAt > 24 * 60 * 60 * 1000) {
        nonProductionWebhookReceipts.delete(key);
      }
      const current = nonProductionWebhookReceipts.get(key);
      if (current && current.payloadHash !== payloadHash) {
        res.status(409).json({ received: false, error: 'WEBHOOK_ID_PAYLOAD_MISMATCH' });
        return;
      }
      if (current?.status === 'processed') {
        res.status(200).json(webhookSuccessBody(providerCode, {
          received: true, duplicate: true, webhookId,
          event: eventType || 'payment.status', processedAt: new Date().toISOString(),
        }));
        return;
      }
      if (nonProductionWebhookReceipts.size >= 2000) {
        const oldest = nonProductionWebhookReceipts.keys().next().value;
        if (oldest) nonProductionWebhookReceipts.delete(oldest);
      }
      nonProductionWebhookReceipts.set(key, { payloadHash, status: 'processing', updatedAt: Date.now() });
      receiptClaimed = true;
    } else {
      const claim = await pool.query(
        `INSERT INTO provider_webhook_receipts
           (id, provider, webhook_id, event_type, payload_hash, status, attempts, received_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'processing', 1, now(), now())
         ON CONFLICT (provider, webhook_id) DO UPDATE
           SET status = 'processing',
               attempts = provider_webhook_receipts.attempts + 1,
               updated_at = now(),
               last_error = NULL
         WHERE provider_webhook_receipts.payload_hash = EXCLUDED.payload_hash
           AND (
             provider_webhook_receipts.status = 'failed'
             OR (provider_webhook_receipts.status = 'processing'
                 AND provider_webhook_receipts.updated_at < now() - interval '5 minutes')
           )
         RETURNING id`,
        [`${providerCode}:${webhookId}`, providerCode, webhookId, eventType || 'payment.status', payloadHash],
      );
      receiptClaimed = (claim.rowCount ?? 0) > 0;
      if (!receiptClaimed) {
        const existing = await pool.query(
          `SELECT status, payload_hash FROM provider_webhook_receipts
           WHERE provider = $2 AND webhook_id = $1 LIMIT 1`,
          [webhookId, providerCode],
        );
        const prior = existing.rows[0] as { status: string; payload_hash: string } | undefined;
        if (prior?.payload_hash !== payloadHash) {
          res.status(409).json({ received: false, error: 'WEBHOOK_ID_PAYLOAD_MISMATCH' });
          return;
        }
        if (prior?.status === 'processed') {
          res.status(200).json(webhookSuccessBody(providerCode, {
            received: true, duplicate: true, webhookId,
            event: eventType || 'payment.status', processedAt: new Date().toISOString(),
          }));
          return;
        }
        res.status(503).json({ received: false, error: 'WEBHOOK_ALREADY_PROCESSING', retry: true });
        return;
      }
    }
  } catch {
    res.status(503).json({ received: false, error: 'WEBHOOK_RECEIPT_STORE_FAILED', retry: true });
    return;
  }

  // Normalize provider-specific status values. Only an explicit completed/paid state settles funds.
  const { status: nextStatus, event: normalizedEvent } = mapProviderPaymentStatus(eventType, operationStatus);

  let reconciled: { matched: boolean; paymentId?: string; merchantId?: string } = { matched: false };

  // Reconcile directly in PAGUEI! Core Payment Engine (Neon PostgreSQL / Drizzle)
  // which updates payments, transactions ledger, merchant transfers, audit logs,
  // and dispatches SSRF-safe signed webhooks to the merchant's configured endpoints.
  try {
    if (nextStatus === 'Liquidado' || nextStatus === 'Falhado') {
      reconciled = await reconcilePaymentFromProviderWebhook({
        reference: externalReference || merchantTransactionId || undefined,
        providerTransactionId: transactionId || operationId || undefined,
        status: nextStatus === 'Liquidado' ? 'succeeded' : 'failed',
        amountAoa: Number.isFinite(amountAoa) ? amountAoa : undefined,
        invoiceUrl,
        splitStatus,
      });
      if (!reconciled.matched) {
        throw new Error('PAYMENT_NOT_MATCHED');
      }
    }

    await appendServerSystemLog(
      nextStatus === 'Falhado' ? 'warning' : 'info',
      'webhook',
      `Webhook recebido: ${normalizedEvent || 'payment.status'}`,
      `Ref: ${externalReference || transactionId || 'n/a'} · Status: ${nextStatus || operationStatus || 'ok'} · BD atualizada: ${reconciled.matched ? 'sim' : 'não'}`,
    );

    if (pool) {
      const finalized = await pool.query(
        `UPDATE provider_webhook_receipts
         SET status = 'processed', processed_at = now(), updated_at = now(), last_error = NULL
         WHERE provider = $2 AND webhook_id = $1`,
        [webhookId, providerCode],
      );
      if ((finalized.rowCount ?? 0) !== 1) throw new Error('WEBHOOK_RECEIPT_FINALIZE_FAILED');
    } else {
      nonProductionWebhookReceipts.set(`${providerCode}:${webhookId}`, { payloadHash, status: 'processed', updatedAt: Date.now() });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'WEBHOOK_PROCESSING_FAILED';
    if (pool) {
      await pool.query(
        `UPDATE provider_webhook_receipts
         SET status = 'failed', updated_at = now(), last_error = $2
         WHERE provider = $3 AND webhook_id = $1`,
        [webhookId, message.slice(0, 240), providerCode],
      ).catch(() => {});
    } else {
      nonProductionWebhookReceipts.set(`${providerCode}:${webhookId}`, { payloadHash, status: 'failed', updatedAt: Date.now() });
    }
    res.status(503).json({ received: false, error: 'WEBHOOK_PROCESSING_FAILED', retry: true });
    return;
  }

  res.status(200).json(webhookSuccessBody(providerCode, {
    received: true,
    event: normalizedEvent || 'payment.status',
    webhookId,
    merchantTransactionId,
    transactionId,
    externalReference,
    operationStatus,
    databaseUpdated: reconciled.matched,
    paymentId: reconciled.paymentId,
    processedAt: new Date().toISOString(),
  }));
}
