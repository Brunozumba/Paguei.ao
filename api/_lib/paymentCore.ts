/**
 * Shared server-side helpers for live PRODUCTION payments (Multicaixa Express,
 * Angolan ATM Bank References, Split settlement, and Neon PostgreSQL persistence).
 * Never exposes secrets to client responses and never falls back to sandbox/QA.
 */

import { getDb } from '../../src/server/db/client.ts';
import * as schema from '../../src/server/db/schema.ts';
import { generateId } from '../../src/server/lib/crypto.ts';
import { getMemoryStore, repo } from '../../src/server/storage/store.ts';
import {
  appendPlatformSystemLog,
  getPlatformSystemSettings,
} from '../../src/server/services/platformDataService.ts';

export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: Record<string, unknown>;
  query?: Record<string, unknown>;
  url?: string;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (data: unknown) => void;
  setHeader?: (name: string, value: string) => void;
}

export const PAYMENT_GATEWAY_BASE_URL = (
  process.env.MOMENU_API_BASE_URL ||
  process.env.MOMENU_BASE_URL ||
  'https://api.momenu.online'
)
  .trim()
  .replace(/\/+$/, '');

export function getPaymentApiKey(): string {
  // Prefer the dedicated API key created for PAGUEI! in the MoMenu dashboard.
  // Keep legacy aliases only as fallbacks for older deployments.
  return (
    process.env.MOMENU_API_KEY ||
    process.env.PAYMENT_GATEWAY_API_KEY ||
    ''
  ).trim();
}

export function getWebhookSecret(): string {
  // Prefer the webhook secret belonging to the dedicated PAGUEI! MoMenu API key.
  // Keep the legacy variable as a fallback for older deployments.
  return (
    process.env.MOMENU_API_KEY_WEBHOOK_SECRET ||
    process.env.MOMENU_WEBHOOK_SECRET ||
    process.env.PAYMENT_WEBHOOK_SECRET ||
    ''
  ).trim();
}

export function isOriginAllowed(
  originHeader: string | undefined,
  requestHostHeader?: string | string[] | undefined,
): boolean {
  const allowlistRaw = (process.env.AUTHORIZED_DOMAINS || '').trim();
  if (!allowlistRaw || !originHeader) return true;
  try {
    const originHost = new URL(originHeader).host.toLowerCase();

    // Always allow same-origin requests coming from the deployment's own host
    const rawReqHost = Array.isArray(requestHostHeader) ? requestHostHeader[0] : requestHostHeader;
    const reqHost = String(rawReqHost || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (reqHost && originHost === reqHost) {
      return true;
    }

    const runtimeSelfHosts = [
      process.env.APP_URL,
      process.env.BETTER_AUTH_URL,
      'https://paguei.ao',
    ]
      .map((val) => {
        if (!val) return '';
        const cleaned = val.trim();
        if (!cleaned) return '';
        try {
          return new URL(cleaned.includes('://') ? cleaned : `https://${cleaned}`).host.toLowerCase();
        } catch {
          return cleaned.toLowerCase();
        }
      })
      .filter(Boolean);
    if (runtimeSelfHosts.includes(originHost)) {
      return true;
    }

    const allowed = allowlistRaw
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean);
    return allowed.some((domain) => originHost === domain || originHost.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

export type MoMenuCreatePaymentStatus = 'confirmed' | 'pending' | 'failed';

export function mapMoMenuCreatePaymentStatus(rawStatus: unknown, success?: unknown): MoMenuCreatePaymentStatus {
  const status = String(rawStatus ?? '').trim().toLowerCase();
  // MoMenu's synchronous MCX success response may omit `status`; success:true means PAID.
  if (!status && success === true) return 'confirmed';
  if (!status && success === false) return 'failed';
  if (['paid', 'confirmed', 'completed', 'succeeded', 'success'].includes(status)) return 'confirmed';
  if (['failed', 'rejected', 'cancelled', 'canceled', 'expired', 'declined', 'error'].includes(status)) return 'failed';
  return 'pending';
}

export function normalizeAngolanPhone(raw: unknown): { msisdn: string; local: string } | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return null;
  const local = digits.startsWith('244') ? digits.slice(3, 12) : digits.slice(-9);
  if (!/^9\d{8}$/.test(local)) return null;
  return { msisdn: `244${local}`, local };
}

export function sanitizeReference(raw: unknown, prefix = 'PG'): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, '')
    .slice(0, 120);
  return cleaned || `${prefix}-${Date.now().toString().slice(-6)}${Math.floor(10 + Math.random() * 89)}`;
}

export function translateGatewayError(
  errorCode: string,
  fallbackMessage?: string,
  method: 'mcx' | 'reference' = 'mcx',
): string {
  const code = errorCode.toUpperCase();
  if (code.includes('BANK_ACCOUNT_NOT_VERIFIED')) {
    return 'A conta bancária de liquidação da plataforma ainda precisa de verificação no fornecedor de pagamentos para ativar o levantamento instantâneo.';
  }
  if (code.includes('WEBHOOK_REQUIRED')) {
    return 'A emissão de Referência Bancária requer o URL do Webhook registado na conta de pagamentos (/api/payments/webhook ou /api/momenu/webhook).';
  }
  if (code.includes('INVALID_API_KEY') || code.includes('API KEY')) {
    return 'A MoMenu devolveu INVALID_API_KEY (HTTP 401). A MOMENU_API_KEY configurada no servidor é desconhecida, foi revogada ou está desactivada. Confirme a chave de produção no painel da MoMenu e actualize a Secret do servidor.';
  }
  if (code.includes('DOMAIN_NOT_ALLOWED') || code.includes('ORIGIN_NOT_ALLOWED') || code.includes('IP_NOT_ALLOWED')) {
    return 'A MoMenu reconheceu a chave, mas recusou a origem do pedido. Autorize o domínio de produção do Paguei no painel da MoMenu e confirme a lista de domínios autorizados no Paguei.';
  }
  if (code.includes('ACCESS_DENIED') || code.includes('FORBIDDEN') || code.includes('PERMISSION')) {
    return 'A MoMenu recusou a operação (acesso não autorizado). Verifique se a conta está activa, se a API key tem permissões para MCX/Referência e se o domínio de origem está autorizado.';
  }
  if (code.includes('ACCOUNT_DISABLED') || code.includes('ACCOUNT_INACTIVE') || code.includes('MERCHANT_DISABLED')) {
    return 'A conta de pagamentos MoMenu está desactivada ou ainda não foi activada. A validação tem de ser concluída no portal MoMenu.';
  }
  if (code.includes('UNAUTHORIZED')) {
    return 'A MoMenu recusou a autenticação. Verifique a API key e a autorização da conta no portal MoMenu.';
  }
  if (code.includes('EMAIL_VERIFICATION_REQUIRED')) {
    return 'O e-mail da conta de pagamentos precisa de ser confirmado antes de processar cobranças reais.';
  }
  if (code.includes('INSUFFICIENT') || code.includes('402')) {
    return 'Pagamento não autorizado pelo banco do cliente. Verifique o saldo ou tente novamente.';
  }
  if (code.includes('SPLIT')) {
    return 'Os dados de divisão bancária (IBAN ou NIF do beneficiário) foram recusados. Verifique o IBAN e o BI/NIF na conta do comerciante.';
  }
  if (fallbackMessage && fallbackMessage.trim()) {
    return fallbackMessage.trim();
  }
  const cleanRaw = String(errorCode || '').trim();
  if (cleanRaw && cleanRaw.includes(' ') && !/^HTTP_\d+$/i.test(cleanRaw)) {
    return cleanRaw;
  }
  return method === 'mcx'
    ? 'Não foi possível confirmar o pagamento no Multicaixa Express. Verifique o número e o saldo e tente novamente.'
    : 'Não foi possível emitir a Referência Bancária neste momento. Verifique os dados e tente novamente.';
}

export const GATEWAY_FEE_PERCENT = 2;
export const DEFAULT_TOTAL_FEE_PERCENT = 4;

export interface ResolvedMerchantPayoutContext {
  merchantId?: string;
  iban?: string;
  beneficiaryName?: string;
  beneficiaryNif?: string;
  bankName?: string;
  totalFeePercent: number;
  splitEnabled: boolean;
  source: 'neon' | 'request' | 'none';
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

export interface SanitizedPaymentInput {
  amount: number;
  phone: { msisdn: string; local: string } | null;
  productName: string;
  iva: number;
  customerName?: string;
  customerNif?: string;
  merchantReferenceId: string;
  externalReference: string;
  split?: {
    iban: string;
    isPercent: boolean;
    value: number;
    beneficiaryName: string;
    beneficiaryNif: string;
    description: string;
  };
  splitBreakdown: SplitBreakdown;
}

export function maskIbanForDisplay(iban?: string): string | undefined {
  const clean = String(iban ?? '').replace(/\s+/g, '').toUpperCase();
  if (clean.length < 10) return undefined;
  return `${clean.slice(0, 6)}•••••••••••${clean.slice(-4)}`;
}

/**
 * Looks up the merchant's registered payout bank account (IBAN, Titular, BI/NIF)
 * and the platform's configured total fee (default 4% = 2% gateway + 2% platform)
 * directly from Neon PostgreSQL / Drizzle (or memory-dev) so payouts always settle
 * to the merchant's registered account.
 */
export async function resolveMerchantPayoutContext(
  merchantReferenceId?: string,
): Promise<ResolvedMerchantPayoutContext> {
  const fallback: ResolvedMerchantPayoutContext = {
    totalFeePercent: DEFAULT_TOTAL_FEE_PERCENT,
    splitEnabled: true,
    source: 'none',
  };

  const cleanMerchantId = String(merchantReferenceId ?? '')
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, '')
    .slice(0, 120);

  try {
    const [settings, merchant] = await Promise.all([
      getPlatformSystemSettings().catch(() => null),
      cleanMerchantId && cleanMerchantId !== 'mrc_paguei_ao' && cleanMerchantId !== 'mrc_paguei_embed'
        ? repo.findMerchantById(cleanMerchantId).catch(() => undefined)
        : Promise.resolve(undefined),
    ]);

    let totalFeePercent = DEFAULT_TOTAL_FEE_PERCENT;
    let splitEnabled = true;

    if (settings && typeof settings === 'object') {
      const parsedFee = Number((settings as Record<string, unknown>).feePercent);
      if (Number.isFinite(parsedFee) && parsedFee >= 2.5 && parsedFee <= 25) {
        totalFeePercent = parsedFee;
      }
      const gw = (settings as Record<string, unknown>).gateway as
        | { splitEnabled?: boolean }
        | undefined;
      if (typeof gw?.splitEnabled === 'boolean') {
        splitEnabled = gw.splitEnabled;
      }
    }

    if (merchant) {
      const cleanIban = String(merchant.iban ?? '').replace(/\s+/g, '').toUpperCase();
      const beneficiaryName = String(merchant.accountHolder || merchant.businessName || '')
        .trim()
        .slice(0, 120);
      const beneficiaryNif = String(merchant.biNumber ?? '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');

      if (cleanIban || beneficiaryName || beneficiaryNif) {
        return {
          merchantId: merchant.id,
          iban: cleanIban || undefined,
          beneficiaryName: beneficiaryName || undefined,
          beneficiaryNif: beneficiaryNif || undefined,
          bankName: merchant.bankName || undefined,
          totalFeePercent,
          splitEnabled,
          source: 'neon',
        };
      }
    }

    return {
      totalFeePercent,
      splitEnabled,
      source: 'none',
    };
  } catch {
    return fallback;
  }
}

export function computeDirectSplitBreakdown(
  amount: number,
  totalFeePercentInput = DEFAULT_TOTAL_FEE_PERCENT,
): {
  grossAmount: number;
  gatewayFeePercent: number;
  gatewayFeeAmount: number;
  netAfterGateway: number;
  platformFeePercent: number;
  platformFeeAmount: number;
  totalFeePercent: number;
  totalFeeAmount: number;
  merchantDirectAmount: number;
  merchantDirectPercent: number;
} {
  const grossAmount = Math.max(100, Math.round(amount));
  const totalFeePercent = Math.max(2.5, Math.min(25, Number(totalFeePercentInput) || DEFAULT_TOTAL_FEE_PERCENT));
  const gatewayFeePercent = GATEWAY_FEE_PERCENT;
  const platformFeePercent = Number(Math.max(0.5, totalFeePercent - gatewayFeePercent).toFixed(2));

  // MoMenu deducts its 2% automatically; platform keeps its 2% inside MoMenu; rest goes directly to merchant IBAN
  const gatewayFeeAmount = Math.round(grossAmount * (gatewayFeePercent / 100));
  const netAfterGateway = Math.max(0, grossAmount - gatewayFeeAmount);
  const platformFeeAmount = Math.round(grossAmount * (platformFeePercent / 100));
  const merchantDirectAmount = Math.max(0, netAfterGateway - platformFeeAmount);
  const totalFeeAmount = grossAmount - merchantDirectAmount;
  const merchantDirectPercent = Number(((merchantDirectAmount / grossAmount) * 100).toFixed(2));

  return {
    grossAmount,
    gatewayFeePercent,
    gatewayFeeAmount,
    netAfterGateway,
    platformFeePercent,
    platformFeeAmount,
    totalFeePercent,
    totalFeeAmount,
    merchantDirectAmount,
    merchantDirectPercent,
  };
}

export function buildSafeGatewayPayload(
  body: Record<string, unknown>,
  method: 'mcx' | 'reference',
  resolvedContext?: ResolvedMerchantPayoutContext,
): { ok: true; data: SanitizedPaymentInput; upstreamBody: Record<string, unknown> } | { ok: false; status: number; error: string; message: string } {
  const paymentInfo = (body.paymentInfo as Record<string, unknown> | undefined) ?? {};
  const amount = Math.round(Number(paymentInfo.amount ?? body.amount ?? 0));

  if (!Number.isFinite(amount) || amount < 100) {
    return {
      ok: false,
      status: 400,
      error: 'INVALID_AMOUNT',
      message: 'Indique um valor válido em Kwanzas (mínimo 100 Kz).',
    };
  }

  const customerObj = (body.customer as Record<string, unknown> | undefined) ?? {};
  const phone = normalizeAngolanPhone(
    paymentInfo.phoneNumber ?? customerObj.phone ?? body.phoneNumber ?? body.phone,
  );

  if (method === 'mcx' && !phone) {
    return {
      ok: false,
      status: 400,
      error: 'INVALID_PHONE',
      message: 'O número Multicaixa Express deve ter 9 dígitos angolanos (ex: 923 456 789).',
    };
  }

  if (method === 'reference' && !phone) {
    return {
      ok: false,
      status: 400,
      error: 'INVALID_CUSTOMER_PHONE',
      message: 'A Referência Bancária requer o número de telemóvel angolano do cliente (9 dígitos).',
    };
  }

  const rawProducts = Array.isArray(body.products) ? (body.products as Array<Record<string, unknown>>) : [];
  const firstProduct = rawProducts[0] ?? {};
  const productName = String(
    firstProduct.productName ?? body.productName ?? body.product ?? 'Pagamento PAGUEI!',
  )
    .trim()
    .slice(0, 120) || 'Pagamento PAGUEI!';

  const rawIva = Number(firstProduct.iva ?? 0);
  const iva = [0, 5, 7, 14].includes(rawIva) ? rawIva : 0;

  const externalReference = sanitizeReference(body.externalReference ?? body.external_reference, 'PG');
  const merchantReferenceId = sanitizeReference(
    body.merchantReferenceId ?? body.merchantId ?? 'mrc_paguei_ao',
    'mrc',
  );

  const rawCustomerName = String(customerObj.name ?? body.customerName ?? '').trim().slice(0, 100);
  const rawCustomerNif = String(customerObj.nif ?? body.customerNif ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const hasRealCustomerNif =
    rawCustomerNif.length >= 9 &&
    rawCustomerNif.length <= 14 &&
    !/^9+$/.test(rawCustomerNif);

  const customerPayload: Record<string, string> = {};
  if (phone) customerPayload.phone = phone.local;
  // Nominal customer only when a real NIF is supplied (otherwise gateway issues clean Consumidor Final)
  if (rawCustomerName && hasRealCustomerNif) {
    customerPayload.name = rawCustomerName;
    customerPayload.nif = rawCustomerNif;
  }

  const upstreamBody: Record<string, unknown> = {
    paymentInfo:
      method === 'mcx'
        ? { amount, phoneNumber: phone!.msisdn }
        : { amount },
    products: [
      {
        id: '1',
        productName,
        productPrice: amount,
        productQuantity: 1,
        iva,
      },
    ],
    instantWithdraw: true,
    merchantReferenceId,
    externalReference,
    ...(Object.keys(customerPayload).length > 0 ? { customer: customerPayload } : {}),
  };

  // MoMenu split semantics: `value` is the platform (M) commission; the remainder
  // is sent to the seller (M1) IBAN. Keep 2% for PAGUEI! and 96% for the merchant
  // after MoMenu's separate 2% gateway fee.
  const totalFeePercent = resolvedContext?.totalFeePercent ?? DEFAULT_TOTAL_FEE_PERCENT;
  const splitEnabled = resolvedContext?.splitEnabled ?? true;

  const calc = computeDirectSplitBreakdown(amount, totalFeePercent);

  // Payout details and fee policy are server-authoritative; never trust client-supplied bank data.
  const cleanIban = String(resolvedContext?.iban ?? '')
    .replace(/\s+/g, '')
    .toUpperCase();
  const beneficiaryName = String(resolvedContext?.beneficiaryName ?? '')
    .trim()
    .slice(0, 120);
  const beneficiaryNif = String(resolvedContext?.beneficiaryNif ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

  const hasValidIban = /^AO\d{23}$/.test(cleanIban);
  const hasValidName = beneficiaryName.length >= 2;
  const hasValidNif =
    beneficiaryNif.length >= 9 &&
    beneficiaryNif.length <= 14 &&
    !/^9+$/.test(beneficiaryNif);

  let split: SanitizedPaymentInput['split'];
  let splitReason = '';

  if (!splitEnabled) {
    splitReason = 'Split direto desativado nas definições do administrador.';
  } else if (!hasValidIban) {
    splitReason = 'IBAN angolano válido (AO + 23 dígitos) ainda não registado na conta do comerciante.';
  } else if (!hasValidName || !hasValidNif) {
    splitReason = 'Titular da conta ou BI/NIF válido ainda não registado no perfil do comerciante.';
  } else if (calc.platformFeeAmount < 50 || calc.merchantDirectAmount < 50) {
    splitReason =
      'Valor abaixo do mínimo de divisão bancária (cada parcela precisa de ≥ 50 Kz; split direto ativo a partir de 2.500 Kz).';
  } else {
    const description = `Repasse Direto PAGUEI! (${calc.merchantDirectPercent}% p/ conta do comerciante)`;
    split = {
      iban: cleanIban,
      isPercent: false,
      value: calc.platformFeeAmount,
      beneficiaryName,
      beneficiaryNif,
      description,
    };
    // `value` is the platform's 2% commission; the remaining 96% is sent to the seller IBAN.
    upstreamBody.split = true;
    upstreamBody.iban = cleanIban;
    upstreamBody.isPercent = false;
    upstreamBody.value = calc.platformFeeAmount;
    upstreamBody.beneficiaryName = beneficiaryName;
    upstreamBody.beneficiaryNif = beneficiaryNif;
    upstreamBody.description = description;
    splitReason = `Split ativo: ${calc.merchantDirectAmount} Kz (${calc.merchantDirectPercent}%) direto para ${maskIbanForDisplay(cleanIban)} · ${calc.platformFeeAmount} Kz (${calc.platformFeePercent}%) conta plataforma · ${calc.gatewayFeeAmount} Kz (${calc.gatewayFeePercent}%) gateway.`;
  }

  const splitBreakdown: SplitBreakdown = {
    applied: Boolean(split),
    destinationIbanMasked: maskIbanForDisplay(cleanIban),
    beneficiaryName: beneficiaryName || undefined,
    beneficiaryNif: hasValidNif ? beneficiaryNif : undefined,
    bankName: resolvedContext?.bankName,
    grossAmount: calc.grossAmount,
    gatewayFeePercent: calc.gatewayFeePercent,
    gatewayFeeAmount: calc.gatewayFeeAmount,
    platformFeePercent: calc.platformFeePercent,
    platformFeeAmount: calc.platformFeeAmount,
    totalFeePercent: calc.totalFeePercent,
    totalFeeAmount: calc.totalFeeAmount,
    merchantDirectAmount: calc.merchantDirectAmount,
    merchantDirectPercent: calc.merchantDirectPercent,
    reason: splitReason,
  };

  return {
    ok: true,
    data: {
      amount,
      phone,
      productName,
      iva,
      customerName: rawCustomerName || undefined,
      customerNif: hasRealCustomerNif ? rawCustomerNif : undefined,
      merchantReferenceId,
      externalReference,
      split,
      splitBreakdown,
    },
    upstreamBody,
  };
}

/**
 * Formats a server-side timestamp in Angola time (Africa/Luanda, UTC+1)
 * as "DD/MM/YYYY · HH:mm:ss" so every payment, checkout, and webhook record
 * carries exact date and time.
 */
export function formatAngolaDateTime(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('pt-AO', {
      timeZone: 'Africa/Luanda',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value || '00';
    return `${get('day')}/${get('month')}/${get('year')} · ${get('hour')}:${get('minute')}:${get('second')}`;
  } catch {
    const iso = date.toISOString();
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} · ${iso.slice(11, 19)}`;
  }
}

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

    const merchant = await repo.findMerchantById(params.merchantId).catch(() => undefined);
    if (!merchant && db) {
      // Do not violate FK constraint on payments.merchant_id if checkout uses an unregistered embed merchantId
      return false;
    }

    const merchantIdResolved = merchant ? merchant.id : params.merchantId;

    const paymentRow: typeof schema.payments.$inferInsert = {
      id: paymentId,
      merchantId: merchantIdResolved,
      paymentIntentId: null,
      environment: 'live',
      providerCode: 'momenu',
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
        splitApplied: params.splitBreakdown.applied,
        splitReason: params.splitBreakdown.reason,
        idempotencyKey: params.idempotencyKey ?? null,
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
      mode: params.splitBreakdown.applied ? 'provider_split' : 'controlled_settlement',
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
      const mem = getMemoryStore();
      mem.payments.set(paymentId, paymentRow as unknown as import('../../src/server/storage/store.ts').PaymentRecord);
      mem.transactions.set(ledgerId, ledgerRow as unknown as import('../../src/server/storage/store.ts').TransactionLedgerRecord);
      mem.commissions.set(commissionId, commissionRow as unknown as import('../../src/server/storage/store.ts').CommissionRecord);
      mem.transfers.set(transferId, transferRow as unknown as import('../../src/server/storage/store.ts').TransferRecord);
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
      level,
      source,
      message: message.slice(0, 240),
      detail: detail ? detail.slice(0, 400) : undefined,
    });
  } catch {
    // Non-fatal logging
  }
}
