import crypto from 'node:crypto';
import type {
  PaymentProviderAdapter,
  ProviderCreatePaymentInput,
  ProviderCreatePaymentResult,
  ProviderStatusResult,
  ProviderRefundResult,
} from './paymentProviders.ts';

export type ApiGradePaymentEnvironment = 'production' | 'test';
type JsonObject = Record<string, unknown>;
type FetchLike = typeof fetch;

export interface ApiGradePaymentHealth {
  ok: boolean;
  ready: boolean;
  databaseConfigured?: boolean;
  databaseConnected?: boolean;
  environment?: ApiGradePaymentEnvironment;
  activeProvider?: string | null;
  diagnostics?: Record<string, unknown>;
  primaryProbe?: { ok?: boolean; status?: number | null; code?: string; message?: string };
  fallbackProbe?: { ok?: boolean; status?: number | null; code?: string; message?: string } | null;
  message?: string;
}

interface ApiGradeRuntimeConfig {
  baseUrl: string;
  serverSecret: string;
  webhookSecret: string;
  appId: string;
  orgId: string;
  callbackUrl: string;
  timeoutMs: number;
  missing: string[];
}

function asObject(value: unknown): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {};
}
function asString(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}
function statusFromApiGrade(value: unknown): ProviderStatusResult['status'] {
  const status = asString(value).toLowerCase();
  if (status === 'succeeded') return 'succeeded';
  if (status === 'failed') return 'failed';
  if (status === 'cancelled') return 'cancelled';
  if (status === 'pending' || status === 'processing') return 'pending';
  return 'pending';
}

export function getApiGradePaymentConfig(): ApiGradeRuntimeConfig {
  const baseUrl = (process.env.APIGRADE_BASE_URL || '').trim().replace(/\/+$/, '');
  const serverSecret = (process.env.APIGRADE_SERVER_SECRET || '').trim();
  const webhookSecret = (process.env.APIGRADE_WEBHOOK_SECRET || '').trim();
  const appId = (process.env.APIGRADE_APP_ID || 'paguei-ao-core').trim();
  const orgId = (process.env.APIGRADE_ORG_ID || 'paguei-ao').trim();
  const appUrl = (process.env.APP_URL || process.env.BETTER_AUTH_URL || 'https://paguei.ai.studio').trim().replace(/\/+$/, '');
  const missing: string[] = [];
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== 'https:' || url.username || url.password) missing.push('APIGRADE_BASE_URL (HTTPS público obrigatório)');
  } catch {
    missing.push('APIGRADE_BASE_URL');
  }
  if (serverSecret.length < 32) missing.push('APIGRADE_SERVER_SECRET (mínimo 32 caracteres)');
  if (webhookSecret.length < 32) missing.push('APIGRADE_WEBHOOK_SECRET (mínimo 32 caracteres)');
  let callbackUrl = '';
  try {
    const base = new URL(appUrl);
    if (base.protocol === 'https:') callbackUrl = new URL('/api/payments/apigrade-webhook', base).toString();
  } catch {
    // Reported below as missing configuration.
  }
  if (!callbackUrl) missing.push('APP_URL (HTTPS público para o callback do APIGrade)');
  return {
    baseUrl, serverSecret, webhookSecret, appId, orgId, callbackUrl,
    timeoutMs: Math.max(3000, Math.min(60000, Number(process.env.APIGRADE_PAYMENT_TIMEOUT_MS) || 35000)),
    missing,
  };
}

export function signApiGradePaymentRequest(secret: string, timestamp: string, rawBody: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`;
}

async function apiGradeRequest(params: {
  path: string;
  method: 'GET' | 'POST';
  body?: JsonObject;
  idempotencyKey?: string;
  environment: ApiGradePaymentEnvironment;
  fetcher: FetchLike;
}): Promise<{ response: Response; body: JsonObject }> {
  const config = getApiGradePaymentConfig();
  if (config.missing.length) {
    throw new Error(`APIGRADE_NOT_CONFIGURED:${config.missing.join(',')}`);
  }
  const rawBody = params.body ? JSON.stringify(params.body) : '';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signApiGradePaymentRequest(config.serverSecret, timestamp, rawBody);
  const url = new URL(params.path, `${config.baseUrl}/`);
  if (params.method === 'GET' && params.path.includes('/health')) {
    url.searchParams.set('environment', params.environment);
  }
  const response = await params.fetcher(url.toString(), {
    method: params.method,
    headers: {
      Accept: 'application/json',
      'X-ApiGrade-App-Id': config.appId,
      'X-ApiGrade-Org-Id': config.orgId,
      'X-ApiGrade-Timestamp': timestamp,
      'X-ApiGrade-Signature': signature,
      ...(params.body ? { 'Content-Type': 'application/json' } : {}),
      ...(params.idempotencyKey ? { 'Idempotency-Key': params.idempotencyKey } : {}),
    },
    body: params.method === 'GET' ? undefined : rawBody,
    signal: AbortSignal.timeout(config.timeoutMs),
  });
  const text = await response.text();
  let body: JsonObject = {};
  try { body = text.trim() ? asObject(JSON.parse(text)) : {}; }
  catch { body = { message: 'O APIGrade devolveu uma resposta JSON inválida.' }; }
  return { response, body };
}

export async function probeApiGradePaymentGateway(
  environment: ApiGradePaymentEnvironment = 'production',
  fetcher: FetchLike = fetch,
): Promise<ApiGradePaymentHealth> {
  const config = getApiGradePaymentConfig();
  if (config.missing.length) {
    return {
      ok: false, ready: false, environment, databaseConfigured: false, databaseConnected: false,
      message: `Configuração do APIGrade incompleta: ${config.missing.join(', ')}.`,
    };
  }
  try {
    const { response, body } = await apiGradeRequest({
      path: '/api/v1/payments/health', method: 'GET', environment, fetcher,
    });
    const health = body as unknown as ApiGradePaymentHealth;
    return {
      ...health,
      ok: response.ok && health.ok === true,
      ready: response.ok && health.ready === true,
      environment,
      message: health.message || (response.ok
        ? 'Ligação ao APIGrade validada sem criar qualquer cobrança.'
        : `O APIGrade recusou a verificação (HTTP ${response.status}).`),
    };
  } catch (error) {
    return {
      ok: false, ready: false, environment,
      message: error instanceof Error && error.message.startsWith('APIGRADE_NOT_CONFIGURED:')
        ? `Configuração incompleta: ${error.message.slice('APIGRADE_NOT_CONFIGURED:'.length)}.`
        : 'Não foi possível contactar o motor de pagamentos APIGrade.',
    };
  }
}

export class ApiGradePaymentProviderAdapter implements PaymentProviderAdapter {
  readonly code = 'apigrade';
  readonly supportsSplit = true;
  readonly supportsRefunds = false;

  constructor(
    private readonly environment: 'live' | 'test',
    private readonly fetcher: FetchLike = fetch,
  ) {}

  private apiEnvironment(): ApiGradePaymentEnvironment {
    return this.environment === 'live' ? 'production' : 'test';
  }

  isConfigured(): boolean {
    return getApiGradePaymentConfig().missing.length === 0;
  }

  async createPayment(input: ProviderCreatePaymentInput): Promise<ProviderCreatePaymentResult> {
    const config = getApiGradePaymentConfig();
    if (config.missing.length) {
      return {
        ok: false, providerCode: this.code, status: 'failed', splitConfirmedByProvider: false,
        failureCode: 'APIGRADE_NOT_CONFIGURED',
        failureMessage: `O motor APIGrade não está configurado: ${config.missing.join(', ')}.`,
      };
    }
    const digits = input.customerPhone.replace(/\D/g, '');
    const localPhone = digits.startsWith('244') ? digits.slice(3) : digits;
    const settlement = input.merchantSettlement?.iban &&
      /^AO\d{23}$/.test(input.merchantSettlement.iban.replace(/\s/g, '').toUpperCase()) &&
      String(input.merchantSettlement.beneficiaryName || '').trim().length >= 2 &&
      String(input.merchantSettlement.beneficiaryNif || '').replace(/[^A-Za-z0-9]/g, '').length >= 8
      ? {
          iban: input.merchantSettlement.iban.replace(/\s/g, '').toUpperCase(),
          beneficiaryName: input.merchantSettlement.beneficiaryName || '',
          beneficiaryNif: input.merchantSettlement.beneficiaryNif || '',
          merchantDirectAmountAoa: Math.round(input.merchantSettlement.merchantDirectAmountAoa || 0),
          platformFeeAmountAoa: Math.round(input.merchantSettlement.platformFeeAmountAoa || 0),
        }
      : undefined;
    const callback = config.callbackUrl && config.webhookSecret.length >= 32
      ? { url: config.callbackUrl, secret: config.webhookSecret }
      : undefined;

    try {
      const { response, body } = await apiGradeRequest({
        path: '/api/v1/payments/charges',
        method: 'POST',
        environment: this.apiEnvironment(),
        idempotencyKey: input.idempotencyKey,
        fetcher: this.fetcher,
        body: {
          merchantReferenceId: input.merchantId,
          reference: input.reference,
          amountAoa: Math.round(input.amountAoa),
          methodCode: input.methodCode,
          environment: this.apiEnvironment(),
          productName: input.productName,
          customerPhone: localPhone,
          customerName: input.customerName || undefined,
          customerNif: input.customerNif || undefined,
          settlement,
          callback,
        },
      });
      const payment = asObject(body.payment);
      const status = statusFromApiGrade(payment.status);
      if (!response.ok || body.ok !== true) {
        const code = asString(body.error) || `APIGRADE_HTTP_${response.status}`;
        const message = asString(body.message) || 'O motor APIGrade recusou o pedido de pagamento.';
        return {
          ok: false, providerCode: this.code, status: 'failed',
          splitConfirmedByProvider: false,
          failureCode: code,
          failureMessage: message,
        };
      }
      const apiGradePaymentId = asString(payment.id);
      if (!apiGradePaymentId) {
        return {
          ok: false, providerCode: this.code, status: 'pending',
          splitConfirmedByProvider: false,
          failureCode: 'APIGRADE_PAYMENT_ID_MISSING',
          failureMessage: 'O APIGrade aceitou o pedido mas não devolveu o identificador da operação. Não repita a cobrança.',
        };
      }
      return {
        ok: status !== 'failed',
        providerCode: this.code,
        providerTransactionId: apiGradePaymentId,
        status: status === 'cancelled' ? 'failed' : status,
        entityCode: asString(payment.entityCode) || undefined,
        atmReferenceNumber: asString(payment.referenceNumber) || undefined,
        invoiceUrl: asString(payment.invoiceUrl) || undefined,
        splitConfirmedByProvider: payment.splitConfirmed === true,
        providerMetadata: {
          apiGradePaymentId,
          apiGradeProviderCode: asString(payment.providerCode) || null,
          apiGradeProviderTransactionId: asString(payment.providerTransactionId) || null,
          apiGradeCallbackStatus: asString(payment.callbackStatus) || null,
        },
        failureCode: asString(payment.failureCode) || undefined,
        failureMessage: asString(payment.failureMessage) || undefined,
      };
    } catch {
      // After a network timeout, recover the operation by the exact idempotency key.
      // If the lookup is also unavailable, retain a synthetic lookup handle so the
      // next Paguei status poll can resolve it without submitting a second POST.
      const recovered = await this.lookupByIdempotency(input.idempotencyKey).catch(() => null);
      if (recovered) return recovered;
      return {
        ok: true, providerCode: this.code, providerTransactionId: `idem:${input.idempotencyKey}`, status: 'pending',
        splitConfirmedByProvider: false,
        failureCode: 'APIGRADE_RESULT_UNKNOWN',
        failureMessage: 'O APIGrade não confirmou a resposta. A operação permanece pendente; o Paguei consultará automaticamente a mesma Idempotency-Key, sem criar uma nova cobrança.',
        providerMetadata: { apiGradeIdempotencyKey: input.idempotencyKey, apiGradeOutcomeUnknown: true },
      };
    }
  }

  private async lookupByIdempotency(idempotencyKey: string): Promise<ProviderCreatePaymentResult | null> {
    const { response, body } = await apiGradeRequest({
      path: `/api/v1/payments/by-idempotency/${encodeURIComponent(idempotencyKey)}`,
      method: 'GET',
      environment: this.apiEnvironment(),
      fetcher: this.fetcher,
    });
    if (response.status === 404 || !response.ok || body.ok !== true) return null;
    const payment = asObject(body.payment);
    const id = asString(payment.id);
    if (!id) return null;
    const status = statusFromApiGrade(payment.status);
    return {
      ok: status !== 'failed',
      providerCode: this.code,
      providerTransactionId: id,
      status: status === 'cancelled' ? 'failed' : status,
      entityCode: asString(payment.entityCode) || undefined,
      atmReferenceNumber: asString(payment.referenceNumber) || undefined,
      invoiceUrl: asString(payment.invoiceUrl) || undefined,
      splitConfirmedByProvider: payment.splitConfirmed === true,
      failureCode: asString(payment.failureCode) || undefined,
      failureMessage: asString(payment.failureMessage) || undefined,
      providerMetadata: {
        apiGradePaymentId: id,
        apiGradeProviderCode: asString(payment.providerCode) || null,
        apiGradeProviderTransactionId: asString(payment.providerTransactionId) || null,
        apiGradeCallbackStatus: asString(payment.callbackStatus) || null,
      },
    };
  }

  async getPayment(providerTransactionId: string): Promise<ProviderStatusResult> {
    try {
      const byIdempotency = providerTransactionId.startsWith('idem:');
      const lookupPath = byIdempotency
        ? `/api/v1/payments/by-idempotency/${encodeURIComponent(providerTransactionId.slice(5))}`
        : `/api/v1/payments/charges/${encodeURIComponent(providerTransactionId)}`;
      const { response, body } = await apiGradeRequest({
        path: lookupPath,
        method: 'GET',
        environment: this.apiEnvironment(),
        fetcher: this.fetcher,
      });
      const payment = asObject(body.payment);
      if (!response.ok || body.ok !== true) {
        return {
          ok: false, status: 'pending',
          failureReason: asString(body.error) || `APIGRADE_HTTP_${response.status}`,
        };
      }
      return {
        ok: true,
        status: statusFromApiGrade(payment.status),
        invoiceUrl: asString(payment.invoiceUrl) || undefined,
      };
    } catch {
      return { ok: false, status: 'pending', failureReason: 'APIGRADE_STATUS_UNAVAILABLE' };
    }
  }

  async cancelPayment(_providerTransactionId: string): Promise<{ ok: boolean; message: string }> {
    return { ok: false, message: 'O cancelamento pelo APIGrade ainda não tem endpoint operacional. O pagamento não foi marcado como cancelado.' };
  }

  async refundPayment(): Promise<ProviderRefundResult> {
    return {
      ok: false, supported: false, status: 'failed',
      message: 'O APIGrade ainda não disponibiliza endpoint de reembolso. Nenhum reembolso foi enviado.',
    };
  }
}
