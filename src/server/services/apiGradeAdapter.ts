import crypto from 'node:crypto';
import { isSafePublicWebhookUrl } from '../lib/http.ts';

// ============================================================================
// PAGUEI! Connect — Isolated ApiGrade Server-to-Server Adapter
//
// IMPORTANT HONESTY CONTRACT:
// ApiGrade's official production API contract (exact URLs, headers, auth scheme)
// has NOT yet been supplied. This adapter NEVER invents live connections,
// NEVER reports "connected"/"active" without a real verified HTTP 2xx handshake
// from ApiGrade, and keeps all credentials strictly server-side in process.env.
// ============================================================================

export type ApiGradeConnectionStatus =
  | 'unconfigured'
  | 'awaiting_connection'
  | 'validating'
  | 'connected'
  | 'active'
  | 'warning'
  | 'auth_error'
  | 'unavailable'
  | 'suspended'
  | 'needs_intervention';

export interface ApiGradeEventCatalogEntry {
  eventType: string;
  category: 'payments' | 'checkout' | 'customers' | 'payouts' | 'orders' | 'subscriptions';
  label: string;
  description: string;
  implemented: boolean;
  unavailableReason?: string;
}

export const APIGRADE_EVENT_CATALOG: readonly ApiGradeEventCatalogEntry[] = [
  // Implemented & emitted from real persisted PAGUEI! business operations
  { eventType: 'payment.created', category: 'payments', label: 'Pagamento criado', description: 'Emitido quando uma nova cobrança é persistida.', implemented: true },
  { eventType: 'payment.pending', category: 'payments', label: 'Pagamento pendente', description: 'Aguardando confirmação MCX ou Referência ATM.', implemented: true },
  { eventType: 'payment.succeeded', category: 'payments', label: 'Pagamento confirmado', description: 'Confirmado exclusivamente por resposta real ou webhook assinado.', implemented: true },
  { eventType: 'payment.failed', category: 'payments', label: 'Pagamento falhado', description: 'Recusado ou expirado pelo fornecedor de pagamentos.', implemented: true },
  { eventType: 'payment.cancelled', category: 'payments', label: 'Pagamento cancelado', description: 'Cancelado explicitamente antes da confirmação.', implemented: true },
  { eventType: 'payment.refunded', category: 'payments', label: 'Pagamento reembolsado', description: 'Reembolso registado e persistido.', implemented: true },
  { eventType: 'checkout.completed', category: 'checkout', label: 'Checkout concluído', description: 'Sessão de checkout criada e paga.', implemented: true },
  { eventType: 'customer.created', category: 'customers', label: 'Cliente registado', description: 'Novo perfil de comerciante/cliente criado.', implemented: true },
  { eventType: 'customer.updated', category: 'customers', label: 'Cliente atualizado', description: 'Dados de perfil ou conta atualizados.', implemented: true },
  { eventType: 'payout.created', category: 'payouts', label: 'Liquidação criada', description: 'Transferência/split agendado para o IBAN do comerciante.', implemented: true },
  { eventType: 'payout.completed', category: 'payouts', label: 'Liquidação concluída', description: 'Repasse confirmado no livro-razão.', implemented: true },
  { eventType: 'payout.failed', category: 'payouts', label: 'Liquidação falhada', description: 'Falha no envio do repasse.', implemented: true },
  // Catalogued for contract clarity — NOT emitted until modules exist in PAGUEI!
  { eventType: 'order.created', category: 'orders', label: 'Encomenda criada', description: 'Reservado para módulo futuro de encomendas.', implemented: false, unavailableReason: 'Módulo de encomendas ainda não existe no PAGUEI!.' },
  { eventType: 'order.updated', category: 'orders', label: 'Encomenda atualizada', description: 'Reservado para módulo futuro de encomendas.', implemented: false, unavailableReason: 'Módulo de encomendas ainda não existe no PAGUEI!.' },
  { eventType: 'subscription.created', category: 'subscriptions', label: 'Subscrição criada', description: 'Reservado para módulo futuro de recorrência.', implemented: false, unavailableReason: 'Módulo de subscrições recorrentes ainda não existe no PAGUEI!.' },
  { eventType: 'subscription.updated', category: 'subscriptions', label: 'Subscrição atualizada', description: 'Reservado para módulo futuro de recorrência.', implemented: false, unavailableReason: 'Módulo de subscrições recorrentes ainda não existe no PAGUEI!.' },
  { eventType: 'subscription.cancelled', category: 'subscriptions', label: 'Subscrição cancelada', description: 'Reservado para módulo futuro de recorrência.', implemented: false, unavailableReason: 'Módulo de subscrições recorrentes ainda não existe no PAGUEI!.' },
];

export const APIGRADE_REQUIRED_CONTRACT = {
  envVars: [
    { name: 'APIGRADE_BASE_URL', required: true, description: 'URL HTTPS base oficial do servidor ApiGrade (sem barra final).' },
    { name: 'APIGRADE_APP_ID', required: true, description: 'Application ID permanente atribuído ao PAGUEI!.' },
    { name: 'APIGRADE_SERVER_SECRET', required: true, description: 'Segredo servidor-servidor para assinatura HMAC-SHA256 de saída.' },
    { name: 'APIGRADE_WEBHOOK_SECRET', required: true, description: 'Segredo para validar eventos recebidos em /api/v1/apigrade/events/inbound.' },
    { name: 'APIGRADE_ORG_ID', required: false, description: 'Identificador da organização no ApiGrade (padrão: paguei-ao).' },
    { name: 'APIGRADE_PROTOCOL_CONFIRMED', required: true, description: 'Definir como "true" apenas após confirmar que o ApiGrade implementa os endpoints abaixo.' },
  ],
  expectedOutboundEndpoints: [
    { key: 'register', method: 'POST', defaultPath: '/connect/v1/apps/register', envOverride: 'APIGRADE_PATH_REGISTER' },
    { key: 'health', method: 'GET', defaultPath: '/connect/v1/health', envOverride: 'APIGRADE_PATH_HEALTH' },
    { key: 'catalog', method: 'PUT', defaultPath: '/connect/v1/apps/{appId}/events', envOverride: 'APIGRADE_PATH_CATALOG' },
    { key: 'dispatch', method: 'POST', defaultPath: '/connect/v1/events', envOverride: 'APIGRADE_PATH_DISPATCH' },
    { key: 'revoke', method: 'POST', defaultPath: '/connect/v1/apps/{appId}/revoke', envOverride: 'APIGRADE_PATH_REVOKE' },
  ],
  inboundReceiver: {
    method: 'POST',
    path: '/api/v1/apigrade/events/inbound',
    headers: ['x-apigrade-timestamp', 'x-apigrade-signature', 'x-apigrade-event-id'],
    signatureFormula: 'HMAC-SHA256(APIGRADE_WEBHOOK_SECRET, `${timestamp}.${rawBody}`)',
    replayWindowSeconds: 300,
  },
} as const;

export interface ApiGradeRuntimeConfig {
  configured: boolean;
  protocolConfirmed: boolean;
  missing: string[];
  baseUrl: string;
  applicationId: string;
  organizationId: string;
  serverSecret: string;
  webhookSecret: string;
  serverSecretPreview: string | null;
}

export function getApiGradeRuntimeConfig(): ApiGradeRuntimeConfig {
  const baseUrl = (process.env.APIGRADE_BASE_URL || '').trim().replace(/\/+$/, '');
  const applicationId = (process.env.APIGRADE_APP_ID || 'paguei-ao-core').trim();
  const organizationId = (process.env.APIGRADE_ORG_ID || 'paguei-ao').trim();
  const serverSecret = (process.env.APIGRADE_SERVER_SECRET || '').trim();
  const webhookSecret = (process.env.APIGRADE_WEBHOOK_SECRET || '').trim();
  const protocolConfirmed = process.env.APIGRADE_PROTOCOL_CONFIRMED === 'true';

  const missing: string[] = [];
  if (!baseUrl) missing.push('APIGRADE_BASE_URL');
  else if (!isSafePublicWebhookUrl(baseUrl)) missing.push('APIGRADE_BASE_URL (must be public HTTPS)');
  // The permanent PAGUEI! application ID has a safe, stable code default.
  // APIGRADE_APP_ID may override it, but it is not a secret and need not be duplicated in runtime secrets.
  if (!serverSecret) missing.push('APIGRADE_SERVER_SECRET');
  if (!webhookSecret) missing.push('APIGRADE_WEBHOOK_SECRET');
  if (!protocolConfirmed) missing.push('APIGRADE_PROTOCOL_CONFIRMED=true');

  return {
    configured: Boolean(baseUrl && isSafePublicWebhookUrl(baseUrl) && serverSecret && process.env.APIGRADE_APP_ID?.trim()),
    protocolConfirmed,
    missing,
    baseUrl,
    applicationId,
    organizationId,
    serverSecret,
    webhookSecret,
    serverSecretPreview: serverSecret
      ? `${serverSecret.slice(0, 4)}••••••••${serverSecret.slice(-4)}`
      : null,
  };
}

export function signApiGradePayload(secret: string, timestamp: string, rawBody: string): string {
  const mac = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  return `sha256=${mac}`;
}

export function verifyApiGradeInboundSignature(params: {
  secret: string;
  timestamp: string | undefined;
  signature: string | undefined;
  rawBody: Buffer;
  maxSkewSeconds?: number;
}): { valid: boolean; reason?: string } {
  const { secret, timestamp, signature, rawBody, maxSkewSeconds = 300 } = params;
  if (!secret) return { valid: false, reason: 'WEBHOOK_SECRET_NOT_CONFIGURED' };
  if (!timestamp || !signature) return { valid: false, reason: 'MISSING_SIGNATURE_HEADERS' };

  const numericTs = Number(timestamp);
  const tsMs = Number.isFinite(numericTs)
    ? numericTs > 1e12
      ? numericTs
      : numericTs * 1000
    : Date.parse(timestamp);

  if (!Number.isFinite(tsMs)) return { valid: false, reason: 'INVALID_TIMESTAMP' };
  if (Math.abs(Date.now() - tsMs) > maxSkewSeconds * 1000) {
    return { valid: false, reason: 'TIMESTAMP_OUT_OF_WINDOW' };
  }

  const provided = signature.trim().replace(/^sha256=/i, '');
  if (!/^[a-f0-9]{64}$/i.test(provided)) {
    return { valid: false, reason: 'MALFORMED_SIGNATURE' };
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody.toString('utf8')}`)
    .digest('hex');

  const a = Buffer.from(provided.toLowerCase(), 'hex');
  const b = Buffer.from(expected.toLowerCase(), 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  return { valid: true };
}

export interface ApiGradeTransportResult {
  ok: boolean;
  status: ApiGradeConnectionStatus;
  httpStatus?: number;
  latencyMs?: number;
  remoteId?: string;
  errorCode?: string;
  errorMessage?: string;
}

type FetchLike = typeof fetch;

function resolveEndpointPath(key: 'register' | 'health' | 'catalog' | 'dispatch' | 'revoke', appId: string): string {
  const envMap: Record<typeof key, string | undefined> = {
    register: process.env.APIGRADE_PATH_REGISTER,
    health: process.env.APIGRADE_PATH_HEALTH,
    catalog: process.env.APIGRADE_PATH_CATALOG,
    dispatch: process.env.APIGRADE_PATH_DISPATCH,
    revoke: process.env.APIGRADE_PATH_REVOKE,
  };
  const defaults: Record<typeof key, string> = {
    register: '/connect/v1/apps/register',
    health: '/connect/v1/health',
    catalog: `/connect/v1/apps/${encodeURIComponent(appId)}/events`,
    dispatch: '/connect/v1/events',
    revoke: `/connect/v1/apps/${encodeURIComponent(appId)}/revoke`,
  };
  const chosen = (envMap[key] || defaults[key]).trim();
  const normalized = chosen.startsWith('/') ? chosen : `/${chosen}`;
  return normalized.replace('{appId}', encodeURIComponent(appId));
}

/**
 * Sends a signed server-to-server request to ApiGrade.
 * Strictly refuses to pretend success when configuration or protocol confirmation is missing.
 */
export async function callApiGradeServer(params: {
  endpoint: 'register' | 'health' | 'catalog' | 'dispatch' | 'revoke';
  method: 'GET' | 'POST' | 'PUT';
  body?: Record<string, unknown>;
  idempotencyKey?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}): Promise<ApiGradeTransportResult> {
  const cfg = getApiGradeRuntimeConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      status: 'unconfigured',
      errorCode: 'APIGRADE_NOT_CONFIGURED',
      errorMessage: `Configuração pendente no servidor: ${cfg.missing.join(', ')}.`,
    };
  }
  if (!cfg.protocolConfirmed) {
    return {
      ok: false,
      status: 'awaiting_connection',
      errorCode: 'APIGRADE_PROTOCOL_UNCONFIRMED',
      errorMessage:
        'O contrato oficial de endpoints do ApiGrade ainda não foi confirmado (defina APIGRADE_PROTOCOL_CONFIRMED=true após validar os endpoints).',
    };
  }

  const targetUrl = `${cfg.baseUrl}${resolveEndpointPath(params.endpoint, cfg.applicationId)}`;
  if (!isSafePublicWebhookUrl(targetUrl)) {
    return {
      ok: false,
      status: 'needs_intervention',
      errorCode: 'INVALID_APIGRADE_URL',
      errorMessage: 'O URL do ApiGrade foi bloqueado por política de segurança (exige HTTPS público).',
    };
  }

  const rawBody = params.body ? JSON.stringify(params.body) : '';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signApiGradePayload(cfg.serverSecret, timestamp, rawBody);
  const fetcher = params.fetchImpl || fetch;
  const started = Date.now();

  try {
    const resp = await fetcher(targetUrl, {
      method: params.method,
      headers: {
        Accept: 'application/json',
        ...(params.body ? { 'Content-Type': 'application/json' } : {}),
        'x-apigrade-app-id': cfg.applicationId,
        'x-apigrade-org-id': cfg.organizationId,
        'x-apigrade-timestamp': timestamp,
        'x-apigrade-signature': signature,
        ...(params.idempotencyKey ? { 'Idempotency-Key': params.idempotencyKey } : {}),
      },
      body: params.method === 'GET' ? undefined : rawBody || undefined,
      signal: AbortSignal.timeout(params.timeoutMs ?? 8000),
    });

    const latencyMs = Math.max(1, Date.now() - started);
    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        status: 'auth_error',
        httpStatus: resp.status,
        latencyMs,
        errorCode: 'APIGRADE_AUTH_FAILED',
        errorMessage: `O ApiGrade recusou a autenticação servidor-servidor (HTTP ${resp.status}).`,
      };
    }
    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status >= 500 ? 'unavailable' : 'warning',
        httpStatus: resp.status,
        latencyMs,
        errorCode: `APIGRADE_HTTP_${resp.status}`,
        errorMessage: `O ApiGrade respondeu com HTTP ${resp.status}.`,
      };
    }

    let parsed: Record<string, unknown> = {};
    try {
      const txt = await resp.text();
      if (txt.trim()) parsed = JSON.parse(txt) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
    const remoteId =
      typeof parsed.id === 'string'
        ? parsed.id
        : typeof parsed.connectionId === 'string'
        ? parsed.connectionId
        : undefined;

    return {
      ok: true,
      status: params.endpoint === 'register' || params.endpoint === 'catalog' ? 'active' : 'connected',
      httpStatus: resp.status,
      latencyMs,
      remoteId,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - started);
    return {
      ok: false,
      status: 'unavailable',
      latencyMs,
      errorCode: 'APIGRADE_NETWORK_ERROR',
      errorMessage:
        err instanceof Error
          ? `ApiGrade temporariamente indisponível: ${err.message}`
          : 'Não foi possível contactar o servidor ApiGrade.',
    };
  }
}
