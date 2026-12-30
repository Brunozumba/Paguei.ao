import { and, desc, eq } from 'drizzle-orm';
import { getEnvConfig } from '../config/env.ts';
import { getDb } from '../db/client.ts';
import * as schema from '../db/schema.ts';
import { generateId } from '../lib/crypto.ts';
import { ApiError } from '../lib/http.ts';
import {
  getMemoryStore,
  repo,
  type CheckoutRecord,
  type IntegrationRecord,
  type PaymentLinkRecord,
} from '../storage/store.ts';
import { listMerchantApiKeys } from './apiKeyService.ts';
import { listAuditLogs, recordAuditLog } from './auditService.ts';
import { sendMerchantApprovalEmail } from './emailService.ts';
import { listMerchantOAuthApps } from './oauthService.ts';
import { listAllAdminPayments, listAllAdminRefunds, listPayments } from './paymentEngine.ts';
import { listWebhookEndpoints, listWebhookEventsAndDeliveries } from './webhookEngine.ts';

function slugifyLink(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return `${base || 'pagamento'}-${Math.floor(1000 + Math.random() * 8999)}`;
}

// ---------------- CHECKOUTS ----------------
export async function createCheckout(params: {
  merchantId: string;
  environment: 'test' | 'live';
  actorUserId?: string;
  productName: string;
  description?: string;
  amountAoa: number;
  successUrl?: string;
  cancelUrl?: string;
  metadata?: Record<string, unknown>;
}): Promise<CheckoutRecord> {
  const amountAoa = Math.round(params.amountAoa);
  if (!Number.isFinite(amountAoa) || amountAoa < 2500) {
    throw new ApiError(400, 'INVALID_AMOUNT', 'O valor mínimo obrigatório do checkout é 2.500 Kz (AOA).');
  }

  const now = new Date();
  const id = generateId('chk');
  const { appUrl } = getEnvConfig();
  const qs = new URLSearchParams({
    checkout_id: id,
    product: params.productName.trim().slice(0, 120),
    amount: String(amountAoa),
    env: params.environment,
  });

  const rec: CheckoutRecord = {
    id,
    merchantId: params.merchantId,
    environment: params.environment,
    paymentId: null,
    productName: params.productName.trim().slice(0, 120),
    description: params.description?.trim().slice(0, 300) ?? null,
    amountAoa,
    currency: 'AOA',
    status: 'open',
    checkoutUrl: `${appUrl}/checkout?${qs.toString()}`,
    successUrl: params.successUrl ?? null,
    cancelUrl: params.cancelUrl ?? null,
    metadata: params.metadata ?? {},
    expiresAt: new Date(now.getTime() + 2 * 60 * 60 * 1000),
    createdAt: now,
  };

  const db = getDb();
  if (db) {
    await db.insert(schema.checkouts).values(rec);
  } else {
    getMemoryStore().checkouts.set(rec.id, rec);
  }

  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'checkout.created',
    resourceType: 'checkout',
    resourceId: rec.id,
    level: 'info',
  });

  return rec;
}

export async function getCheckoutById(merchantId: string, checkoutId: string): Promise<CheckoutRecord> {
  const db = getDb();
  let found: CheckoutRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.checkouts)
      .where(and(eq(schema.checkouts.id, checkoutId), eq(schema.checkouts.merchantId, merchantId)))
      .limit(1);
    found = rows[0];
  } else {
    const cur = getMemoryStore().checkouts.get(checkoutId);
    if (cur && cur.merchantId === merchantId) found = cur;
  }
  if (!found) throw new ApiError(404, 'CHECKOUT_NOT_FOUND', 'Checkout não encontrado.');
  return found;
}

// ---------------- PAYMENT LINKS ----------------
export async function createPaymentLink(params: {
  merchantId: string;
  environment: 'test' | 'live';
  actorUserId?: string;
  productName: string;
  description?: string;
  amountAoa: number;
  allowCustomAmount?: boolean;
  theme?: 'black' | 'light';
  accentColor?: string;
  bannerUrl?: string;
  redirectUrl?: string;
}): Promise<PaymentLinkRecord> {
  const amountAoa = Math.round(params.amountAoa);
  if (!params.allowCustomAmount && (!Number.isFinite(amountAoa) || amountAoa < 2500)) {
    throw new ApiError(400, 'INVALID_AMOUNT', 'O valor mínimo obrigatório do link de pagamento é 2.500 Kz (AOA).');
  }

  const slug = slugifyLink(params.productName);
  const rec: PaymentLinkRecord = {
    id: generateId('plink'),
    merchantId: params.merchantId,
    environment: params.environment,
    slug,
    url: `https://${slug}.paguei.ao`,
    productName: params.productName.trim().slice(0, 120),
    description: params.description?.trim().slice(0, 300) ?? null,
    amountAoa,
    allowCustomAmount: Boolean(params.allowCustomAmount),
    theme: params.theme === 'light' ? 'light' : 'black',
    accentColor: params.accentColor || 'orange',
    bannerUrl: params.bannerUrl ?? null,
    redirectUrl: params.redirectUrl ?? null,
    active: true,
    clicks: 0,
    paidCount: 0,
    metadata: {},
    createdAt: new Date(),
  };

  const db = getDb();
  if (db) {
    await db.insert(schema.paymentLinks).values(rec);
  } else {
    getMemoryStore().paymentLinks.set(rec.id, rec);
  }

  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'payment_link.created',
    resourceType: 'payment_link',
    resourceId: rec.id,
    level: 'info',
  });

  return rec;
}

export async function listPaymentLinks(merchantId: string): Promise<PaymentLinkRecord[]> {
  const db = getDb();
  if (db) {
    return db
      .select()
      .from(schema.paymentLinks)
      .where(eq(schema.paymentLinks.merchantId, merchantId))
      .orderBy(desc(schema.paymentLinks.createdAt));
  }
  return Array.from(getMemoryStore().paymentLinks.values())
    .filter((l) => l.merchantId === merchantId)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export async function getPaymentLinkById(merchantId: string, linkId: string): Promise<PaymentLinkRecord> {
  const db = getDb();
  let found: PaymentLinkRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.paymentLinks)
      .where(
        and(eq(schema.paymentLinks.id, linkId), eq(schema.paymentLinks.merchantId, merchantId)),
      )
      .limit(1);
    found = rows[0];
  } else {
    const cur = getMemoryStore().paymentLinks.get(linkId);
    if (cur && cur.merchantId === merchantId) found = cur;
  }
  if (!found) throw new ApiError(404, 'PAYMENT_LINK_NOT_FOUND', 'Link de pagamento não encontrado.');
  return found;
}

// ---------------- INTEGRATIONS ----------------
export const SUPPORTED_INTEGRATION_TYPES = [
  'rest_api',
  'woocommerce',
  'shopify_external',
  'oauth_app',
  'embed_iframe',
  'payment_links',
  'payment_button',
  'mcp',
] as const;

export async function listIntegrations(merchantId: string): Promise<IntegrationRecord[]> {
  return repo.listIntegrationsByMerchant(merchantId);
}

export async function createIntegration(params: {
  merchantId: string;
  actorUserId?: string;
  type: (typeof SUPPORTED_INTEGRATION_TYPES)[number];
  name: string;
  environment: 'test' | 'live';
  config?: Record<string, unknown>;
}): Promise<IntegrationRecord> {
  const now = new Date();
  const rec: IntegrationRecord = {
    id: generateId('int'),
    merchantId: params.merchantId,
    type: params.type,
    name: params.name.trim().slice(0, 80),
    environment: params.environment,
    status: 'active',
    config: params.config ?? {},
    createdAt: now,
    updatedAt: now,
  };
  await repo.insertIntegration(rec);
  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'integration.created',
    resourceType: 'integration',
    resourceId: rec.id,
    level: 'info',
    metadata: { type: rec.type, environment: rec.environment },
  });
  return rec;
}

export async function deleteIntegration(params: {
  merchantId: string;
  integrationId: string;
  actorUserId?: string;
}): Promise<void> {
  const ok = await repo.deleteIntegration(params.merchantId, params.integrationId);
  if (!ok) throw new ApiError(404, 'INTEGRATION_NOT_FOUND', 'Integração não encontrada.');
  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'integration.deleted',
    resourceType: 'integration',
    resourceId: params.integrationId,
    level: 'security',
  });
}

// ---------------- DEVELOPER OVERVIEW ----------------
export async function getDeveloperOverview(merchantId: string) {
  const merchant = await repo.findMerchantById(merchantId);
  if (!merchant) throw new ApiError(404, 'MERCHANT_NOT_FOUND', 'Comerciante não encontrado.');

  const [keys, webhooks, whActivity, paymentsRes, integrations, oauth, logs] = await Promise.all([
    listMerchantApiKeys(merchantId),
    listWebhookEndpoints(merchantId),
    listWebhookEventsAndDeliveries(merchantId, 20),
    listPayments({ merchantId, offset: 0, limit: 100 }),
    listIntegrations(merchantId),
    listMerchantOAuthApps(merchantId),
    listAuditLogs(merchantId, 30),
  ]);

  const totalApiRequests = keys.reduce((acc, k) => acc + k.requestsCount, 0);
  const failedPayments = paymentsRes.items.filter((p) => p.status === 'failed');
  const successRate =
    paymentsRes.total > 0
      ? Number(
          (((paymentsRes.total - failedPayments.length) / paymentsRes.total) * 100).toFixed(1),
        )
      : 100;

  return {
    merchant: {
      id: merchant.id,
      slug: merchant.slug,
      businessName: merchant.businessName,
      approvalStatus: merchant.approvalStatus,
      sandboxEnabled: merchant.sandboxEnabled,
      livePaymentsEnabled: merchant.livePaymentsEnabled,
    },
    stats: {
      totalApiRequests,
      successRate,
      activeKeysCount: keys.filter((k) => k.status === 'active').length,
      webhooksCount: webhooks.length,
      recentErrorsCount: failedPayments.length,
      connectedOAuthApps: oauth.connectedApps.length,
    },
    apiKeys: keys,
    webhooks,
    recentWebhookEvents: whActivity.events.slice(0, 10),
    recentWebhookDeliveries: whActivity.deliveries.slice(0, 10),
    recentErrors: failedPayments.slice(0, 10).map((p) => ({
      id: p.id,
      reference: p.reference,
      reason: p.failureReason || 'Pagamento falhado',
      createdAt: p.createdAt.toISOString(),
    })),
    integrations,
    oauth,
    auditLogs: logs,
  };
}

// ---------------- ADMIN PLATFORM OPERATIONS ----------------
export async function getAdminPlatformSnapshot() {
  const [users, merchants, apiKeys, payments, refunds, logs] = await Promise.all([
    repo.listUsers(),
    repo.listMerchants(),
    repo.listAllApiKeys(),
    listAllAdminPayments(),
    listAllAdminRefunds(),
    listAuditLogs(undefined, 100),
  ]);

  return {
    users: users.map((u) => ({
      id: u.id,
      email: u.email,
      role: u.role,
      status: u.status,
      emailVerified: Boolean(u.emailVerifiedAt),
      createdAt: u.createdAt.toISOString(),
    })),
    merchants,
    apiKeys: apiKeys.map((k) => ({
      id: k.id,
      merchantId: k.merchantId,
      name: k.name,
      environment: k.environment,
      publicKey: k.publicKey,
      secretKeyMasked: `${k.keyPrefix}••••••••••••••••••••${k.lastFour}`,
      status: k.status,
      requestsCount: k.requestsCount,
      lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
      createdAt: k.createdAt.toISOString(),
    })),
    payments,
    refunds,
    auditLogs: logs,
  };
}

export async function adminUpdateMerchantApproval(params: {
  merchantId: string;
  approvalStatus: 'pending_review' | 'approved' | 'suspended' | 'rejected';
  livePaymentsEnabled?: boolean;
  reason?: string;
  actorUserId: string;
  actorRole: string;
}) {
  const liveEnabled =
    params.approvalStatus === 'approved'
      ? params.livePaymentsEnabled !== false
      : false;
  const updated = await repo.updateMerchant(params.merchantId, {
    approvalStatus: params.approvalStatus,
    livePaymentsEnabled: liveEnabled,
    suspensionReason: params.approvalStatus === 'suspended' ? params.reason ?? null : null,
  });
  if (!updated) throw new ApiError(404, 'MERCHANT_NOT_FOUND', 'Comerciante não encontrado.');

  await recordAuditLog({
    merchantId: updated.id,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'admin.merchant_approval_updated',
    resourceType: 'merchant',
    resourceId: updated.id,
    level: 'security',
    metadata: {
      approvalStatus: updated.approvalStatus,
      livePaymentsEnabled: updated.livePaymentsEnabled,
      reason: params.reason ?? null,
    },
  });

  if (updated.contactEmail) {
    await sendMerchantApprovalEmail({
      to: updated.contactEmail,
      businessName: updated.businessName,
      merchantId: updated.id,
      approvalStatus: params.approvalStatus,
      livePaymentsEnabled: updated.livePaymentsEnabled,
      reason: params.reason,
      actorUserId: params.actorUserId,
    }).catch(() => {});
  }

  return updated;
}
