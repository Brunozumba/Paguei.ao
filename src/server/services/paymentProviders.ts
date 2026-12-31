import { getEnvConfig } from '../config/env.ts';
import { generateId } from '../lib/crypto.ts';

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

function normalizeStatus(value: unknown): 'pending' | 'succeeded' | 'failed' | 'cancelled' {
  const status = String(value ?? '').trim().toLowerCase();
  if (['paid', 'succeeded', 'success', 'confirmed', 'completed', 'accepted'].includes(status)) return 'succeeded';
  if (['failed', 'declined', 'rejected', 'expired', 'error'].includes(status)) return 'failed';
  if (['cancelled', 'canceled', 'void'].includes(status)) return 'cancelled';
  return 'pending';
}

function safeObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function interpolateStatusPath(path: string, id: string): string {
  if (!path.includes('{id}')) throw new Error('PAYMENT_PROVIDER_STATUS_PATH_REQUIRES_ID_PLACEHOLDER');
  return path.replaceAll('{id}', encodeURIComponent(id));
}

/** Generic JSON/HTTP adapter. Provider-specific authentication and endpoint contracts
 * are configured server-side; credentials are never exposed to browser code. */
export class HttpJsonPaymentProviderAdapter implements PaymentProviderAdapter {
  readonly code: string;
  readonly supportsSplit = false;
  readonly supportsRefunds = false;

  constructor(
    private readonly config = getEnvConfig(),
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.code = config.paymentProviderCode || 'custom_http';
  }

  private get baseUrl(): string {
    const value = this.config.paymentProviderBaseUrl;
    const parsed = new URL(value);
    if (this.config.isProd && parsed.protocol !== 'https:') {
      throw new Error('PAYMENT_PROVIDER_HTTPS_REQUIRED');
    }
    return value.replace(/\/+$/, '');
  }

  private headers(idempotencyKey?: string): Record<string, string> {
    const header = this.config.paymentProviderAuthHeader || 'Authorization';
    const scheme = this.config.paymentProviderAuthScheme;
    const credential = scheme ? `${scheme} ${this.config.paymentProviderApiKey}` : this.config.paymentProviderApiKey;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      [header]: credential,
    };
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    return headers;
  }

  async createPayment(input: ProviderCreatePaymentInput): Promise<ProviderCreatePaymentResult> {
    if (!this.config.paymentProviderApiKey) {
      return { ok: false, providerCode: this.code, status: 'failed', splitConfirmedByProvider: false,
        failureCode: 'PROVIDER_CREDENTIALS_MISSING', failureMessage: 'Configure as credenciais do fornecedor de pagamentos nas definições seguras do servidor.' };
    }
    if (!this.config.paymentProviderBaseUrl || !this.config.paymentProviderCreatePath) {
      return { ok: false, providerCode: this.code, status: 'failed', splitConfirmedByProvider: false,
        failureCode: 'PROVIDER_NOT_CONFIGURED', failureMessage: 'O fornecedor de pagamentos ainda não está configurado.' };
    }
    const url = `${this.baseUrl}/${this.config.paymentProviderCreatePath.replace(/^\/+/, '')}`;
    const payload = {
      reference: input.reference,
      merchant_reference: input.reference,
      amount: input.amountAoa,
      currency: 'AOA',
      payment_method: input.methodCode,
      description: input.productName,
      customer: { phone: input.customerPhone, name: input.customerName, nif: input.customerNif },
      metadata: { merchant_id: input.merchantId },
    };
    try {
      const response = await this.fetcher(url, {
        method: 'POST',
        headers: this.headers(input.idempotencyKey),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.config.paymentProviderTimeoutMs),
      });
      const bodyText = await response.text();
      let body: Record<string, unknown> = {};
      try { body = safeObject(bodyText ? JSON.parse(bodyText) : {}); } catch { body = {}; }
      const data = safeObject(body.data);
      const id = body.id ?? body.payment_id ?? body.transaction_id ?? data.id ?? data.payment_id ?? data.transaction_id;
      if (response.status === 401 || response.status === 403) {
        return { ok: false, providerCode: this.code, status: 'failed', splitConfirmedByProvider: false,
          failureCode: 'PROVIDER_AUTH_REJECTED', failureMessage: 'O fornecedor recusou as credenciais configuradas.' };
      }
      if (response.status >= 500 || response.status === 408 || response.status === 429) {
        return { ok: false, providerCode: this.code, status: 'pending', splitConfirmedByProvider: false,
          failureCode: 'PROVIDER_RESULT_UNKNOWN', failureMessage: 'O fornecedor não confirmou o resultado. Consulte o estado antes de tentar novamente.' };
      }
      if (!response.ok || body.success === false || body.error) {
        return { ok: false, providerCode: this.code, status: 'failed', splitConfirmedByProvider: false,
          failureCode: String(body.code ?? body.error ?? `HTTP_${response.status}`),
          failureMessage: String(body.message ?? 'O fornecedor recusou o pedido de pagamento.') };
      }
      if (!id) {
        return { ok: false, providerCode: this.code, status: 'pending', splitConfirmedByProvider: false,
          failureCode: 'PROVIDER_RESPONSE_UNRECOGNIZED', failureMessage: 'O fornecedor respondeu sem um identificador de transacção. O estado deve ser reconciliado.' };
      }
      const status = normalizeStatus(body.status ?? data.status);
      return {
        ok: true, providerCode: this.code, providerTransactionId: String(id), status,
        entityCode: body.entity ? String(body.entity) : undefined,
        atmReferenceNumber: body.reference_number ? String(body.reference_number) : undefined,
        invoiceUrl: typeof (body.checkout_url ?? body.payment_url ?? data.checkout_url) === 'string'
          ? String(body.checkout_url ?? body.payment_url ?? data.checkout_url) : undefined,
        splitConfirmedByProvider: false,
      };
    } catch {
      // A timeout or network error after POST is ambiguous: never report a definitive failure
      // and never automatically retry on a second provider.
      return { ok: false, providerCode: this.code, status: 'pending', splitConfirmedByProvider: false,
        failureCode: 'PROVIDER_RESULT_UNKNOWN', failureMessage: 'Não foi possível confirmar a resposta do fornecedor. O pagamento ficou pendente de reconciliação para evitar cobranças duplicadas.' };
    }
  }

  async getPayment(providerTransactionId: string): Promise<ProviderStatusResult> {
    if (!this.config.paymentProviderApiKey || !this.config.paymentProviderStatusPath) {
      return { ok: false, status: 'pending', failureReason: 'PROVIDER_STATUS_NOT_CONFIGURED' };
    }
    try {
      const path = interpolateStatusPath(this.config.paymentProviderStatusPath, providerTransactionId);
      const response = await this.fetcher(`${this.baseUrl}/${path.replace(/^\/+/, '')}`, {
        method: 'GET', headers: this.headers(), signal: AbortSignal.timeout(this.config.paymentProviderTimeoutMs),
      });
      if (!response.ok) return { ok: false, status: 'pending', failureReason: `HTTP_${response.status}` };
      const body = safeObject(await response.json());
      const data = safeObject(body.data);
      return { ok: true, status: normalizeStatus(body.status ?? data.status),
        invoiceUrl: typeof (body.checkout_url ?? body.payment_url ?? data.checkout_url) === 'string'
          ? String(body.checkout_url ?? body.payment_url ?? data.checkout_url) : undefined };
    } catch {
      return { ok: false, status: 'pending', failureReason: 'PROVIDER_STATUS_UNAVAILABLE' };
    }
  }

  async cancelPayment(): Promise<{ ok: boolean; message: string }> {
    return { ok: false, message: 'O cancelamento automático não está disponível neste adaptador. Consulte o fornecedor.' };
  }

  async refundPayment(): Promise<ProviderRefundResult> {
    return { ok: false, supported: false, status: 'failed', message: 'O reembolso automático não está disponível neste adaptador.' };
  }
}

export class SandboxProviderAdapter implements PaymentProviderAdapter {
  readonly code = 'sandbox_internal';
  readonly supportsSplit = true;
  readonly supportsRefunds = true;

  async createPayment(input: ProviderCreatePaymentInput): Promise<ProviderCreatePaymentResult> {
    const isRef = input.methodCode === 'bank_reference';
    if (input.customerPhone.replace(/\D/g, '').endsWith('0000')) {
      return { ok: false, providerCode: this.code, providerTransactionId: generateId('sbx_tx'),
        status: 'failed', splitConfirmedByProvider: false, failureCode: 'SANDBOX_DECLINED',
        failureMessage: 'Pagamento recusado em Sandbox (número terminado em 0000 simula recusa).' };
    }
    return { ok: true, providerCode: this.code, providerTransactionId: generateId('sbx_tx'),
      status: isRef ? 'pending' : 'succeeded', entityCode: isRef ? '10142' : undefined,
      atmReferenceNumber: isRef ? String(Math.floor(100000000 + Math.random() * 899999999)) : undefined,
      splitConfirmedByProvider: false };
  }

  async getPayment(): Promise<ProviderStatusResult> { return { ok: true, status: 'succeeded' }; }
  async cancelPayment(): Promise<{ ok: boolean; message: string }> { return { ok: true, message: 'Pagamento cancelado em Sandbox.' }; }
  async refundPayment(_id: string, amountAoa: number): Promise<ProviderRefundResult> {
    return { ok: true, supported: true, providerRefundId: generateId('sbx_ref'), status: 'succeeded',
      message: `Reembolso Sandbox de ${amountAoa} AOA concluído.` };
  }
}

export function getPaymentAdapterForEnvironment(environment: 'test' | 'live'): PaymentProviderAdapter {
  return environment === 'live' ? new HttpJsonPaymentProviderAdapter() : new SandboxProviderAdapter();
}

export function isLivePaymentProviderConfigured(): boolean {
  const config = getEnvConfig();
  if (!config.paymentProviderApiKey || !config.paymentProviderBaseUrl || !config.paymentProviderCreatePath || !config.paymentProviderStatusPath || !config.paymentProviderWebhookSecret) {
    return false;
  }
  try {
    const url = new URL(config.paymentProviderBaseUrl);
    return config.isProd ? url.protocol === 'https:' : ['https:', 'http:'].includes(url.protocol);
  } catch {
    return false;
  }
}
