import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  ApiGradePaymentProviderAdapter,
  getApiGradePaymentConfig,
  probeApiGradePaymentGateway,
  signApiGradePaymentRequest,
} from '../src/server/services/apiGradePaymentClient.ts';
import type { ProviderCreatePaymentInput } from '../src/server/services/paymentProviders.ts';

const KEYS = [
  'APIGRADE_BASE_URL',
  'APIGRADE_SERVER_SECRET',
  'APIGRADE_APP_ID',
  'APIGRADE_ORG_ID',
  'APIGRADE_WEBHOOK_SECRET',
  'APP_URL',
  'APIGRADE_PAYMENT_TIMEOUT_MS',
];
const original = new Map(KEYS.map((key) => [key, process.env[key]]));

function configure(): void {
  process.env.APIGRADE_BASE_URL = 'https://api.apigrade.test';
  process.env.APIGRADE_SERVER_SECRET = 'server-secret-that-is-at-least-32-characters-long';
  process.env.APIGRADE_APP_ID = 'paguei-ao-core';
  process.env.APIGRADE_ORG_ID = 'paguei-ao';
  process.env.APIGRADE_WEBHOOK_SECRET = 'webhook-secret-that-is-at-least-32-characters-long';
  process.env.APP_URL = 'https://paguei.ai.studio';
  process.env.APIGRADE_PAYMENT_TIMEOUT_MS = '3000';
}
function restore(): void {
  for (const key of KEYS) {
    const value = original.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
function paymentInput(overrides: Partial<ProviderCreatePaymentInput> = {}): ProviderCreatePaymentInput {
  return {
    reference: 'PG-ORDER-001',
    merchantId: 'mrc_internal_123',
    amountAoa: 2500,
    methodCode: 'mcx_express',
    productName: 'Encomenda 001',
    customerPhone: '923456789',
    customerName: 'Cliente Teste',
    idempotencyKey: 'paguei-idem-001',
    merchantSettlement: {
      iban: 'AO06004000008821004019203',
      beneficiaryName: 'Comerciante Lda',
      beneficiaryNif: '5417092814',
      merchantDirectAmountAoa: 2400,
      platformFeeAmountAoa: 100,
    },
    ...overrides,
  };
}

test('ApiGrade request signature uses timestamp plus the exact raw JSON body', () => {
  const secret = 'server-secret-that-is-at-least-32-characters-long';
  const timestamp = '1798765432';
  const body = '{"amountAoa":2500,"methodCode":"mcx_express"}';
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
  assert.equal(signApiGradePaymentRequest(secret, timestamp, body), expected);
});

test('ApiGrade config requires HTTPS, server HMAC secret, callback secret and public Paguei URL', () => {
  configure();
  const config = getApiGradePaymentConfig();
  assert.equal(config.missing.length, 0);
  assert.equal(config.baseUrl, 'https://api.apigrade.test');
  assert.equal(config.callbackUrl, 'https://paguei.ai.studio/api/payments/apigrade-webhook');
  process.env.APIGRADE_BASE_URL = 'http://api.apigrade.test';
  assert.ok(getApiGradePaymentConfig().missing.some((item) => item.includes('APIGRADE_BASE_URL')));
  restore();
});

test('Paguei adapter sends signed normalized charge to ApiGrade, not to any payment processor', async () => {
  configure();
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
  const fetcher: typeof fetch = async (url, init) => {
    calls.push({
      url: String(url),
      method: String(init?.method || 'GET'),
      headers: (init?.headers || {}) as Record<string, string>,
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    if (String(url).includes('/api/v1/payments/charges')) {
      return new Response(JSON.stringify({
        ok: true,
        replayed: false,
        payment: {
          id: 'pay_apigrade_001',
          reference: 'PG-ORDER-001',
          amountAoa: 2500,
          currency: 'AOA',
          methodCode: 'mcx_express',
          providerCode: 'momenu',
          providerTransactionId: 'provider-tx-001',
          status: 'pending',
          callbackStatus: 'pending',
        },
      }), { status: 201 });
    }
    throw new Error(`Unexpected URL: ${String(url)}`);
  };
  const adapter = new ApiGradePaymentProviderAdapter('live', fetcher);
  const result = await adapter.createPayment(paymentInput(), 'PG-ORDER-001');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.apigrade.test/api/v1/payments/charges');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers['X-ApiGrade-App-Id'], 'paguei-ao-core');
  assert.equal(calls[0].headers['X-ApiGrade-Org-Id'], 'paguei-ao');
  assert.equal(calls[0].headers['Idempotency-Key'], 'paguei-idem-001');
  assert.match(calls[0].headers['X-ApiGrade-Signature'], /^sha256=[a-f0-9]{64}$/);
  const request = JSON.parse(String(calls[0].body));
  assert.equal(request.merchantReferenceId, 'mrc_internal_123');
  assert.equal(request.amountAoa, 2500);
  assert.equal(request.methodCode, 'mcx_express');
  assert.equal(request.environment, 'production');
  assert.equal(request.callback.url, 'https://paguei.ai.studio/api/payments/apigrade-webhook');
  assert.equal(request.callback.secret, 'webhook-secret-that-is-at-least-32-characters-long');
  assert.equal('momenuApiKey' in request, false);
  assert.equal('x-api-key' in calls[0].headers, false);
  assert.equal(result.providerCode, 'apigrade');
  assert.equal(result.providerTransactionId, 'pay_apigrade_001');
  assert.equal(result.status, 'pending');
  assert.equal(result.splitConfirmedByProvider, false);
  assert.equal(result.providerMetadata?.apiGradeProviderTransactionId, 'provider-tx-001');
  restore();
});

test('ApiGrade provider health probe is read-only and checks the requested environment', async () => {
  configure();
  const urls: string[] = [];
  const health = await probeApiGradePaymentGateway('test', async (url) => {
    urls.push(String(url));
    return new Response(JSON.stringify({
      ok: true,
      ready: true,
      environment: 'test',
      activeProvider: 'appypay',
      databaseConnected: true,
      message: 'Sandbox ready',
    }), { status: 200 });
  });
  assert.equal(health.ready, true);
  assert.equal(health.activeProvider, 'appypay');
  assert.equal(new URL(urls[0]).searchParams.get('environment'), 'test');
  restore();
});

test('ambiguous ApiGrade POST outcome is recovered by the same idempotency key without a second POST', async () => {
  configure();
  let calls = 0;
  const fetcher: typeof fetch = async (url, init) => {
    calls++;
    if (String(url).endsWith('/api/v1/payments/charges') && init?.method === 'POST') {
      throw new Error('simulated network timeout after request send');
    }
    if (String(url).includes('/api/v1/payments/by-idempotency/paguei-idem-001')) {
      return new Response(JSON.stringify({
        ok: true,
        payment: {
          id: 'pay_recovered_001',
          reference: 'PG-ORDER-001',
          providerCode: 'momenu',
          providerTransactionId: 'provider-tx-002',
          status: 'pending',
          callbackStatus: 'retrying',
        },
      }), { status: 200 });
    }
    throw new Error(`Unexpected URL: ${String(url)}`);
  };
  const adapter = new ApiGradePaymentProviderAdapter('live', fetcher);
  const result = await adapter.createPayment(paymentInput(), 'PG-ORDER-001');
  assert.equal(calls, 2);
  assert.equal(result.providerTransactionId, 'pay_recovered_001');
  assert.equal(result.status, 'pending');
  restore();
});

test('unrecoverable ambiguous ApiGrade outcome remains pending with a lookup handle, not failed', async () => {
  configure();
  const fetcher: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/api/v1/payments/charges') && init?.method === 'POST') {
      throw new Error('simulated timeout');
    }
    return new Response(JSON.stringify({ ok: false, error: 'PAYMENT_NOT_FOUND_FOR_IDEMPOTENCY_KEY' }), { status: 404 });
  };
  const adapter = new ApiGradePaymentProviderAdapter('live', fetcher);
  const result = await adapter.createPayment(paymentInput(), 'PG-ORDER-001');
  assert.equal(result.ok, true);
  assert.equal(result.status, 'pending');
  assert.equal(result.providerTransactionId, 'idem:paguei-idem-001');
  assert.equal(result.failureCode, 'APIGRADE_RESULT_UNKNOWN');
  restore();
});
