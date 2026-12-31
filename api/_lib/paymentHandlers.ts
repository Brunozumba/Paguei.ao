import type { ServerRequest, ServerResponse } from '../../src/server/lib/http.ts';
import { handleV1Route } from '../../src/server/router/v1Router.ts';
import { checkDatabaseHealth, isNeonConfigured } from '../../src/server/db/client.ts';
import { getStorageMode } from '../../src/server/storage/store.ts';
import { getEnvConfig } from '../../src/server/config/env.ts';
import { isLivePaymentProviderConfigured } from '../../src/server/services/paymentProviders.ts';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

/**
 * Legacy URL compatibility only. All payment creation is delegated to the
 * authenticated core API, which derives the merchant from the session/API key.
 */
async function createThroughCore(
  req: ServerRequest,
  res: ServerResponse,
  methodCode: 'mcx_express' | 'bank_reference',
): Promise<void> {
  if ((req.method || '').toUpperCase() !== 'POST') {
    res.status(405).json({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' } });
    return;
  }
  const body = asRecord(req.body);
  const paymentInfo = asRecord(body.paymentInfo);
  const customer = asRecord(body.customer);
  const products = Array.isArray(body.products) ? body.products : [];
  const product = asRecord(products[0]);
  const amountAoa = Number(paymentInfo.amount ?? body.amount);
  const customerPhone = String(paymentInfo.phoneNumber ?? customer.phone ?? body.customerPhone ?? '');
  const productName = String(product.productName ?? body.productName ?? 'Pagamento PAGUEI!');
  const reference = String(body.externalReference ?? body.reference ?? '').trim();

  if (!Number.isFinite(amountAoa) || amountAoa < 2500 || !customerPhone) {
    res.status(400).json({
      success: false,
      error: 'INVALID_PAYMENT_REQUEST',
      message: 'Indique um montante válido (mínimo 2.500 Kz) e o número de telemóvel do cliente.',
    });
    return;
  }

  await handleV1Route({
    method: 'POST',
    url: '/api/v1/payments',
    headers: req.headers,
    body: {
      amountAoa,
      methodCode,
      customerPhone,
      customerName: typeof customer.name === 'string' ? customer.name : undefined,
      productName,
      reference: reference || undefined,
    },
    ip: req.ip,
  }, res, ['payments']);
}

export async function handlePaymentHealth(req: ServerRequest, res: ServerResponse): Promise<void> {
  if ((req.method || 'GET').toUpperCase() !== 'GET') {
    res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }
  let database: { configured: boolean; connected: boolean; latencyMs?: number } = { configured: isNeonConfigured(), connected: false };
  try {
    database = await checkDatabaseHealth();
  } catch {
    // Health output reports the database as unavailable without leaking connection details.
  }
  const config = getEnvConfig();
  const providerConfigured = isLivePaymentProviderConfigured();
  const webhookSecretConfigured = [config.paymentProviderCode, config.paymentProviderFallbackCode].some((code) =>
    code === 'izi_pay'
      ? Boolean(config.iziPayWebhookSecret || config.iziPayWebhookAccessKey)
      : code === 'appy_pay'
        ? Boolean(config.appyPayWebhookUsername && config.appyPayWebhookPassword)
        : code === 'custom_http'
          ? Boolean(config.paymentProviderWebhookSecret)
          : false,
  );
  const ready = database.configured && database.connected && providerConfigured && webhookSecretConfigured;
  const missing: string[] = [];
  if (!database.configured) missing.push('DATABASE_URL');
  else if (!database.connected) missing.push('NEON_DATABASE_CONNECTION');
  if (!providerConfigured) missing.push('PAYMENT_PROVIDER_CREDENTIALS');
  if (!webhookSecretConfigured) missing.push('PAYMENT_PROVIDER_WEBHOOK_SECRET');

  res.status(200).json({
    ok: ready,
    ready,
    mode: 'production',
    providerCode: config.paymentProviderCode,
    fallbackProviderCode: config.paymentProviderFallbackCode || null,
    providerConfigured,
    webhookSecretConfigured,
    databaseConfigured: database.configured,
    databaseConnected: database.connected,
    databaseLatencyMs: database.latencyMs,
    storageMode: getStorageMode(),
    webhooks: {
      primary: '/api/payments/webhook',
      alternate: '/api/payments/webhook',
      signatureAlgorithm: config.paymentProviderCode === 'izi_pay' ? 'HMAC-SHA256-BASE64' : 'HMAC-SHA256',
    },
    missing,
    message: ready
      ? 'Base de dados e configuração do fornecedor presentes. A autenticação do fornecedor é confirmada durante a operação de teste.'
      : `Falta configurar ou validar: ${missing.join(', ')}.`,
  });
}

export async function handlePaymentMcx(req: ServerRequest, res: ServerResponse): Promise<void> {
  await createThroughCore(req, res, 'mcx_express');
}

export async function handlePaymentReference(req: ServerRequest, res: ServerResponse): Promise<void> {
  await createThroughCore(req, res, 'bank_reference');
}

export async function handlePaymentStatus(req: ServerRequest, res: ServerResponse): Promise<void> {
  if ((req.method || '').toUpperCase() !== 'GET') {
    res.status(405).json({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET.' } });
    return;
  }
  const query = asRecord(req.query);
  const transactionId = String(query.transactionId ?? query.paymentId ?? '').trim();
  if (!transactionId) {
    res.status(400).json({ ok: false, error: { code: 'PAYMENT_ID_REQUIRED', message: 'Indique o identificador do pagamento.' } });
    return;
  }
  await handleV1Route({
    method: 'GET',
    url: `/api/v1/payments/${encodeURIComponent(transactionId)}`,
    headers: req.headers,
    query: {},
    ip: req.ip,
  }, res, ['payments', transactionId]);
}
