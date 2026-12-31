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
  providerMetadata?: Record<string, unknown>;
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


const cachedIziPayTokens = new Map<string, { token: string; expiresAt: number }>();

export function clearIziPayTokenCacheForTests(): void {
  cachedIziPayTokens.clear();
}

export class IziPayProviderAdapter implements PaymentProviderAdapter {
  readonly code = 'izi_pay';
  readonly supportsSplit = false;
  readonly supportsRefunds = false;

  constructor(
    private readonly config = getEnvConfig(),
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private get baseUrl(): string {
    const parsed = new URL(this.config.iziPayBaseUrl);
    if (this.config.isProd && parsed.protocol !== 'https:') throw new Error('IZIPAY_HTTPS_REQUIRED');
    return this.config.iziPayBaseUrl.replace(/\/+$/, '');
  }

  private async accessToken(): Promise<string> {
    const cacheKey = `${this.baseUrl}:${this.config.iziPayClientId}`;
    const cached = cachedIziPayTokens.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() + 30000) return cached.token;
    if (!this.config.iziPayClientId || !this.config.iziPayClientSecret) throw new Error('IZIPAY_CREDENTIALS_MISSING');
    const form = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this.config.iziPayClientId,
      client_secret: this.config.iziPayClientSecret,
      scope: this.config.iziPayScope,
    });
    const response = await this.fetcher(`${this.baseUrl}/connect/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form.toString(),
      signal: AbortSignal.timeout(this.config.paymentProviderTimeoutMs),
    });
    const body = safeObject(await response.json().catch(() => ({})));
    if (!response.ok || typeof body.access_token !== 'string') throw new Error('IZIPAY_AUTHENTICATION_FAILED');
    const expiresIn = Math.max(60, Number(body.expires_in) || 3600);
    cachedIziPayTokens.set(cacheKey, { token: body.access_token, expiresAt: Date.now() + expiresIn * 1000 });
    return body.access_token;
  }

  async createPayment(input: ProviderCreatePaymentInput): Promise<ProviderCreatePaymentResult> {
    if (!this.config.iziPayClientId || !this.config.iziPayClientSecret) {
      return { ok: false, providerCode: this.code, status: 'failed', splitConfirmedByProvider: false,
        failureCode: 'PROVIDER_CREDENTIALS_MISSING', failureMessage: 'As credenciais do fornecedor não estão configuradas no servidor.' };
    }
    try {
      const token = await this.accessToken();
      const isReference = input.methodCode === 'bank_reference';
      const phone = input.customerPhone.replace(/\D/g, '').replace(/^244/, '').slice(-9);
      const metadata: Record<string, unknown> = {
        description: input.productName,
        idempotencyKey: input.idempotencyKey,
        custom: { pagueiReference: input.reference, merchantId: input.merchantId },
      };
      const payload: Record<string, unknown> = {
        paymentType: isReference ? 'PPR' : 'GPO',
        amount: input.amountAoa,
        currency: 'AOA',
        metadata: isReference
          ? { ...metadata, referenceType: 'Dynamic', customerName: input.customerName, customerTelephone: phone, documentNumber: input.customerNif }
          : { ...metadata, paymentMethod: 'onetimepurchase', phoneNumber: phone },
      };
      if (!isReference) payload.reference = input.reference;

      const response = await this.fetcher(`${this.baseUrl}/api/payments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.config.paymentProviderTimeoutMs),
      });
      const body = safeObject(await response.json().catch(() => ({})));
      if (response.status === 401 || response.status === 403) {
        cachedIziPayTokens.delete(`${this.baseUrl}:${this.config.iziPayClientId}`);
        return { ok: false, providerCode: this.code, status: 'failed', splitConfirmedByProvider: false,
          failureCode: 'PROVIDER_AUTH_REJECTED', failureMessage: 'O fornecedor recusou as credenciais ou a autorização do comerciante.' };
      }
      if (response.status >= 500 || response.status === 408 || response.status === 429) {
        return { ok: false, providerCode: this.code, status: 'pending', splitConfirmedByProvider: false,
          failureCode: 'PROVIDER_RESULT_UNKNOWN', failureMessage: 'O resultado não foi confirmado pelo fornecedor. Consulte o estado antes de tentar novamente.' };
      }
      if (!response.ok || body.errorCode || body.status === 'Failed') {
        return { ok: false, providerCode: this.code, providerTransactionId: String(body.internalId || body.id || ''),
          status: 'failed', splitConfirmedByProvider: false,
          failureCode: String(body.errorCode || `HTTP_${response.status}`),
          failureMessage: String(body.errorMessage || 'O fornecedor recusou o pagamento.') };
      }
      const rawStatus = String(body.status || 'Pending');
      const normalized = normalizeStatus(rawStatus);
      const id = body.internalId || body.id || body.providerId;
      if (!id) {
        return { ok: false, providerCode: this.code, status: 'pending', splitConfirmedByProvider: false,
          failureCode: 'PROVIDER_RESPONSE_UNRECOGNIZED', failureMessage: 'A resposta não incluiu um identificador de pagamento; é necessária reconciliação.' };
      }
      const additional = safeObject(body.additionalData);
      return {
        ok: normalized !== 'failed',
        providerCode: this.code,
        providerTransactionId: String(id),
        status: normalized === 'succeeded' ? 'succeeded' : normalized === 'failed' || normalized === 'cancelled' ? 'failed' : 'pending',
        entityCode: typeof body.entity === 'string' ? body.entity : undefined,
        atmReferenceNumber: typeof body.reference === 'string' ? body.reference : undefined,
        invoiceUrl: typeof (body.paymentUrl || body.deepLink) === 'string' ? String(body.paymentUrl || body.deepLink) : undefined,
        splitConfirmedByProvider: false,
        providerMetadata: {
          internalId: typeof body.internalId === 'string' ? body.internalId : undefined,
          id: typeof body.id === 'string' ? body.id : undefined,
          providerId: typeof body.providerId === 'string' ? body.providerId : undefined,
        },
        failureCode: typeof body.errorCode === 'string' ? body.errorCode : undefined,
        failureMessage: typeof body.errorMessage === 'string' ? body.errorMessage : undefined,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const isAuth = message === 'IZIPAY_CREDENTIALS_MISSING' || message === 'IZIPAY_AUTHENTICATION_FAILED';
      return { ok: false, providerCode: this.code, status: isAuth ? 'failed' : 'pending', splitConfirmedByProvider: false,
        failureCode: isAuth ? 'PROVIDER_AUTH_REJECTED' : 'PROVIDER_RESULT_UNKNOWN',
        failureMessage: isAuth ? 'Não foi possível autenticar no fornecedor. Verifique as credenciais.' : 'Não foi possível confirmar a resposta do fornecedor. Não repita a cobrança; consulte o estado pela referência.' };
    }
  }

  async getPayment(providerTransactionId: string): Promise<ProviderStatusResult> {
    try {
      const token = await this.accessToken();
      const response = await this.fetcher(`${this.baseUrl}/api/payments/${encodeURIComponent(providerTransactionId)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(this.config.paymentProviderTimeoutMs),
      });
      if (!response.ok) return { ok: false, status: 'pending', failureReason: `HTTP_${response.status}` };
      const body = safeObject(await response.json());
      const status = normalizeStatus(body.status);
      return { ok: true, status, invoiceUrl: typeof body.paymentUrl === 'string' ? body.paymentUrl : undefined };
    } catch {
      return { ok: false, status: 'pending', failureReason: 'PROVIDER_STATUS_UNAVAILABLE' };
    }
  }

  async cancelPayment(): Promise<{ ok: boolean; message: string }> {
    return { ok: false, message: 'O cancelamento deste tipo de pagamento não está disponível neste adaptador.' };
  }

  async refundPayment(): Promise<ProviderRefundResult> {
    return { ok: false, supported: false, status: 'failed', message: 'Os reembolsos devem ser reconciliados e tratados pelo canal acordado com o fornecedor.' };
  }
}

function createAdapterForCode(
  code: string,
  environment: 'test' | 'live',
  config = getEnvConfig(),
): PaymentProviderAdapter {
  if (environment === 'test') {
    if (code === 'izi_pay' && config.iziPaySandboxClientId && config.iziPaySandboxClientSecret) {
      return new IziPayProviderAdapter({
        ...config,
        isProd: false,
        iziPayBaseUrl: config.iziPaySandboxBaseUrl,
        iziPayClientId: config.iziPaySandboxClientId,
        iziPayClientSecret: config.iziPaySandboxClientSecret,
        iziPayScope: config.iziPaySandboxScope,
        iziPayWebhookSecret: config.iziPaySandboxWebhookSecret,
      });
    }
    return new SandboxProviderAdapter();
  }
  return code === 'izi_pay'
    ? new IziPayProviderAdapter(config)
    : new HttpJsonPaymentProviderAdapter(config);
}

export function getPaymentAdapterForEnvironment(environment: 'test' | 'live'): PaymentProviderAdapter {
  const config = getEnvConfig();
  return createAdapterForCode(config.paymentProviderCode || 'custom_http', environment, config);
}

export function getPaymentAdapterByCode(code: string, environment: 'test' | 'live'): PaymentProviderAdapter {
  return createAdapterForCode(code || 'custom_http', environment);
}

export function getPaymentAdaptersForEnvironment(environment: 'test' | 'live'): PaymentProviderAdapter[] {
  const config = getEnvConfig();
  if (environment === 'test') return [createAdapterForCode(config.paymentProviderCode || 'custom_http', 'test', config)];
  const codes = [config.paymentProviderCode || 'custom_http', config.paymentProviderFallbackCode]
    .filter((value, index, values) => Boolean(value) && values.indexOf(value) === index)
    .filter((value) => value === 'izi_pay' || value === 'custom_http');
  return (codes.length ? codes : ['custom_http']).map((code) => createAdapterForCode(code, 'live', config));
}

/** Retry on a second provider only when the first provider definitely did not
 * create a payment (missing credentials or 401/403). Never fail over after a
 * timeout, 5xx, rate limit, or ambiguous response. */
export async function createPaymentWithProviderFallback(
  input: ProviderCreatePaymentInput,
): Promise<ProviderCreatePaymentResult> {
  const adapters = getPaymentAdaptersForEnvironment('live');
  let lastResult: ProviderCreatePaymentResult | undefined;
  for (const adapter of adapters) {
    const result = await adapter.createPayment(input);
    lastResult = result;
    const safeToFailover = !result.ok && result.status === 'failed' &&
      ['PROVIDER_AUTH_REJECTED', 'PROVIDER_CREDENTIALS_MISSING', 'PROVIDER_NOT_CONFIGURED'].includes(result.failureCode || '');
    if (!safeToFailover) return result;
  }
  return lastResult || {
    ok: false, providerCode: 'none', status: 'failed', splitConfirmedByProvider: false,
    failureCode: 'NO_PAYMENT_PROVIDER_CONFIGURED',
    failureMessage: 'Não existe nenhum fornecedor de pagamentos configurado.',
  };
}

function isProviderConfigured(code: string, config = getEnvConfig()): boolean {
  if (code === 'izi_pay') {
    try {
      return Boolean(
        config.iziPayClientId && config.iziPayClientSecret && config.iziPayWebhookSecret &&
        new URL(config.iziPayBaseUrl).protocol === 'https:',
      );
    } catch { return false; }
  }
  if (code !== 'custom_http') return false;
  if (!config.paymentProviderApiKey || !config.paymentProviderBaseUrl ||
      !config.paymentProviderCreatePath || !config.paymentProviderStatusPath ||
      !config.paymentProviderWebhookSecret) return false;
  try {
    const url = new URL(config.paymentProviderBaseUrl);
    return config.isProd ? url.protocol === 'https:' : ['https:', 'http:'].includes(url.protocol);
  } catch { return false; }
}

export function isLivePaymentProviderConfigured(): boolean {
  const config = getEnvConfig();
  const codes = [config.paymentProviderCode || 'custom_http', config.paymentProviderFallbackCode];
  return codes.some((code) => Boolean(code) && isProviderConfigured(code, config));
}
