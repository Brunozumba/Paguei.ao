import test from 'node:test';
import assert from 'node:assert/strict';
import { getEnvConfig } from '../src/server/config/env.ts';
import {
  HttpJsonPaymentProviderAdapter,
  type ProviderCreatePaymentInput,
} from '../src/server/services/paymentProviders.ts';

const paymentInput: ProviderCreatePaymentInput = {
  reference: 'PG-TEST-001',
  merchantId: 'merchant-test-001',
  amountAoa: 5000,
  methodCode: 'mcx_express',
  productName: 'Encomenda de teste',
  customerPhone: '923456789',
  customerName: 'Cliente Teste',
  idempotencyKey: 'idem-test-001',
};

function config(overrides: Record<string, unknown> = {}) {
  return {
    ...getEnvConfig(),
    isProd: false,
    paymentProviderCode: 'provider_test',
    paymentProviderApiKey: 'test_secret_never_logged',
    paymentProviderBaseUrl: 'https://payments.example.test',
    paymentProviderCreatePath: '/v1/payments',
    paymentProviderStatusPath: '/v1/payments/{id}',
    paymentProviderAuthHeader: 'Authorization',
    paymentProviderAuthScheme: 'Bearer',
    paymentProviderTimeoutMs: 5000,
    ...overrides,
  } as ReturnType<typeof getEnvConfig>;
}

test('generic provider sends normalized payment, credentials server-side and idempotency key', async () => {
  let requestedUrl = '';
  let requestedInit: RequestInit | undefined;
  const fetcher: typeof fetch = async (url, init) => {
    requestedUrl = String(url);
    requestedInit = init;
    return new Response(JSON.stringify({
      id: 'remote-payment-123',
      status: 'pending',
      checkout_url: 'https://checkout.example.test/pay/123',
    }), { status: 201, headers: { 'content-type': 'application/json' } });
  };
  const adapter = new HttpJsonPaymentProviderAdapter(config(), fetcher);
  const result = await adapter.createPayment(paymentInput);

  assert.equal(requestedUrl, 'https://payments.example.test/v1/payments');
  assert.equal((requestedInit?.headers as Record<string, string>).Authorization, 'Bearer test_secret_never_logged');
  assert.equal((requestedInit?.headers as Record<string, string>)['Idempotency-Key'], 'idem-test-001');
  const body = JSON.parse(String(requestedInit?.body));
  assert.equal(body.amount, 5000);
  assert.equal(body.currency, 'AOA');
  assert.equal(body.payment_method, 'mcx_express');
  assert.equal(body.reference, 'PG-TEST-001');
  assert.equal(result.ok, true);
  assert.equal(result.providerCode, 'provider_test');
  assert.equal(result.providerTransactionId, 'remote-payment-123');
  assert.equal(result.status, 'pending');
  assert.equal(result.invoiceUrl, 'https://checkout.example.test/pay/123');
  assert.equal(result.splitConfirmedByProvider, false);
});

test('generic provider treats rejected credentials as a definitive configuration failure', async () => {
  const adapter = new HttpJsonPaymentProviderAdapter(config(), async () =>
    new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }));
  const result = await adapter.createPayment(paymentInput);
  assert.equal(result.ok, false);
  assert.equal(result.status, 'failed');
  assert.equal(result.failureCode, 'PROVIDER_AUTH_REJECTED');
});

test('generic provider leaves server errors ambiguous for reconciliation, not fallback', async () => {
  const adapter = new HttpJsonPaymentProviderAdapter(config(), async () =>
    new Response(JSON.stringify({ message: 'temporary failure' }), { status: 503 }));
  const result = await adapter.createPayment(paymentInput);
  assert.equal(result.ok, false);
  assert.equal(result.status, 'pending');
  assert.equal(result.failureCode, 'PROVIDER_RESULT_UNKNOWN');
});

test('generic provider leaves network timeouts ambiguous to prevent duplicate charges', async () => {
  const adapter = new HttpJsonPaymentProviderAdapter(config(), async () => {
    throw new Error('simulated timeout');
  });
  const result = await adapter.createPayment(paymentInput);
  assert.equal(result.ok, false);
  assert.equal(result.status, 'pending');
  assert.equal(result.failureCode, 'PROVIDER_RESULT_UNKNOWN');
});

test('generic provider rejects successful responses without a transaction identifier', async () => {
  const adapter = new HttpJsonPaymentProviderAdapter(config(), async () =>
    new Response(JSON.stringify({ success: true, status: 'paid' }), { status: 200 }));
  const result = await adapter.createPayment(paymentInput);
  assert.equal(result.ok, false);
  assert.equal(result.status, 'pending');
  assert.equal(result.failureCode, 'PROVIDER_RESPONSE_UNRECOGNIZED');
});

test('generic provider queries normalized status using an encoded transaction id', async () => {
  let requestedUrl = '';
  const adapter = new HttpJsonPaymentProviderAdapter(config(), async (url) => {
    requestedUrl = String(url);
    return new Response(JSON.stringify({ data: { status: 'paid' } }), { status: 200 });
  });
  const result = await adapter.getPayment('remote/id 123');
  assert.equal(requestedUrl, 'https://payments.example.test/v1/payments/remote%2Fid%20123');
  assert.equal(result.ok, true);
  assert.equal(result.status, 'succeeded');
});

test('generic provider never claims that unsupported split or refund operations succeeded', async () => {
  const adapter = new HttpJsonPaymentProviderAdapter(config());
  assert.equal(adapter.supportsSplit, false);
  assert.equal(adapter.supportsRefunds, false);
  assert.equal((await adapter.cancelPayment('tx-1')).ok, false);
  assert.equal((await adapter.refundPayment('tx-1', 1000)).supported, false);
});
