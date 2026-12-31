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
 * Initiates a live PRODUCTION Multicaixa Express (MCX) payment via `/api/payments/mcx`.
 * Never falls back to fake/test mode.
 */
export async function initiateExpressPayment(
  req: GatewayPaymentRequest,
  _gateway?: PaymentGatewayConfig,
): Promise<GatewayPaymentResult> {
  const idempotencyKey = generateIdempotencyKey('mcx');
  const { payload, externalReference, splitCalc } = buildPaymentPayload(req, 'mcx');

  if (!Number.isFinite(req.amount) || Math.round(req.amount) < MIN_CHARGE_AMOUNT_AOA) {
    return {
      success: false,
      mode: 'production',
      method: 'mcx',
      transactionId: '',
      externalReference,
      status: 'failed',
      chargedAmount: splitCalc.chargedAmount,
      systemFeeAmount: splitCalc.systemFeeAmount,
      merchantFeeAmount: splitCalc.merchantFeeAmount,
      merchantNetAmount: splitCalc.merchantNetAmount,
      eventDateTime: formatEventDateTime(),
      recordedAt: new Date().toISOString(),
      idempotencyKey,
      rawMessage: 'O valor mínimo obrigatório para cobrança é 2.500 Kz.',
    };
  }

  try {
    const response = await fetch('/api/payments/mcx', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(payload),
    });

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        success: false,
        mode: 'production',
        method: 'mcx',
        transactionId: '',
        externalReference,
        status: 'failed',
        chargedAmount: splitCalc.chargedAmount,
        systemFeeAmount: splitCalc.systemFeeAmount,
        merchantFeeAmount: splitCalc.merchantFeeAmount,
        merchantNetAmount: splitCalc.merchantNetAmount,
        idempotencyKey,
        rawMessage:
          'O serviço de pagamentos em produção requer o site publicado na Vercel com a chave de pagamentos ativa.',
      };
    }

    const data = (await response.json()) as {
      success?: boolean;
      transactionId?: string;
      id?: string;
      invoiceUrl?: string;
      status?: string;
      message?: string;
      error?: string;
      splitBreakdown?: GatewaySplitBreakdown;
      recordedInNeon?: boolean;
    };

    if (response.ok && data.success !== false && data.status !== 'failed') {
      const txId = data.transactionId || data.id || externalReference;
      return {
        success: true,
        mode: 'production',
        method: 'mcx',
        transactionId: txId,
        externalReference,
        status: data.status === 'pending' ? 'pending' : data.status === 'failed' ? 'failed' : 'confirmed',
        recordedInNeon: data.recordedInNeon,
        chargedAmount: splitCalc.chargedAmount,
        gatewayFeeAmount: data.splitBreakdown?.gatewayFeeAmount ?? splitCalc.gatewayFeeAmount,
        platformFeeAmount: data.splitBreakdown?.platformFeeAmount ?? splitCalc.platformFeeAmount,
        systemFeeAmount: data.splitBreakdown?.totalFeeAmount ?? splitCalc.systemFeeAmount,
        merchantFeeAmount: splitCalc.merchantFeeAmount,
        merchantNetAmount: data.splitBreakdown?.merchantDirectAmount ?? splitCalc.merchantNetAmount,
        splitBreakdown: data.splitBreakdown,
        invoiceUrl: data.invoiceUrl,
        eventDateTime:
          typeof (data as { eventDateTime?: unknown }).eventDateTime === 'string'
            ? String((data as { eventDateTime?: unknown }).eventDateTime)
            : formatEventDateTime(),
        recordedAt:
          typeof (data as { recordedAt?: unknown }).recordedAt === 'string'
            ? String((data as { recordedAt?: unknown }).recordedAt)
            : new Date().toISOString(),
        idempotencyKey,
        rawMessage:
          data.recordedInNeon === false
            ? `${data.message || 'Pedido enviado ao MoMenu.'} Atenção: o pedido não ficou registado na Neon. Não repitas a cobrança; contacta o suporte.`
            : data.message ||
              'Cobrança Multicaixa Express enviada em produção. Assim que confirmada, o ganho líquido entra direto na sua conta bancária cadastrada.',
      };
    }

    return {
      success: false,
      mode: 'production',
      method: 'mcx',
      transactionId: '',
      externalReference,
      status: 'failed',
      chargedAmount: splitCalc.chargedAmount,
      systemFeeAmount: splitCalc.systemFeeAmount,
      merchantFeeAmount: splitCalc.merchantFeeAmount,
      merchantNetAmount: splitCalc.merchantNetAmount,
      eventDateTime: formatEventDateTime(),
      recordedAt: new Date().toISOString(),
      idempotencyKey,
      rawMessage:
        data.message ||
        'Não foi possível concluir o pagamento Multicaixa Express. Verifique o número e tente novamente.',
    };
  } catch {
    return {
      success: false,
      mode: 'production',
      method: 'mcx',
      transactionId: '',
      externalReference,
      status: 'failed',
      chargedAmount: splitCalc.chargedAmount,
      systemFeeAmount: splitCalc.systemFeeAmount,
      merchantFeeAmount: splitCalc.merchantFeeAmount,
      merchantNetAmount: splitCalc.merchantNetAmount,
      eventDateTime: formatEventDateTime(),
      recordedAt: new Date().toISOString(),
      idempotencyKey,
      rawMessage:
        'Não foi possível ligar ao serviço de pagamentos em produção. Verifique a sua ligação à internet e tente novamente.',
    };
  }
}

/**
 * Generates a live PRODUCTION Angolan Bank Reference (Entidade + Referência ATM)
 * via `/api/payments/reference`. Never falls back to fake/test mode.
 */
export async function createBankReferencePayment(
  req: GatewayPaymentRequest,
  _gateway?: PaymentGatewayConfig,
): Promise<GatewayPaymentResult> {
  const idempotencyKey = generateIdempotencyKey('ref');
  const { payload, externalReference, splitCalc } = buildPaymentPayload(req, 'reference');

  if (!Number.isFinite(req.amount) || Math.round(req.amount) < MIN_CHARGE_AMOUNT_AOA) {
    return {
      success: false,
      mode: 'production',
      method: 'reference',
      transactionId: '',
      externalReference,
      status: 'failed',
      chargedAmount: splitCalc.chargedAmount,
      systemFeeAmount: splitCalc.systemFeeAmount,
      merchantFeeAmount: splitCalc.merchantFeeAmount,
      merchantNetAmount: splitCalc.merchantNetAmount,
      eventDateTime: formatEventDateTime(),
      recordedAt: new Date().toISOString(),
      idempotencyKey,
      rawMessage: 'O valor mínimo obrigatório para cobrança é 2.500 Kz.',
    };
  }

  try {
    const response = await fetch('/api/payments/reference', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(payload),
    });

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        success: false,
        mode: 'production',
        method: 'reference',
        transactionId: '',
        externalReference,
        status: 'failed',
        chargedAmount: splitCalc.chargedAmount,
        systemFeeAmount: splitCalc.systemFeeAmount,
        merchantFeeAmount: splitCalc.merchantFeeAmount,
        merchantNetAmount: splitCalc.merchantNetAmount,
        idempotencyKey,
        rawMessage:
          'A emissão de Referência Bancária em produção requer o site publicado na Vercel com a chave de pagamentos ativa.',
      };
    }

    const data = (await response.json()) as {
      success?: boolean;
      transactionId?: string;
      id?: string;
      referenceNumber?: string;
      reference?: string;
      entity?: string;
      dueDate?: string;
      invoiceUrl?: string;
      message?: string;
      splitBreakdown?: GatewaySplitBreakdown;
      recordedInNeon?: boolean;
    };

    const refNum = data.referenceNumber || data.reference || '';
    if (response.ok && data.success !== false && refNum) {
      return {
        success: true,
        mode: 'production',
        method: 'reference',
        transactionId: data.transactionId || data.id || externalReference,
        externalReference,
        status: 'open',
        chargedAmount: splitCalc.chargedAmount,
        gatewayFeeAmount: data.splitBreakdown?.gatewayFeeAmount ?? splitCalc.gatewayFeeAmount,
        platformFeeAmount: data.splitBreakdown?.platformFeeAmount ?? splitCalc.platformFeeAmount,
        systemFeeAmount: data.splitBreakdown?.totalFeeAmount ?? splitCalc.systemFeeAmount,
        merchantFeeAmount: splitCalc.merchantFeeAmount,
        merchantNetAmount: data.splitBreakdown?.merchantDirectAmount ?? splitCalc.merchantNetAmount,
        splitBreakdown: data.splitBreakdown,
        entity: data.entity || '10142',
        referenceNumber: refNum,
        recordedInNeon: data.recordedInNeon,
        dueDate: data.dueDate,
        invoiceUrl: data.invoiceUrl,
        eventDateTime:
          typeof (data as { eventDateTime?: unknown }).eventDateTime === 'string'
            ? String((data as { eventDateTime?: unknown }).eventDateTime)
            : formatEventDateTime(),
        recordedAt:
          typeof (data as { recordedAt?: unknown }).recordedAt === 'string'
            ? String((data as { recordedAt?: unknown }).recordedAt)
            : new Date().toISOString(),
        idempotencyKey,
        rawMessage:
          data.recordedInNeon === false
            ? `${data.message || 'Referência ATM emitida.'} Atenção: o pedido não ficou registado na Neon. Não repitas a cobrança; contacta o suporte.`
            : data.message ||
              'Referência Bancária ATM emitida em produção. Após o pagamento, o ganho líquido entra direto na conta bancária cadastrada.',
      };
    }

    return {
      success: false,
      mode: 'production',
      method: 'reference',
      transactionId: '',
      externalReference,
      status: 'failed',
      chargedAmount: splitCalc.chargedAmount,
      systemFeeAmount: splitCalc.systemFeeAmount,
      merchantFeeAmount: splitCalc.merchantFeeAmount,
      merchantNetAmount: splitCalc.merchantNetAmount,
      eventDateTime: formatEventDateTime(),
      recordedAt: new Date().toISOString(),
      idempotencyKey,
      rawMessage:
        data.message ||
        'Não foi possível gerar a Referência Bancária neste momento. Verifique os dados e tente novamente.',
    };
  } catch {
    return {
      success: false,
      mode: 'production',
      method: 'reference',
      transactionId: '',
      externalReference,
      status: 'failed',
      chargedAmount: splitCalc.chargedAmount,
      systemFeeAmount: splitCalc.systemFeeAmount,
      merchantFeeAmount: splitCalc.merchantFeeAmount,
      merchantNetAmount: splitCalc.merchantNetAmount,
      eventDateTime: formatEventDateTime(),
      recordedAt: new Date().toISOString(),
      idempotencyKey,
      rawMessage:
        'Não foi possível ligar ao serviço bancário em produção. Verifique a sua ligação à internet e tente novamente.',
    };
  }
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
  const params = new URLSearchParams();
  if (transactionId) params.set('transactionId', transactionId);
  if (reference) params.set('reference', reference);

  try {
    const response = await fetch(`/api/payments/status?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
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
    return (await response.json()) as PaymentStatusResponse;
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
  apiKeyConfigured: boolean;
  webhookSecretConfigured: boolean;
  databaseConfigured: boolean;
  databaseConnected?: boolean;
  databaseLatencyMs?: number;
  upstreamAuth?: 'valid' | 'invalid_key' | 'access_denied' | 'unreachable' | 'skipped';
  upstreamStatus?: number;
  storageMode?: 'neon-postgres' | 'memory-dev';
  authorizedDomainsConfigured: boolean;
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
export async function fetchPaymentSystemHealth(probe = false): Promise<PaymentSystemHealth | null> {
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

