import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test, { beforeEach } from 'node:test';
import {
  APIGRADE_EVENT_CATALOG,
  getApiGradeRuntimeConfig,
  signApiGradePayload,
  verifyApiGradeInboundSignature,
} from '../src/server/services/apiGradeAdapter.ts';
import {
  __resetApiGradeMemoryStoreForTests,
  adminSetIntegrationStatus,
  createMerchantApiGradeIntegration,
  deleteMerchantApiGradeIntegration,
  getAdminApiGradeOverview,
  getOrCreateGlobalConnection,
  handleApiGradeInboundEvent,
  listMerchantApiGradeIntegrations,
  listMerchantDeliveries,
  processApiGradeRetryQueue,
  queueApiGradeEvent,
  registerOrSyncApiGradeConnection,
  replayApiGradeDelivery,
  revokeApiGradeCredentialState,
  rotateApiGradeCredentialState,
  sanitizeApiGradePayload,
  updateMerchantApiGradeIntegration,
} from '../src/server/services/apiGradeConnectService.ts';

const ENV_KEYS = [
  'APIGRADE_BASE_URL',
  'APIGRADE_APP_ID',
  'APIGRADE_ORG_ID',
  'APIGRADE_SERVER_SECRET',
  'APIGRADE_WEBHOOK_SECRET',
  'APIGRADE_PROTOCOL_CONFIRMED',
];

function clearApiGradeEnv() {
  for (const k of ENV_KEYS) delete process.env[k];
}

function setConfirmedApiGradeEnv() {
  process.env.APIGRADE_BASE_URL = 'https://apigrade.example.com';
  process.env.APIGRADE_APP_ID = 'paguei-ao-prod';
  process.env.APIGRADE_ORG_ID = 'paguei-org';
  process.env.APIGRADE_SERVER_SECRET = 'srv_secret_test_only_1234567890abcdef';
  process.env.APIGRADE_WEBHOOK_SECRET = 'wh_secret_test_only_1234567890abcdef';
  process.env.APIGRADE_PROTOCOL_CONFIRMED = 'true';
}

beforeEach(() => {
  __resetApiGradeMemoryStoreForTests();
  clearApiGradeEnv();
});

test('1. Honest unconfigured state: never reports connected without real env + protocol confirmation', async () => {
  const cfg = getApiGradeRuntimeConfig();
  assert.equal(cfg.configured, false);
  assert.equal(cfg.protocolConfirmed, false);
  assert.ok(cfg.missing.includes('APIGRADE_BASE_URL'));
  assert.ok(cfg.missing.includes('APIGRADE_PROTOCOL_CONFIRMED=true'));

  const res = await registerOrSyncApiGradeConnection({ actorRole: 'admin' });
  assert.equal(res.connection.status, 'unconfigured');
  assert.equal(res.job.status, 'failed');
  assert.ok(res.connection.lastErrorMessage?.includes('APIGRADE_BASE_URL'));
});

test('2. Idempotent server-to-server registration with real signed request & zero duplication', async () => {
  setConfirmedApiGradeEnv();
  const captured: Array<{ url: string; headers: Headers; body: string }> = [];
  const fakeFetch: typeof fetch = async (url, init) => {
    captured.push({
      url: String(url),
      headers: new Headers(init?.headers),
      body: String(init?.body || ''),
    });
    return new Response(JSON.stringify({ id: 'ag_remote_1' }), { status: 200 });
  };

  const first = await registerOrSyncApiGradeConnection({
    actorUserId: 'admin_1',
    idempotencyKey: 'idem_reg_001',
    fetchImpl: fakeFetch,
  });
  assert.equal(first.replayed, false);
  assert.equal(first.connection.status, 'active');
  assert.equal(first.connection.remoteConnectionId, 'ag_remote_1');
  assert.equal(captured.length, 1);
  assert.equal(captured[0].headers.get('x-apigrade-app-id'), 'paguei-ao-prod');
  assert.ok(captured[0].headers.get('x-apigrade-signature')?.startsWith('sha256='));

  // Repeat with same idempotencyKey -> zero duplicate requests
  const second = await registerOrSyncApiGradeConnection({
    actorUserId: 'admin_1',
    idempotencyKey: 'idem_reg_001',
    fetchImpl: fakeFetch,
  });
  assert.equal(second.replayed, true);
  assert.equal(captured.length, 1);
});

test('3. Protocol unconfirmed refuses outbound connection even if secrets exist', async () => {
  setConfirmedApiGradeEnv();
  process.env.APIGRADE_PROTOCOL_CONFIRMED = 'false';
  let called = false;
  const res = await registerOrSyncApiGradeConnection({
    fetchImpl: async () => {
      called = true;
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(called, false);
  assert.equal(res.connection.status, 'awaiting_connection');
  assert.equal(res.connection.lastErrorCode, 'APIGRADE_PROTOCOL_UNCONFIRMED');
});

test('4. Multi-tenant isolation, SSRF protection, secret scrubbing, and soft-delete retention', async () => {
  await assert.rejects(
    () =>
      createMerchantApiGradeIntegration({
        merchantId: 'mrc_a',
        name: 'Local attack',
        endpointUrl: 'http://127.0.0.1:8080/hook',
        events: ['payment.succeeded'],
      }),
    /HTTPS público/,
  );

  const created = await createMerchantApiGradeIntegration({
    merchantId: 'mrc_a',
    name: 'ERP Loja A',
    endpointUrl: 'https://erp-a.example.com/webhooks',
    events: ['payment.succeeded', 'order.created'], // order.created is unavailable and must be filtered out
    externalCredential: 'ext_secret_token_987654',
  });
  assert.equal(created.hasExternalCredential, true);
  assert.equal(created.externalCredentialPreview?.includes('987654'), false);
  assert.deepEqual(created.events, ['payment.succeeded']);

  // Merchant B cannot see, edit, or delete Merchant A's integration
  const listB = await listMerchantApiGradeIntegrations('mrc_b');
  assert.equal(listB.length, 0);
  await assert.rejects(
    () =>
      updateMerchantApiGradeIntegration({
        merchantId: 'mrc_b',
        integrationId: created.id,
        patch: { name: 'Hijack' },
      }),
    /não encontrada/,
  );
  await assert.rejects(
    () =>
      deleteMerchantApiGradeIntegration({
        merchantId: 'mrc_b',
        integrationId: created.id,
      }),
    /não encontrada/,
  );

  // Payload sanitizer removes sensitive fields
  const scrubbed = sanitizeApiGradePayload({
    payment_id: 'pay_1',
    amount_aoa: 5000,
    apiKey: 'sk_live_secret',
    iban: 'AO06000000000000000000000',
    nested: { token: 'abc', safe: true },
  });
  assert.equal('apiKey' in scrubbed, false);
  assert.equal('iban' in scrubbed, false);
  assert.equal('token' in (scrubbed.nested as Record<string, unknown>), false);
  assert.equal((scrubbed.nested as Record<string, unknown>).safe, true);

  // Soft-delete preserves retention window
  const del = await deleteMerchantApiGradeIntegration({
    merchantId: 'mrc_a',
    integrationId: created.id,
  });
  assert.equal(del.deleted, true);
  assert.ok(del.retentionUntil);
  assert.equal((await listMerchantApiGradeIntegrations('mrc_a')).length, 0);
});

test('5. Outbound queue resilience: network outage -> retry -> dead-letter -> manual replay & non-emission of unsupported events', async () => {
  setConfirmedApiGradeEnv();
  await createMerchantApiGradeIntegration({
    merchantId: 'mrc_q',
    name: 'CRM Queued',
    endpointUrl: 'https://crm.example.com/hook',
    events: ['payment.succeeded'],
  });

  // Unsupported event must NOT be queued
  const skipped = await queueApiGradeEvent({
    merchantId: 'mrc_q',
    eventType: 'subscription.created',
    resourceId: 'sub_1',
    payload: { id: 'sub_1' },
  });
  assert.equal(skipped.queued, 0);

  // Network failure queues event safely for retry without throwing
  const queued = await queueApiGradeEvent({
    merchantId: 'mrc_q',
    eventType: 'payment.succeeded',
    resourceId: 'pay_retry_1',
    payload: { payment_id: 'pay_retry_1', amount_aoa: 5000, secret: 'never_emit' },
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    },
  });
  assert.equal(queued.queued, 1);
  assert.equal(queued.delivered, 0);

  const items1 = await listMerchantDeliveries('mrc_q');
  assert.equal(items1.length, 1);
  assert.equal(items1[0].status, 'retrying');
  assert.equal('secret' in items1[0].payload, false);

  // Manual duplicate emission for same resource & eventType is idempotent
  const dup = await queueApiGradeEvent({
    merchantId: 'mrc_q',
    eventType: 'payment.succeeded',
    resourceId: 'pay_retry_1',
    payload: { payment_id: 'pay_retry_1' },
  });
  assert.equal(dup.queued, 0);

  // Replay succeeds when ApiGrade comes back online
  const replayed = await replayApiGradeDelivery({
    deliveryId: items1[0].id,
    actorUserId: 'admin_1',
    fetchImpl: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
  });
  assert.equal(replayed.status, 'delivered');

  // Verify queue processor handles clean empty run
  const qRes = await processApiGradeRetryQueue();
  assert.equal(qRes.processed, 0);
});

test('6. Inbound signed event verification: valid HMAC, replay window, bad signature, duplicate idempotency', async () => {
  setConfirmedApiGradeEnv();
  const body = JSON.stringify({
    eventId: 'in_evt_001',
    eventType: 'integration.status_changed',
    organizationId: 'mrc_in',
    payload: { status: 'ok', apiKey: 'should_strip' },
  });
  const raw = Buffer.from(body, 'utf8');
  const nowTs = String(Math.floor(Date.now() / 1000));
  const validSig = signApiGradePayload(process.env.APIGRADE_WEBHOOK_SECRET!, nowTs, body);

  // Reject bad signature
  await assert.rejects(
    () =>
      handleApiGradeInboundEvent({
        rawBody: raw,
        timestamp: nowTs,
        signature: `sha256=${crypto.randomBytes(32).toString('hex')}`,
        eventIdHeader: 'in_evt_001',
      }),
    /Assinatura ApiGrade inválida/,
  );

  // Reject stale timestamp (replay attack)
  const staleTs = String(Math.floor(Date.now() / 1000) - 900);
  const staleSig = signApiGradePayload(process.env.APIGRADE_WEBHOOK_SECRET!, staleTs, body);
  assert.equal(
    verifyApiGradeInboundSignature({
      secret: process.env.APIGRADE_WEBHOOK_SECRET!,
      timestamp: staleTs,
      signature: staleSig,
      rawBody: raw,
    }).reason,
    'TIMESTAMP_OUT_OF_WINDOW',
  );

  // Accept valid signed event
  const accepted = await handleApiGradeInboundEvent({
    rawBody: raw,
    timestamp: nowTs,
    signature: validSig,
    eventIdHeader: 'in_evt_001',
  });
  assert.equal(accepted.received, true);
  assert.equal(accepted.duplicate, false);

  // Duplicate event returns idempotent duplicate flag
  const duplicate = await handleApiGradeInboundEvent({
    rawBody: raw,
    timestamp: nowTs,
    signature: validSig,
    eventIdHeader: 'in_evt_001',
  });
  assert.equal(duplicate.received, true);
  assert.equal(duplicate.duplicate, true);
});

test('7. Admin credential rotation, revocation, suspension, and audit logs', async () => {
  setConfirmedApiGradeEnv();
  const intg = await createMerchantApiGradeIntegration({
    merchantId: 'mrc_adm',
    name: 'Loja Admin Test',
    endpointUrl: 'https://loja.example.com/hook',
    events: ['payment.created'],
  });

  const suspended = await adminSetIntegrationStatus({
    integrationId: intg.id,
    status: 'suspended',
    actorUserId: 'admin_1',
  });
  assert.equal(suspended.status, 'suspended');

  const rotated = await rotateApiGradeCredentialState({ actorUserId: 'admin_1' });
  assert.equal(rotated.credentialVersion, 2);
  assert.equal(rotated.status, 'needs_intervention');

  const revoked = await revokeApiGradeCredentialState({
    actorUserId: 'admin_1',
    fetchImpl: async () => new Response('{}', { status: 200 }),
  });
  assert.equal(revoked.status, 'suspended');
  assert.ok(revoked.credentialRevokedAt);

  const conn = await getOrCreateGlobalConnection('production');
  assert.equal(conn.status, 'suspended');

  const overview = await getAdminApiGradeOverview();
  assert.ok(overview.auditLogs.length >= 3);
  assert.ok(APIGRADE_EVENT_CATALOG.some((e) => e.eventType === 'payment.succeeded' && e.implemented));
  assert.ok(APIGRADE_EVENT_CATALOG.some((e) => e.eventType === 'order.created' && !e.implemented));
});
