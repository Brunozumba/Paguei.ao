import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  isSafePublicWebhookUrl,
  verifyCsrfForCookieMutation,
  type ServerRequest,
  type ServerResponse,
} from '../src/server/lib/http.ts';
import { pruneRateLimitStore } from '../src/server/services/rateLimitService.ts';
import { isBetterAuthConfigured, getBetterAuth } from '../src/server/auth/betterAuth.ts';
import { betterAuthSchema } from '../src/server/db/betterAuthSchema.ts';
import { scrubEventParams } from '../src/utils/consentAnalytics.ts';
import {
  handleHealthCheck,
  handleOAuthRoute,
  handleV1Route,
} from '../src/server/router/v1Router.ts';
import mcpHandler from '../api/mcp.ts';
import v1VercelHandler from '../api/v1.ts';
import { handleDbInspect } from '../api/_lib/dbHandlers.ts';
import {
  getMemoryStore,
  resetMemoryStoreForTests,
} from '../src/server/storage/store.ts';
import { signOutboundWebhook, verifyOutboundWebhookSignature } from '../src/server/lib/crypto.ts';
import { reconcilePaymentFromProviderWebhook } from '../src/server/services/paymentEngine.ts';
import {
  buildSafeGatewayPayload,
  mapMoMenuCreatePaymentStatus,
  getPaymentApiKey,
  getWebhookSecret,
  persistLivePaymentToNeon,
  resolveMerchantPayoutContext,
} from '../api/_lib/paymentCore.ts';
import { handlePaymentWebhook, mapProviderPaymentStatus, verifySignedWebhook } from '../api/_lib/webhookCore.ts';
import { createPgPoolConfig } from '../src/server/db/client.ts';
import { getEnvConfig } from '../src/server/config/env.ts';
import { initiateExpressPayment } from '../src/services/paymentGateway.ts';
import {
  sendTransactionalEmail,
  sendAnnouncementBroadcastEmail,
  setEmailTransportForTests,
  type EmailSendPayload,
} from '../src/server/services/emailService.ts';

process.env.NODE_ENV = 'test';
process.env.PAGUEI_ADMIN_BOOTSTRAP_EMAIL = 'admin@paguei.ao';
process.env.ADMIN_BOOTSTRAP_EMAIL = 'admin@paguei.ao';
process.env.PAYMENT_WEBHOOK_SECRET = 'whsec_test_provider_secret_9876543210';

interface MockResult {
  status: number;
  body: Record<string, any>;
  headers: Record<string, string | string[]>;
}

async function invokeHandler(
  fn: (req: ServerRequest, res: ServerResponse) => Promise<void>,
  reqInit: {
    method?: string;
    url?: string;
    headers?: Record<string, string>;
    body?: unknown;
    query?: Record<string, string>;
  },
): Promise<MockResult> {
  let status = 200;
  let body: Record<string, any> = {};
  const headers: Record<string, string | string[]> = {};

  const req: ServerRequest = {
    method: reqInit.method ?? 'GET',
    url: reqInit.url ?? '/',
    headers: Object.fromEntries(
      Object.entries(reqInit.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    ),
    body: reqInit.body,
    query: reqInit.query,
    ip: '127.0.0.1',
  };

  const res: ServerResponse & { getHeader?: (n: string) => unknown } = {
    status(code: number) {
      status = code;
      return res;
    },
    setHeader(name: string, value: string | string[]) {
      headers[name.toLowerCase()] = value;
    },
    getHeader(name: string) {
      return headers[name.toLowerCase()];
    },
    json(payload: unknown) {
      body = (payload && typeof payload === 'object' ? payload : { raw: payload }) as Record<string, any>;
    },
    end() {},
  };

  await fn(req, res);
  return { status, body, headers };
}

function callV1(
  method: string,
  path: string,
  options: {
    body?: unknown;
    headers?: Record<string, string>;
    query?: Record<string, string>;
  } = {},
) {
  const clean = path.replace(/^\/api\/v1\/?/, '');
  const segments = clean.split('?')[0].split('/').filter(Boolean);
  return invokeHandler(
    (req, res) => handleV1Route(req, res, segments),
    { method, url: `/api/v1/${clean}`, ...options },
  );
}

function callOAuth(
  method: string,
  action: string,
  options: {
    body?: unknown;
    headers?: Record<string, string>;
    query?: Record<string, string>;
  } = {},
) {
  return invokeHandler(
    (req, res) => handleOAuthRoute(req, res, action),
    { method, url: `/oauth/${action}`, ...options },
  );
}

test('1. GET /api/health returns healthy status honestly without leaking secrets', async () => {
  resetMemoryStoreForTests();
  const res = await invokeHandler(handleHealthCheck, { method: 'GET', url: '/api/health' });
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.data.service, 'PAGUEI! Core API');
  assert.equal(res.body.data.storageMode, 'memory-dev');
  assert.equal(res.body.data.database.configured, false);
  assert.equal(JSON.stringify(res.body).includes('sk_'), false);
});

test('2. Automatic API provisioning on email verification shows Secret Key ONCE and masks thereafter', async () => {
  resetMemoryStoreForTests();

  const reg = await callV1('POST', '/auth/register', {
    body: {
      fullName: 'Ana Luanda',
      businessName: 'Loja Ana Luanda',
      email: 'ana@loja.ao',
      password: 'PasswordSeguro123!',
    },
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.data.verificationRequired, true);
  assert.ok(reg.body.data.verificationToken);

  const verify = await callV1('POST', '/auth/verify-email', {
    body: { token: reg.body.data.verificationToken, businessName: 'Loja Ana Luanda' },
  });
  assert.equal(verify.status, 200);
  assert.equal(verify.body.data.merchant.sandboxEnabled, true);
  assert.equal(verify.body.data.merchant.livePaymentsEnabled, false);
  assert.match(verify.body.data.developerSetup.apiKey.publicKey, /^pk_test_/);
  assert.match(verify.body.data.developerSetup.oneTimeSecretKey, /^sk_test_/);

  const sessionToken = verify.body.data.sessionTokens.sessionToken;
  const rawSecret = verify.body.data.developerSetup.oneTimeSecretKey;

  // Subsequent list MUST NOT return raw secret
  const keysRes = await callV1('GET', '/developer/keys', {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(keysRes.status, 200);
  assert.equal(keysRes.body.data.items.length, 1);
  assert.equal(JSON.stringify(keysRes.body).includes(rawSecret), false);
  assert.match(keysRes.body.data.items[0].secretKeyMasked, /^sk_test_.*•+/);
});

test('3. Sandbox vs Production gating: sk_live_ blocked before admin approval, enabled after approval', async () => {
  resetMemoryStoreForTests();

  // Create Admin
  const regAdmin = await callV1('POST', '/auth/register', {
    body: { fullName: 'Super Admin', email: 'admin@paguei.ao', password: 'AdminPassword123!' },
  });
  const verAdmin = await callV1('POST', '/auth/verify-email', {
    body: { token: regAdmin.body.data.verificationToken },
  });
  const adminToken = verAdmin.body.data.sessionTokens.sessionToken;

  // Create Merchant
  const regM = await callV1('POST', '/auth/register', {
    body: { fullName: 'Carlos Loja', email: 'carlos@loja.ao', password: 'MerchantPass123!' },
  });
  const verM = await callV1('POST', '/auth/verify-email', {
    body: { token: regM.body.data.verificationToken, businessName: 'Carlos Tech' },
  });
  const merchantToken = verM.body.data.sessionTokens.sessionToken;
  const merchantId = verM.body.data.merchant.id;

  // Attempting to create live key before approval MUST fail with 403
  const blockedLive = await callV1('POST', '/developer/keys', {
    headers: { Authorization: `Bearer ${merchantToken}` },
    body: { name: 'Prod Key', environment: 'live' },
  });
  assert.equal(blockedLive.status, 403);
  assert.equal(blockedLive.body.error.code, 'LIVE_ENVIRONMENT_NOT_APPROVED');

  // Merchant attempting admin route MUST fail with 403
  const forbiddenAdmin = await callV1('GET', '/admin/overview', {
    headers: { Authorization: `Bearer ${merchantToken}` },
  });
  assert.equal(forbiddenAdmin.status, 403);

  // Admin approves merchant for live payments
  const approved = await callV1('PATCH', `/admin/merchants/${merchantId}/approval`, {
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { approvalStatus: 'approved', livePaymentsEnabled: true },
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.data.merchant.livePaymentsEnabled, true);

  // Now live key creation succeeds
  const liveKey = await callV1('POST', '/developer/keys', {
    headers: { Authorization: `Bearer ${merchantToken}` },
    body: { name: 'Prod Key', environment: 'live' },
  });
  assert.equal(liveKey.status, 201);
  assert.match(liveKey.body.data.key.publicKey, /^pk_live_/);
  assert.match(liveKey.body.data.oneTimeSecretKey, /^sk_live_/);
});

test('4. API Key permissions, rotation, revocation & MCP authentication', async () => {
  resetMemoryStoreForTests();

  const reg = await callV1('POST', '/auth/register', {
    body: { fullName: 'Dev Ops', email: 'devops@loja.ao', password: 'PasswordSeguro123!' },
  });
  const ver = await callV1('POST', '/auth/verify-email', {
    body: { token: reg.body.data.verificationToken },
  });
  const sessionToken = ver.body.data.sessionTokens.sessionToken;

  // Create read-only API key (no payments:create)
  const roKeyRes = await callV1('POST', '/developer/keys', {
    headers: { Authorization: `Bearer ${sessionToken}` },
    body: { name: 'Read Only', environment: 'test', permissions: ['payments:read'] },
  });
  const roSecret = roKeyRes.body.data.oneTimeSecretKey;
  const roKeyId = roKeyRes.body.data.key.id;

  // Trying to create payment with read-only key fails 403
  const deniedCreate = await callV1('POST', '/payments', {
    headers: { Authorization: `Bearer ${roSecret}` },
    body: { amountAoa: 5000, customerPhone: '923456789', productName: 'Teste' },
  });
  assert.equal(deniedCreate.status, 403);
  assert.equal(deniedCreate.body.error.code, 'INSUFFICIENT_API_KEY_PERMISSION');

  // Rotate key: old key stops working, new key works
  const rotRes = await callV1('POST', `/developer/keys/${roKeyId}/rotate`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(rotRes.status, 200);
  const newSecret = rotRes.body.data.oneTimeSecretKey;

  const oldKeyCall = await callV1('GET', '/payments', {
    headers: { Authorization: `Bearer ${roSecret}` },
  });
  assert.equal(oldKeyCall.status, 401);

  const newKeyCall = await callV1('GET', '/payments', {
    headers: { Authorization: `Bearer ${newSecret}` },
  });
  assert.equal(newKeyCall.status, 200);

  // MCP rejects unauthenticated tool call
  const mcpNoAuth = await invokeHandler(mcpHandler, {
    method: 'POST',
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_reports', arguments: {} } },
  });
  assert.equal(mcpNoAuth.status, 401);

  // MCP succeeds with default full-permission sandbox key
  const fullSecret = ver.body.data.developerSetup.oneTimeSecretKey;
  const mcpOk = await invokeHandler(mcpHandler, {
    method: 'POST',
    headers: { Authorization: `Bearer ${fullSecret}` },
    body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_reports', arguments: {} } },
  });
  assert.equal(mcpOk.status, 200);
  assert.ok(mcpOk.body.result?.content?.[0]?.text);
});

test('5. Multitenant isolation: Merchant B cannot access Merchant A payments, links, webhooks or keys', async () => {
  resetMemoryStoreForTests();

  const regA = await callV1('POST', '/auth/register', {
    body: { fullName: 'Loja A', email: 'a@loja.ao', password: 'PasswordA123!' },
  });
  const verA = await callV1('POST', '/auth/verify-email', {
    body: { token: regA.body.data.verificationToken, businessName: 'Loja A' },
  });
  const skA = verA.body.data.developerSetup.oneTimeSecretKey;
  const keyIdA = verA.body.data.developerSetup.apiKey.id;

  const regB = await callV1('POST', '/auth/register', {
    body: { fullName: 'Loja B', email: 'b@loja.ao', password: 'PasswordB123!' },
  });
  const verB = await callV1('POST', '/auth/verify-email', {
    body: { token: regB.body.data.verificationToken, businessName: 'Loja B' },
  });
  const skB = verB.body.data.developerSetup.oneTimeSecretKey;
  const sessB = verB.body.data.sessionTokens.sessionToken;

  // Merchant A creates payment
  const payA = await callV1('POST', '/payments', {
    headers: { Authorization: `Bearer ${skA}` },
    body: { amountAoa: 10000, customerPhone: '923456789', productName: 'Item A' },
  });
  assert.equal(payA.status, 201);
  const payIdA = payA.body.data.payment.id;

  // Merchant B tries to read or refund Merchant A's payment -> 404
  const readB = await callV1('GET', `/payments/${payIdA}`, {
    headers: { Authorization: `Bearer ${skB}` },
  });
  assert.equal(readB.status, 404);

  const refundB = await callV1('POST', `/payments/${payIdA}/refund`, {
    headers: { Authorization: `Bearer ${skB}` },
    body: { reason: 'Tentativa cross-tenant' },
  });
  assert.equal(refundB.status, 404);

  // Merchant B tries to revoke Merchant A's key -> 403
  const revokeB = await callV1('POST', `/developer/keys/${keyIdA}/revoke`, {
    headers: { Authorization: `Bearer ${sessB}` },
  });
  assert.equal(revokeB.status, 403);
});

test('6. Payments idempotency, cancellation, refund & provider webhook reconciliation', async () => {
  resetMemoryStoreForTests();

  const reg = await callV1('POST', '/auth/register', {
    body: { fullName: 'Pagamentos Tester', email: 'pay@loja.ao', password: 'Password123!' },
  });
  const ver = await callV1('POST', '/auth/verify-email', {
    body: { token: reg.body.data.verificationToken },
  });
  const sk = ver.body.data.developerSetup.oneTimeSecretKey;

  // Idempotent create
  const p1 = await callV1('POST', '/payments', {
    headers: { Authorization: `Bearer ${sk}`, 'Idempotency-Key': 'idem_order_1' },
    body: { amountAoa: 20000, customerPhone: '923456789', productName: 'Curso' },
  });
  assert.equal(p1.status, 201);

  const p1Replay = await callV1('POST', '/payments', {
    headers: { Authorization: `Bearer ${sk}`, 'Idempotency-Key': 'idem_order_1' },
    body: { amountAoa: 20000, customerPhone: '923456789', productName: 'Curso' },
  });
  assert.equal(p1Replay.status, 200);
  assert.equal(p1Replay.body.data.replayedFromIdempotency, true);
  assert.equal(p1Replay.body.data.payment.id, p1.body.data.payment.id);

  // Conflict on same key with different payload -> 409
  const p1Conflict = await callV1('POST', '/payments', {
    headers: { Authorization: `Bearer ${sk}`, 'Idempotency-Key': 'idem_order_1' },
    body: { amountAoa: 99000, customerPhone: '923456789', productName: 'Curso' },
  });
  assert.equal(p1Conflict.status, 409);

  // Refund succeeded payment
  const refundRes = await callV1('POST', `/payments/${p1.body.data.payment.id}/refund`, {
    headers: { Authorization: `Bearer ${sk}` },
    body: { reason: 'Cliente pediu devolução' },
  });
  assert.equal(refundRes.status, 201);
  assert.equal(refundRes.body.data.payment.status, 'refunded');

  // Pending ATM reference -> cancel works
  const atm = await callV1('POST', '/payments', {
    headers: { Authorization: `Bearer ${sk}` },
    body: { amountAoa: 15000, methodCode: 'bank_reference', customerPhone: '923456789', productName: 'Ref ATM' },
  });
  assert.equal(atm.status, 201);
  assert.equal(atm.body.data.payment.status, 'pending');
  assert.ok(atm.body.data.payment.atmReferenceNumber);

  const cancelled = await callV1('POST', `/payments/${atm.body.data.payment.id}/cancel`, {
    headers: { Authorization: `Bearer ${sk}` },
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.data.payment.status, 'cancelled');

  // Another ATM reference reconciled via verified provider webhook
  const atm2 = await callV1('POST', '/payments', {
    headers: { Authorization: `Bearer ${sk}` },
    body: { amountAoa: 8000, methodCode: 'bank_reference', customerPhone: '923456789', productName: 'Ref 2' },
  });
  const rec = await reconcilePaymentFromProviderWebhook({
    reference: atm2.body.data.payment.reference,
    status: 'succeeded',
  });
  assert.equal(rec.matched, true);
  const fetched = await callV1('GET', `/payments/${atm2.body.data.payment.id}`, {
    headers: { Authorization: `Bearer ${sk}` },
  });
  assert.equal(fetched.body.data.payment.status, 'succeeded');
  assert.equal(fetched.body.data.payment.confirmedSource, 'provider_webhook');
});

test('7. Webhooks SSRF protection & HMAC-SHA256 signature verification with replay window', async () => {
  resetMemoryStoreForTests();

  const reg = await callV1('POST', '/auth/register', {
    body: { fullName: 'Hook Tester', email: 'hook@loja.ao', password: 'Password123!' },
  });
  const ver = await callV1('POST', '/auth/verify-email', {
    body: { token: reg.body.data.verificationToken },
  });
  const sk = ver.body.data.developerSetup.oneTimeSecretKey;

  // SSRF / local URL rejected
  const badLocal = await callV1('POST', '/webhooks', {
    headers: { Authorization: `Bearer ${sk}` },
    body: { label: 'Local', url: 'http://127.0.0.1:8080/hook', events: ['payment.succeeded'] },
  });
  assert.equal(badLocal.status, 400);

  // Public HTTPS accepted and signing secret returned once
  const goodWh = await callV1('POST', '/webhooks', {
    headers: { Authorization: `Bearer ${sk}` },
    body: { label: 'Prod Hook', url: 'https://loja.exemplo.ao/webhook', events: ['payment.succeeded'] },
  });
  assert.equal(goodWh.status, 201);
  const whSecret = goodWh.body.data.oneTimeSigningSecret;
  assert.match(whSecret, /^whsec_/);

  // Verify HMAC-SHA256 signing & replay defense
  const nowSec = String(Math.floor(Date.now() / 1000));
  const raw = JSON.stringify({ event: 'payment.succeeded', amount_aoa: 5000 });
  const sig = signOutboundWebhook(whSecret, nowSec, raw);
  assert.equal(verifyOutboundWebhookSignature(whSecret, nowSec, raw, `sha256=${sig}`), true);
  assert.equal(verifyOutboundWebhookSignature(whSecret, nowSec, raw + 'tampered', `sha256=${sig}`), false);
  const oldTs = String(Math.floor(Date.now() / 1000) - 600);
  const oldSig = signOutboundWebhook(whSecret, oldTs, raw);
  assert.equal(verifyOutboundWebhookSignature(whSecret, oldTs, raw, oldSig), false);
});

test('8. OAuth 2.0 + PKCE S256 full flow, refresh rotation & reuse detection', async () => {
  resetMemoryStoreForTests();

  const reg = await callV1('POST', '/auth/register', {
    body: { fullName: 'Connect Merchant', email: 'connect@loja.ao', password: 'Password123!' },
  });
  const ver = await callV1('POST', '/auth/verify-email', {
    body: { token: reg.body.data.verificationToken, businessName: 'Connect Store' },
  });
  const sessionToken = ver.body.data.sessionTokens.sessionToken;

  // Register OAuth client
  const clientRes = await callV1('POST', '/oauth/clients', {
    headers: { Authorization: `Bearer ${sessionToken}` },
    body: {
      name: 'ERP Parceiro',
      redirectUris: ['https://erp.parceiro.ao/oauth/callback'],
      scopes: ['payments:read', 'merchant:read'],
    },
  });
  assert.equal(clientRes.status, 201);
  const clientId = clientRes.body.data.client.clientId;

  // Generate PKCE S256 verifier & challenge
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

  // Authorize (approved)
  const authz = await callOAuth('POST', 'authorize', {
    headers: { Authorization: `Bearer ${sessionToken}` },
    body: {
      client_id: clientId,
      redirect_uri: 'https://erp.parceiro.ao/oauth/callback',
      response_type: 'code',
      scope: 'payments:read merchant:read',
      state: 'csrf_state_123456',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      approved: true,
    },
  });
  assert.equal(authz.status, 200);
  const code = authz.body.data.code;
  assert.ok(code);

  // Wrong verifier rejected
  const badExchange = await callOAuth('POST', 'token', {
    body: {
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      redirect_uri: 'https://erp.parceiro.ao/oauth/callback',
      code_verifier: 'wrong_verifier_000000000000000000',
    },
  });
  assert.equal(badExchange.status, 400);

  // Valid PKCE exchange
  const tokenRes = await callOAuth('POST', 'token', {
    body: {
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      redirect_uri: 'https://erp.parceiro.ao/oauth/callback',
      code_verifier: codeVerifier,
    },
  });
  assert.equal(tokenRes.status, 200);
  const accessToken1 = tokenRes.body.access_token;
  const refreshToken1 = tokenRes.body.refresh_token;
  assert.ok(accessToken1);
  assert.ok(refreshToken1);

  // Userinfo + Introspect
  const userInfo = await callOAuth('GET', 'userinfo', {
    headers: { Authorization: `Bearer ${accessToken1}` },
  });
  assert.equal(userInfo.status, 200);
  assert.equal(userInfo.body.email, 'connect@loja.ao');

  const intro = await callOAuth('POST', 'introspect', { body: { token: accessToken1 } });
  assert.equal(intro.body.active, true);

  // Refresh rotation
  const refreshed = await callOAuth('POST', 'token', {
    body: {
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: refreshToken1,
    },
  });
  assert.equal(refreshed.status, 200);
  const accessToken2 = refreshed.body.access_token;
  assert.notEqual(accessToken2, accessToken1);

  // Reusing old refreshToken1 triggers family revocation!
  const reuseAttack = await callOAuth('POST', 'token', {
    body: {
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: refreshToken1,
    },
  });
  assert.equal(reuseAttack.status, 401);
  assert.equal(reuseAttack.body.error.code, 'REFRESH_TOKEN_REUSE_DETECTED');

  // Even the newly issued accessToken2 is now revoked!
  const introAfterReuse = await callOAuth('POST', 'introspect', { body: { token: accessToken2 } });
  assert.equal(introAfterReuse.body.active, false);
});

test('9. Auth lifecycle (login, refresh rotation, logout, password reset) & audit log redaction', async () => {
  resetMemoryStoreForTests();

  const reg = await callV1('POST', '/auth/register', {
    body: { fullName: 'Maria Auth', email: 'maria@loja.ao', password: 'OldPassword123!' },
  });
  const ver = await callV1('POST', '/auth/verify-email', {
    body: { token: reg.body.data.verificationToken },
  });
  const firstRefresh = ver.body.data.sessionTokens.refreshToken;

  const refreshed = await callV1('POST', '/auth/refresh', {
    body: { refreshToken: firstRefresh },
  });
  assert.equal(refreshed.status, 200);
  const nextSession = refreshed.body.data.sessionTokens.sessionToken;

  // Logout revokes session
  const out = await callV1('POST', '/auth/logout', {
    headers: { Authorization: `Bearer ${nextSession}` },
  });
  assert.equal(out.status, 200);

  const afterLogout = await callV1('GET', '/users/me', {
    headers: { Authorization: `Bearer ${nextSession}` },
  });
  assert.equal(afterLogout.status, 401);

  // Forgot + Reset Password
  const forgot = await callV1('POST', '/auth/forgot-password', {
    body: { email: 'maria@loja.ao' },
  });
  assert.equal(forgot.status, 200);
  const reset = await callV1('POST', '/auth/reset-password', {
    body: { token: forgot.body.data.resetToken, newPassword: 'NewPassword456!' },
  });
  assert.equal(reset.status, 200);

  // Login with new password succeeds & audit logs exist
  const login = await callV1('POST', '/auth/login', {
    body: { email: 'maria@loja.ao', password: 'NewPassword456!' },
  });
  assert.equal(login.status, 200);
  const logs = await callV1('GET', '/developer/audit-logs', {
    headers: { Authorization: `Bearer ${login.body.data.sessionTokens.sessionToken}` },
  });
  assert.equal(logs.status, 200);
  assert.ok(logs.body.data.items.length >= 2);
});

test('10. Live payment split (2% gateway + 2% platform + 96% direct merchant IBAN) & Neon payout resolution', async () => {
  resetMemoryStoreForTests();

  const reg = await callV1('POST', '/auth/register', {
    body: { fullName: 'Joao Benguela', businessName: 'Boutique Benguela', email: 'joao@boutique.ao', password: 'Password123!' },
  });
  const ver = await callV1('POST', '/auth/verify-email', {
    body: { token: reg.body.data.verificationToken, businessName: 'Boutique Benguela' },
  });
  const sessionToken = ver.body.data.sessionTokens.sessionToken;
  const merchantId = ver.body.data.merchant.id;

  // Save merchant payout IBAN & BI via /users/me
  const patchRes = await callV1('PATCH', '/users/me', {
    headers: { Authorization: `Bearer ${sessionToken}` },
    body: {
      iban: 'AO06004000008821004019203',
      accountHolder: 'Joao Benguela',
      biNumber: '005417092LA041',
      bankName: 'BAI',
      expressPhone: '923456789',
    },
  });
  assert.equal(patchRes.status, 200);

  // Server resolves merchant payout context directly from Neon/memory-dev (not Supabase)
  const resolved = await resolveMerchantPayoutContext(merchantId);
  assert.equal(resolved.source, 'neon');
  assert.equal(resolved.iban, 'AO06004000008821004019203');
  assert.equal(resolved.beneficiaryName, 'Joao Benguela');
  assert.equal(resolved.beneficiaryNif, '005417092LA041');
  assert.equal(resolved.totalFeePercent, 4);

  // Build safe production gateway payload for 50,000 Kz MCX Express
  const built = buildSafeGatewayPayload(
    {
      amount: 50000,
      phoneNumber: '923456789',
      productName: 'Vestido Tradicional',
      merchantReferenceId: merchantId,
      externalReference: 'PG-LIVE-SPLIT-01',
    },
    'mcx',
    resolved,
  );
  assert.equal(built.ok, true);
  if (built.ok) {
    assert.equal(built.data.splitBreakdown.applied, true);
    assert.equal(built.data.splitBreakdown.gatewayFeeAmount, 1000); // 2%
    assert.equal(built.data.splitBreakdown.platformFeeAmount, 1000); // 2%
    assert.equal(built.data.splitBreakdown.totalFeeAmount, 2000); // 4%
    assert.equal(built.data.splitBreakdown.merchantDirectAmount, 48000); // 96%
    assert.equal(built.upstreamBody.split, true);
    assert.equal(built.upstreamBody.value, 1000); // platform M commission; seller M1 receives the remaining 48,000 Kz
    assert.equal(built.upstreamBody.iban, 'AO06004000008821004019203');

    // Persist live payment into Neon / Drizzle schema (payments, transactions, commissions, transfers)
    const persisted = await persistLivePaymentToNeon({
      merchantId,
      reference: built.data.externalReference,
      providerTransactionId: 'prov_tx_live_001',
      channel: 'mcx_express',
      amountAoa: built.data.amount,
      splitBreakdown: built.data.splitBreakdown,
      status: 'pending',
      customerName: 'Cliente Real',
      customerPhone: '923456789',
      productName: built.data.productName,
    });
    assert.equal(persisted, true);
  }
});

test('Production split ignores bank details and fee overrides supplied by the browser', () => {
  const built = buildSafeGatewayPayload(
    {
      amount: 50000,
      phoneNumber: '923456789',
      productName: 'Pagamento sem conta validada',
      merchantReferenceId: 'mrc_unregistered_client',
      externalReference: 'PG-CLIENT-PAYOUT-OVERRIDE',
      iban: 'AO06004000008821004019203',
      settlementIban: 'AO06004000008821004019203',
      beneficiaryName: 'Conta Controlada pelo Cliente',
      beneficiaryNif: '005417092LA041',
      totalFeePercent: 2.5,
      split: true,
    },
    'mcx',
  );
  assert.equal(built.ok, true);
  if (built.ok) {
    assert.equal(built.data.splitBreakdown.applied, false);
    assert.equal(built.data.splitBreakdown.totalFeePercent, 4);
    assert.notEqual(built.upstreamBody.split, true);
    assert.equal(built.upstreamBody.iban, undefined);
  }
});

test('11. Signed HMAC-SHA256 provider webhook reconciliation updates payment, ledger, transfer & settlements', async () => {
  resetMemoryStoreForTests();

  const reg = await callV1('POST', '/auth/register', {
    body: { fullName: 'Liquida Loja', businessName: 'Liquida Store', email: 'liquida@loja.ao', password: 'Password123!' },
  });
  const ver = await callV1('POST', '/auth/verify-email', {
    body: { token: reg.body.data.verificationToken, businessName: 'Liquida Store' },
  });
  const sk = ver.body.data.developerSetup.oneTimeSecretKey;
  const sessionToken = ver.body.data.sessionTokens.sessionToken;

  // Create pending ATM bank reference payment (25,000 Kz -> 4% fee = 1,000 Kz -> 24,000 Kz net)
  const atm = await callV1('POST', '/payments', {
    headers: { Authorization: `Bearer ${sk}` },
    body: {
      amountAoa: 25000,
      methodCode: 'bank_reference',
      customerPhone: '923456789',
      customerName: 'Pedro Luanda',
      productName: 'Assinatura Anual',
    },
  });
  assert.equal(atm.status, 201);
  const paymentRef = atm.body.data.payment.reference;
  const paymentId = atm.body.data.payment.id;

  // Before webhook confirmation, settlements show 24,000 Kz pending and 0 available
  const settleBefore = await callV1('GET', '/settlements', {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(settleBefore.status, 200);
  assert.equal(settleBefore.body.data.pendingBalanceAoa, 24000);
  assert.equal(settleBefore.body.data.availableBalanceAoa, 0);

  // 1) Unsigned / invalid signature webhook MUST be rejected with 401
  const payloadObj = {
    event: 'payment.confirmed',
    externalReference: paymentRef,
    transactionId: 'prov_atm_999',
    operationStatus: '1',
    amount: 25000,
    invoiceUrl: 'https://faturas.paguei.ao/inv/999',
  };
  const rawBody = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const ts = String(Math.floor(Date.now() / 1000));

  let badStatus = 200;
  let badJson: Record<string, any> = {};
  await handlePaymentWebhook(
    {
      method: 'POST',
      headers: {
        'x-webhook-timestamp': ts,
        'x-webhook-signature': '0000000000000000000000000000000000000000000000000000000000000000',
        'x-webhook-id': 'wh_invalid_1',
      },
      rawBody,
    },
    {
      status(code) {
        badStatus = code;
        return this;
      },
      json(data) {
        badJson = data as Record<string, any>;
      },
    },
  );
  assert.equal(badStatus, 401);
  assert.equal(badJson.error, 'INVALID_WEBHOOK_SIGNATURE');

  // 2) Valid HMAC-SHA256(secret, ts + "." + rawBody) reconciles payment + ledger + transfer
  const secret = process.env.PAYMENT_WEBHOOK_SECRET!;
  const validSig = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.`)
    .update(rawBody)
    .digest('hex');

  let okStatus = 200;
  let okJson: Record<string, any> = {};
  await handlePaymentWebhook(
    {
      method: 'POST',
      headers: {
        'x-webhook-timestamp': ts,
        'x-webhook-signature': validSig,
        'x-webhook-id': 'wh_valid_001',
      },
      rawBody,
    },
    {
      status(code) {
        okStatus = code;
        return this;
      },
      json(data) {
        okJson = data as Record<string, any>;
      },
    },
  );
  assert.equal(okStatus, 200);
  assert.equal(okJson.received, true);
  assert.equal(okJson.databaseUpdated, true);
  assert.equal(okJson.paymentId, paymentId);

  // 3) Duplicate x-webhook-id is idempotently ignored
  let dupJson: Record<string, any> = {};
  await handlePaymentWebhook(
    {
      method: 'POST',
      headers: {
        'x-webhook-timestamp': ts,
        'x-webhook-signature': validSig,
        'x-webhook-id': 'wh_valid_001',
      },
      rawBody,
    },
    {
      status() {
        return this;
      },
      json(data) {
        dupJson = data as Record<string, any>;
      },
    },
  );
  assert.equal(dupJson.duplicate, true);

  // 4) Ledger & transfer & settlements are now updated to succeeded/completed!
  const mem = getMemoryStore();
  const txForPayment = Array.from(mem.transactions.values()).find((t) => t.paymentId === paymentId);
  const trForPayment = Array.from(mem.transfers.values()).find((t) => t.paymentId === paymentId);
  assert.equal(txForPayment?.status, 'completed');
  assert.equal(trForPayment?.status, 'pending');

  const settleAfter = await callV1('GET', '/settlements', {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(settleAfter.status, 200);
  assert.equal(settleAfter.body.data.availableBalanceAoa, 24000);
  assert.equal(settleAfter.body.data.pendingBalanceAoa, 0);
  assert.equal(settleAfter.body.data.totalVolumeAoa, 25000);
  assert.equal(settleAfter.body.data.totalFeesAoa, 1000);
});

test('12. Full multi-tenant isolation across payments, transactions, settlements, links, webhooks & support tickets', async () => {
  resetMemoryStoreForTests();

  const regA = await callV1('POST', '/auth/register', {
    body: { fullName: 'Tenant A', businessName: 'Empresa A', email: 'tenant-a@paguei.ao', password: 'PasswordA123!' },
  });
  const verA = await callV1('POST', '/auth/verify-email', {
    body: { token: regA.body.data.verificationToken, businessName: 'Empresa A' },
  });
  const sessA = verA.body.data.sessionTokens.sessionToken;
  const skA = verA.body.data.developerSetup.oneTimeSecretKey;

  const regB = await callV1('POST', '/auth/register', {
    body: { fullName: 'Tenant B', businessName: 'Empresa B', email: 'tenant-b@paguei.ao', password: 'PasswordB123!' },
  });
  const verB = await callV1('POST', '/auth/verify-email', {
    body: { token: regB.body.data.verificationToken, businessName: 'Empresa B' },
  });
  const sessB = verB.body.data.sessionTokens.sessionToken;
  const skB = verB.body.data.developerSetup.oneTimeSecretKey;

  // Tenant A creates payment, payment link, webhook, and support ticket
  const payA = await callV1('POST', '/payments', {
    headers: { Authorization: `Bearer ${skA}` },
    body: { amountAoa: 30000, customerPhone: '923456789', productName: 'Segredo A' },
  });
  assert.equal(payA.status, 201);

  const linkA = await callV1('POST', '/payment-links', {
    headers: { Authorization: `Bearer ${sessA}` },
    body: { productName: 'Link Privado A', amountAoa: 12000 },
  });
  assert.equal(linkA.status, 201);

  const whA = await callV1('POST', '/webhooks', {
    headers: { Authorization: `Bearer ${sessA}` },
    body: { label: 'Hook A', url: 'https://empresa-a.ao/wh', events: ['payment.succeeded'] },
  });
  assert.equal(whA.status, 201);

  const ticketA = await callV1('POST', '/support/tickets', {
    headers: { Authorization: `Bearer ${sessA}` },
    body: { subject: 'Assunto Privado A', message: 'Detalhes confidenciais da Empresa A' },
  });
  assert.equal(ticketA.status, 201);

  // Tenant B lists every single collection -> MUST see ZERO items from Tenant A
  const [txB, settleB, linksB, whB, ticketsB] = await Promise.all([
    callV1('GET', '/transactions', { headers: { Authorization: `Bearer ${skB}` } }),
    callV1('GET', '/settlements', { headers: { Authorization: `Bearer ${sessB}` } }),
    callV1('GET', '/payment-links', { headers: { Authorization: `Bearer ${sessB}` } }),
    callV1('GET', '/webhooks', { headers: { Authorization: `Bearer ${sessB}` } }),
    callV1('GET', '/support/tickets', { headers: { Authorization: `Bearer ${sessB}` } }),
  ]);

  assert.equal(txB.body.data.items.length, 0);
  assert.equal(settleB.body.data.totalVolumeAoa, 0);
  assert.equal(linksB.body.data.items.length, 0);
  assert.equal(whB.body.data.items.length, 0);
  assert.equal(ticketsB.body.data.items.length, 0);
});

test('13. Admin login bootstrap, CMS/announcements/staff/analytics panels & safe operational purge', async () => {
  resetMemoryStoreForTests();

  // First-run admin login bootstraps admin account with scrypt password
  const adminLogin = await callV1('POST', '/auth/admin-login', {
    body: { email: 'admin@paguei.ao', password: 'SuperAdminPassword123!' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.body.data.sessionTokens.sessionToken;
  assert.ok(adminToken);

  // Wrong password rejected on subsequent login
  const badAdmin = await callV1('POST', '/auth/admin-login', {
    body: { email: 'admin@paguei.ao', password: 'WrongPassword999!' },
  });
  assert.equal(badAdmin.status, 401);

  // Update CMS & verify public bootstrap reflects update
  const cmsRes = await callV1('PUT', '/admin/cms', {
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { heroTitle: 'Pagamentos Angola Neon 2026' },
  });
  assert.equal(cmsRes.status, 200);

  const pubBoot = await callV1('GET', '/public/bootstrap');
  assert.equal(pubBoot.status, 200);
  assert.equal(pubBoot.body.data.siteContent.heroTitle, 'Pagamentos Angola Neon 2026');

  // Record page view & read admin analytics
  const pv = await callV1('POST', '/public/page-views', { body: { area: 'landing' } });
  assert.equal(pv.status, 200);
  assert.equal(pv.body.data.pageViews.landing, 1);

  // Save announcements & admin staff
  const annRes = await callV1('PUT', '/admin/announcements', {
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      items: [
        {
          id: 'ann_1',
          title: 'Aviso Neon',
          message: 'Plataforma atualizada',
          type: 'info',
          target: 'all',
          active: true,
        },
      ],
    },
  });
  assert.equal(annRes.status, 200);
  assert.equal(annRes.body.data.items.length, 1);

  // Only ephemeral logs and aggregate page views may be purged manually.
  const purge = await callV1('POST', '/admin/purge', {
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { confirm: 'LIMPAR_DADOS', tables: ['system_logs', 'page_views'] },
  });
  assert.equal(purge.status, 200);

  const pubAfter = await callV1('GET', '/public/bootstrap');
  assert.equal(pubAfter.body.data.announcements.length, 1, 'anúncios não são dados descartáveis');
  assert.equal(pubAfter.body.data.siteContent.heroTitle, 'Pagamentos Angola Neon 2026');

  // Financial, support and business records MUST be protected from manual purge.
  for (const protectedTable of ['system_settings', 'transactions', 'payments', 'payment_links', 'support_tickets', 'platform_announcements', 'audit_logs']) {
    const blockedPurge = await callV1('POST', '/admin/purge', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { confirm: 'LIMPAR_DADOS', tables: [protectedTable] },
    });
    assert.equal(blockedPurge.status, 403, `${protectedTable} deve estar protegida`);
  }
});

test('14. Admin password management for merchants, staff members, and own admin account', async () => {
  resetMemoryStoreForTests();

  // Bootstrap primary admin & create a second admin session to test session revocation
  const adminLogin1 = await callV1('POST', '/auth/admin-login', {
    body: { email: 'admin@paguei.ao', password: 'InitialAdminPassword1!' },
  });
  assert.equal(adminLogin1.status, 200);
  const adminToken1 = adminLogin1.body.data.sessionTokens.sessionToken;

  const adminLogin2 = await callV1('POST', '/auth/admin-login', {
    body: { email: 'admin@paguei.ao', password: 'InitialAdminPassword1!' },
  });
  assert.equal(adminLogin2.status, 200);
  const adminToken2 = adminLogin2.body.data.sessionTokens.sessionToken;

  // Register & verify a merchant user
  const reg = await callV1('POST', '/auth/register', {
    body: {
      fullName: 'Carlos Merchant',
      businessName: 'Loja Carlos',
      email: 'carlos@loja.ao',
      password: 'MerchantOldPassword1!',
    },
  });
  assert.equal(reg.status, 201);
  const ver = await callV1('POST', '/auth/verify-email', {
    body: { token: reg.body.data.verificationToken, businessName: 'Loja Carlos' },
  });
  assert.equal(ver.status, 200);
  const merchantOldSession = ver.body.data.sessionTokens.sessionToken;
  const merchantId = ver.body.data.merchant.id;

  // Non-admin merchant MUST be blocked (403) from editing passwords
  const merchantBlocked1 = await callV1('POST', '/admin/users/password', {
    headers: { Authorization: `Bearer ${merchantOldSession}` },
    body: { email: 'admin@paguei.ao', newPassword: 'HackedPassword123!' },
  });
  assert.equal(merchantBlocked1.status, 403);

  const merchantBlocked2 = await callV1('POST', '/admin/me/password', {
    headers: { Authorization: `Bearer ${merchantOldSession}` },
    body: { currentPassword: 'MerchantOldPassword1!', newPassword: 'HackedPassword123!' },
  });
  assert.equal(merchantBlocked2.status, 403);

  // 1) Admin edits Merchant's password
  const updateMerchantPwd = await callV1('POST', '/admin/users/password', {
    headers: { Authorization: `Bearer ${adminToken1}` },
    body: { merchantId, email: 'carlos@loja.ao', newPassword: 'MerchantNewPassword2!' },
  });
  assert.equal(updateMerchantPwd.status, 200);
  assert.equal(updateMerchantPwd.body.data.email, 'carlos@loja.ao');
  assert.ok(updateMerchantPwd.body.data.revokedSessions >= 1);

  // Merchant's old session is immediately revoked (401)
  const merchantOldSessCheck = await callV1('GET', '/users/me', {
    headers: { Authorization: `Bearer ${merchantOldSession}` },
  });
  assert.equal(merchantOldSessCheck.status, 401);

  // Merchant's old password fails (401), new password succeeds (200)
  const merchantOldLogin = await callV1('POST', '/auth/login', {
    body: { email: 'carlos@loja.ao', password: 'MerchantOldPassword1!' },
  });
  assert.equal(merchantOldLogin.status, 401);

  const merchantNewLogin = await callV1('POST', '/auth/login', {
    body: { email: 'carlos@loja.ao', password: 'MerchantNewPassword2!' },
  });
  assert.equal(merchantNewLogin.status, 200);

  // 2) Admin sets password for a staff member not yet in `users` (provisions staff account)
  const updateStaffPwd = await callV1('POST', '/admin/users/password', {
    headers: { Authorization: `Bearer ${adminToken1}` },
    body: {
      email: 'operacoes@paguei.ao',
      fullName: 'Ana Operações',
      staffRole: 'Operações',
      newPassword: 'StaffPassword2026!',
    },
  });
  assert.equal(updateStaffPwd.status, 200);
  assert.equal(updateStaffPwd.body.data.createdAccount, true);
  assert.equal(updateStaffPwd.body.data.role, 'operator');

  // Staff member logs in via /auth/admin-login with the new password
  const staffLogin = await callV1('POST', '/auth/admin-login', {
    body: { email: 'operacoes@paguei.ao', password: 'StaffPassword2026!' },
  });
  assert.equal(staffLogin.status, 200);
  const staffToken = staffLogin.body.data.sessionTokens.sessionToken;

  // Privilege escalation check: operator CANNOT change a super_admin's password (403)
  const escalationAttempt = await callV1('POST', '/admin/users/password', {
    headers: { Authorization: `Bearer ${staffToken}` },
    body: { email: 'admin@paguei.ao', newPassword: 'HijackedAdminPassword!' },
  });
  assert.equal(escalationAttempt.status, 403);

  // 3) Admin updates own password via /admin/me/password
  // Wrong current password rejected (401)
  const wrongOwnPwd = await callV1('POST', '/admin/me/password', {
    headers: { Authorization: `Bearer ${adminToken1}` },
    body: { currentPassword: 'WrongCurrentPassword!', newPassword: 'UpdatedAdminPassword2!' },
  });
  assert.equal(wrongOwnPwd.status, 401);

  // Valid current password succeeds (200)
  const ownPwdUpdate = await callV1('POST', '/admin/me/password', {
    headers: { Authorization: `Bearer ${adminToken1}` },
    body: { currentPassword: 'InitialAdminPassword1!', newPassword: 'UpdatedAdminPassword2!' },
  });
  assert.equal(ownPwdUpdate.status, 200);
  assert.equal(ownPwdUpdate.body.data.isSelf, true);
  assert.equal(ownPwdUpdate.body.data.revokedSessions, 1);

  // Acting admin's current session (adminToken1) stays valid while other session (adminToken2) is revoked
  const selfSessStillValid = await callV1('GET', '/admin/overview', {
    headers: { Authorization: `Bearer ${adminToken1}` },
  });
  assert.equal(selfSessStillValid.status, 200);

  const otherAdminSessRevoked = await callV1('GET', '/admin/overview', {
    headers: { Authorization: `Bearer ${adminToken2}` },
  });
  assert.equal(otherAdminSessRevoked.status, 401);

  // Old admin password fails (401), new admin password succeeds (200)
  const adminOldLogin = await callV1('POST', '/auth/admin-login', {
    body: { email: 'admin@paguei.ao', password: 'InitialAdminPassword1!' },
  });
  assert.equal(adminOldLogin.status, 401);

  const adminNewLogin = await callV1('POST', '/auth/admin-login', {
    body: { email: 'admin@paguei.ao', password: 'UpdatedAdminPassword2!' },
  });
  assert.equal(adminNewLogin.status, 200);
});

test('15. Vercel /api/v1.ts rewrite handler (all __route encodings + admin-login) & /api/db/inspect auth guard', async () => {
  resetMemoryStoreForTests();

  // 1) Standard Vercel rewrite: ?__route=auth/admin-bootstrap-status
  const boot1 = await invokeHandler(v1VercelHandler, {
    method: 'GET',
    url: '/api/v1?__route=auth/admin-bootstrap-status',
    query: { __route: 'auth/admin-bootstrap-status' },
  });
  assert.equal(boot1.status, 200);
  assert.equal(boot1.body.ok, true);
  assert.equal(boot1.body.data.needsBootstrap, true);

  // 2) Percent-encoded Vercel rewrite + raw JSON string body: ?__route=auth%2Fadmin-login
  const loginRes = await invokeHandler(v1VercelHandler, {
    method: 'POST',
    url: '/api/v1?__route=auth%2Fadmin-login',
    query: { __route: 'auth%2Fadmin-login' },
    body: JSON.stringify({ email: 'admin@paguei.ao', password: 'VercelAdminPassword1!' }),
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.ok, true);
  const adminToken = loginRes.body.data.sessionTokens.sessionToken;
  assert.ok(adminToken);

  // 3) Public bootstrap via URL search fallback (no req.query populated)
  const pubRes = await invokeHandler(v1VercelHandler, {
    method: 'GET',
    url: '/api/v1?__route=public/bootstrap',
  });
  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.body.ok, true);

  // 4) Unauthenticated /api/db/inspect is strictly rejected (403)
  const unauthInspect = await invokeHandler(
    async (req, res) => {
      await handleDbInspect(req as any, res as any);
    },
    { method: 'GET', url: '/api/db/inspect?table=merchant_profiles' },
  );
  assert.equal(unauthInspect.status, 403);

  // 5) Authenticated admin /api/db/inspect succeeds (200)
  const authInspect = await invokeHandler(
    async (req, res) => {
      await handleDbInspect(req as any, res as any);
    },
    {
      method: 'GET',
      url: '/api/db/inspect?table=system_settings',
      headers: { Authorization: `Bearer ${adminToken}` },
    },
  );
  assert.equal(authInspect.status, 200);
  assert.equal(authInspect.body.ok, true);
});

test('16. Resend email service: retries on 500/429, no retry on 400/422, idempotency key & XSS escaping', async () => {
  resetMemoryStoreForTests();

  try {
    // 1) Retry on 500 and 429 (with retry-after: 0), succeed on 3rd attempt
    let transientAttempts = 0;
    const seenIdempotencyKeys: string[] = [];
    setEmailTransportForTests(async (payload) => {
      transientAttempts += 1;
      if (payload.idempotencyKey) seenIdempotencyKeys.push(payload.idempotencyKey);
      if (transientAttempts === 1) {
        return { data: null, error: { message: 'Temporary 500', statusCode: 500 } };
      }
      if (transientAttempts === 2) {
        return {
          data: null,
          error: { message: 'Rate limited', statusCode: 429 },
          headers: { 'retry-after': '0' },
        };
      }
      return { data: { id: 're_retry_ok_001' }, error: null };
    });

    const retryRes = await sendTransactionalEmail(
      {
        to: 'delivered@resend.dev',
        subject: 'Teste Retry',
        html: '<p>OK</p>',
        text: 'OK',
        idempotencyKey: 'retry-test/001',
      },
      { emailType: 'test_retry' },
    );
    assert.equal(retryRes.sent, true);
    assert.equal(retryRes.attempts, 3);
    assert.equal(retryRes.emailId, 're_retry_ok_001');
    assert.deepEqual(seenIdempotencyKeys, ['retry-test/001', 'retry-test/001', 'retry-test/001']);

    // 2) Permanent 4xx (400 / 422) MUST NOT be retried (only 1 attempt)
    let clientErrAttempts = 0;
    setEmailTransportForTests(async () => {
      clientErrAttempts += 1;
      return { data: null, error: { message: 'Invalid recipient address', statusCode: 422 } };
    });

    const noRetryRes = await sendTransactionalEmail(
      {
        to: 'bad@invalid',
        subject: 'Teste 422',
        html: '<p>Fail</p>',
        text: 'Fail',
        idempotencyKey: 'no-retry/422',
      },
      { emailType: 'test_422' },
    );
    assert.equal(noRetryRes.sent, false);
    assert.equal(noRetryRes.attempts, 1);
    assert.equal(clientErrAttempts, 1);
    assert.equal(noRetryRes.statusCode, 422);

    // 3) XSS escaping + safe link filtering + unsubscribe footer + zero unreplaced placeholders
    const capturedBroadcasts: Array<EmailSendPayload & { from: string }> = [];
    setEmailTransportForTests(async (payload) => {
      capturedBroadcasts.push(payload);
      return { data: { id: `re_bc_${capturedBroadcasts.length}` }, error: null };
    });

    const bc = await sendAnnouncementBroadcastEmail({
      broadcastId: 'bc_xss_check',
      title: 'Atualização <script>alert("xss")</script>',
      message: 'Nova taxa & melhorias <b>importantes</b>',
      ctaLabel: 'Abrir Painel',
      ctaUrl: 'javascript:alert(1)',
      actorUserId: 'usr_admin_test',
      recipients: [
        { email: 'comerciante@loja.ao', name: 'Loja <img src=x onerror=alert(1)>' },
      ],
    });
    assert.equal(bc.sentCount, 1);
    assert.equal(capturedBroadcasts.length, 1);
    const html = capturedBroadcasts[0].html;
    assert.equal(html.includes('<script>'), false);
    assert.equal(html.includes('javascript:alert'), false);
    assert.equal(html.includes('&lt;script&gt;'), true);
    assert.equal(html.includes('{{{'), false);
    assert.equal(html.includes('deixar de receber anúncios'), true);
  } finally {
    setEmailTransportForTests(null);
  }
});

test('17. Full-stack E2E sweep across every layer: auth, Resend emails, API keys, payments, webhooks & admin RBAC', async () => {
  resetMemoryStoreForTests();
  const capturedEmails: Array<EmailSendPayload & { from: string }> = [];

  setEmailTransportForTests(async (payload) => {
    capturedEmails.push(payload);
    return { data: { id: `re_e2e_${capturedEmails.length}` }, error: null };
  });

  try {
    // 1) Health check reports Google AI Studio platform cleanly
    const healthRes = await invokeHandler(
      async (req, res) => {
        await handleHealthCheck(req, res);
      },
      { method: 'GET', url: '/api/health' },
    );
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.body.data.platform, 'google-ai-studio');
    assert.equal(healthRes.body.data.email, undefined);

    // 2) Register merchant -> verification email dispatched with ?verifyToken=
    const reg = await callV1('POST', '/auth/register', {
      body: {
        fullName: 'Ana Luanda',
        businessName: 'Kwanza Digital',
        email: 'ana@kwanzadigital.ao',
        password: 'InitialPassword123!',
      },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.body.data.verificationToken);
    const verifyEmailSent = capturedEmails.find((e) =>
      e.tags?.some((t) => t.name === 'category' && t.value === 'account_verification'),
    );
    assert.ok(verifyEmailSent, 'Expected account_verification email to be dispatched');
    assert.ok(verifyEmailSent!.html.includes('verifyToken='));

    // 3) Resend verification endpoint works
    const resendVer = await callV1('POST', '/auth/resend-verification', {
      body: { email: 'ana@kwanzadigital.ao' },
    });
    assert.equal(resendVer.status, 200);
    const freshVerifyToken = resendVer.body.data.verificationToken || reg.body.data.verificationToken;

    // 4) Verify email -> welcome email sent (MUST NEVER leak sk_test_) + sandbox API key created
    const ver = await callV1('POST', '/auth/verify-email', {
      body: { token: freshVerifyToken, businessName: 'Kwanza Digital' },
    });
    assert.equal(ver.status, 200);
    const merchantSession1 = ver.body.data.sessionTokens.sessionToken;
    const merchantId = ver.body.data.merchant.id;
    const secretTestKey = ver.body.data.developerSetup.oneTimeSecretKey as string;
    assert.ok(secretTestKey.startsWith('sk_test_'));

    const welcomeEmail = capturedEmails.find((e) =>
      e.tags?.some((t) => t.name === 'category' && t.value === 'welcome'),
    );
    assert.ok(welcomeEmail, 'Expected welcome email after email verification');
    assert.equal(welcomeEmail!.html.includes(secretTestKey), false, 'Secret key must never appear in welcome email');
    assert.equal(welcomeEmail!.text.includes(secretTestKey), false, 'Secret key must never appear in welcome text');

    // 5) Forgot password -> password_reset email -> Reset password -> old session revoked + password_changed email
    const forgot = await callV1('POST', '/auth/forgot-password', {
      body: { email: 'ana@kwanzadigital.ao' },
    });
    assert.equal(forgot.status, 200);
    const resetEmail = capturedEmails.find((e) =>
      e.tags?.some((t) => t.name === 'category' && t.value === 'password_reset'),
    );
    assert.ok(resetEmail, 'Expected password_reset email');
    assert.ok(resetEmail!.html.includes('resetToken='));

    const reset = await callV1('POST', '/auth/reset-password', {
      body: { token: forgot.body.data.resetToken, newPassword: 'RecoveredPassword456!' },
    });
    assert.equal(reset.status, 200);

    // Old merchantSession1 MUST now be rejected (401)
    const revokedCheck = await callV1('GET', '/users/me', {
      headers: { Authorization: `Bearer ${merchantSession1}` },
    });
    assert.equal(revokedCheck.status, 401);

    const pwdChangedEmail = capturedEmails.find((e) =>
      e.tags?.some((t) => t.name === 'category' && t.value === 'security_alert'),
    );
    assert.ok(pwdChangedEmail, 'Expected security_alert email after password reset');

    // Login with new password succeeds
    const relogin = await callV1('POST', '/auth/login', {
      body: { email: 'ana@kwanzadigital.ao', password: 'RecoveredPassword456!' },
    });
    assert.equal(relogin.status, 200);
    const merchantSession2 = relogin.body.data.sessionTokens.sessionToken;

    // 6) Non-admin merchant is strictly blocked from admin email endpoints (403)
    const merchantEmailStatusAttempt = await callV1('GET', '/admin/emails/status', {
      headers: { Authorization: `Bearer ${merchantSession2}` },
    });
    assert.equal(merchantEmailStatusAttempt.status, 403);

    const merchantBroadcastAttempt = await callV1('POST', '/admin/emails/broadcast', {
      headers: { Authorization: `Bearer ${merchantSession2}` },
      body: { title: 'Hack', message: 'Unauthorized broadcast' },
    });
    assert.equal(merchantBroadcastAttempt.status, 403);

    // 7) Admin logs in, approves merchant for live payments -> account_status email dispatched
    const adminLogin = await callV1('POST', '/auth/admin-login', {
      body: { email: 'admin@paguei.ao', password: 'SuperAdminPassword1!' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.body.data.sessionTokens.sessionToken;

    const approval = await callV1('PATCH', `/admin/merchants/${merchantId}/approval`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { approvalStatus: 'approved', livePaymentsEnabled: true },
    });
    assert.equal(approval.status, 200);
    const approvalEmail = capturedEmails.find((e) =>
      e.tags?.some((t) => t.name === 'category' && t.value === 'account_status'),
    );
    assert.ok(approvalEmail, 'Expected account_status email after admin KYC approval');

    // 8) Payment created via API Key + confirmed via webhook -> payment_receipt email with 4% fee / 96% net & idempotency key
    const paymentRes = await callV1('POST', '/payments', {
      headers: { Authorization: `Bearer ${secretTestKey}` },
      body: {
        amountAoa: 100000,
        methodCode: 'mcx_express',
        productName: 'Plano Empresarial Anual',
        customerName: 'Cliente Corporativo',
        customerPhone: '923456789',
      },
    });
    assert.equal(paymentRes.status, 201);
    const paymentId = paymentRes.body.data.payment.id as string;
    const paymentRef = paymentRes.body.data.payment.reference as string;

    await reconcilePaymentFromProviderWebhook({
      reference: paymentRef,
      status: 'succeeded',
    });

    const receiptEmail = capturedEmails.find((e) =>
      e.tags?.some((t) => t.name === 'category' && t.value === 'payment_receipt'),
    );
    assert.ok(receiptEmail, 'Expected payment_receipt email');
    assert.equal(receiptEmail!.idempotencyKey, `payment-confirmed/${paymentId}`);
    assert.ok(receiptEmail!.html.includes('96'));
    assert.ok(receiptEmail!.html.includes(paymentRef));

    // 9) Admin email status, test email, and announcement broadcast endpoints succeed
    const statusRes = await callV1('GET', '/admin/emails/status', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.data.configured, true);

    const testEmailRes = await callV1('POST', '/admin/emails/test', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { to: 'delivered@resend.dev' },
    });
    assert.equal(testEmailRes.status, 200);
    assert.equal(testEmailRes.body.data.sent, true);

    const broadcastRes = await callV1('POST', '/admin/emails/broadcast', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        broadcastId: 'bc_e2e_launch',
        title: 'Novidade PAGUEI! API v1',
        message: 'Os pagamentos instantâneos e notificações por e-mail estão ativos.',
        ctaLabel: 'Abrir Painel',
        ctaUrl: 'https://paguei.ao',
        target: 'all',
      },
    });
    assert.equal(broadcastRes.status, 200);
    assert.equal(broadcastRes.body.data.sentCount, 1);

    const broadcastEmail = capturedEmails.find((e) =>
      e.tags?.some((t) => t.name === 'category' && t.value === 'announcement_broadcast'),
    );
    assert.ok(broadcastEmail, 'Expected announcement_broadcast email to merchant');
    const recipientsList = Array.isArray(broadcastEmail!.to) ? broadcastEmail!.to : [broadcastEmail!.to];
    assert.equal(recipientsList.includes('ana@kwanzadigital.ao'), true);
  } finally {
    setEmailTransportForTests(null);
  }
});




test('Webhook HMAC accepts only the provider timestamp plus exact raw body signature', () => {
  const secret = 'whsec_test_provider_secret_9876543210';
  const rawBody = Buffer.from('{"event":"webhook.test","test":true}', 'utf8');
  const timestamp = new Date().toISOString();
  const signed = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex');
  assert.equal(verifySignedWebhook(secret, rawBody, timestamp, signed), true);
  assert.equal(verifySignedWebhook(secret, rawBody, timestamp, `sha256=${signed}`), true);

  const rawOnly = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  assert.equal(verifySignedWebhook(secret, rawBody, timestamp, rawOnly), false);
  assert.equal(verifySignedWebhook(secret, rawBody, '', rawOnly), false);
  assert.equal(verifySignedWebhook(secret, rawBody, timestamp, 'not-a-signature'), false);
  assert.equal(verifySignedWebhook(secret, rawBody, timestamp, 'a'.repeat(1000)), false);

  const staleTimestamp = new Date(Date.now() - 6 * 60 * 1000).toISOString();
  const staleSignature = crypto
    .createHmac('sha256', secret)
    .update(`${staleTimestamp}.`)
    .update(rawBody)
    .digest('hex');
  assert.equal(verifySignedWebhook(secret, rawBody, staleTimestamp, staleSignature), false);
});

test('MoMenu operationStatus 1, 3, 4 and 5 map to paid or failed, never refunded', () => {
  assert.deepEqual(mapProviderPaymentStatus('', '1'), { status: 'Liquidado', event: 'payment.confirmed' });
  for (const code of ['3', '4', '5']) {
    const mapped = mapProviderPaymentStatus('', code);
    assert.equal(mapped.status, 'Falhado', `operationStatus ${code} should be failed`);
    assert.notEqual(mapped.status, 'Estornado');
    assert.notEqual(mapped.status, 'Refunded');
  }
  assert.deepEqual(mapProviderPaymentStatus('invoice.created', ''), { status: null, event: 'invoice.created' });
  assert.equal(mapProviderPaymentStatus('payment.confirmed', '3').status, 'Falhado');
  assert.equal(mapProviderPaymentStatus('payment.failed', '1').status, 'Liquidado');
});

test('PostgreSQL remote pool config verifies TLS and strips ssl weakening query parameters', () => {
  const remote = createPgPoolConfig('postgres://user:pass@db.example.com/app?sslmode=disable&SSLMode=disable&sslrootcert=%2Ftmp%2Fca.crt');
  assert.deepEqual(remote.ssl, { rejectUnauthorized: true });
  const remoteUrl = new URL(String(remote.connectionString));
  assert.equal(remoteUrl.searchParams.has('sslmode'), false);
  assert.equal(remoteUrl.searchParams.has('SSLMode'), false);
  assert.equal(remoteUrl.searchParams.has('sslrootcert'), false);

  const local = createPgPoolConfig('postgres://user:pass@localhost/app?sslmode=disable');
  assert.equal(local.ssl, undefined);
});

test('Production environment validation fails closed without required service configuration', () => {
  const keys = [
    'DATABASE_URL', 'POSTGRES_URL', 'NEON_DATABASE_URL', 'POSTGRES_PRISMA_URL', 'DIRECT_URL',
    'DATABASE_URL_UNPOOLED', 'POSTGRES_URL_NON_POOLING', 'SESSION_SECRET', 'AUTH_SESSION_SECRET',
    'API_KEY_PEPPER', 'ENCRYPTION_KEY', 'WEBHOOK_ENCRYPTION_KEY', 'OAUTH_TOKEN_SECRET', 'OAUTH_JWT_SECRET',
    'WEBHOOK_SIGNING_SECRET', 'PAGUEI_WEBHOOK_SECRET', 'MOMENU_API_KEY', 'PAYMENT_GATEWAY_API_KEY', 'MOMENU_API_KEY_WEBHOOK_SECRET',
    'MOMENU_WEBHOOK_SECRET', 'PAYMENT_WEBHOOK_SECRET', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL',
  ];
  const previous = new Map(keys.map((key) => [key, process.env[key]]));
  const previousNodeEnv = process.env.NODE_ENV;
  try {
    for (const key of keys) delete process.env[key];
    process.env.NODE_ENV = 'test';
    assert.doesNotThrow(() => getEnvConfig());
    process.env.NODE_ENV = 'production';
    assert.throws(() => getEnvConfig(), /Missing required production environment variables: DATABASE_URL/);
  } finally {
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});


test('PAGUEI! prefers its API-key-specific MoMenu credentials over account and legacy aliases', () => {
  const names = [
    'MOMENU_API_KEY',
    'PAYMENT_GATEWAY_API_KEY',
    'MOMENU_API_KEY_WEBHOOK_SECRET',
    'MOMENU_WEBHOOK_SECRET',
    'PAYMENT_WEBHOOK_SECRET',
  ];
  const previous = new Map(names.map((name) => [name, process.env[name]]));
  try {
    process.env.MOMENU_API_KEY = 'paguei-own-momenu-key';
    process.env.PAYMENT_GATEWAY_API_KEY = 'legacy-account-key';
    process.env.MOMENU_API_KEY_WEBHOOK_SECRET = 'paguei-api-key-webhook-secret';
    process.env.MOMENU_WEBHOOK_SECRET = 'account-level-webhook-secret';
    process.env.PAYMENT_WEBHOOK_SECRET = 'older-legacy-webhook-secret';

    assert.equal(getPaymentApiKey(), 'paguei-own-momenu-key');
    assert.equal(getWebhookSecret(), 'paguei-api-key-webhook-secret');
  } finally {
    for (const name of names) {
      const value = previous.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('MoMenu webhook signature accepts the documented ISO timestamp and exact test-event body', () => {
  const secret = 'current_api_key_webhook_secret_for_test_only';
  const timestamp = new Date().toISOString();
  const rawBody = Buffer.from(JSON.stringify({
    event: 'webhook.test',
    test: true,
    merchantTransactionId: 'TEST-135F103D',
    ekwanzaTransactionId: null,
    operationStatus: 'test',
    operationData: { status: 'test' },
    message: 'Evento de teste enviado a partir do portal MoMenu. Responda 2xx e não o trate como pagamento.',
    sentAt: '2026-12-23T22:13:09.815Z',
  }), 'utf8');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(timestamp + '.')
    .update(rawBody)
    .digest('hex');

  assert.equal(verifySignedWebhook(secret, rawBody, timestamp, signature), true);
  assert.equal(verifySignedWebhook('wrong-secret', rawBody, timestamp, signature), false);
  // x-webhook-redelivery is metadata only; it does not alter the signed bytes.
  assert.equal(verifySignedWebhook(secret, rawBody, timestamp, signature), true);
});


test('MoMenu webhook.test redelivery is acknowledged with the API-key secret and fresh timestamp', async () => {
  const names = ['MOMENU_API_KEY_WEBHOOK_SECRET', 'MOMENU_WEBHOOK_SECRET'];
  const previous = new Map(names.map((name) => [name, process.env[name]]));
  try {
    process.env.MOMENU_API_KEY_WEBHOOK_SECRET = 'current_api_key_webhook_secret_for_test_only';
    process.env.MOMENU_WEBHOOK_SECRET = 'different_account_level_secret';
    const timestamp = new Date().toISOString();
    const rawBody = Buffer.from(`{
  "event": "webhook.test",
  "test": true,
  "merchantTransactionId": "TEST-135F103D",
  "ekwanzaTransactionId": null,
  "operationStatus": "test",
  "operationData": { "status": "test" },
  "message": "Evento de teste enviado a partir do portal MoMenu. Responda 2xx e não o trate como pagamento.",
  "sentAt": "2026-12-23T22:13:09.815Z"
}`, 'utf8');
    const signature = crypto
      .createHmac('sha256', process.env.MOMENU_API_KEY_WEBHOOK_SECRET!)
      .update(timestamp + '.')
      .update(rawBody)
      .digest('hex');

    let responseStatus = 200;
    let responseBody: Record<string, unknown> = {};
    const response = {
      status(code: number) {
        responseStatus = code;
        return response;
      },
      json(payload: unknown) {
        responseBody = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
      },
    };

    await handlePaymentWebhook({
      method: 'POST',
      headers: {
        'x-webhook-timestamp': timestamp,
        'x-webhook-signature': signature,
        'x-webhook-id': 'test-135f103d-13ef-4b23-99eb-be502dabafbe',
        'x-webhook-redelivery': 'true',
      },
      rawBody,
    }, response);

    assert.equal(responseStatus, 200);
    assert.equal(responseBody.received, true);
    assert.equal(responseBody.test, true);
    assert.equal(responseBody.event, 'webhook.test');
  } finally {
    for (const name of names) {
      const value = previous.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});


test('MoMenu payment creation status mapping never treats failed responses as confirmed', () => {
  assert.equal(mapMoMenuCreatePaymentStatus('paid'), 'confirmed');
  assert.equal(mapMoMenuCreatePaymentStatus('completed'), 'confirmed');
  assert.equal(mapMoMenuCreatePaymentStatus('failed'), 'failed');
  assert.equal(mapMoMenuCreatePaymentStatus('rejected'), 'failed');
  assert.equal(mapMoMenuCreatePaymentStatus('expired'), 'failed');
  assert.equal(mapMoMenuCreatePaymentStatus('processing'), 'pending');
  assert.equal(mapMoMenuCreatePaymentStatus(''), 'pending');
  assert.equal(mapMoMenuCreatePaymentStatus(undefined, true), 'confirmed');
  assert.equal(mapMoMenuCreatePaymentStatus(undefined, false), 'failed');
});

test('MCX checkout uses the authenticated core API and preserves provider failure status', async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl = '';
  globalThis.fetch = async (url) => {
    requestUrl = String(url);
    return new Response(JSON.stringify({
      ok: true,
      data: { payment: {
        id: 'pay_test_1',
        providerTransactionId: 'provider_tx_1',
        reference: 'PG-TEST-1',
        amountAoa: 2500,
        feeAoa: 100,
        netAoa: 2400,
        environment: 'test',
        status: 'failed',
        failureReason: 'Pagamento recusado pelo fornecedor.',
      } },
    }), { status: 201, headers: { 'content-type': 'application/json' } });
  };
  try {
    const result = await initiateExpressPayment({ amount: 2500, phoneNumber: '923456789', productName: 'Teste de regressão' });
    assert.equal(requestUrl, '/api/v1/payments');
    assert.equal(result.success, false);
    assert.equal(result.status, 'failed');
    assert.equal(result.transactionId, 'pay_test_1');
    assert.equal(result.rawMessage, 'Pagamento recusado pelo fornecedor.');
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('MoMenu synchronous MCX success without a status field is confirmed', () => {
  assert.equal(mapMoMenuCreatePaymentStatus(undefined, true), 'confirmed');
  assert.equal(mapMoMenuCreatePaymentStatus(null, true), 'confirmed');
  assert.equal(mapMoMenuCreatePaymentStatus('pending', true), 'pending');
});


test('merchant bank profile PATCH is persisted and returned by the next session read', async () => {
  resetMemoryStoreForTests();

  const registration = await callV1('POST', '/auth/register', {
    body: {
      fullName: 'Bruno Comerciante',
      businessName: 'Loja Bruno',
      email: 'bruno.profile@loja.ao',
      password: 'PasswordSeguro123!',
    },
  });
  assert.equal(registration.status, 201);
  const verification = await callV1('POST', '/auth/verify-email', {
    body: {
      token: registration.body.data.verificationToken,
      businessName: 'Loja Bruno',
    },
  });
  assert.equal(verification.status, 200);
  const token = verification.body.data.sessionTokens.sessionToken;

  const patch = await callV1('PATCH', '/users/me', {
    headers: { Authorization: `Bearer ${token}` },
    body: {
      fullName: 'Bruno Titular',
      businessName: 'Loja Bruno Actualizada',
      contactEmail: 'avisos@loja.ao',
      bankName: 'BAI - Banco Angolano de Investimentos',
      accountHolder: 'Bruno Titular',
      accountMode: 'Particular (BI)',
      biNumber: '004512890LA042',
      iban: 'AO06004000001234567890123',
      expressPhone: '923456789',
      province: 'Luanda',
      customFeePercent: 0,
      feePayer: 'customer',
      authorizedDomains: ['loja.ao'],
    },
  });

  assert.equal(patch.status, 200);
  assert.equal(patch.body.data.updated, true);
  assert.equal(patch.body.data.merchant.businessName, 'Loja Bruno Actualizada');
  assert.equal(patch.body.data.merchant.contactEmail, 'avisos@loja.ao');
  assert.equal(patch.body.data.merchant.iban, 'AO06004000001234567890123');
  assert.equal(patch.body.data.merchant.bankName, 'BAI - Banco Angolano de Investimentos');

  const readBack = await callV1('GET', '/users/me', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(readBack.status, 200);
  assert.equal(readBack.body.data.merchant.iban, 'AO06004000001234567890123');
  assert.equal(readBack.body.data.merchant.contactEmail, 'avisos@loja.ao');
});

test('refresh cookie rotates the session and keeps the account authenticated', async () => {
  resetMemoryStoreForTests();

  const registration = await callV1('POST', '/auth/register', {
    body: {
      fullName: 'Ana Sessões',
      businessName: 'Loja Sessões',
      email: 'ana.sessions@loja.ao',
      password: 'PasswordSeguro123!',
    },
  });
  const verification = await callV1('POST', '/auth/verify-email', {
    body: { token: registration.body.data.verificationToken, businessName: 'Loja Sessões' },
  });
  const oldSessionToken = verification.body.data.sessionTokens.sessionToken;
  const refreshToken = verification.body.data.sessionTokens.refreshToken;

  const refreshed = await callV1('POST', '/auth/refresh', {
    headers: { cookie: `paguei_rt=${encodeURIComponent(refreshToken)}` },
    body: {},
  });
  assert.equal(refreshed.status, 200);
  const setCookies = refreshed.headers['set-cookie'];
  assert.ok(setCookies);
  const cookieLines = Array.isArray(setCookies) ? setCookies : [setCookies];
  const sessionCookie = cookieLines.find((line) => line.startsWith('paguei_sid='));
  const nextRefreshCookie = cookieLines.find((line) => line.startsWith('paguei_rt='));
  assert.ok(sessionCookie);
  assert.ok(nextRefreshCookie);

  const cookieHeader = `${sessionCookie!.split(';')[0]}; ${nextRefreshCookie!.split(';')[0]}`;
  const authenticated = await callV1('GET', '/users/me', {
    headers: { cookie: cookieHeader },
  });
  assert.equal(authenticated.status, 200);
  assert.equal(authenticated.body.data.user.email, 'ana.sessions@loja.ao');

  const revokedOldSession = await callV1('GET', '/users/me', {
    headers: { Authorization: `Bearer ${oldSessionToken}` },
  });
  assert.equal(revokedOldSession.status, 401);
});


test('admin platform bank accounts are saved and read back from system settings', async () => {
  resetMemoryStoreForTests();

  const login = await callV1('POST', '/auth/admin-login', {
    body: {
      email: 'admin@paguei.ao',
      password: 'AdminPassword123!',
    },
  });
  assert.equal(login.status, 200);
  const token = login.body.data.sessionTokens.sessionToken;

  const legacyDemo = await callV1('PUT', '/admin/settings', {
    headers: { Authorization: `Bearer ${token}` },
    body: {
      platformBankAccounts: [{
        id: 'pba-1',
        label: 'Conta Principal Recebimento de Taxas (4%)',
        bankName: 'BAI - Banco Angolano de Investimentos',
        accountHolder: 'PAGUEI! Pagamentos Angola',
        iban: 'AO06 0040 0000 8821 0040 1920 3',
        nif: '5417092814',
        expressPhone: '923 000 100',
        isPrimary: true,
        active: true,
        createdAt: new Date().toISOString(),
      }],
    },
  });
  assert.equal(legacyDemo.status, 200);
  const afterLegacyCleanup = await callV1('GET', '/admin/settings', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(afterLegacyCleanup.body.data.settings.platformBankAccounts.length, 0);

  const account = {
    id: 'pba-test-primary',
    label: 'Conta principal de comissões',
    bankName: 'BAI',
    accountHolder: 'PAGUEI! Pagamentos Angola',
    iban: 'AO06004000001234567890123',
    nif: '5417092814',
    expressPhone: '923456789',
    isPrimary: true,
    active: true,
    createdAt: new Date().toISOString(),
  };

  const saved = await callV1('PUT', '/admin/settings', {
    headers: { Authorization: `Bearer ${token}` },
    body: { platformBankAccounts: [account] },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.settings.platformBankAccounts.length, 1);
  assert.equal(saved.body.data.settings.platformBankAccounts[0].iban, account.iban);

  const readBack = await callV1('GET', '/admin/settings', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(readBack.status, 200);
  assert.equal(readBack.body.data.settings.platformBankAccounts[0].accountHolder, account.accountHolder);
  assert.equal(readBack.body.data.settings.platformBankAccounts[0].isPrimary, true);
});

test('24. SSRF hardening blocks IPv6 loopback/private, credentials, and obfuscated IPv4 literals', () => {
  const blocked = [
    'http://example.com/hook',
    'https://localhost/hook',
    'https://127.0.0.1/hook',
    'https://[::1]/hook',
    'https://[fc00::1]/hook',
    'https://[fd12:3456::1]/hook',
    'https://[fe80::1]/hook',
    'https://[::ffff:127.0.0.1]/hook',
    'https://0.0.0.0/hook',
    'https://169.254.169.254/latest/meta-data',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://user:pass@webhook.example.ao/hook',
    'https://2130706433/hook',
    'https://0x7f000001/hook',
    'https://100.64.0.1/hook',
  ];
  for (const url of blocked) {
    assert.equal(isSafePublicWebhookUrl(url), false, `URL deveria estar bloqueada: ${url}`);
  }
  assert.equal(isSafePublicWebhookUrl('https://loja.example.ao/api/webhook'), true);
});

test('25. CSRF rejects cookie-authenticated mutations lacking Origin, Referer, and X-Requested-With', () => {
  assert.throws(
    () =>
      verifyCsrfForCookieMutation({
        method: 'POST',
        headers: { host: 'paguei.ao', cookie: 'paguei_sid=abc' },
      }),
    (err: unknown) => err instanceof Error && /CSRF/i.test(err.message),
  );

  // Matching Origin succeeds
  assert.doesNotThrow(() =>
    verifyCsrfForCookieMutation({
      method: 'POST',
      headers: { host: 'paguei.ao', origin: 'https://paguei.ao', cookie: 'paguei_sid=abc' },
    }),
  );

  // Matching Referer succeeds when Origin is absent
  assert.doesNotThrow(() =>
    verifyCsrfForCookieMutation({
      method: 'POST',
      headers: { host: 'paguei.ao', referer: 'https://paguei.ao/painel/inicio', cookie: 'paguei_sid=abc' },
    }),
  );

  // Mismatched Origin rejected
  assert.throws(
    () =>
      verifyCsrfForCookieMutation({
        method: 'DELETE',
        headers: { host: 'paguei.ao', origin: 'https://evil.example', cookie: 'paguei_sid=abc' },
      }),
    (err: unknown) => err instanceof Error && /CSRF/i.test(err.message),
  );

  // Bearer token bypasses cookie CSRF
  assert.doesNotThrow(() =>
    verifyCsrfForCookieMutation({
      method: 'POST',
      headers: { host: 'paguei.ao', authorization: 'Bearer pgs_token' },
    }),
  );
});

test('26. Public /api/health hides sender email address and exposes Better Auth status safely', async () => {
  let statusCode = 0;
  let jsonBody: Record<string, any> = {};
  await handleHealthCheck(
    { method: 'GET', headers: { host: 'localhost:3000' } },
    {
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        jsonBody = payload as Record<string, any>;
      },
    },
  );
  assert.equal(statusCode, 200);
  assert.equal(jsonBody.ok, true);
  assert.equal(jsonBody.data.platform, 'google-ai-studio');
  assert.equal(jsonBody.data.email, undefined, 'dados de e-mail externo não devem ser expostos publicamente');
  assert.equal(typeof jsonBody.data.auth.betterAuthConfigured, 'boolean');
  assert.equal(jsonBody.data.auth.basePath, '/api/auth');
});

test('27. Better Auth schema uses namespaced ba_* tables and fails gracefully without DATABASE_URL', () => {
  assert.ok(betterAuthSchema.user);
  assert.ok(betterAuthSchema.session);
  assert.ok(betterAuthSchema.account);
  assert.ok(betterAuthSchema.verification);
  const previousDb = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    assert.equal(isBetterAuthConfigured(), false);
    assert.equal(getBetterAuth(), null);
  } finally {
    if (previousDb !== undefined) process.env.DATABASE_URL = previousDb;
  }
});

test('28. ADMIN_BOOTSTRAP_PASSCODE works, rate limiter pruning cleans stale entries, and analytics scrubs PII', async () => {
  resetMemoryStoreForTests();
  const prevPass = process.env.ADMIN_BOOTSTRAP_PASSCODE;
  const prevLegacy = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  process.env.ADMIN_BOOTSTRAP_PASSCODE = 'PasscodeSeguro#2026';
  delete process.env.ADMIN_BOOTSTRAP_PASSWORD;

  try {
    const wrong = await callV1('POST', '/auth/admin-login', {
      body: { email: 'admin@paguei.ao', password: 'WrongPassword123!' },
    });
    assert.equal(wrong.status, 401);

    const ok = await callV1('POST', '/auth/admin-login', {
      body: { email: 'admin@paguei.ao', password: 'PasscodeSeguro#2026' },
    });
    assert.equal(ok.status, 200);
  } finally {
    if (prevPass === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSCODE;
    else process.env.ADMIN_BOOTSTRAP_PASSCODE = prevPass;
    if (prevLegacy !== undefined) process.env.ADMIN_BOOTSTRAP_PASSWORD = prevLegacy;
  }

  // Rate limiter pruning
  const removed = pruneRateLimitStore(Date.now() + 1000 * 60 * 60);
  assert.equal(typeof removed, 'number');

  // Consent analytics PII scrubbing
  const scrubbed = scrubEventParams({
    plan: 'default',
    amount_bucket: '10k_50k',
    email: 'cliente@exemplo.ao',
    phone: '923000111',
    iban: 'AO06004000001234567890123',
    custom_note: 'contacto@dominio.ao',
  });
  assert.deepEqual(scrubbed, { plan: 'default', amount_bucket: '10k_50k' });
});

test('29. Minimal production config boots with only DATABASE_URL and derives scoped internal secrets', async () => {
  const keys = [
    'DATABASE_URL',
    'DIRECT_URL',
    'SESSION_SECRET',
    'API_KEY_PEPPER',
    'ENCRYPTION_KEY',
    'OAUTH_TOKEN_SECRET',
    'WEBHOOK_SIGNING_SECRET',
    'PAYMENT_PROVIDER_API_KEY',
    'PAYMENT_PROVIDER_BASE_URL',
    'PAYMENT_PROVIDER_CREATE_PATH',
    'PAYMENT_PROVIDER_STATUS_PATH',
    'PAYMENT_PROVIDER_WEBHOOK_SECRET',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
  ];
  const prev = new Map(keys.map((k) => [k, process.env[k]]));
  const prevEnv = process.env.NODE_ENV;
  try {
    for (const k of keys) delete process.env[k];
    process.env.NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgresql://user:pass@ep-example.neon.tech/paguei?sslmode=require';
    const cfg = getEnvConfig();
    assert.ok(cfg.sessionSecret.length >= 32);
    assert.ok(cfg.apiKeyPepper.length >= 32);
    assert.ok(cfg.encryptionKey.length >= 32);
    assert.ok(cfg.oauthTokenSecret.length >= 32);
    assert.ok(cfg.webhookSigningSecret.length >= 32);
    assert.notEqual(cfg.sessionSecret, cfg.apiKeyPepper);
    assert.equal(cfg.paymentProviderApiKey, '');
    assert.equal(cfg.paymentProviderBaseUrl, '');
    assert.equal(cfg.paymentProviderCreatePath, '');
    assert.equal(cfg.resendApiKey, '');
  } finally {
    for (const k of keys) {
      const val = prev.get(k);
      if (val === undefined) delete process.env[k];
      else process.env[k] = val;
    }
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }

  let healthBody: Record<string, any> = {};
  await handleHealthCheck(
    { method: 'GET', headers: { host: 'localhost:3000' } },
    {
      status() {
        return this;
      },
      json(payload) {
        healthBody = payload as Record<string, any>;
      },
    },
  );
  assert.equal(healthBody.ok, true);
  assert.equal(healthBody.data.platform, 'google-ai-studio');
  assert.equal(typeof healthBody.data.secrets.databaseUrlConfigured, 'boolean');
  assert.equal(typeof healthBody.data.secrets.sessionSecretConfigured, 'boolean');
  assert.equal(typeof healthBody.data.secrets.paymentsApiConfigured, 'boolean');
  assert.equal(typeof healthBody.data.secrets.paymentsWebhookConfigured, 'boolean');
  assert.equal(healthBody.data.secrets.emailConfigured, undefined);
  assert.equal(healthBody.data.email, undefined);
});


