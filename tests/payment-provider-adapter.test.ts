import test from 'node:test';
import assert from 'node:assert/strict';
import { getEnvConfig } from '../src/server/config/env.ts';
import {
  HttpJsonPaymentProviderAdapter,
  IziPayProviderAdapter,
  AppyPayProviderAdapter,
  clearIziPayTokenCacheForTests,
  clearAppyPayTokenCacheForTests,
  createPaymentWithProviderFallback,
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

function iziConfig(overrides: Record<string, unknown> = {}) {
  return {
    ...config(),
    paymentProviderCode: 'izi_pay',
    iziPayBaseUrl: 'https://pay-sandbox.izipay.ao',
    iziPayClientId: 'sandbox-client-id',
    iziPayClientSecret: 'sandbox-client-secret',
    iziPayScope: 'izi-api',
    iziPayWebhookSecret: 'sandbox-webhook-secret',
    ...overrides,
  } as ReturnType<typeof getEnvConfig>;
}

test('IZI Pay adapter authenticates with OAuth client credentials and creates an MCX one-time purchase', async () => {
  clearIziPayTokenCacheForTests();
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/connect/token')) {
      return new Response(JSON.stringify({ access_token: 'sandbox-access-token', expires_in: 3600 }), { status: 200 });
    }
    return new Response(JSON.stringify({
      id: 'provider-id-1',
      internalId: 'internal-id-1',
      providerId: 'emis-id-1',
      reference: 'PG-TEST-001',
      status: 'Pending',
    }), { status: 201 });
  };
  const adapter = new IziPayProviderAdapter(iziConfig(), fetcher);
  const result = await adapter.createPayment(paymentInput);

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://pay-sandbox.izipay.ao/connect/token');
  assert.match(String(calls[0].init?.body), /grant_type=client_credentials/);
  assert.match(String(calls[0].init?.body), /client_id=sandbox-client-id/);
  assert.equal(calls[1].url, 'https://pay-sandbox.izipay.ao/api/payments');
  assert.equal((calls[1].init?.headers as Record<string, string>).Authorization, 'Bearer sandbox-access-token');
  const payload = JSON.parse(String(calls[1].init?.body));
  assert.equal(payload.paymentType, 'GPO');
  assert.equal(payload.currency, 'AOA');
  assert.equal(payload.reference, 'PG-TEST-001');
  assert.equal(payload.metadata.paymentMethod, 'onetimepurchase');
  assert.equal(payload.metadata.phoneNumber, '923456789');
  assert.equal(payload.metadata.idempotencyKey, 'idem-test-001');
  assert.equal(payload.metadata.custom.pagueiReference, 'PG-TEST-001');
  assert.equal(result.ok, true);
  assert.equal(result.providerCode, 'izi_pay');
  assert.equal(result.providerTransactionId, 'internal-id-1');
  assert.equal(result.status, 'pending');
  assert.equal(result.splitConfirmedByProvider, false);
});

test('IZI Pay adapter creates a dynamic Multicaixa reference without confusing it with a paid transaction', async () => {
  clearIziPayTokenCacheForTests();
  let paymentPayload: Record<string, any> = {};
  const fetcher: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/connect/token')) {
      return new Response(JSON.stringify({ access_token: 'ppr-token', expires_in: 3600 }), { status: 200 });
    }
    paymentPayload = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({
      id: 'reference-record-id',
      entity: '10142',
      reference: '123456789',
      status: 'Pending',
    }), { status: 201 });
  };
  const adapter = new IziPayProviderAdapter(iziConfig(), fetcher);
  const result = await adapter.createPayment({ ...paymentInput, methodCode: 'bank_reference' });
  assert.equal(paymentPayload.referenceType, 'Dynamic');
  assert.match(paymentPayload.reference, /^\\d{9,15}$/);
  assert.equal(paymentPayload.customMetadata.pagueiReference, 'PG-TEST-001');
  assert.equal(result.status, 'pending');
  assert.equal(result.entityCode, '10142');
  assert.equal(result.atmReferenceNumber, '123456789');
  assert.notEqual(result.status, 'succeeded');
});

test('IZI Pay only marks a payment completed when the provider status is Completed', async () => {
  clearIziPayTokenCacheForTests();
  const fetcher: typeof fetch = async (url) => String(url).endsWith('/connect/token')
    ? new Response(JSON.stringify({ access_token: 'completed-token', expires_in: 3600 }), { status: 200 })
    : new Response(JSON.stringify({ id: 'id-2', internalId: 'internal-2', status: 'Completed' }), { status: 201 });
  const adapter = new IziPayProviderAdapter(iziConfig(), fetcher);
  const result = await adapter.createPayment(paymentInput);
  assert.equal(result.status, 'succeeded');
});

test('IZI Pay network failures remain pending to prevent duplicate payment attempts', async () => {
  clearIziPayTokenCacheForTests();
  const fetcher: typeof fetch = async (url) => {
    if (String(url).endsWith('/connect/token')) {
      return new Response(JSON.stringify({ access_token: 'timeout-token', expires_in: 3600 }), { status: 200 });
    }
    throw new Error('simulated timeout');
  };
  const adapter = new IziPayProviderAdapter(iziConfig(), fetcher);
  const result = await adapter.createPayment(paymentInput);
  assert.equal(result.ok, false);
  assert.equal(result.status, 'pending');
  assert.equal(result.failureCode, 'PROVIDER_RESULT_UNKNOWN');
});

test('IZI Pay status lookup uses the stored payment identifier and maps Completed', async () => {
  clearIziPayTokenCacheForTests();
  const urls: string[] = [];
  const fetcher: typeof fetch = async (url) => {
    urls.push(String(url));
    if (String(url).endsWith('/connect/token')) {
      return new Response(JSON.stringify({ access_token: 'status-token', expires_in: 3600 }), { status: 200 });
    }
    return new Response(JSON.stringify({ internalId: 'internal-lookup-id', status: 'Completed' }), { status: 200 });
  };
  const adapter = new IziPayProviderAdapter(iziConfig(), fetcher);
  const result = await adapter.getPayment('internal-lookup-id');
  assert.equal(urls[1], 'https://pay-sandbox.izipay.ao/api/payments/internal-lookup-id');
  assert.equal(result.ok, true);
  assert.equal(result.status, 'succeeded');
});

test('IZI Pay webhook HMAC verifies the exact raw body using Base64 signatures', async () => {
  const crypto = await import('node:crypto');
  const { verifyIziPayWebhook } = await import('../api/_lib/webhookCore.ts');
  const secret = 'izi_webhook_secret_test';
  const rawBody = Buffer.from(JSON.stringify({
    paymentId: 'internal-payment-1',
    status: 'Completed',
    reference: 'PG-TEST-001',
    metadata: { custom: { pagueiReference: 'PG-TEST-001' } },
  }));
  const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
  assert.equal(verifyIziPayWebhook(secret, rawBody, signature), true);
  assert.equal(verifyIziPayWebhook('wrong-secret', rawBody, signature), false);
  assert.equal(verifyIziPayWebhook(secret, Buffer.from('different body'), signature), false);
});

test('provider fallback uses the secondary only after a definitive authentication rejection', async () => {
  clearIziPayTokenCacheForTests();
  const names = [
    'NODE_ENV', 'PAYMENT_PROVIDER_CODE', 'PAYMENT_PROVIDER_FALLBACK_CODE',
    'PAYMENT_PROVIDER_API_KEY', 'PAYMENT_PROVIDER_BASE_URL', 'PAYMENT_PROVIDER_CREATE_PATH',
    'PAYMENT_PROVIDER_STATUS_PATH', 'PAYMENT_PROVIDER_AUTH_HEADER', 'PAYMENT_PROVIDER_AUTH_SCHEME',
    'PAYMENT_PROVIDER_TIMEOUT_MS', 'PAYMENT_PROVIDER_WEBHOOK_SECRET',
    'IZIPAY_BASE_URL', 'IZIPAY_CLIENT_ID', 'IZIPAY_CLIENT_SECRET', 'IZIPAY_SCOPE', 'IZIPAY_WEBHOOK_SECRET',
  ];
  const previous = new Map(names.map((name) => [name, process.env[name]]));
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  try {
    process.env.NODE_ENV = 'test';
    process.env.PAYMENT_PROVIDER_CODE = 'custom_http';
    process.env.PAYMENT_PROVIDER_FALLBACK_CODE = 'izi_pay';
    process.env.PAYMENT_PROVIDER_API_KEY = 'generic-test-key';
    process.env.PAYMENT_PROVIDER_BASE_URL = 'https://generic.example.test';
    process.env.PAYMENT_PROVIDER_CREATE_PATH = '/v1/payments';
    process.env.PAYMENT_PROVIDER_STATUS_PATH = '/v1/payments/{id}';
    process.env.PAYMENT_PROVIDER_AUTH_HEADER = 'Authorization';
    process.env.PAYMENT_PROVIDER_AUTH_SCHEME = 'Bearer';
    process.env.PAYMENT_PROVIDER_TIMEOUT_MS = '5000';
    process.env.PAYMENT_PROVIDER_WEBHOOK_SECRET = 'generic-webhook-secret';
    process.env.IZIPAY_BASE_URL = 'https://pay-sandbox.izipay.ao';
    process.env.IZIPAY_CLIENT_ID = 'izi-client-id';
    process.env.IZIPAY_CLIENT_SECRET = 'izi-client-secret';
    process.env.IZIPAY_SCOPE = 'izi-api';
    process.env.IZIPAY_WEBHOOK_SECRET = 'izi-webhook-secret';
    globalThis.fetch = async (url) => {
      const target = String(url);
      calls.push(target);
      if (target === 'https://generic.example.test/v1/payments') {
        return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
      }
      if (target.endsWith('/connect/token')) {
        return new Response(JSON.stringify({ access_token: 'fallback-token', expires_in: 3600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ id: 'izi-id', internalId: 'izi-internal', status: 'Pending' }), { status: 201 });
    };
    const result = await createPaymentWithProviderFallback(paymentInput);
    assert.equal(result.ok, true);
    assert.equal(result.providerCode, 'izi_pay');
    assert.equal(calls[0], 'https://generic.example.test/v1/payments');
    assert.ok(calls.some((url) => url.endsWith('/connect/token')));
    assert.ok(calls.some((url) => url.endsWith('/api/payments')));
  } finally {
    globalThis.fetch = originalFetch;
    for (const name of names) {
      const value = previous.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    clearIziPayTokenCacheForTests();
  }
});

test('provider fallback never retries another provider after an ambiguous timeout', async () => {
  const names = [
    'NODE_ENV', 'PAYMENT_PROVIDER_CODE', 'PAYMENT_PROVIDER_FALLBACK_CODE',
    'PAYMENT_PROVIDER_API_KEY', 'PAYMENT_PROVIDER_BASE_URL', 'PAYMENT_PROVIDER_CREATE_PATH',
    'PAYMENT_PROVIDER_STATUS_PATH', 'PAYMENT_PROVIDER_WEBHOOK_SECRET',
    'IZIPAY_CLIENT_ID', 'IZIPAY_CLIENT_SECRET', 'IZIPAY_WEBHOOK_SECRET',
  ];
  const previous = new Map(names.map((name) => [name, process.env[name]]));
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  try {
    process.env.NODE_ENV = 'test';
    process.env.PAYMENT_PROVIDER_CODE = 'custom_http';
    process.env.PAYMENT_PROVIDER_FALLBACK_CODE = 'izi_pay';
    process.env.PAYMENT_PROVIDER_API_KEY = 'generic-test-key';
    process.env.PAYMENT_PROVIDER_BASE_URL = 'https://generic.example.test';
    process.env.PAYMENT_PROVIDER_CREATE_PATH = '/v1/payments';
    process.env.PAYMENT_PROVIDER_STATUS_PATH = '/v1/payments/{id}';
    process.env.PAYMENT_PROVIDER_WEBHOOK_SECRET = 'generic-webhook-secret';
    process.env.IZIPAY_CLIENT_ID = 'izi-client-id';
    process.env.IZIPAY_CLIENT_SECRET = 'izi-client-secret';
    process.env.IZIPAY_WEBHOOK_SECRET = 'izi-webhook-secret';
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      throw new Error('simulated timeout');
    };
    const result = await createPaymentWithProviderFallback(paymentInput);
    assert.equal(result.ok, false);
    assert.equal(result.status, 'pending');
    assert.equal(result.failureCode, 'PROVIDER_RESULT_UNKNOWN');
    assert.equal(calls.length, 1);
    assert.equal(calls[0], 'https://generic.example.test/v1/payments');
  } finally {
    globalThis.fetch = originalFetch;
    for (const name of names) {
      const value = previous.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

function appyConfig(overrides: Record<string, unknown> = {}) {
  return {
    ...config(),
    paymentProviderCode: 'appy_pay',
    appyPayBaseUrl: 'https://gwy-api-tst.appypay.co.ao',
    appyPayTokenUrl: 'https://login.microsoftonline.com/appypaydev.onmicrosoft.com/oauth2/token',
    appyPayResourceId: 'sandbox-resource-id',
    appyPayClientId: 'sandbox-client-id',
    appyPayClientSecret: 'sandbox-client-secret',
    appyPayGpoApiKey: 'sandbox-gpo-key',
    appyPayRefApiKey: 'sandbox-ref-key',
    appyPayWebhookUsername: 'webhook-user',
    appyPayWebhookPassword: 'webhook-password',
    ...overrides,
  } as ReturnType<typeof getEnvConfig>;
}

test('AppyPay adapter obtains OAuth token and creates MCX charge using documented v2.0 contract', async () => {
  clearAppyPayTokenCacheForTests();
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (url, init) => {
    const target = String(url);
    calls.push({ url: target, init });
    if (target.includes('/oauth2/token')) {
      return new Response(JSON.stringify({ access_token: 'appy-sandbox-token', expires_in: '3599' }), { status: 200 });
    }
    if (init?.method === 'GET') return new Response('', { status: 404 });
    return new Response(JSON.stringify({
      id: 'charge-id-1',
      responseStatus: { successful: true, status: 'Success', code: 101, message: 'Accepted', source: 'GPO' },
    }), { status: 200 });
  };
  const adapter = new AppyPayProviderAdapter(appyConfig(), fetcher);
  const result = await adapter.createPayment(paymentInput);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, 'https://login.microsoftonline.com/appypaydev.onmicrosoft.com/oauth2/token');
  assert.match(String(calls[0].init?.body), /grant_type=client_credentials/);
  assert.match(String(calls[0].init?.body), /resource=sandbox-resource-id/);
  assert.equal(calls[1].url.includes('/v2.0/charges/'), true);
  assert.equal(calls[2].url, 'https://gwy-api-tst.appypay.co.ao/v2.0/charges');
  assert.equal((calls[2].init?.headers as Record<string, string>).Authorization, 'Bearer appy-sandbox-token');
  const payload = JSON.parse(String(calls[2].init?.body));
  assert.equal(payload.currency, 'AOA');
  assert.equal(payload.paymentMethod, 'GPO_sandbox-gpo-key');
  assert.equal(payload.paymentInfo.phoneNumber, '923456789');
  assert.equal(payload.merchantTransactionId.length, 15);
  assert.match(payload.merchantTransactionId, /^[A-F0-9]{15}$/);
  assert.equal(result.providerCode, 'appy_pay');
  assert.equal(result.status, 'pending');
  assert.equal(result.providerTransactionId, payload.merchantTransactionId);
  assert.equal(result.providerMetadata?.chargeId, 'charge-id-1');
});

test('AppyPay adapter creates a fixed bank reference and preserves the returned entity and reference', async () => {
  clearAppyPayTokenCacheForTests();
  let payload: Record<string, any> = {};
  const fetcher: typeof fetch = async (url, init) => {
    if (String(url).includes('/oauth2/token')) {
      return new Response(JSON.stringify({ access_token: 'appy-ref-token', expires_in: 3600 }), { status: 200 });
    }
    if (init?.method === 'GET') return new Response('', { status: 404 });
    payload = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({
      id: 'reference-charge-id',
      responseStatus: {
        successful: true,
        status: 'Success',
        code: 101,
        source: 'REF',
        reference: { entity: '00348', referenceNumber: '123456789' },
      },
    }), { status: 200 });
  };
  const adapter = new AppyPayProviderAdapter(appyConfig(), fetcher);
  const result = await adapter.createPayment({ ...paymentInput, methodCode: 'bank_reference' });
  assert.equal(payload.paymentMethod, 'REF_sandbox-ref-key');
  assert.equal(payload.paymentInfo.referenceNumber.length, 9);
  assert.equal(payload.paymentInfo.dueDate.length > 0, true);
  assert.equal(result.status, 'pending');
  assert.equal(result.entityCode, '00348');
  assert.equal(result.atmReferenceNumber, '123456789');
});

test('AppyPay preflight returns an existing charge instead of creating a duplicate', async () => {
  clearAppyPayTokenCacheForTests();
  let postCount = 0;
  const fetcher: typeof fetch = async (url, init) => {
    if (String(url).includes('/oauth2/token')) {
      return new Response(JSON.stringify({ access_token: 'appy-existing-token', expires_in: 3600 }), { status: 200 });
    }
    if (init?.method === 'GET') {
      return new Response(JSON.stringify({
        id: 'existing-charge',
        responseStatus: { successful: true, status: 'Success', code: 100 },
      }), { status: 200 });
    }
    postCount++;
    return new Response('{}', { status: 201 });
  };
  const adapter = new AppyPayProviderAdapter(appyConfig(), fetcher);
  const result = await adapter.createPayment(paymentInput);
  assert.equal(result.status, 'succeeded');
  assert.equal(postCount, 0);
});

test('AppyPay callback Basic authentication validates configured credentials', async () => {
  const { verifyAppyPayWebhook } = await import('../api/_lib/webhookCore.ts');
  const authorization = `Basic ${Buffer.from('webhook-user:webhook-password').toString('base64')}`;
  assert.equal(verifyAppyPayWebhook('webhook-user', 'webhook-password', authorization), true);
  assert.equal(verifyAppyPayWebhook('wrong-user', 'webhook-password', authorization), false);
  assert.equal(verifyAppyPayWebhook('webhook-user', 'wrong-password', authorization), false);
  assert.equal(verifyAppyPayWebhook('webhook-user', 'webhook-password', 'Bearer token'), false);
});

test('IZI Pay webhook acknowledges a valid signed test event with Success true', async () => {
  const crypto = await import('node:crypto');
  const { handlePaymentWebhook } = await import('../api/_lib/webhookCore.ts');
  const names = ['NODE_ENV', 'PAYMENT_PROVIDER_CODE', 'IZIPAY_WEBHOOK_SECRET'];
  const previous = new Map(names.map((name) => [name, process.env[name]]));
  try {
    process.env.NODE_ENV = 'test';
    process.env.PAYMENT_PROVIDER_CODE = 'izi_pay';
    process.env.IZIPAY_WEBHOOK_SECRET = 'izi-hook-test-secret';
    const rawBody = Buffer.from(JSON.stringify({
      event: 'webhook.test',
      test: true,
      merchantTransactionId: 'TEST-IZI-001',
      operationStatus: 'test',
    }));
    const signature = crypto.createHmac('sha256', process.env.IZIPAY_WEBHOOK_SECRET).update(rawBody).digest('base64');
    let status = 0;
    let responseBody: Record<string, unknown> = {};
    const response = {
      status(code: number) { status = code; return response; },
      json(payload: unknown) { responseBody = payload as Record<string, unknown>; },
    };
    await handlePaymentWebhook({
      method: 'POST',
      headers: {
        'x-izi-signature': signature,
        'x-izi-event-type': 'webhook.test',
        'x-webhook-id': 'izi-test-webhook-001',
      },
      rawBody,
    }, response);
    assert.equal(status, 200);
    assert.equal(responseBody.Success, true);
    assert.equal(responseBody.received, true);
  } finally {
    for (const name of names) {
      const value = previous.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('IZI Pay PPR Access-Key callback is authenticated and acknowledged with required fields', async () => {
  const { handlePaymentWebhook, verifyIziPayAccessKey } = await import('../api/_lib/webhookCore.ts');
  const names = ['NODE_ENV', 'PAYMENT_PROVIDER_CODE', 'IZIPAY_WEBHOOK_SECRET', 'IZIPAY_WEBHOOK_ACCESS_KEY'];
  const previous = new Map(names.map((name) => [name, process.env[name]]));
  try {
    process.env.NODE_ENV = 'test';
    process.env.PAYMENT_PROVIDER_CODE = 'izi_pay';
    delete process.env.IZIPAY_WEBHOOK_SECRET;
    process.env.IZIPAY_WEBHOOK_ACCESS_KEY = 'ppr-access-key-test';
    assert.equal(verifyIziPayAccessKey('ppr-access-key-test', 'ppr-access-key-test'), true);
    assert.equal(verifyIziPayAccessKey('wrong-key', 'ppr-access-key-test'), false);
    const rawBody = Buffer.from(JSON.stringify({
      event: 'webhook.test',
      test: true,
      idTransacao: 'transaction-test',
      refPagamento: '123456789',
      montantePago: 2500,
      Id: 'izi-ppr-webhook-test-001',
    }));
    let status = 0;
    let responseBody: Record<string, unknown> = {};
    const response = {
      status(code: number) { status = code; return response; },
      json(payload: unknown) { responseBody = payload as Record<string, unknown>; },
    };
    await handlePaymentWebhook({
      method: 'POST',
      headers: { 'Access-Key': 'ppr-access-key-test' },
      rawBody,
    }, response);
    assert.equal(status, 200);
    assert.equal(responseBody.Success, true);
    assert.equal(responseBody.Obs, 'Notificação processada com sucesso');
    assert.equal(responseBody.Id, 'izi-ppr-webhook-test-001');
  } finally {
    for (const name of names) {
      const value = previous.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('IZI Pay reference status uses the dedicated PPR status endpoint', async () => {
  clearIziPayTokenCacheForTests();
  const urls: string[] = [];
  const fetcher: typeof fetch = async (url) => {
    urls.push(String(url));
    if (String(url).endsWith('/connect/token')) {
      return new Response(JSON.stringify({ access_token: 'ppr-status-token', expires_in: 3600 }), { status: 200 });
    }
    return new Response(JSON.stringify({
      reference: '123456789',
      status: 'Completed',
      referenceStatus: 'Paid',
      entity: '00273',
    }), { status: 200 });
  };
  const adapter = new IziPayProviderAdapter(iziConfig(), fetcher);
  const result = await adapter.getPayment('123456789', 'bank_reference');
  assert.equal(urls[1], 'https://pay-sandbox.izipay.ao/api/references/ppr/123456789');
  assert.equal(result.ok, true);
  assert.equal(result.status, 'succeeded');
});

test('IZI Pay can cancel an unpaid PPR reference through the documented DELETE endpoint', async () => {
  clearIziPayTokenCacheForTests();
  const urls: Array<{ url: string; method?: string }> = [];
  const fetcher: typeof fetch = async (url, init) => {
    urls.push({ url: String(url), method: init?.method });
    if (String(url).endsWith('/connect/token')) {
      return new Response(JSON.stringify({ access_token: 'ppr-cancel-token', expires_in: 3600 }), { status: 200 });
    }
    return new Response(null, { status: 204 });
  };
  const adapter = new IziPayProviderAdapter(iziConfig(), fetcher);
  const result = await adapter.cancelPayment('123456789', 'bank_reference');
  assert.equal(urls[1].url, 'https://pay-sandbox.izipay.ao/api/references/ppr/123456789');
  assert.equal(urls[1].method, 'DELETE');
  assert.equal(result.ok, true);
});
