import { and, desc, eq, or, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import * as schema from '../db/schema.ts';
import { formatAngolaDateTime, generateId, sha256Hex } from '../lib/crypto.ts';
import { ApiError } from '../lib/http.ts';
import {
  getMemoryStore,
  repo,
  type CommissionRecord,
  type IdempotencyRecord,
  type MerchantRecord,
  type PaymentIntentRecord,
  type PaymentRecord,
  type RefundRecord,
  type SettlementRecord,
  type TransactionLedgerRecord,
  type TransferRecord,
} from '../storage/store.ts';
import { recordAuditLog } from './auditService.ts';
import { sendPaymentConfirmedEmail } from './emailService.ts';
import { createPaymentWithProviderFallback, getPaymentAdapterForEnvironment, getPaymentAdapterByCode, isLivePaymentProviderConfigured } from './paymentProviders.ts';
import { emitMerchantWebhookEvent } from './webhookEngine.ts';
import { queueApiGradeEvent } from './apiGradeConnectService.ts';

const PLATFORM_FEE_PERCENT = 4;
const PROVIDER_FEE_PERCENT = 2;

function maskIban(iban?: string | null): string | null {
  const clean = String(iban ?? '').replace(/\s+/g, '').toUpperCase();
  if (clean.length < 10) return null;
  return `${clean.slice(0, 6)}•••••••••••${clean.slice(-4)}`;
}

async function findIdempotency(merchantId: string, key: string): Promise<IdempotencyRecord | null> {
  const db = getDb();
  if (db) {
    const rows = await db
      .select()
      .from(schema.idempotencyKeys)
      .where(
        and(eq(schema.idempotencyKeys.merchantId, merchantId), eq(schema.idempotencyKeys.key, key)),
      )
      .limit(1);
    return rows[0] ?? null;
  }
  return getMemoryStore().idempotencyKeys.get(`${merchantId}:${key}`) ?? null;
}

async function saveIdempotency(rec: IdempotencyRecord): Promise<void> {
  const db = getDb();
  if (db) {
    await db.insert(schema.idempotencyKeys).values(rec).onConflictDoNothing();
    return;
  }
  getMemoryStore().idempotencyKeys.set(`${rec.merchantId}:${rec.key}`, rec);
}

export async function createPayment(params: {
  merchant: MerchantRecord;
  environment: 'test' | 'live';
  actorUserId?: string;
  amountAoa: number;
  methodCode: 'mcx_express' | 'bank_reference';
  productName: string;
  customerPhone: string;
  customerName?: string;
  reference?: string;
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}): Promise<{
  payment: PaymentRecord;
  commission: CommissionRecord;
  transfer: TransferRecord;
  replayedFromIdempotency: boolean;
}> {
  if (process.env.NODE_ENV === 'production') {
    const productionDb = getDb();
    if (!productionDb) {
      throw new ApiError(503, 'PAYMENT_DATABASE_UNAVAILABLE', 'A base de dados está indisponível. O pagamento não foi iniciado.');
    }
    try {
      await productionDb.execute(sql`SELECT 1`);
    } catch {
      throw new ApiError(503, 'PAYMENT_DATABASE_UNAVAILABLE', 'Não foi possível confirmar a ligação à base de dados. O pagamento não foi iniciado.');
    }
  }

  if (params.environment === 'live') {
    if (process.env.NODE_ENV === 'production' && !isLivePaymentProviderConfigured()) {
      throw new ApiError(503, 'PAYMENT_PROVIDER_NOT_CONFIGURED', 'O fornecedor de pagamentos não está totalmente configurado. Nenhuma cobrança foi iniciada.');
    }
    if (!params.idempotencyKey?.trim()) {
      throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Envie o cabeçalho Idempotency-Key para iniciar um pagamento de produção com segurança.');
    }
    if (
      params.merchant.approvalStatus !== 'approved' ||
      !params.merchant.livePaymentsEnabled ||
      Boolean(params.merchant.suspensionReason)
    ) {
      throw new ApiError(
        403,
        'LIVE_PAYMENTS_NOT_AUTHORIZED',
        'A conta ainda não está aprovada para pagamentos em produção.',
      );
    }
  }

  const normalizedAmount = Math.round(params.amountAoa);
  if (!Number.isFinite(normalizedAmount) || normalizedAmount < 2500) {
    throw new ApiError(400, 'INVALID_AMOUNT', 'O montante mínimo obrigatório para cobrança é 2.500 Kz (AOA).');
  }

  const digits = params.customerPhone.replace(/\D/g, '');
  const localPhone = digits.startsWith('244') ? digits.slice(3, 12) : digits.slice(-9);
  if (!/^9\d{8}$/.test(localPhone)) {
    throw new ApiError(400, 'INVALID_PHONE', 'Indique um número de telemóvel angolano válido (9 dígitos).');
  }

  const requestHash = sha256Hex(
    JSON.stringify({
      amountAoa: normalizedAmount,
      methodCode: params.methodCode,
      productName: params.productName,
      customerPhone: localPhone,
      reference: params.reference ?? null,
    }),
  );

  // Idempotency check
  if (params.idempotencyKey) {
    const existingIdem = await findIdempotency(params.merchant.id, params.idempotencyKey);
    if (existingIdem) {
      if (existingIdem.requestHash !== requestHash) {
        throw new ApiError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Esta Idempotency-Key já foi usada com parâmetros diferentes.',
        );
      }
      const cached = existingIdem.responseBody as {
        payment: PaymentRecord;
        commission: CommissionRecord;
        transfer: TransferRecord;
      };
      return { ...cached, replayedFromIdempotency: true };
    }
  }

  const now = new Date();
  const reference =
    params.reference?.trim().replace(/[^A-Za-z0-9._-]/g, '').slice(0, 80) ||
    `PG-${Date.now().toString().slice(-6)}${Math.floor(10 + Math.random() * 89)}`;

  const totalFeeAoa = Math.round((normalizedAmount * PLATFORM_FEE_PERCENT) / 100);
  const providerFeeAoa = Math.round((normalizedAmount * PROVIDER_FEE_PERCENT) / 100);
  const platformFeeAoa = Math.max(0, totalFeeAoa - providerFeeAoa);
  const netAoa = Math.max(0, normalizedAmount - totalFeeAoa);

  const intent: PaymentIntentRecord = {
    id: generateId('pi'),
    merchantId: params.merchant.id,
    environment: params.environment,
    reference,
    amountAoa: normalizedAmount,
    currency: 'AOA',
    methodCode: params.methodCode,
    status: 'created',
    customerName: params.customerName ?? null,
    customerPhone: localPhone,
    description: params.productName,
    metadata: params.metadata ?? {},
    createdAt: now,
    updatedAt: now,
  };

  const providerInput = {
    reference,
    merchantId: params.merchant.id,
    amountAoa: normalizedAmount,
    methodCode: params.methodCode,
    productName: params.productName,
    customerPhone: localPhone,
    customerName: params.customerName,
    idempotencyKey: params.idempotencyKey || `pg_${reference}_${Date.now()}`,
    merchantSettlement: {
      iban: params.merchant.iban || undefined,
      beneficiaryName: params.merchant.accountHolder || params.merchant.businessName,
      beneficiaryNif: params.merchant.biNumber || undefined,
      merchantDirectAmountAoa: netAoa,
      platformFeeAmountAoa: platformFeeAoa,
    },
  };
  const providerRes = params.environment === 'live'
    ? await createPaymentWithProviderFallback(providerInput)
    : await getPaymentAdapterForEnvironment('test').createPayment(providerInput);

  const payment: PaymentRecord = {
    id: generateId('pay'),
    merchantId: params.merchant.id,
    paymentIntentId: intent.id,
    environment: params.environment,
    providerCode: providerRes.providerCode,
    providerTransactionId: providerRes.providerTransactionId ?? null,
    reference,
    methodCode: params.methodCode,
    amountAoa: normalizedAmount,
    feeAoa: totalFeeAoa,
    netAoa,
    currency: 'AOA',
    status: providerRes.status,
    failureReason: providerRes.failureMessage ?? null,
    customerName: params.customerName ?? null,
    customerPhone: localPhone,
    productName: params.productName,
    entityCode: providerRes.entityCode ?? null,
    atmReferenceNumber: providerRes.atmReferenceNumber ?? null,
    invoiceUrl: providerRes.invoiceUrl ?? null,
    confirmedSource:
      providerRes.status === 'succeeded'
        ? params.environment === 'test'
          ? 'sandbox_sim'
          : 'provider_webhook'
        : 'pending',
    confirmedAt: providerRes.status === 'succeeded' ? now : null,
    metadata: {
      ...(params.metadata ?? {}),
      splitConfirmedByProvider: providerRes.splitConfirmedByProvider,
      ...(providerRes.providerMetadata ? { provider: providerRes.providerMetadata } : {}),
    },
    createdAt: now,
    updatedAt: now,
  };

  const commission: CommissionRecord = {
    id: generateId('com'),
    merchantId: params.merchant.id,
    paymentId: payment.id,
    providerFeeAoa,
    platformFeeAoa,
    totalFeeAoa,
    feePercent: String(PLATFORM_FEE_PERCENT.toFixed(2)),
    createdAt: now,
  };

  // Keep transfer mode honest: only mark `provider_split` if provider explicitly confirmed split
  const transfer: TransferRecord = {
    id: generateId('trf'),
    merchantId: params.merchant.id,
    paymentId: payment.id,
    environment: params.environment,
    amountAoa: netAoa,
    destinationIbanMasked: maskIban(params.merchant.iban),
    providerTransferId: null,
    mode: providerRes.splitConfirmedByProvider ? 'provider_split' : 'controlled_settlement',
    status:
      payment.status === 'failed'
        ? 'failed'
        : providerRes.splitConfirmedByProvider
          ? providerRes.splitStatus === 'completed'
            ? 'completed'
            : providerRes.splitStatus === 'failed'
              ? 'failed'
              : 'pending'
          : 'pending',
    createdAt: now,
    updatedAt: now,
  };

  const ledgerEntry: TransactionLedgerRecord = {
    id: generateId('txn'),
    merchantId: params.merchant.id,
    paymentId: payment.id,
    environment: params.environment,
    type: 'charge',
    reference,
    grossAmountAoa: normalizedAmount,
    feeAmountAoa: totalFeeAoa,
    netAmountAoa: netAoa,
    currency: 'AOA',
    status: payment.status,
    eventDatetimeLabel: formatAngolaDateTime(now),
    createdAt: now,
  };

  const db = getDb();
  if (db) {
    await db.transaction(async (tx) => {
      await tx.insert(schema.paymentIntents).values({ ...intent, status: payment.status });
      await tx.insert(schema.payments).values(payment);
      await tx.insert(schema.commissions).values(commission);
      await tx.insert(schema.transfers).values(transfer);
      await tx.insert(schema.transactions).values(ledgerEntry);
    });
  } else {
    const store = getMemoryStore();
    store.paymentIntents.set(intent.id, { ...intent, status: payment.status });
    store.payments.set(payment.id, payment);
    store.commissions.set(commission.id, commission);
    store.transfers.set(transfer.id, transfer);
    store.transactions.set(ledgerEntry.id, ledgerEntry);
  }

  if (params.idempotencyKey) {
    await saveIdempotency({
      id: generateId('idem'),
      merchantId: params.merchant.id,
      key: params.idempotencyKey,
      method: 'POST',
      path: '/api/v1/payments',
      requestHash,
      responseStatus: 201,
      responseBody: { payment, commission, transfer } as unknown as Record<string, unknown>,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      createdAt: now,
    });
  }

  // Emit merchant webhook lifecycle events
  await emitMerchantWebhookEvent({
    merchantId: params.merchant.id,
    environment: params.environment,
    eventType: 'payment.created',
    resourceId: payment.id,
    payload: { payment_id: payment.id, reference, amount_aoa: normalizedAmount, status: payment.status },
  });

  if (payment.status === 'succeeded') {
    await emitMerchantWebhookEvent({
      merchantId: params.merchant.id,
      environment: params.environment,
      eventType: 'payment.succeeded',
      resourceId: payment.id,
      payload: { payment_id: payment.id, reference, amount_aoa: normalizedAmount, net_aoa: netAoa },
    });
    if (params.merchant.contactEmail) {
      await sendPaymentConfirmedEmail({
        to: params.merchant.contactEmail,
        businessName: params.merchant.businessName,
        paymentId: payment.id,
        reference,
        productName: payment.productName,
        methodCode: payment.methodCode,
        environment: payment.environment,
        amountAoa: payment.amountAoa,
        feeAoa: payment.feeAoa,
        netAoa: payment.netAoa,
        merchantId: params.merchant.id,
      }).catch(() => {});
    }
  } else if (payment.status === 'failed') {
    await emitMerchantWebhookEvent({
      merchantId: params.merchant.id,
      environment: params.environment,
      eventType: 'payment.failed',
      resourceId: payment.id,
      payload: { payment_id: payment.id, reference, failure_reason: payment.failureReason },
    });
  } else {
    await emitMerchantWebhookEvent({
      merchantId: params.merchant.id,
      environment: params.environment,
      eventType: 'payment.pending',
      resourceId: payment.id,
      payload: { payment_id: payment.id, reference, entity: payment.entityCode, atm_reference: payment.atmReferenceNumber },
    });
  }

  // Non-blocking PAGUEI! Connect (ApiGrade) emission — never interrupts payment flows
  const apiGradeStatusEvent =
    payment.status === 'succeeded'
      ? 'payment.succeeded'
      : payment.status === 'failed'
      ? 'payment.failed'
      : 'payment.pending';
  void queueApiGradeEvent({
    merchantId: params.merchant.id,
    eventType: 'payment.created',
    resourceId: payment.id,
    payload: { payment_id: payment.id, reference, amount_aoa: normalizedAmount, currency: 'AOA', status: payment.status, environment: params.environment },
  }).catch(() => {});
  void queueApiGradeEvent({
    merchantId: params.merchant.id,
    eventType: apiGradeStatusEvent,
    resourceId: payment.id,
    payload: { payment_id: payment.id, reference, amount_aoa: normalizedAmount, net_aoa: netAoa, currency: 'AOA', status: payment.status },
  }).catch(() => {});

  await recordAuditLog({
    merchantId: params.merchant.id,
    actorUserId: params.actorUserId,
    action: 'payment.created',
    resourceType: 'payment',
    resourceId: payment.id,
    level: payment.status === 'failed' ? 'warning' : 'info',
    ipAddress: params.ipAddress,
    metadata: {
      environment: params.environment,
      amountAoa: normalizedAmount,
      status: payment.status,
      providerCode: payment.providerCode,
      transferMode: transfer.mode,
    },
  });

  return { payment, commission, transfer, replayedFromIdempotency: false };
}

export async function listPayments(params: {
  merchantId: string;
  environment?: 'test' | 'live';
  status?: string;
  offset: number;
  limit: number;
}): Promise<{ items: PaymentRecord[]; total: number }> {
  const db = getDb();
  if (!db && process.env.NODE_ENV === 'production') {
    throw new ApiError(503, 'PAYMENT_DATABASE_UNAVAILABLE', 'O histórico de pagamentos está temporariamente indisponível.');
  }
  let rows: PaymentRecord[];
  if (db) {
    rows = await db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.merchantId, params.merchantId))
      .orderBy(desc(schema.payments.createdAt));
  } else {
    rows = Array.from(getMemoryStore().payments.values())
      .filter((p) => p.merchantId === params.merchantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  const filtered = rows.filter((p) => {
    if (params.environment && p.environment !== params.environment) return false;
    if (params.status && p.status !== params.status) return false;
    return true;
  });

  return {
    items: filtered.slice(params.offset, params.offset + params.limit),
    total: filtered.length,
  };
}

const providerStatusProbeAt = new Map<string, number>();

export async function getPaymentById(merchantId: string, paymentId: string): Promise<PaymentRecord> {
  const db = getDb();
  if (!db && process.env.NODE_ENV === 'production') {
    throw new ApiError(503, 'PAYMENT_DATABASE_UNAVAILABLE', 'Os dados do pagamento estão temporariamente indisponíveis.');
  }
  let found: PaymentRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.payments)
      .where(and(eq(schema.payments.id, paymentId), eq(schema.payments.merchantId, merchantId)))
      .limit(1);
    found = rows[0];
  } else {
    const cur = getMemoryStore().payments.get(paymentId);
    if (cur && cur.merchantId === merchantId) found = cur;
  }
  if (!found) {
    throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
  }

  // Live pending payments are reconciled against the original provider on demand.
  // A short in-process throttle prevents rapid UI polling from hammering the gateway.
  if (found.environment === 'live' && found.status === 'pending' && found.providerTransactionId) {
    const lastProbe = providerStatusProbeAt.get(found.id) || 0;
    if (Date.now() - lastProbe >= 10000) {
      providerStatusProbeAt.set(found.id, Date.now());
      try {
        const adapter = getPaymentAdapterByCode(found.providerCode, 'live');
        const providerStatus = await adapter.getPayment(found.providerTransactionId, found.methodCode);
        if (providerStatus.ok && ['succeeded', 'failed', 'cancelled'].includes(providerStatus.status)) {
          await reconcilePaymentFromProviderWebhook({
            reference: found.reference,
            providerTransactionId: found.providerTransactionId,
            status: providerStatus.status === 'succeeded' ? 'Liquidado' : 'Falhado',
            event: providerStatus.status === 'succeeded' ? 'payment.confirmed' : 'payment.failed',
          });
          if (db) {
            const refreshed = await db.select().from(schema.payments)
              .where(and(eq(schema.payments.id, paymentId), eq(schema.payments.merchantId, merchantId)))
              .limit(1);
            if (refreshed[0]) return refreshed[0];
          }
          const refreshedMemory = getMemoryStore().payments.get(paymentId);
          if (refreshedMemory) return refreshedMemory;
        }
      } catch {
        // A failed status probe must not change a pending payment to failed.
      }
    }
  }
  return found;
}

export async function cancelPayment(params: {
  merchantId: string;
  paymentId: string;
  actorUserId?: string;
}): Promise<PaymentRecord> {
  const payment = await getPaymentById(params.merchantId, params.paymentId);
  if (payment.status !== 'pending' && payment.status !== 'created') {
    throw new ApiError(
      409,
      'PAYMENT_NOT_CANCELLABLE',
      `Não é possível cancelar um pagamento no estado '${payment.status}'.`,
    );
  }

  const adapter = getPaymentAdapterByCode(payment.providerCode, payment.environment === 'live' ? 'live' : 'test');
  if (payment.providerTransactionId) {
    const cancellation = await adapter.cancelPayment(payment.providerTransactionId, payment.methodCode);
    if (!cancellation.ok) {
      throw new ApiError(502, 'PROVIDER_CANCEL_NOT_CONFIRMED', cancellation.message || 'O fornecedor não confirmou o cancelamento.');
    }
  }

  const now = new Date();
  const updated: PaymentRecord = { ...payment, status: 'cancelled', updatedAt: now };
  const db = getDb();
  if (db) {
    await db
      .update(schema.payments)
      .set({ status: 'cancelled', updatedAt: now })
      .where(eq(schema.payments.id, payment.id));
  } else {
    getMemoryStore().payments.set(payment.id, updated);
  }

  await emitMerchantWebhookEvent({
    merchantId: params.merchantId,
    environment: payment.environment === 'live' ? 'live' : 'test',
    eventType: 'payment.cancelled',
    resourceId: payment.id,
    payload: { payment_id: payment.id, reference: payment.reference, status: 'cancelled' },
  });

  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'payment.cancelled',
    resourceType: 'payment',
    resourceId: payment.id,
    level: 'info',
  });

  return updated;
}

export async function refundPayment(params: {
  merchantId: string;
  paymentId: string;
  amountAoa?: number;
  reason?: string;
  actorUserId?: string;
}): Promise<{ payment: PaymentRecord; refund: RefundRecord }> {
  const payment = await getPaymentById(params.merchantId, params.paymentId);
  if (payment.status !== 'succeeded') {
    throw new ApiError(
      409,
      'PAYMENT_NOT_REFUNDABLE',
      'Apenas pagamentos confirmados (succeeded) podem ser reembolsados.',
    );
  }

  const refundAmount = params.amountAoa ? Math.round(params.amountAoa) : payment.amountAoa;
  if (refundAmount < 100 || refundAmount > payment.amountAoa) {
    throw new ApiError(
      400,
      'INVALID_REFUND_AMOUNT',
      `O montante de reembolso deve estar entre 100 e ${payment.amountAoa} AOA.`,
    );
  }

  const adapter = getPaymentAdapterByCode(payment.providerCode, payment.environment === 'live' ? 'live' : 'test');
  const providerRefund = await adapter.refundPayment(
    payment.providerTransactionId || payment.reference,
    refundAmount,
    params.reason,
  );
  if (!providerRefund.supported || !providerRefund.ok) {
    throw new ApiError(501, 'PROVIDER_REFUND_UNAVAILABLE', providerRefund.message || 'O fornecedor não confirmou o reembolso.');
  }

  const now = new Date();
  const refund: RefundRecord = {
    id: generateId('re'),
    merchantId: params.merchantId,
    paymentId: payment.id,
    environment: payment.environment,
    amountAoa: refundAmount,
    reason: params.reason?.trim().slice(0, 200) || null,
    status: providerRefund.status,
    providerRefundId: providerRefund.providerRefundId ?? null,
    createdAt: now,
    updatedAt: now,
  };

  const nextPaymentStatus = refundAmount === payment.amountAoa ? 'refunded' : payment.status;
  const updatedPayment: PaymentRecord = { ...payment, status: nextPaymentStatus, updatedAt: now };

  const refundLedger: TransactionLedgerRecord = {
    id: generateId('txn'),
    merchantId: params.merchantId,
    paymentId: payment.id,
    environment: payment.environment,
    type: 'refund',
    reference: `${payment.reference}-REFUND`,
    grossAmountAoa: -refundAmount,
    feeAmountAoa: 0,
    netAmountAoa: -refundAmount,
    currency: 'AOA',
    status: refund.status,
    eventDatetimeLabel: formatAngolaDateTime(now),
    createdAt: now,
  };

  const db = getDb();
  if (db) {
    await db.transaction(async (tx) => {
      await tx.insert(schema.refunds).values(refund);
      await tx
        .update(schema.payments)
        .set({ status: nextPaymentStatus, updatedAt: now })
        .where(eq(schema.payments.id, payment.id));
      await tx.insert(schema.transactions).values(refundLedger);
    });
  } else {
    const store = getMemoryStore();
    store.refunds.set(refund.id, refund);
    store.payments.set(payment.id, updatedPayment);
    store.transactions.set(refundLedger.id, refundLedger);
  }

  await emitMerchantWebhookEvent({
    merchantId: params.merchantId,
    environment: payment.environment === 'live' ? 'live' : 'test',
    eventType: 'payment.refunded',
    resourceId: payment.id,
    payload: {
      payment_id: payment.id,
      refund_id: refund.id,
      amount_aoa: refundAmount,
      status: refund.status,
    },
  });

  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'payment.refunded',
    resourceType: 'refund',
    resourceId: refund.id,
    level: 'warning',
    metadata: { paymentId: payment.id, amountAoa: refundAmount, status: refund.status },
  });

  return { payment: updatedPayment, refund };
}

/**
 * Reconciles a payment status strictly from a verified server-side provider webhook.
 * Never trusts browser return URLs.
 */
export async function reconcilePaymentFromProviderWebhook(params: {
  reference?: string;
  providerTransactionId?: string;
  status: 'succeeded' | 'failed';
  amountAoa?: number;
  invoiceUrl?: string;
  splitStatus?: 'pending' | 'processing' | 'completed' | 'partial' | 'failed';
}): Promise<{ matched: boolean; paymentId?: string; merchantId?: string }> {
  const db = getDb();
  if (!db && process.env.NODE_ENV === 'production') {
    throw new ApiError(503, 'PAYMENT_DATABASE_UNAVAILABLE', 'A reconciliação foi suspensa porque a base de dados está indisponível.');
  }
  let payment: PaymentRecord | undefined;

  if (db) {
    if (params.reference) {
      const rows = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.reference, params.reference))
        .limit(1);
      payment = rows[0];
    }
    if (!payment && params.providerTransactionId) {
      const rows = await db
        .select()
        .from(schema.payments)
        .where(or(
          eq(schema.payments.providerTransactionId, params.providerTransactionId),
          sql`${schema.payments.metadata}->'provider'->>'providerId' = ${params.providerTransactionId}`,
          sql`${schema.payments.metadata}->'provider'->>'id' = ${params.providerTransactionId}`,
          sql`${schema.payments.metadata}->'provider'->>'internalId' = ${params.providerTransactionId}`,
          sql`${schema.payments.metadata}->'provider'->>'merchantTransactionId' = ${params.providerTransactionId}`,
        ))
        .limit(1);
      payment = rows[0];
    }
  } else {
    for (const p of getMemoryStore().payments.values()) {
      if (
        (params.reference && p.reference === params.reference) ||
        (params.providerTransactionId && (
          p.providerTransactionId === params.providerTransactionId ||
          String((p.metadata?.provider as Record<string, unknown> | undefined)?.providerId || '') === params.providerTransactionId ||
          String((p.metadata?.provider as Record<string, unknown> | undefined)?.id || '') === params.providerTransactionId ||
          String((p.metadata?.provider as Record<string, unknown> | undefined)?.internalId || '') === params.providerTransactionId ||
          String((p.metadata?.provider as Record<string, unknown> | undefined)?.merchantTransactionId || '') === params.providerTransactionId
        ))
      ) {
        payment = p;
        break;
      }
    }
  }

  if (!payment) return { matched: false };
  if (params.amountAoa !== undefined && Number.isFinite(params.amountAoa) && Math.round(params.amountAoa) !== payment.amountAoa) {
    throw new ApiError(409, 'WEBHOOK_AMOUNT_MISMATCH', 'O montante recebido no webhook não corresponde ao pagamento registado.');
  }

  // Do not repeat ledger, merchant webhook or email side effects for the same final payment state.
  if (payment.status === params.status || (payment.status === 'succeeded' && params.status === 'failed')) {
    if (params.invoiceUrl && params.invoiceUrl !== payment.invoiceUrl) {
      if (db) {
        await db.update(schema.payments)
          .set({ invoiceUrl: params.invoiceUrl, updatedAt: new Date() })
          .where(eq(schema.payments.id, payment.id));
      } else {
        getMemoryStore().payments.set(payment.id, { ...payment, invoiceUrl: params.invoiceUrl, updatedAt: new Date() });
      }
    }
    return { matched: true, paymentId: payment.id, merchantId: payment.merchantId };
  }

  const now = new Date();
  const updated: PaymentRecord = {
    ...payment,
    status: params.status,
    confirmedSource: 'provider_webhook',
    confirmedAt: params.status === 'succeeded' ? now : payment.confirmedAt,
    invoiceUrl: params.invoiceUrl ?? payment.invoiceUrl,
    updatedAt: now,
  };

  const ledgerStatus = params.status === 'succeeded' ? 'completed' : 'failed';
  const transferStatus = params.status === 'failed'
    ? 'failed'
    : params.splitStatus === 'completed'
      ? 'completed'
      : params.splitStatus === 'failed'
        ? 'failed'
        : 'pending';

  if (db) {
    await db.transaction(async (tx) => {
      await tx.update(schema.payments)
        .set({
          status: updated.status,
          confirmedSource: updated.confirmedSource,
          confirmedAt: updated.confirmedAt,
          invoiceUrl: updated.invoiceUrl,
          updatedAt: now,
        })
        .where(eq(schema.payments.id, payment.id));

      await tx.update(schema.transactions)
        .set({ status: ledgerStatus })
        .where(eq(schema.transactions.paymentId, payment.id));

      if (params.status === 'failed' || params.splitStatus) {
        await tx.update(schema.transfers)
          .set({ status: transferStatus, updatedAt: now })
          .where(eq(schema.transfers.paymentId, payment.id));
      }
    });
  } else {
    const mem = getMemoryStore();
    mem.payments.set(payment.id, updated);
    for (const tx of mem.transactions.values()) {
      if (tx.paymentId === payment.id) {
        tx.status = ledgerStatus;
      }
    }
    for (const tr of mem.transfers.values()) {
      if (tr.paymentId === payment.id) {
        tr.status = transferStatus;
      }
    }
  }

  await emitMerchantWebhookEvent({
    merchantId: payment.merchantId,
    environment: payment.environment === 'live' ? 'live' : 'test',
    eventType: params.status === 'succeeded' ? 'payment.succeeded' : 'payment.failed',
    resourceId: payment.id,
    payload: {
      payment_id: payment.id,
      reference: payment.reference,
      amount_aoa: payment.amountAoa,
      net_aoa: payment.netAoa,
      confirmed_source: 'provider_webhook',
    },
  });

  // Non-blocking ApiGrade Connect emission from real persisted webhook confirmation
  void queueApiGradeEvent({
    merchantId: payment.merchantId,
    eventType: params.status === 'succeeded' ? 'payment.succeeded' : 'payment.failed',
    resourceId: payment.id,
    payload: {
      payment_id: payment.id,
      reference: payment.reference,
      amount_aoa: payment.amountAoa,
      net_aoa: payment.netAoa,
      currency: 'AOA',
      confirmed_source: 'provider_webhook',
    },
  }).catch(() => {});

  if (params.status === 'succeeded') {
    const merchant = await repo.findMerchantById(payment.merchantId);
    if (merchant?.contactEmail) {
      await sendPaymentConfirmedEmail({
        to: merchant.contactEmail,
        businessName: merchant.businessName,
        paymentId: payment.id,
        reference: payment.reference,
        productName: payment.productName,
        methodCode: payment.methodCode,
        environment: payment.environment,
        amountAoa: payment.amountAoa,
        feeAoa: payment.feeAoa,
        netAoa: payment.netAoa,
        merchantId: merchant.id,
      }).catch(() => {});
    }
  }

  await recordAuditLog({
    merchantId: payment.merchantId,
    action: 'payment.reconciled_from_provider',
    resourceType: 'payment',
    resourceId: payment.id,
    level: 'info',
    metadata: { status: params.status },
  });

  return { matched: true, paymentId: payment.id, merchantId: payment.merchantId };
}

export async function findPaymentByReferenceOrProviderId(params: {
  reference?: string;
  providerTransactionId?: string;
}): Promise<PaymentRecord | undefined> {
  const db = getDb();
  if (db) {
    if (params.reference) {
      const rows = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.reference, params.reference))
        .limit(1);
      if (rows[0]) return rows[0];
    }
    if (params.providerTransactionId) {
      const rows = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.providerTransactionId, params.providerTransactionId))
        .limit(1);
      if (rows[0]) return rows[0];
    }
    return undefined;
  }

  for (const p of getMemoryStore().payments.values()) {
    if (
      (params.reference && p.reference === params.reference) ||
      (params.providerTransactionId && p.providerTransactionId === params.providerTransactionId)
    ) {
      return p;
    }
  }
  return undefined;
}

export async function listTransactions(params: {
  merchantId: string;
  environment?: 'test' | 'live';
  offset: number;
  limit: number;
}): Promise<{ items: TransactionLedgerRecord[]; total: number }> {
  const db = getDb();
  let rows: TransactionLedgerRecord[];
  if (db) {
    rows = await db
      .select()
      .from(schema.transactions)
      .where(eq(schema.transactions.merchantId, params.merchantId))
      .orderBy(desc(schema.transactions.createdAt));
  } else {
    rows = Array.from(getMemoryStore().transactions.values())
      .filter((t) => t.merchantId === params.merchantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  const filtered = params.environment ? rows.filter((t) => t.environment === params.environment) : rows;
  return {
    items: filtered.slice(params.offset, params.offset + params.limit),
    total: filtered.length,
  };
}

export async function getTransactionById(merchantId: string, txId: string): Promise<TransactionLedgerRecord> {
  const db = getDb();
  let found: TransactionLedgerRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.transactions)
      .where(and(eq(schema.transactions.id, txId), eq(schema.transactions.merchantId, merchantId)))
      .limit(1);
    found = rows[0];
  } else {
    const cur = getMemoryStore().transactions.get(txId);
    if (cur && cur.merchantId === merchantId) found = cur;
  }
  if (!found) {
    throw new ApiError(404, 'TRANSACTION_NOT_FOUND', 'Transacção não encontrada.');
  }
  return found;
}

export async function getMerchantBalanceAndSettlements(merchantId: string): Promise<{
  availableBalanceAoa: number;
  pendingBalanceAoa: number;
  totalVolumeAoa: number;
  totalFeesAoa: number;
  settlements: SettlementRecord[];
  transfers: TransferRecord[];
}> {
  const { items: allPayments } = await listPayments({ merchantId, offset: 0, limit: 1000 });
  const succeeded = allPayments.filter((p) => p.status === 'succeeded');
  const pending = allPayments.filter((p) => p.status === 'pending');

  const db = getDb();
  let transfersList: TransferRecord[];
  let settlementsList: SettlementRecord[];
  if (db) {
    transfersList = await db
      .select()
      .from(schema.transfers)
      .where(eq(schema.transfers.merchantId, merchantId))
      .orderBy(desc(schema.transfers.createdAt))
      .limit(50);
    settlementsList = await db
      .select()
      .from(schema.settlements)
      .where(eq(schema.settlements.merchantId, merchantId))
      .orderBy(desc(schema.settlements.createdAt))
      .limit(50);
  } else {
    transfersList = Array.from(getMemoryStore().transfers.values()).filter(
      (t) => t.merchantId === merchantId,
    );
    settlementsList = Array.from(getMemoryStore().settlements.values()).filter(
      (s) => s.merchantId === merchantId,
    );
  }

  return {
    availableBalanceAoa: succeeded.reduce((s, p) => s + p.netAoa, 0),
    pendingBalanceAoa: pending.reduce((s, p) => s + p.netAoa, 0),
    totalVolumeAoa: succeeded.reduce((s, p) => s + p.amountAoa, 0),
    totalFeesAoa: succeeded.reduce((s, p) => s + p.feeAoa, 0),
    settlements: settlementsList,
    transfers: transfersList,
  };
}

export async function listAllAdminPayments(): Promise<PaymentRecord[]> {
  const db = getDb();
  if (db) {
    return db.select().from(schema.payments).orderBy(desc(schema.payments.createdAt)).limit(200);
  }
  return Array.from(getMemoryStore().payments.values()).sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  );
}

export async function listAllAdminRefunds(): Promise<RefundRecord[]> {
  const db = getDb();
  if (db) {
    return db.select().from(schema.refunds).orderBy(desc(schema.refunds.createdAt)).limit(200);
  }
  return Array.from(getMemoryStore().refunds.values()).sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  );
}

export async function ensureMerchantExists(merchantId: string): Promise<MerchantRecord> {
  const m = await repo.findMerchantById(merchantId);
  if (!m) throw new ApiError(404, 'MERCHANT_NOT_FOUND', 'Comerciante não encontrado.');
  return m;
}
