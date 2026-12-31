import type { ApiRequest, ApiResponse } from './paymentCore.ts';
import { checkDatabaseHealth } from '../../src/server/db/client.ts';
import { getStorageMode } from '../../src/server/storage/store.ts';
import { getApiGradePaymentConfig, probeApiGradePaymentGateway } from '../../src/server/services/apiGradePaymentClient.ts';

type PaymentEnvironment = 'production' | 'test';

function readEnvironment(req: ApiRequest): PaymentEnvironment {
  const value = req.query?.environment;
  return value === 'test' ? 'test' : 'production';
}

/**
 * Read-only readiness endpoint.
 * Payment processor credentials are held by ApiGrade; Paguei never probes MoMenu directly.
 */
export async function handlePaymentHealth(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const environment = readEnvironment(req);
  const config = getApiGradePaymentConfig();
  const [database, gateway] = await Promise.all([
    checkDatabaseHealth(),
    probeApiGradePaymentGateway(environment),
  ]);
  const databaseConnected = database.connected && getStorageMode() === 'neon-postgres';
  const ready = databaseConnected && gateway.ready;
  const upstreamAuth = gateway.primaryProbe?.ok === true
    ? 'valid'
    : gateway.primaryProbe?.code === 'INVALID_API_KEY'
      ? 'invalid_key'
      : gateway.primaryProbe?.code === 'ACCESS_DENIED'
        ? 'access_denied'
        : gateway.primaryProbe?.code === 'PROVIDER_NOT_CONFIGURED'
          ? 'skipped'
          : 'unreachable';
  const missing = [...config.missing];
  if (!databaseConnected) missing.push('NEON_DATABASE_CONNECTION');
  if (!gateway.ready && gateway.message) missing.push('APIGRADE_PAYMENT_GATEWAY_NOT_READY');

  res.status(200).json({
    ok: ready,
    ready,
    mode: 'production',
    environment,
    providerCode: 'apigrade',
    providerConfigured: config.missing.length === 0,
    apiKeyConfigured: Boolean(config.serverSecret),
    webhookSecretConfigured: Boolean(config.webhookSecret),
    databaseConfigured: database.configured,
    databaseConnected,
    databaseLatencyMs: database.latencyMs,
    storageMode: getStorageMode(),
    authorizedDomainsConfigured: true,
    upstreamAuth,
    upstreamStatus: gateway.primaryProbe?.status ?? undefined,
    apiGrade: {
      baseUrlConfigured: Boolean(config.baseUrl),
      activeProvider: gateway.activeProvider,
      diagnostics: gateway.diagnostics,
      primaryProbe: gateway.primaryProbe,
      fallbackProbe: gateway.fallbackProbe,
      message: gateway.message,
    },
    webhooks: {
      primary: '/api/payments/apigrade-webhook',
      alternate: null,
      signatureAlgorithm: 'HMAC-SHA256',
    },
    missing,
    message: !databaseConnected
      ? 'A Neon PostgreSQL do Paguei não está acessível. Nenhum pedido será enviado ao APIGrade.'
      : gateway.message || (ready
        ? 'APIGrade, Neon e callback assinado estão prontos. Esta verificação não criou qualquer cobrança.'
        : 'O motor de pagamentos APIGrade ainda não está pronto.'),
  });
}

/**
 * Legacy endpoints are intentionally disabled. All charge requests must pass through
 * /api/v1/payments so the merchant is resolved from the authenticated session/API key.
 */
export async function handlePaymentMcx(_req: ApiRequest, res: ApiResponse) {
  res.status(410).json({
    success: false,
    error: 'PAYMENT_ENDPOINT_MOVED',
    message: 'A cobrança directa foi desactivada. Use /api/v1/payments com uma sessão ou API key Paguei autenticada. O pedido não foi enviado a qualquer fornecedor.',
  });
}

export async function handlePaymentReference(_req: ApiRequest, res: ApiResponse) {
  res.status(410).json({
    success: false,
    error: 'PAYMENT_ENDPOINT_MOVED',
    message: 'A emissão directa de referências foi desactivada. Use /api/v1/payments com uma sessão ou API key Paguei autenticada. O pedido não foi enviado a qualquer fornecedor.',
  });
}

export async function handlePaymentStatus(_req: ApiRequest, res: ApiResponse) {
  res.status(410).json({
    ok: false,
    error: 'PAYMENT_ENDPOINT_MOVED',
    message: 'A consulta de pagamentos deve usar /api/v1/payments/{paymentId} com a autenticação da conta comerciante.',
  });
}
