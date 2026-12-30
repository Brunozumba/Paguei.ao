import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { ensureNeonSchemaReady } from '../src/server/db/autoMigrate.ts';
import { closeDbPool, getPgPool, isNeonConfigured } from '../src/server/db/client.ts';
import { repo } from '../src/server/storage/store.ts';
import { authenticateSessionToken, registerUser, verifyEmailAndAutoProvision } from '../src/server/services/authService.ts';
import { createCheckout, createPaymentLink, getCheckoutById, listPaymentLinks } from '../src/server/services/commerceService.ts';
import { persistLivePaymentToNeon } from '../api/_lib/paymentCore.ts';
import { runDataRetentionCleanup } from '../src/server/services/dataRetentionService.ts';
import { getPlatformSiteContent, getPlatformSystemSettings, listPlatformAdminStaff, listPlatformAnnouncements, savePlatformAdminStaff, savePlatformAnnouncements, savePlatformSiteContent, savePlatformSystemSettings } from '../src/server/services/platformDataService.ts';

const suffix = randomUUID().replace(/-/g, '');
const now = new Date();
let userId = '';
let merchantId = '';
const email = `integration+${suffix}@paguei.test`;
const tokenHash = `session_${suffix}`;
const refreshTokenHash = `refresh_${suffix}`;
const providerTransactionId = `momenu_it_${suffix}`;
let pool: ReturnType<typeof getPgPool> = null;

before(async () => {
  assert.equal(isNeonConfigured(), true, 'DATABASE_URL deve apontar para PostgreSQL no job de integração');
  assert.match(
    process.env.DATABASE_URL || '',
    /@(?:localhost|127\.0\.0\.1):5432\/paguei_test(?:\?|$)/,
    'os testes de integração só podem executar contra a base PostgreSQL descartável do CI',
  );
  await ensureNeonSchemaReady();
  pool = getPgPool();
  assert.ok(pool, 'Pool PostgreSQL deve estar disponível');
});

after(async () => {
  if (pool) {
    await pool.query('DELETE FROM audit_logs WHERE merchant_id = $1 OR actor_user_id = $2 OR action = $3', [merchantId, userId, 'system.data_retention_completed']).catch(() => {});
    await pool.query('DELETE FROM merchants WHERE id = $1', [merchantId]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id = $1', [userId]).catch(() => {});
    await pool.query('DELETE FROM platform_announcements WHERE id = $1', [`ann_${suffix}`]).catch(() => {});
    await pool.query('DELETE FROM admin_staff WHERE id = $1', [`stf_${suffix}`]).catch(() => {});
    await pool.query("DELETE FROM system_settings WHERE id = 'global'").catch(() => {});
    await pool.query("DELETE FROM site_content WHERE id = 'main'").catch(() => {});
  }
  await closeDbPool();
});

test('registo real, provisionamento, sessões, comércio, pagamentos e retenção persistem no PostgreSQL', async () => {
  const registration = await registerUser({
    fullName: 'PAGUEI Integration Test',
    businessName: 'PAGUEI Integration Test',
    email,
    password: 'IntegrationTest123!',
    province: 'Luanda',
    ipAddress: '127.0.0.1',
  });
  userId = registration.user.id;
  assert.equal(registration.verificationRequired, true);
  assert.ok(registration.verificationToken, 'o ambiente de integração deve devolver o token de verificação');

  const verification = await verifyEmailAndAutoProvision({
    token: registration.verificationToken!,
    ipAddress: '127.0.0.1',
    userAgent: 'PAGUEI Neon Integration Test',
  });
  merchantId = verification.merchant.id;
  assert.equal(verification.user.id, userId);
  assert.equal(verification.merchant.approvalStatus, 'pending_review');
  assert.equal(verification.merchant.livePaymentsEnabled, false);
  assert.ok(verification.developerSetup.apiKey.id);
  assert.ok(verification.developerSetup.oneTimeSecretKey);

  assert.equal((await repo.findUserByEmail(email))?.id, userId);
  assert.equal((await repo.findProfileByUserId(userId))?.fullName, 'PAGUEI Integration Test');
  assert.equal((await repo.findMerchantById(merchantId))?.id, merchantId);
  assert.ok(await repo.findMerchantSettings(merchantId));

  const authenticated = await authenticateSessionToken(verification.sessionTokens.sessionToken);
  assert.equal(authenticated.user.id, userId);
  assert.equal(authenticated.merchant?.id, merchantId);
  assert.equal(authenticated.workspaces.length, 1);

  const announcements = await savePlatformAnnouncements([{
    id: `ann_${suffix}`,
    title: 'Aviso de integração',
    message: 'Persistência administrativa validada',
    type: 'banner',
    target: 'all',
    active: true,
  }], userId);
  assert.ok(announcements.some((item) => item.id === `ann_${suffix}`));
  assert.ok((await listPlatformAnnouncements()).some((item) => item.id === `ann_${suffix}`));

  const staff = await savePlatformAdminStaff([{
    id: `stf_${suffix}`,
    name: 'Operações de Integração',
    email: `ops+${suffix}@paguei.test`,
    role: 'Operações',
    active: true,
    permissions: { dashboard: true },
  }], userId);
  assert.ok(staff.some((item) => item.id === `stf_${suffix}`));
  assert.ok((await listPlatformAdminStaff()).some((item) => item.id === `stf_${suffix}`));

  await savePlatformSystemSettings({ feePercent: 3.5, platformBankAccounts: [] }, userId);
  assert.equal(Number((await getPlatformSystemSettings()).feePercent), 3.5);

  await savePlatformSiteContent({ heroTitle: 'PAGUEI! PostgreSQL Integration' }, userId);
  assert.equal((await getPlatformSiteContent()).heroTitle, 'PAGUEI! PostgreSQL Integration');

  const provisionedRows = await pool!.query(
    `SELECT
      (SELECT COUNT(*)::int FROM applications WHERE merchant_id = $1) AS applications,
      (SELECT COUNT(*)::int FROM integrations WHERE merchant_id = $1) AS integrations,
      (SELECT COUNT(*)::int FROM api_keys WHERE merchant_id = $1) AS api_keys,
      (SELECT COUNT(*)::int FROM notifications WHERE merchant_id = $1) AS notifications`,
    [merchantId],
  );
  assert.equal(provisionedRows.rows[0].applications, 1);
  assert.equal(provisionedRows.rows[0].integrations, 1);
  assert.equal(provisionedRows.rows[0].api_keys, 1);
  assert.equal(provisionedRows.rows[0].notifications, 1);

  const checkout = await createCheckout({
    merchantId,
    environment: 'test',
    actorUserId: userId,
    productName: 'Checkout de integração',
    amountAoa: 1500,
  });
  assert.equal((await getCheckoutById(merchantId, checkout.id)).id, checkout.id);

  const link = await createPaymentLink({
    merchantId,
    environment: 'test',
    actorUserId: userId,
    productName: 'Link de integração',
    amountAoa: 2500,
  });
  assert.ok((await listPaymentLinks(merchantId)).some((row) => row.id === link.id));

  const splitBreakdown = {
    applied: false,
    grossAmount: 1000,
    gatewayFeePercent: 2,
    gatewayFeeAmount: 20,
    platformFeePercent: 2,
    platformFeeAmount: 20,
    totalFeePercent: 4,
    totalFeeAmount: 40,
    merchantDirectAmount: 960,
    merchantDirectPercent: 96,
    reason: 'Integração automatizada de persistência',
  };
  assert.equal(await persistLivePaymentToNeon({
    merchantId,
    reference: `PG-IT-${suffix}`,
    providerTransactionId,
    channel: 'mcx_express',
    amountAoa: 1000,
    splitBreakdown,
    status: 'pending',
    customerName: 'Cliente de teste',
    customerPhone: '923000000',
    productName: 'Pagamento de integração',
    idempotencyKey: `idem_${suffix}`,
  }), true);

  const financialRows = await pool!.query(
    `SELECT p.id,
      (SELECT COUNT(*)::int FROM transactions t WHERE t.payment_id = p.id) AS transactions,
      (SELECT COUNT(*)::int FROM commissions c WHERE c.payment_id = p.id) AS commissions,
      (SELECT COUNT(*)::int FROM transfers tr WHERE tr.payment_id = p.id) AS transfers
     FROM payments p WHERE p.provider_transaction_id = $1`,
    [providerTransactionId],
  );
  assert.equal(financialRows.rowCount, 1);
  assert.equal(financialRows.rows[0].transactions, 1);
  assert.equal(financialRows.rows[0].commissions, 1);
  assert.equal(financialRows.rows[0].transfers, 1);

  // Expired sessions are disposable; payments and audit history are not.
  const expiredTokenHash = `expired_session_${suffix}`;
  await repo.insertSession({
    id: `ses_expired_${suffix}`,
    userId,
    activeMerchantId: merchantId,
    tokenHash: expiredTokenHash,
    refreshTokenHash: `expired_refresh_${suffix}`,
    ipAddress: '127.0.0.1',
    userAgent: 'PAGUEI retention integration test',
    expiresAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
    revokedAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
    createdAt: now,
  });
  await pool!.query(
    'UPDATE payments SET created_at = NOW() - INTERVAL \'400 days\' WHERE provider_transaction_id = $1',
    [providerTransactionId],
  );

  const cleanup = await runDataRetentionCleanup();
  assert.ok(cleanup.deletedByTable.sessions >= 1);
  assert.equal(await repo.findSessionByTokenHash(expiredTokenHash), null);

  const retainedPayment = await pool!.query(
    'SELECT COUNT(*)::int AS count FROM payments WHERE provider_transaction_id = $1',
    [providerTransactionId],
  );
  assert.equal(retainedPayment.rows[0].count, 1, 'os registos financeiros não podem ser eliminados pela retenção');

  const retainedAudit = await pool!.query(
    'SELECT COUNT(*)::int AS count FROM audit_logs WHERE merchant_id = $1',
    [merchantId],
  );
  assert.ok(retainedAudit.rows[0].count >= 3, 'o histórico de auditoria deve ser preservado');
});
