import { getEnvConfig } from '../config/env.ts';
import { generateId } from '../lib/crypto.ts';

// ============================================================================
// Standardized Payment Provider Adapter Interface (Section 12)
// MoMenu is isolated strictly as a backend adapter. Never exposed to frontend.
// ============================================================================

export interface ProviderCreatePaymentInput {
  reference: string;
  merchantId: string;
  amountAoa: number;
  methodCode: 'mcx_express' | 'bank_reference';
  productName: string;
  customerPhone: string;
  customerName?: string;
  customerNif?: string;
  idempotencyKey: string;
  merchantSettlement?: {
    iban?: string;
    beneficiaryName?: string;
    beneficiaryNif?: string;
    merchantDirectAmountAoa?: number;
    platformFeeAmountAoa?: number;
  };
}

export interface ProviderCreatePaymentResult {
  ok: boolean;
  providerCode: string;
  providerTransactionId?: string;
  status: 'pending' | 'succeeded' | 'failed';
  entityCode?: string;
  atmReferenceNumber?: string;
  invoiceUrl?: string;
  splitConfirmedByProvider: boolean;
  splitStatus?: 'pending' | 'processing' | 'completed' | 'partial' | 'failed';
  failureCode?: string;
  failureMessage?: string;
}

export interface ProviderStatusResult {
  ok: boolean;
  status: 'pending' | 'succeeded' | 'failed' | 'cancelled';
  invoiceUrl?: string;
  failureReason?: string;
}

export interface ProviderRefundResult {
  ok: boolean;
  supported: boolean;
  providerRefundId?: string;
  status: 'pending' | 'succeeded' | 'failed';
  message: string;
}

export interface PaymentProviderAdapter {
  readonly code: string;
  readonly supportsSplit: boolean;
  readonly supportsRefunds: boolean;
  createPayment(input: ProviderCreatePaymentInput): Promise<ProviderCreatePaymentResult>;
  getPayment(providerTransactionId: string): Promise<ProviderStatusResult>;
  cancelPayment(providerTransactionId: string): Promise<{ ok: boolean; message: string }>;
  refundPayment(providerTransactionId: string, amountAoa: number, reason?: string): Promise<ProviderRefundResult>;
}

/**
 * Sandbox Internal Adapter (for `test` environment keys: sk_test_...)
 * Deterministic, fast, never touches live funds or external banking gateways.
 */
export class SandboxProviderAdapter implements PaymentProviderAdapter {
  readonly code = 'sandbox_internal';
  readonly supportsSplit = true;
  readonly supportsRefunds = true;

  async createPayment(input: ProviderCreatePaymentInput): Promise<ProviderCreatePaymentResult> {
    const providerTxId = generateId('sbx_tx');
    const isRef = input.methodCode === 'bank_reference';
    // Deterministic sandbox test phone rule: ending with 0000 simulates bank failure
    if (input.customerPhone.replace(/\D/g, '').endsWith('0000')) {
      return {
        ok: false,
        providerCode: this.code,
        providerTransactionId: providerTxId,
        status: 'failed',
        splitConfirmedByProvider: false,
        failureCode: 'SANDBOX_DECLINED',
        failureMessage: 'Pagamento recusado em Sandbox (número terminado em 0000 simula recusa).',
      };
    }

    return {
      ok: true,
      providerCode: this.code,
      providerTransactionId: providerTxId,
      status: isRef ? 'pending' : 'succeeded',
      entityCode: isRef ? '10142' : undefined,
      atmReferenceNumber: isRef ? String(Math.floor(100000000 + Math.random() * 899999999)) : undefined,
      splitConfirmedByProvider: Boolean(input.merchantSettlement?.iban),
    };
  }

  async getPayment(): Promise<ProviderStatusResult> {
    return { ok: true, status: 'succeeded' };
  }

  async cancelPayment(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: 'Pagamento cancelado em ambiente Sandbox.' };
  }

  async refundPayment(_txId: string, amountAoa: number): Promise<ProviderRefundResult> {
    return {
      ok: true,
      supported: true,
      providerRefundId: generateId('sbx_ref'),
      status: 'succeeded',
      message: `Reembolso Sandbox de ${amountAoa} AOA concluído.`,
    };
  }
}

/**
 * Isolated MoMenu Production Adapter (server-side only).
 * Uses MOMENU_API_KEY and MOMENU_API_BASE_URL exclusively from process.env.
 */
export class MoMenuProviderAdapter implements PaymentProviderAdapter {
  readonly code = 'momenu';
  readonly supportsSplit = true;
  readonly supportsRefunds = false;

  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async createPayment(input: ProviderCreatePaymentInput): Promise<ProviderCreatePaymentResult> {
    const env = getEnvConfig();
    if (!env.momenuApiKey) {
      return {
        ok: false,
        providerCode: this.code,
        status: 'failed',
        splitConfirmedByProvider: false,
        failureCode: 'PROVIDER_CREDENTIALS_MISSING',
        failureMessage:
          'As credenciais do fornecedor de pagamentos de produção não estão configuradas no servidor.',
      };
    }

    const digits = input.customerPhone.replace(/\D/g, '');
    const local = digits.startsWith('244') ? digits.slice(3, 12) : digits.slice(-9);
    const msisdn = `244${local}`;
    const isRef = input.methodCode === 'bank_reference';
    const endpoint = isRef
      ? `${env.momenuApiBaseUrl}/api/payment/reference`
      : `${env.momenuApiBaseUrl}/api/payment/mcx`;

    const payload: Record<string, unknown> = {
      paymentInfo: isRef ? { amount: input.amountAoa } : { amount: input.amountAoa, phoneNumber: msisdn },
      products: [
        {
          id: '1',
          productName: input.productName,
          productPrice: input.amountAoa,
          productQuantity: 1,
          iva: 0,
        },
      ],
      customer: { phone: local },
      instantWithdraw: true,
      merchantReferenceId: input.merchantId,
      externalReference: input.reference,
    };

    let splitRequested = false;
    const settle = input.merchantSettlement;
    if (
      settle?.iban &&
      /^AO\d{23}$/.test(settle.iban.replace(/\s+/g, '').toUpperCase()) &&
      settle.beneficiaryName &&
      settle.beneficiaryNif &&
      (settle.platformFeeAmountAoa ?? 0) >= 50 &&
      (settle.merchantDirectAmountAoa ?? 0) >= 50
    ) {
      splitRequested = true;
      payload.split = true;
      payload.iban = settle.iban.replace(/\s+/g, '').toUpperCase();
      payload.isPercent = false;
      // `value` is the platform's 2% commission; MoMenu settles the remaining 96% to the seller IBAN.
      payload.value = settle.platformFeeAmountAoa;
      payload.beneficiaryName = settle.beneficiaryName;
      payload.beneficiaryNif = settle.beneficiaryNif;
      payload.description = `Liquidação PAGUEI! ${input.reference}`;
    }

    try {
      const upstream = await this.fetcher(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-api-key': env.momenuApiKey,
          'Idempotency-Key': input.idempotencyKey,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      });

      const text = await upstream.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        parsed = {};
      }
      const nested = (parsed.data as Record<string, unknown> | undefined) ?? {};

      const upstreamErrorCode = String(
        parsed.code || parsed.errorCode || nested.code || nested.errorCode ||
        (upstream.status === 401 ? 'INVALID_API_KEY' : upstream.status === 403 ? 'ACCESS_DENIED' : `HTTP_${upstream.status}`),
      );
      if (!upstream.ok || parsed.success === false) {
        const unknownOutcome = upstream.status >= 500 || upstream.status === 408 || upstream.status === 429;
        return {
          ok: false,
          providerCode: this.code,
          status: unknownOutcome ? 'pending' : 'failed',
          splitConfirmedByProvider: false,
          failureCode: unknownOutcome ? 'PROVIDER_RESULT_UNKNOWN' : upstreamErrorCode,
          failureMessage:
            upstream.status === 401 || upstreamErrorCode === 'INVALID_API_KEY'
              ? 'A MoMenu rejeitou a MOMENU_API_KEY (401 INVALID_API_KEY). A chave pode estar incorrecta, revogada ou desactivada.'
              : upstream.status === 403
                ? 'A MoMenu recusou a operação (403). Verifique o estado da conta, o domínio autorizado e as permissões da API key.'
                : unknownOutcome
                  ? 'A MoMenu não confirmou o resultado. Não repita a cobrança; consulte o mesmo pagamento pela mesma Idempotency-Key.'
                  : String(parsed.error || parsed.message || nested.error || nested.message || '').trim() ||
                    'A MoMenu recusou o pedido de pagamento. Verifique os dados e as permissões da conta.',
        };
      }

      const providerTxId = String(
        parsed.transactionId || parsed.id || nested.transactionId || nested.id || input.reference,
      );
      const rawStatus = String(parsed.status || nested.status || '').toLowerCase();
      // MCX: a successful synchronous response without an explicit pending state is paid.
      // Reference: it always remains pending until the signed payment.confirmed webhook arrives.
      const status: 'pending' | 'succeeded' =
        rawStatus === 'paid' || rawStatus === 'confirmed' || (!isRef && !rawStatus && parsed.success === true)
          ? 'succeeded'
          : 'pending';

      const splitPayload = (parsed.split || nested.split) as Record<string, unknown> | undefined;
      const rawSplitStatus = String(splitPayload?.status || '').toLowerCase();
      const splitStatus = ['pending', 'processing', 'completed', 'partial', 'failed'].includes(rawSplitStatus)
        ? (rawSplitStatus as 'pending' | 'processing' | 'completed' | 'partial' | 'failed')
        : undefined;

      return {
        ok: true,
        providerCode: this.code,
        providerTransactionId: providerTxId,
        status,
        entityCode: parsed.entity ? String(parsed.entity) : nested.entity ? String(nested.entity) : undefined,
        atmReferenceNumber: parsed.referenceNumber
          ? String(parsed.referenceNumber)
          : nested.referenceNumber
          ? String(nested.referenceNumber)
          : undefined,
        invoiceUrl:
          typeof parsed.invoiceUrl === 'string'
            ? parsed.invoiceUrl
            : typeof nested.invoiceUrl === 'string'
            ? nested.invoiceUrl
            : undefined,
        // A split is acknowledged only when MoMenu returns its documented split status.
        splitConfirmedByProvider: splitRequested && Boolean(splitStatus),
        splitStatus: splitRequested ? splitStatus : undefined,
      };
    } catch {
      // A network timeout after POST is ambiguous: the provider may have created the order.
      // Keep it pending; never tell the client to create a new transaction.
      return {
        ok: false,
        providerCode: this.code,
        status: 'pending',
        splitConfirmedByProvider: false,
        failureCode: 'PROVIDER_RESULT_UNKNOWN',
        failureMessage: 'A ligação à MoMenu terminou sem confirmação. Não repita a cobrança; consulte o mesmo identificador e reutilize a mesma Idempotency-Key.',
      };
    }
  }

  async getPayment(providerTransactionId: string): Promise<ProviderStatusResult> {
    const env = getEnvConfig();
    if (!env.momenuApiKey) {
      return { ok: false, status: 'pending', failureReason: 'PROVIDER_CREDENTIALS_MISSING' };
    }
    try {
      const resp = await this.fetcher(
        `${env.momenuApiBaseUrl}/api/payment/status/${encodeURIComponent(providerTransactionId)}`,
        {
          method: 'GET',
          headers: { Accept: 'application/json', 'x-api-key': env.momenuApiKey },
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (!resp.ok) return { ok: false, status: 'pending', failureReason: resp.status === 401 ? 'INVALID_API_KEY' : resp.status === 403 ? 'ACCESS_DENIED' : `HTTP_${resp.status}` };
      const data = (await resp.json()) as { status?: string; invoiceUrl?: string; failureReason?: string };
      const st = String(data.status || 'open').toLowerCase();
      const status =
        st === 'paid' || st === 'confirmed'
          ? 'succeeded'
          : st === 'failed' || st === 'expired'
          ? 'failed'
          : st === 'cancelled'
          ? 'cancelled'
          : 'pending';
      return { ok: true, status, invoiceUrl: data.invoiceUrl, failureReason: data.failureReason };
    } catch {
      return { ok: false, status: 'pending' };
    }
  }

  async cancelPayment(): Promise<{ ok: boolean; message: string }> {
    return {
      ok: true,
      message: 'Cancelamento registado internamente no PAGUEI! (sujeito a estado não pago no fornecedor).',
    };
  }

  async refundPayment(): Promise<ProviderRefundResult> {
    return {
      ok: true,
      supported: false,
      status: 'pending',
      message:
        'Reembolso registado em fila de liquidação controlada (o fornecedor externo não suporta estorno automático via API).',
    };
  }
}

export function getPaymentAdapterForEnvironment(environment: 'test' | 'live'): PaymentProviderAdapter {
  return environment === 'live' ? new MoMenuProviderAdapter() : new SandboxProviderAdapter();
}
