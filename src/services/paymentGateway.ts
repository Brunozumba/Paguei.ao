import type { PaymentGatewayConfig } from '../types/paguei';
import { formatEventDateTime } from '../utils/formatters';

export const MIN_CHARGE_AMOUNT_AOA = 2500;

export interface GatewayPaymentRequest {
  amount: number;
  phoneNumber: string;
  productName: string;
  customerName?: string;
  customerNif?: string;
  merchantId?: string;
  merchantName?: string;
  merchantIban?: string;
  merchantBiOrNif?: string;
  feePercent?: number;
  merchantCustomFeePercent?: number;
  feePayer?: 'customer' | 'merchant';
  externalReference?: string;
  splitEnabled?: boolean;
  defaultIva?: number;
}

export interface GatewaySplitBreakdown {
  applied: boolean;
  destinationIbanMasked?: string;
  beneficiaryName?: string;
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

export interface GatewayPaymentResult {
  success: boolean;
  mode: 'production';
  method: 'mcx' | 'reference';
  transactionId: string;
  externalReference: string;
  status: 'confirmed' | 'pending' | 'open' | 'failed';
  chargedAmount: number;
  gatewayFeeAmount?: number;
  platformFeeAmount?: number;
  systemFeeAmount: number;
  merchantFeeAmount: number;
  merchantNetAmount: number;
  splitBreakdown?: GatewaySplitBreakdown;
  invoiceUrl?: string;
  entity?: string;
  referenceNumber?: string;
  dueDate?: string;
  eventDateTime?: string;
  recordedAt?: string;
  recordedInNeon?: boolean;
  idempotencyKey: string;
  rawMessage: string;
}

export function normalizeAngolanMsisdn(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('244') && digits.length === 12) return digits;
  const nine = digits.slice(-9);
  return `244${nine}`;
}

export function generateIdempotencyKey(prefix = 'pg'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getDefaultWebhookUrl(): string {
  if (typeof window === 'undefined') return 'https://paguei.ao/api/payments/webhook';
  return `${window.location.origin}/api/payments/webhook`;
}

export function getDefaultAuthorizedDomains(): string[] {
  const domains = ['paguei.ao'];
  if (typeof window !== 'undefined' && window.location.host) {
    domains.unshift(window.location.host);
  }
  return Array.from(new Set(domains));
}

export function computeSplitAmounts(
  baseAmount: number,
  systemFeePercent = 4,
  merchantCustomFeePercent = 0,
  feePayer: 'customer' | 'merchant' = 'customer',
) {
  const cleanBase = Math.max(0, Math.round(baseAmount));
  const customFeeRate = Math.max(0, Math.min(25, merchantCustomFeePercent)) / 100;
  const totalFeePercent = Math.max(2.5, Math.min(25, systemFeePercent));
  const gatewayFeePercent = 2;
  const platformFeePercent = Number(Math.max(0.5, totalFeePercent - gatewayFeePercent).toFixed(2));

  const merchantFeeAmount = Math.round(cleanBase * customFeeRate);
  const chargedAmount = feePayer === 'customer' ? cleanBase + merchantFeeAmount : cleanBase;

  // 2% gateway + 2% platform account (default 4% total); remaining 96% goes directly to merchant's registered bank IBAN
  const gatewayFeeAmount = Math.round(chargedAmount * (gatewayFeePercent / 100));
  const netAfterGateway = Math.max(0, chargedAmount - gatewayFeeAmount);
  const platformFeeAmount = Math.round(chargedAmount * (platformFeePercent / 100));
  const merchantNetAmount = Math.max(0, netAfterGateway - platformFeeAmount);
  const systemFeeAmount = chargedAmount - merchantNetAmount;

  return {
    baseAmount: cleanBase,
    chargedAmount,
    gatewayFeePercent,
    gatewayFeeAmount,
    platformFeePercent,
    platformFeeAmount,
    totalFeePercent,
    systemFeeAmount,
    merchantFeeAmount,
    merchantNetAmount,
  };
}

export function buildPaymentPayload(req: GatewayPaymentRequest, method: 'mcx' | 'reference') {
  const splitCalc = computeSplitAmounts(
    req.amount,
    req.feePercent ?? 4,
    req.merchantCustomFeePercent ?? 0,
    req.feePayer ?? 'customer',
  );
  const msisdn = normalizeAngolanMsisdn(req.phoneNumber);
  const localPhone = msisdn.slice(3);
  const externalReference =
    req.externalReference || `PG-${Math.floor(908500 + Math.random() * 90000)}`;

  const payload: Record<string, unknown> = {
    paymentInfo:
      method === 'mcx'
        ? { amount: splitCalc.chargedAmount, phoneNumber: msisdn }
        : { amount: splitCalc.chargedAmount },
    products: [
      {
        id: '1',
        productName: req.productName || 'Pagamento PAGUEI!',
        productPrice: splitCalc.chargedAmount,
        productQuantity: 1,
        iva: req.defaultIva ?? 0,
      },
    ],
    instantWithdraw: true,
    merchantReferenceId: req.merchantId || 'mrc_paguei_ao',
    externalReference,
    totalFeePercent: splitCalc.totalFeePercent,
    customer: {
      phone: localPhone,
      ...(req.customerName ? { name: req.customerName } : {}),
      ...(req.customerNif ? { nif: req.customerNif } : {}),
    },
  };

  // Direct Merchant Split: 96% (merchantNetAmount) routes directly to the merchant's registered IBAN,
  // 2% stays in platform account, 2% goes to gateway. Server also resolves merchant account from Neon PostgreSQL.
  const cleanIban = (req.merchantIban || '').replace(/\s+/g, '').toUpperCase();
  const cleanNif = (req.merchantBiOrNif || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (req.splitEnabled === false) {
    payload.split = false;
  } else if (/^AO\d{23}$/.test(cleanIban) && req.merchantName && cleanNif.length >= 9) {
    payload.split = true;
    payload.iban = cleanIban;
    payload.isPercent = false;
    payload.value = splitCalc.merchantNetAmount;
    payload.beneficiaryName = req.merchantName;
    payload.beneficiaryNif = cleanNif;
    payload.description = `Repasse Direto PAGUEI! (${100 - splitCalc.totalFeePercent}% p/ conta do comerciante)`;
  }

  return { payload, externalReference, splitCalc };
}

/**
 * Creates payments through the authenticated Paguei core API.
 * Merchant identity is derived from the signed-in session/API key, never from
 * a client-supplied merchant ID. The server selects the configured provider.
 */
async function createPaymentThroughCore(
  req: GatewayPaymentRequest,
  method: 'mcx' | 'reference',
): Promise<GatewayPaymentResult> {
  const reference = req.externalReference || `PG-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const idempotencyKey = `${method}_${reference}`.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
  const methodCode = method === 'reference' ? 'bank_reference' : 'mcx_express';
  const amountAoa = Math.round(req.amount);
  const splitCalc = computeSplitAmounts(
    amountAoa,
    req.feePercent ?? 4,
    req.merchantCustomFeePercent ?? 0,
    req.feePayer ?? 'customer',
  );

  if (!Number.isFinite(amountAoa) || amountAoa < MIN_CHARGE_AMOUNT_AOA) {
    return {
      success: false, mode: 'production', method, transactionId: '', externalReference: reference,
      status: 'failed', chargedAmount: splitCalc.chargedAmount,
      systemFeeAmount: splitCalc.systemFeeAmount, merchantFeeAmount: splitCalc.merchantFeeAmount,
      merchantNetAmount: splitCalc.merchantNetAmount, idempotencyKey,
      rawMessage: 'O valor mínimo obrigatório para cobrança é 2.500 Kz.',
    };
  }

  try {
    const response = await fetch('/api/v1/payments', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      credentials: 'same-origin',
      body: JSON.stringify({
        amountAoa,
        methodCode,
        productName: req.productName || 'Pagamento PAGUEI!',
        customerPhone: normalizeAngolanMsisdn(req.phoneNumber),
        customerName: req.customerName,
        reference,
      }),
    });
    const body = await response.json() as {
      ok?: boolean;
      error?: { code?: string; message?: string };
      data?: { payment?: Record<string, unknown> };
    };
    const payment = body.data?.payment;
    if (!response.ok || !body.ok || !payment) {
      return {
        success: false, mode: 'production', method, transactionId: '', externalReference: reference,
        status: 'failed', chargedAmount: splitCalc.chargedAmount,
        systemFeeAmount: splitCalc.systemFeeAmount, merchantFeeAmount: splitCalc.merchantFeeAmount,
        merchantNetAmount: splitCalc.merchantNetAmount, idempotencyKey,
        rawMessage: body.error?.message || 'Não foi possível criar o pagamento. Verifique a sessão e a configuração do fornecedor.',
      };
    }

    const rawStatus = String(payment.status || 'pending').toLowerCase();
    const status: GatewayPaymentResult['status'] = rawStatus === 'succeeded'
      ? 'confirmed'
      : rawStatus === 'failed'
        ? 'failed'
        : method === 'reference'
          ? 'open'
          : 'pending';
    const providerTransactionId = String(payment.providerTransactionId || payment.id || '');
    const entity = typeof payment.entityCode === 'string' ? payment.entityCode : undefined;
    const referenceNumber = typeof payment.atmReferenceNumber === 'string' ? payment.atmReferenceNumber : undefined;
    const invoiceUrl = typeof payment.invoiceUrl === 'string' ? payment.invoiceUrl : undefined;
    const chargedAmount = Number(payment.amountAoa ?? amountAoa);
    const systemFeeAmount = Number(payment.feeAoa ?? splitCalc.systemFeeAmount);
    const merchantNetAmount = Number(payment.netAoa ?? splitCalc.merchantNetAmount);
    const eventDateTime = formatEventDateTime();
    const succeeded = status === 'confirmed';

    return {
      success: status !== 'failed', mode: 'production', method,
      transactionId: String(payment.id || providerTransactionId), externalReference: String(payment.reference || reference),
      status, chargedAmount, systemFeeAmount, merchantFeeAmount: 0, merchantNetAmount,
      invoiceUrl, entity, referenceNumber,
      recordedInNeon: payment.environment === 'live',
      eventDateTime,
      recordedAt: typeof payment.createdAt === 'string' ? payment.createdAt : new Date().toISOString(),
      idempotencyKey,
      rawMessage: status === 'failed'
        ? String(payment.failureReason || 'O fornecedor recusou o pagamento.')
        : succeeded
          ? 'Pagamento confirmado e registado no Paguei.'
          : method === 'reference'
            ? 'Referência de pagamento criada. Aguarde a confirmação bancária.'
            : 'Pedido enviado ao fornecedor. Aguarde a confirmação antes de repetir a cobrança.',
    };
  } catch {
    return {
      success: false, mode: 'production', method, transactionId: '', externalReference: reference,
      status: method === 'reference' ? 'open' : 'pending',
      chargedAmount: splitCalc.chargedAmount, systemFeeAmount: splitCalc.systemFeeAmount,
      merchantFeeAmount: splitCalc.merchantFeeAmount, merchantNetAmount: splitCalc.merchantNetAmount,
      idempotencyKey,
      rawMessage: `Não foi possível confirmar a resposta. Não repita a cobrança; consulte o estado com a mesma referência ${reference}.`,
    };
  }
}

export async function initiateExpressPayment(
  req: GatewayPaymentRequest,
  _gateway?: PaymentGatewayConfig,
): Promise<GatewayPaymentResult> {
  return createPaymentThroughCore(req, 'mcx');
}

export async function createBankReferencePayment(
  req: GatewayPaymentRequest,
  _gateway?: PaymentGatewayConfig,
): Promise<GatewayPaymentResult> {
  return createPaymentThroughCore(req, 'reference');
}

export interface PaymentStatusResponse {
  ok: boolean;
  status: 'paid' | 'open' | 'failed';
  settlementStatus: 'Liquidado' | 'Confirmado' | 'Pendente' | 'Estornado';
  reference?: string;
  transactionId?: string;
  invoiceUrl?: string;
  paidAt?: string;
  failureReason?: string;
  message?: string;
}

/**
 * Checks live payment confirmation status on demand via `/api/payments/status`.
 */
export async function checkPaymentStatus(
  transactionId?: string,
  reference?: string,
): Promise<PaymentStatusResponse> {
  if (!transactionId) {
    return {
      ok: false,
      status: 'open',
      settlementStatus: 'Pendente',
      reference,
      message: 'É necessário o identificador interno do pagamento para consultar o estado.',
    };
  }
  try {
    const response = await fetch(`/api/v1/payments/${encodeURIComponent(transactionId)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    });
    const body = await response.json() as {
      ok?: boolean;
      error?: { message?: string };
      data?: { payment?: Record<string, unknown> };
    };
    const payment = body.data?.payment;
    if (!response.ok || !body.ok || !payment) {
      return { ok: false, status: 'open', settlementStatus: 'Pendente', reference,
        message: body.error?.message || 'Não foi possível consultar o pagamento.' };
    }
    const raw = String(payment.status || 'pending').toLowerCase();
    const paid = raw === 'succeeded';
    const failed = raw === 'failed';
    return {
      ok: true,
      status: paid ? 'paid' : failed ? 'failed' : 'open',
      settlementStatus: paid ? 'Liquidado' : failed ? 'Estornado' : 'Pendente',
      reference: String(payment.reference || reference || ''),
      transactionId: String(payment.id || transactionId),
      invoiceUrl: typeof payment.invoiceUrl === 'string' ? payment.invoiceUrl : undefined,
      paidAt: paid && payment.updatedAt ? String(payment.updatedAt) : undefined,
      failureReason: typeof payment.failureReason === 'string' ? payment.failureReason : undefined,
      message: paid ? 'Pagamento confirmado.' : failed ? 'Pagamento recusado.' : 'Pagamento ainda pendente.',
    };
  } catch {
    return { ok: false, status: 'open', settlementStatus: 'Pendente', reference,
      message: 'Não foi possível verificar o estado do pagamento. Não repita a cobrança.' };
  }
}

export interface PaymentSystemHealth {
  ok: boolean;
  ready: boolean;
  mode: 'production';
  providerCode: string;
  fallbackProviderCode: string | null;
  providerConfigured: boolean;
  webhookSecretConfigured: boolean;
  databaseConfigured: boolean;
  databaseConnected: boolean;
  databaseLatencyMs?: number;
  storageMode?: 'neon-postgres' | 'memory-dev';
  webhooks: {
    primary: string;
    alternate: string;
    signatureAlgorithm: string;
  };
  missing: string[];
  message: string;
}

/**
 * Queries `/api/payments/health` to inspect live server payment & webhook readiness.
 */
export async function fetchPaymentSystemHealth(): Promise<PaymentSystemHealth | null> {
  try {
    const response = await fetch('/api/payments/health', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const contentType = response.headers.get('content-type') || '';
    if (!response.ok || !contentType.includes('application/json')) {
      return null;
    }
    return (await response.json()) as PaymentSystemHealth;
  } catch {
    return null;
  }
}

