import { getEnvConfig } from '../../src/server/config/env.ts';
import { getDb } from '../../src/server/db/client.ts';
import * as schema from '../../src/server/db/schema.ts';
import { generateId } from '../../src/server/lib/crypto.ts';
import { getMemoryStore, repo as storageRepo } from '../../src/server/storage/store.ts';
import { appendPlatformSystemLog } from '../../src/server/services/platformDataService.ts';

export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: Record<string, unknown>;
  query?: Record<string, unknown>;
  url?: string;
  ip?: string;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (data: unknown) => void;
  setHeader?: (name: string, value: string) => void;
}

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

export function getWebhookSecretForProvider(providerCode: string): string {
  const config = getEnvConfig();
  if (providerCode === 'izi_pay') return config.iziPayWebhookSecret;
  if (providerCode === 'custom_http') return config.paymentProviderWebhookSecret;
  return '';
}

export function getWebhookSecret(): string {
  return getWebhookSecretForProvider(getEnvConfig().paymentProviderCode);
}

export function isOriginAllowed(
  originHeader: string | undefined,
  requestHostHeader?: string | string[] | undefined,
): boolean {
  const allowlistRaw = (process.env.AUTHORIZED_DOMAINS || '').trim();
  if (!allowlistRaw || !originHeader) return true;
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    const rawReqHost = Array.isArray(requestHostHeader) ? requestHostHeader[0] : requestHostHeader;
    const reqHost = String(rawReqHost || '').split(',')[0].trim().toLowerCase();
    if (reqHost && originHost === reqHost) return true;
    const runtimeSelfHosts = [process.env.APP_URL, process.env.BETTER_AUTH_URL, 'https://paguei.ao']
      .map((value) => {
        if (!value?.trim()) return '';
        try {
          const cleaned = value.trim();
          return new URL(cleaned.includes('://') ? cleaned : `https://${cleaned}`).host.toLowerCase();
        } catch { return ''; }
      })
      .filter(Boolean);
    if (runtimeSelfHosts.includes(originHost)) return true;
    const allowed = allowlistRaw.split(',').map((domain) => domain.trim().toLowerCase()).filter(Boolean);
    return allowed.some((domain) => originHost === domain || originHost.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

export function formatAngolaDateTime(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('pt-AO', {
      timeZone: 'Africa/Luanda', day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || '00';
    return `${get('day')}/${get('month')}/${get('year')} · ${get('hour')}:${get('minute')}:${get('second')}`;
  } catch {
    const iso = date.toISOString();
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} · ${iso.slice(11, 19)}`;
  }
}

/** Generic durable payment/ledger persistence helper retained for integration tests and migrations. */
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
    const now = new Date();
    const paymentId = generateId('pay');
    const ledgerId = generateId('tx');
    const commissionId = generateId('com');
    const transferId = generateId('trf');
    const merchant = await storageRepo.findMerchantById(params.merchantId).catch(() => undefined);
    if (!merchant && db) return false;
    const merchantIdResolved = merchant ? merchant.id : params.merchantId;
    const config = getEnvConfig();

    const paymentRow: typeof schema.payments.$inferInsert = {
      id: paymentId,
      merchantId: merchantIdResolved,
      paymentIntentId: null,
      environment: 'live',
      providerCode: config.paymentProviderCode,
      providerTransactionId: params.providerTransactionId,
      reference: params.reference,
      methodCode: params.channel,
      amountAoa: params.amountAoa,
      feeAoa: params.splitBreakdown.totalFeeAmount,
      netAoa: params.splitBreakdown.merchantDirectAmount,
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
      metadata: {
        splitApplied: false,
        splitReason: 'controlled_settlement',
        idempotencyKey: params.idempotencyKey ?? null,
        providerCode: config.paymentProviderCode,
      },
      createdAt: now,
      updatedAt: now,
    };
    const ledgerRow: typeof schema.transactions.$inferInsert = {
      id: ledgerId,
      merchantId: merchantIdResolved,
      paymentId,
      environment: 'live',
      type: 'charge',
      reference: params.reference,
      grossAmountAoa: params.amountAoa,
      feeAmountAoa: params.splitBreakdown.totalFeeAmount,
      netAmountAoa: params.splitBreakdown.merchantDirectAmount,
      currency: 'AOA',
      status: params.status === 'succeeded' ? 'completed' : params.status === 'failed' ? 'failed' : 'pending',
      eventDatetimeLabel: formatAngolaDateTime(now),
      createdAt: now,
    };
    const commissionRow: typeof schema.commissions.$inferInsert = {
      id: commissionId,
      merchantId: merchantIdResolved,
      paymentId,
      providerFeeAoa: params.splitBreakdown.gatewayFeeAmount,
      platformFeeAoa: params.splitBreakdown.platformFeeAmount,
      totalFeeAoa: params.splitBreakdown.totalFeeAmount,
      feePercent: params.splitBreakdown.totalFeePercent.toFixed(2),
      createdAt: now,
    };
    const transferRow: typeof schema.transfers.$inferInsert = {
      id: transferId,
      merchantId: merchantIdResolved,
      paymentId,
      environment: 'live',
      amountAoa: params.splitBreakdown.merchantDirectAmount,
      destinationIbanMasked: params.splitBreakdown.destinationIbanMasked ?? null,
      providerTransferId: null,
      mode: 'controlled_settlement',
      status: params.status === 'succeeded' ? 'completed' : params.status === 'failed' ? 'failed' : 'pending',
      createdAt: now,
      updatedAt: now,
    };
    if (db) {
      await db.transaction(async (tx) => {
        await tx.insert(schema.payments).values(paymentRow);
        await tx.insert(schema.transactions).values(ledgerRow);
        await tx.insert(schema.commissions).values(commissionRow);
        await tx.insert(schema.transfers).values(transferRow);
      });
    } else {
      const memory = getMemoryStore();
      memory.payments.set(paymentId, paymentRow as unknown as import('../../src/server/storage/store.ts').PaymentRecord);
      memory.transactions.set(ledgerId, ledgerRow as unknown as import('../../src/server/storage/store.ts').TransactionLedgerRecord);
      memory.commissions.set(commissionId, commissionRow as unknown as import('../../src/server/storage/store.ts').CommissionRecord);
      memory.transfers.set(transferId, transferRow as unknown as import('../../src/server/storage/store.ts').TransferRecord);
    }
    return true;
  } catch {
    return false;
  }
}

export async function appendServerSystemLog(
  level: 'info' | 'warning' | 'error' | 'security',
  source: 'gateway' | 'webhook' | 'api' | 'system',
  message: string,
  detail?: string,
): Promise<void> {
  try {
    await appendPlatformSystemLog({
      level, source, message: message.slice(0, 240),
      detail: detail ? detail.slice(0, 400) : undefined,
    });
  } catch {
    // Non-fatal logging.
  }
}
