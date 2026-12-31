/**
 * Shared request/response types for the thin payment route handlers.
 * Processor credentials and upstream URLs are intentionally not stored in Paguei.
 */
export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: Record<string, unknown>;
  query?: Record<string, unknown>;
  url?: string;
  rawBody?: Buffer | string;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (data: unknown) => void;
  setHeader?: (name: string, value: string) => void;
}

import { and, eq } from 'drizzle-orm';
import { getDb } from '../../src/server/db/client.ts';
import * as schema from '../../src/server/db/schema.ts';
import { generateId, formatAngolaDateTime } from '../../src/server/lib/crypto.ts';
import { getMemoryStore, repo } from '../../src/server/storage/store.ts';
import { appendPlatformSystemLog } from '../../src/server/services/platformDataService.ts';

export interface SplitBreakdown {
  applied: boolean;
  destinationIbanMasked?: string;
  beneficiaryName?: string;
  beneficiaryNif?: string;
  bankName?: string;
  grossAmount: number;
  gatewayFeePercent: number;
  gatewayFeeAmount: number;
  platformFeePercent: number;
  platformFeeAmount: number;
  totalFeePercent: number;
  totalFeeAmount: number;
  merchantDirectAmount: number;
  merchantDirectPercent: number;
  reason: string;
}

export function isOriginAllowed(
  originHeader: string | undefined,
  requestHostHeader?: string | string[] | undefined,
): boolean {
  if (!originHeader) return true;
  try {
    const origin = new URL(originHeader);
    if (origin.protocol !== 'https:' && origin.hostname !== 'localhost' && origin.hostname !== '127.0.0.1') return false;
    const originHost = origin.host.toLowerCase();
    const requestHost = Array.isArray(requestHostHeader) ? requestHostHeader[0] : requestHostHeader;
    if (requestHost && originHost === String(requestHost).split(',')[0].trim().toLowerCase()) return true;
    const selfHosts = [process.env.APP_URL, process.env.BETTER_AUTH_URL, 'https://paguei.ai.studio']
      .filter((value): value is string => Boolean(value?.trim()))
      .map((value) => {
        try { return new URL(value.includes('://') ? value : `https://${value}`).host.toLowerCase(); }
        catch { return ''; }
      });
    if (selfHosts.includes(originHost)) return true;
    const allowed = (process.env.AUTHORIZED_DOMAINS || '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);
    return allowed.some((domain) => originHost === domain || originHost.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

export function getWebhookSecret(): string {
  return (process.env.APIGRADE_WEBHOOK_SECRET || process.env.WEBHOOK_SIGNING_SECRET || '').trim();
}

export async function appendServerSystemLog(
  level: 'info' | 'warning' | 'error' | 'security',
  source: 'gateway' | 'webhook' | 'api' | 'system',
  message: string,
  detail?: string,
): Promise<void> {
  try {
    await appendPlatformSystemLog({
      level,
      source,
      message: message.slice(0, 240),
      detail: detail ? detail.slice(0, 500) : undefined,
    });
  } catch {
    // Operational logging must not change a payment outcome.
  }
}

/**
 * Generic PostgreSQL payment/ledger persistence helper retained for controlled
 * migration and integration tests. All live provider traffic is sent via ApiGrade.
 */
export async function persistLivePaymentToNeon(params: {
  merchantId: string;
  reference: string;
  providerTransactionId: string;
  channel: 'mcx_express' | 'bank_reference';
  amountAoa: number;
  splitBreakdown: SplitBreakdown;
  status: 'pending' | 'succeeded' | 'failed';
  failureReason?: string;
  customerName: string;
  customerPhone: string;
  customerNif?: string;
  productName: string;
  entity?: string;
  referenceNumber?: string;
  invoiceUrl?: string;
  idempotencyKey?: string;
}): Promise<boolean> {
  try {
    const db = getDb();
    if (!db && process.env.NODE_ENV === 'production') return false;
    const merchant = await repo.findMerchantById(params.merchantId);
    if (!merchant) return false;
    const now = new Date();
    const paymentId = generateId('pay');
    const ledgerId = generateId('txn');
    const commissionId = generateId('com');
    const transferId = generateId('trf');
    const payment: typeof schema.payments.$inferInsert = {
      id: paymentId,
      merchantId: merchant.id,
      paymentIntentId: null,
      environment: 'live',
      providerCode: 'apigrade',
      providerTransactionId: params.providerTransactionId,
      reference: params.reference,
      methodCode: params.channel,
      amountAoa: Math.round(params.amountAoa),
      feeAoa: Math.round(params.splitBreakdown.totalFeeAmount),
      netAoa: Math.round(params.splitBreakdown.merchantDirectAmount),
      currency: 'AOA',
      status: params.status,
      failureReason: params.failureReason ?? null,
      customerName: params.customerName,
      customerPhone: params.customerPhone,
      productName: params.productName,
      entityCode: params.entity ?? null,
      atmReferenceNumber: params.referenceNumber ?? null,
      invoiceUrl: params.invoiceUrl ?? null,
      confirmedSource: params.status === 'pending' ? 'pending' : 'provider_sync',
      confirmedAt: params.status === 'succeeded' ? now : null,
      metadata: { idempotencyKey: params.idempotencyKey ?? null, provider: 'apigrade' },
      createdAt: now,
      updatedAt: now,
    };
    const ledger: typeof schema.transactions.$inferInsert = {
      id: ledgerId,
      merchantId: merchant.id,
      paymentId,
      environment: 'live',
      type: 'charge',
      reference: params.reference,
      grossAmountAoa: Math.round(params.amountAoa),
      feeAmountAoa: Math.round(params.splitBreakdown.totalFeeAmount),
      netAmountAoa: Math.round(params.splitBreakdown.merchantDirectAmount),
      currency: 'AOA',
      status: params.status === 'succeeded' ? 'completed' : params.status,
      eventDatetimeLabel: formatAngolaDateTime(now),
      createdAt: now,
    };
    const commission: typeof schema.commissions.$inferInsert = {
      id: commissionId,
      merchantId: merchant.id,
      paymentId,
      providerFeeAoa: Math.round(params.splitBreakdown.gatewayFeeAmount),
      platformFeeAoa: Math.round(params.splitBreakdown.platformFeeAmount),
      totalFeeAoa: Math.round(params.splitBreakdown.totalFeeAmount),
      feePercent: params.splitBreakdown.totalFeePercent.toFixed(2),
      createdAt: now,
    };
    const transfer: typeof schema.transfers.$inferInsert = {
      id: transferId,
      merchantId: merchant.id,
      paymentId,
      environment: 'live',
      amountAoa: Math.round(params.splitBreakdown.merchantDirectAmount),
      destinationIbanMasked: params.splitBreakdown.destinationIbanMasked ?? null,
      providerTransferId: null,
      mode: 'controlled_settlement',
      status: params.status === 'succeeded' ? 'completed' : params.status === 'failed' ? 'failed' : 'pending',
      createdAt: now,
      updatedAt: now,
    };
    if (db) {
      await db.transaction(async (tx) => {
        await tx.insert(schema.payments).values(payment);
        await tx.insert(schema.transactions).values(ledger);
        await tx.insert(schema.commissions).values(commission);
        await tx.insert(schema.transfers).values(transfer);
      });
    } else {
      const memory = getMemoryStore();
      memory.payments.set(paymentId, payment as unknown as import('../../src/server/storage/store.ts').PaymentRecord);
      memory.transactions.set(ledgerId, ledger as unknown as import('../../src/server/storage/store.ts').TransactionLedgerRecord);
      memory.commissions.set(commissionId, commission as unknown as import('../../src/server/storage/store.ts').CommissionRecord);
      memory.transfers.set(transferId, transfer as unknown as import('../../src/server/storage/store.ts').TransferRecord);
    }
    return true;
  } catch {
    return false;
  }
}
