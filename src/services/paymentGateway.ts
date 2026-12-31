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
  environment?: 'test' | 'live';
  idempotencyKey?: string;
  publicCheckoutToken?: string;
  paymentLinkSlug?: string;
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
 * Creates payments only through the authenticated Paguei API.
 * Merchant identity is resolved from the server session/API key, never from browser-supplied merchant IDs.
 */
async function createPagueiPayment(
  req: GatewayPaymentRequest,
  method: 'mcx' | 'reference',
): Promise<GatewayPaymentResult> {
  const idempotencyKey = req.idempotencyKey || (req.externalReference
    ? `paguei_${req.externalReference}`
    : generateIdempotencyKey(method));
  const referenceSeed = idempotencyKey.replace(/[^A-Za-z0-9]/g, '').slice(-20).toUpperCase();
  const externalReference = req.externalReference || `PG-${referenceSeed || 'CHECKOUT'}`;
  const splitCalc = computeSplitAmounts(
    req.amount,
    req.feePercent ?? 4,
    req.merchantCustomFeePercent ?? 0,
    req.feePayer ?? 'customer',
  );
  const baseResult = {
    mode: 'production' as const,
    method,
    transactionId: '',
    externalReference,
    chargedAmount: splitCalc.chargedAmount,
    gatewayFeeAmount: splitCalc.gatewayFeeAmount,
    platformFeeAmount: splitCalc.platformFeeAmount,
    systemFeeAmount: splitCalc.systemFeeAmount,
    merchantFeeAmount: splitCalc.merchantFeeAmount,
    merchantNetAmount: splitCalc.merchantNetAmount,
    splitBreakdown: {
      applied: false,
      grossAmount: splitCalc.chargedAmount,
      gatewayFeePercent: splitCalc.gatewayFeePercent,
      gatewayFeeAmount: splitCalc.gatewayFeeAmount,
      platformFeePercent: splitCalc.platformFeePercent,
      platformFeeAmount: splitCalc.platformFeeAmount,
      totalFeePercent: splitCalc.totalFeePercent,
      totalFeeAmount: splitCalc.systemFeeAmount,
      merchantDirectAmount: splitCalc.merchantNetAmount,
      merchantDirectPercent: Number((100 - splitCalc.totalFeePercent).toFixed(2)),
      reason: 'A liquidação é gerida pelo fornecedor configurado no motor APIGrade.',
    },
    idempotencyKey,
  };

  if (!Number.isFinite(req.amount) || Math.round(req.amount) < MIN_CHARGE_AMOUNT_AOA) {
    return {
      ...baseResult, success: false, status: 'failed',
      eventDateTime: formatEventDateTime(),
      recordedAt: new Date().toISOString(),
      rawMessage: 'O valor mínimo obrigatório para cobrança é 2.500 Kz.',
    };
  }

  if (!/^9\d{8}$/.test(normalizeAngolanMsisdn(req.phoneNumber).slice(3))) {
    return {
      ...baseResult, success: false, status: 'failed',
      eventDateTime: formatEventDateTime(),
      recordedAt: new Date().toISOString(),
      rawMessage: 'Indique um número angolano válido com 9 dígitos.',
    };
  }

  try {
    const paymentMethodCode = method === 'mcx' ? 'mcx_express' : 'bank_reference';
    const publicCheckout = Boolean(req.publicCheckoutToken);
    const publicPaymentLink = !publicCheckout && Boolean(req.paymentLinkSlug);
    const endpoint = publicCheckout
      ? '/api/v1/public/payments'
      : publicPaymentLink
        ? `/api/v1/public/payment-links/${encodeURIComponent(req.paymentLinkSlug!)}/payments`
        : '/api/v1/payments';
    const paymentBody: Record<string, unknown> = {
      amountAoa: publicCheckout || publicPaymentLink ? Math.round(req.amount) : splitCalc.chargedAmount,
      methodCode: paymentMethodCode,
      customerPhone: req.phoneNumber,
      customerName: req.customerName || undefined,
      reference: externalReference,
    };
    if (publicCheckout) paymentBody.checkoutToken = req.publicCheckoutToken;
    if (!publicCheckout && !publicPaymentLink) {
      Object.assign(paymentBody, {
        environment: req.environment || 'live',
        productName: req.productName || 'Pagamento PAGUEI!',
      });
    }
    const response = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(paymentBody),
    });
    const body = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      data?: {
        payment?: {
          id?: string;
          reference?: string;
          status?: string;
          providerTransactionId?: string | null;
          invoiceUrl?: string | null;
          entityCode?: string | null;
          atmReferenceNumber?: string | null;
          confirmedAt?: Date | string | null;
          failureReason?: string | null;
        };
      };
      error?: { code?: string; message?: string } | string;
    };
    const payment = body.data?.payment;
    if (!response.ok || body.ok !== true || !payment) {
      const error = typeof body.error === 'object' ? body.error : undefined;
      return {
        ...baseResult, success: false, status: 'failed',
        eventDateTime: formatEventDateTime(),
        recordedAt: new Date().toISOString(),
        rawMessage: error?.message || (typeof body.error === 'string' ? body.error : '') ||
          'O Paguei não conseguiu aceitar o pedido. Nenhuma nova tentativa automática foi enviada.',
      };
    }

    const rawStatus = String(payment.status || 'pending').toLowerCase();
    const status: GatewayPaymentResult['status'] =
      rawStatus === 'succeeded' ? 'confirmed'
        : rawStatus === 'failed' || rawStatus === 'cancelled' ? 'failed'
          : method === 'reference' ? 'open' : 'pending';
    return {
      ...baseResult,
      success: status !== 'failed',
      transactionId: payment.id || '',
      externalReference: payment.reference || externalReference,
      status,
      invoiceUrl: payment.invoiceUrl || undefined,
      entity: payment.entityCode || undefined,
      referenceNumber: payment.atmReferenceNumber || undefined,
      eventDateTime: formatEventDateTime(),
      recordedAt: new Date().toISOString(),
      recordedInNeon: true,
      rawMessage: status === 'confirmed'
        ? 'Pagamento confirmado pelo motor APIGrade e registado na Neon do Paguei.'
        : status === 'failed'
          ? payment.failureReason || 'O fornecedor recusou ou cancelou o pagamento.'
          : status === 'open'
            ? 'Referência ATM emitida pelo APIGrade. Aguarde a confirmação bancária.'
            : 'Pedido encaminhado pelo APIGrade. Aguarde a confirmação automática do fornecedor.',
    };
  } catch {
    // Preserve the same idempotency key and reference when the client cannot read the response.
    // The Paguei API can later be queried by reference; never create a fresh key automatically.
    return {
      ...baseResult, success: true, status: method === 'reference' ? 'open' : 'pending',
      eventDateTime: formatEventDateTime(),
      recordedAt: new Date().toISOString(),
      rawMessage: 'A resposta do servidor não foi recebida. O estado será consultado pela mesma referência. Não inicie outra cobrança com uma referência nova.',
    };
  }
}

export async function initiateExpressPayment(
  req: GatewayPaymentRequest,
  _gateway?: PaymentGatewayConfig,
): Promise<GatewayPaymentResult> {
  return createPagueiPayment(req, 'mcx');
}

export async function createBankReferencePayment(
  req: GatewayPaymentRequest,
  _gateway?: PaymentGatewayConfig,
): Promise<GatewayPaymentResult> {
  return createPagueiPayment(req, 'reference');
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
  publicCheckoutToken?: string,
  paymentLinkSlug?: string,
): Promise<PaymentStatusResponse> {
  const publicCheckout = Boolean(publicCheckoutToken || paymentLinkSlug);
  const path = publicCheckout
    ? '/api/v1/public/payments/status'
    : reference
      ? `/api/v1/payments/by-reference/${encodeURIComponent(reference)}`
      : transactionId
        ? `/api/v1/payments/${encodeURIComponent(transactionId)}`
        : '';
  if (!path) {
    return { ok: false, status: 'open', settlementStatus: 'Pendente', message: 'Indique o identificador ou a referência do pagamento.' };
  }
  try {
    const response = await fetch(path, {
      method: publicCheckout ? 'POST' : 'GET',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(publicCheckout ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(publicCheckout ? { body: JSON.stringify({ reference, checkoutToken: publicCheckoutToken, paymentLinkSlug }) } : {}),
    });
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        status: 'open',
        settlementStatus: 'Pendente',
        message: 'Servidor de verificação indisponível.',
      };
    }
    const payload = (await response.json()) as {
      ok?: boolean;
      data?: { payment?: { status?: string; reference?: string; id?: string; providerTransactionId?: string; invoiceUrl?: string; confirmedAt?: string; failureReason?: string } };
      error?: { message?: string } | string;
    };
    const payment = payload.data?.payment;
    if (!response.ok || payload.ok !== true || !payment) {
      const error = typeof payload.error === 'object' ? payload.error.message : payload.error;
      return { ok: false, status: 'open', settlementStatus: 'Pendente', message: error || 'Pagamento ainda não encontrado na Neon.' };
    }
    const rawStatus = String(payment.status || 'pending').toLowerCase();
    return {
      ok: rawStatus === 'succeeded',
      status: rawStatus === 'succeeded' ? 'paid' : rawStatus === 'failed' || rawStatus === 'cancelled' ? 'failed' : 'open',
      settlementStatus: rawStatus === 'succeeded' ? 'Liquidado' : rawStatus === 'failed' || rawStatus === 'cancelled' ? 'Estornado' : 'Pendente',
      reference: payment.reference,
      transactionId: payment.id,
      invoiceUrl: payment.invoiceUrl,
      paidAt: payment.confirmedAt,
      failureReason: payment.failureReason,
      message: rawStatus === 'succeeded' ? 'Pagamento confirmado pelo APIGrade.' : rawStatus === 'failed' || rawStatus === 'cancelled' ? payment.failureReason || 'Pagamento recusado ou cancelado.' : 'Pagamento pendente de confirmação do fornecedor.',
    };
  } catch {
    return {
      ok: false,
      status: 'open',
      settlementStatus: 'Pendente',
      message: 'Não foi possível verificar o estado do pagamento neste momento.',
    };
  }
}

export interface PaymentSystemHealth {
  ok: boolean;
  ready: boolean;
  mode: 'production';
  environment?: 'production' | 'test';
  providerCode?: string;
  providerConfigured?: boolean;
  apiKeyConfigured: boolean;
  webhookSecretConfigured: boolean;
  databaseConfigured: boolean;
  databaseConnected?: boolean;
  databaseLatencyMs?: number;
  storageMode?: 'neon-postgres' | 'memory-dev';
  authorizedDomainsConfigured: boolean;
  upstreamAuth?: 'valid' | 'invalid_key' | 'access_denied' | 'unreachable' | 'skipped';
  upstreamStatus?: number;
  apiGrade?: {
    baseUrlConfigured?: boolean;
    activeProvider?: string | null;
    diagnostics?: Record<string, unknown>;
    primaryProbe?: { ok?: boolean; code?: string; message?: string } | null;
    fallbackProbe?: { ok?: boolean; code?: string; message?: string } | null;
    message?: string;
  };
  webhooks: {
    primary: string;
    alternate: string | null;
    signatureAlgorithm: string;
  };
  missing: string[];
  message: string;
}

/**
 * Queries `/api/payments/health` to inspect live server payment & webhook readiness.
 */
export async function fetchPaymentSystemHealth(probe = true): Promise<PaymentSystemHealth | null> {
  try {
    const response = await fetch(`/api/payments/health${probe ? '?probe=1' : ''}`, {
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

