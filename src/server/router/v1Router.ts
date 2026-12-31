import { z } from 'zod';
import { getEnvConfig } from '../config/env.ts';
import { isBetterAuthConfigured, resolveBetterAuthSession } from '../auth/betterAuth.ts';
import { checkDatabaseHealth, isNeonConfigured } from '../db/client.ts';
import { ensureNeonSchemaReady } from '../db/autoMigrate.ts';
import {
  ApiError,
  clearAuthCookies,
  getClientIp,
  getHeader,
  getQueryMap,
  parseBody,
  parseCookies,
  parsePagination,
  REFRESH_COOKIE_NAME,
  sendError,
  sendOk,
  SESSION_COOKIE_NAME,
  setAuthCookies,
  verifyCsrfForCookieMutation,
  type ServerRequest,
  type ServerResponse,
} from '../lib/http.ts';
import {
  ALL_API_KEY_PERMISSIONS,
  authenticateSecretApiKey,
  createApiKeyForMerchant,
  listMerchantApiKeys,
  revokeMerchantApiKey,
  rotateMerchantApiKey,
  type ApiKeyPermission,
} from '../services/apiKeyService.ts';
import { listAuditLogs, recordAuditLog } from '../services/auditService.ts';
import {
  adminUpdateUserPassword,
  authenticateSessionToken,
  getAdminBootstrapStatus,
  isAdminRole,
  loginAdminWithEmail,
  loginWithEmail,
  refreshSession,
  registerUser,
  requestPasswordReset,
  resendVerificationEmail,
  resetPasswordWithToken,
  revokeSessionByToken,
  verifyEmailAndAutoProvision,
} from '../services/authService.ts';
import {
  isResendConfigured,
  sendAnnouncementBroadcastEmail,
  sendResendTestEmail,
} from '../services/emailService.ts';
import {
  adminCreateMerchantRecord,
  adminDeleteMerchantRecord,
  adminListMerchantsFormatted,
  adminUpdateMerchantRecord,
  adminUpdatePaymentStatus,
  appendPlatformSystemLog,
  createMerchantSupportTicket,
  findPublicPaymentLinkBySlug,
  getPlatformPageViews,
  getPlatformSiteContent,
  getPlatformSystemSettings,
  listAllAdminSupportTickets,
  listAllFormattedTransactionsForAdmin,
  listFormattedTransactionsForMerchant,
  listMerchantSupportTickets,
  listPlatformAdminStaff,
  listPlatformAnnouncements,
  listPlatformSystemLogs,
  purgeOperationalTables,
  PROTECTED_SENSITIVE_TABLES,
  SAFE_PURGEABLE_TABLES,
  recordPlatformPageView,
  resetPlatformPageViews,
  resetPlatformSiteContent,
  savePlatformAdminStaff,
  savePlatformAnnouncements,
  savePlatformSiteContent,
  savePlatformSystemLogs,
  savePlatformSystemSettings,
  syncMerchantPaymentLinks,
  updateAdminSupportTicketStatus,
} from '../services/platformDataService.ts';
import {
  adminUpdateMerchantApproval,
  createCheckout,
  createIntegration,
  createPaymentLink,
  deleteIntegration,
  getAdminPlatformSnapshot,
  getCheckoutById,
  getDeveloperOverview,
  getPaymentLinkById,
  listIntegrations,
  listPaymentLinks,
  SUPPORTED_INTEGRATION_TYPES,
} from '../services/commerceService.ts';
import {
  authorizeOAuthPkce,
  createOAuthClient,
  disconnectOAuthApp,
  exchangeOAuthToken,
  getOAuthUserInfo,
  introspectOAuthToken,
  listMerchantOAuthApps,
  OAUTH_SCOPES,
  revokeOAuthToken,
} from '../services/oauthService.ts';
import {
  cancelPayment,
  createPayment,
  getMerchantBalanceAndSettlements,
  getPaymentById,
  findPaymentByReferenceOrProviderId,
  getTransactionById,
  listPayments,
  listTransactions,
  refundPayment,
} from '../services/paymentEngine.ts';
import {
  adminSetIntegrationStatus,
  createMerchantApiGradeIntegration,
  deleteMerchantApiGradeIntegration,
  getAdminApiGradeOverview,
  getIntegrationSettings,
  getMerchantApiGradeStatus,
  listMerchantApiGradeIntegrations,
  listMerchantDeliveries,
  processApiGradeRetryQueue,
  registerOrSyncApiGradeConnection,
  replayApiGradeDelivery,
  revokeApiGradeCredentialState,
  rotateApiGradeCredentialState,
  runApiGradeHealthCheck,
  testMerchantApiGradeIntegration,
  updateIntegrationSettings,
  updateMerchantApiGradeIntegration,
} from '../services/apiGradeConnectService.ts';
import { enforceRateLimit } from '../services/rateLimitService.ts';
import { createPublicCheckoutToken, verifyPublicCheckoutToken } from '../services/publicCheckoutTokens.ts';
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  listWebhookEndpoints,
  listWebhookEventsAndDeliveries,
  testWebhookEndpoint,
  updateWebhookEndpoint,
  WEBHOOK_EVENT_CATALOG,
} from '../services/webhookEngine.ts';
import {
  getStorageMode,
  repo,
  type MerchantRecord,
  type UserProfileRecord,
  type UserRecord,
} from '../storage/store.ts';

// ============================================================================
// Zod Request Schemas
// ============================================================================
const registerSchema = z.object({
  fullName: z.string().min(2).max(120),
  businessName: z.string().min(2).max(120).optional(),
  email: z.string().email().max(180),
  password: z.string().min(8).max(128),
  province: z.string().max(60).optional(),
});

const verifyEmailSchema = z.object({
  token: z.string().min(8).max(200),
  businessName: z.string().min(2).max(120).optional(),
});

const loginSchema = z.object({
  email: z.string().email().max(180),
  password: z.string().min(1).max(128),
});

const forgotPasswordSchema = z.object({
  email: z.string().email().max(180),
});

const resetPasswordSchema = z.object({
  token: z.string().min(8).max(200),
  newPassword: z.string().min(8).max(128),
});

const updateMeSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().max(30).optional(),
  province: z.string().max(60).optional(),
  avatarUrl: z.string().max(400000).nullable().optional(),
  businessName: z.string().min(2).max(120).optional(),
  contactEmail: z.string().email().max(180).optional(),
  bankName: z.string().max(120).optional(),
  accountHolder: z.string().max(120).optional(),
  accountMode: z.string().max(60).optional(),
  biNumber: z.string().max(40).optional(),
  iban: z.string().max(40).optional(),
  expressPhone: z.string().max(30).optional(),
  webhookUrl: z.string().max(400).optional(),
  customFeePercent: z.coerce.number().min(0).max(20).optional(),
  feePayer: z.enum(['customer', 'merchant']).optional(),
  authorizedDomains: z.array(z.string().max(120)).max(30).optional(),
});

const createApiKeySchema = z.object({
  name: z.string().min(2).max(80),
  environment: z.enum(['test', 'live']).default('test'),
  permissions: z.array(z.string()).optional(),
});

const createPaymentSchema = z.object({
  amountAoa: z.coerce.number().min(2500, 'O valor mínimo obrigatório para cobrança é 2.500 Kz.').max(50_000_000).optional(),
  amount: z.coerce.number().min(2500, 'O valor mínimo obrigatório para cobrança é 2.500 Kz.').max(50_000_000).optional(),
  methodCode: z.enum(['mcx_express', 'bank_reference']).optional(),
  method: z.enum(['mcx', 'reference', 'mcx_express', 'bank_reference']).optional(),
  productName: z.string().min(2).max(120).default('Pagamento PAGUEI!'),
  customerPhone: z.string().min(9).max(24).optional(),
  phone: z.string().min(9).max(24).optional(),
  customerName: z.string().max(120).optional(),
  reference: z.string().max(80).optional(),
  environment: z.enum(['test', 'live']).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const refundPaymentSchema = z.object({
  amountAoa: z.coerce.number().min(100).optional(),
  reason: z.string().max(200).optional(),
});

const createCheckoutSchema = z.object({
  productName: z.string().min(2).max(120),
  description: z.string().max(300).optional(),
  amountAoa: z.coerce.number().min(2500, 'O valor mínimo obrigatório do checkout é 2.500 Kz.').max(50_000_000),
  environment: z.enum(['test', 'live']).optional(),
  successUrl: z.string().url().max(300).optional(),
  cancelUrl: z.string().url().max(300).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const createPaymentLinkSchema = z.object({
  productName: z.string().min(2).max(120),
  description: z.string().max(300).optional(),
  amountAoa: z.coerce.number().min(0).max(50_000_000),
  allowCustomAmount: z.boolean().optional(),
  environment: z.enum(['test', 'live']).optional(),
  theme: z.enum(['black', 'light']).optional(),
  accentColor: z.string().max(30).optional(),
  bannerUrl: z.string().max(500).optional(),
  redirectUrl: z.string().url().max(300).optional(),
});

const createWebhookSchema = z.object({
  label: z.string().min(2).max(80).default('Webhook PAGUEI!'),
  url: z.string().url().max(400),
  environment: z.enum(['test', 'live']).default('test'),
  events: z.array(z.string()).default(['payment.succeeded', 'payment.failed']),
});

const updateWebhookSchema = z.object({
  label: z.string().min(2).max(80).optional(),
  url: z.string().url().max(400).optional(),
  events: z.array(z.string()).optional(),
  active: z.boolean().optional(),
});

const createIntegrationSchema = z.object({
  type: z.enum(SUPPORTED_INTEGRATION_TYPES),
  name: z.string().min(2).max(80),
  environment: z.enum(['test', 'live']).default('test'),
  config: z.record(z.string(), z.unknown()).optional(),
});

const createOAuthClientSchema = z.object({
  name: z.string().min(2).max(80),
  redirectUris: z.array(z.string().url()).min(1).max(10),
  scopes: z.array(z.string()).optional(),
  isPublic: z.boolean().optional(),
});

const adminApprovalSchema = z.object({
  approvalStatus: z.enum(['pending_review', 'approved', 'suspended', 'rejected']),
  livePaymentsEnabled: z.boolean().optional(),
  reason: z.string().max(240).optional(),
});

const adminUpdateUserPasswordSchema = z
  .object({
    userId: z.string().min(1).max(120).optional(),
    merchantId: z.string().min(1).max(120).optional(),
    email: z.string().email().max(200).optional(),
    fullName: z.string().max(120).optional(),
    staffRole: z.string().max(60).optional(),
    currentPassword: z.string().max(128).optional(),
    newPassword: z
      .string()
      .min(8, 'A nova palavra-passe deve ter pelo menos 8 caracteres.')
      .max(128, 'A nova palavra-passe não pode exceder 128 caracteres.'),
  })
  .refine((v) => Boolean(v.userId || v.merchantId || v.email), {
    message: 'Informe userId, merchantId ou email do utilizador.',
  });

const adminUpdateOwnPasswordSchema = z.object({
  currentPassword: z
    .string()
    .min(1, 'Informe a sua palavra-passe atual.')
    .max(128),
  newPassword: z
    .string()
    .min(8, 'A nova palavra-passe deve ter pelo menos 8 caracteres.')
    .max(128, 'A nova palavra-passe não pode exceder 128 caracteres.'),
});

const adminEmailBroadcastSchema = z.object({
  broadcastId: z.string().min(1).max(80).optional(),
  title: z.string().min(2).max(160),
  message: z.string().min(4).max(4000),
  target: z.enum(['all', 'active', 'pending_kyc']).default('all'),
  ctaLabel: z.string().max(80).optional(),
  ctaUrl: z.string().url().max(400).optional(),
  recipientEmails: z.array(z.string().email()).max(200).optional(),
});

const adminTestEmailSchema = z.object({
  to: z.string().email().max(200).optional(),
});

// ============================================================================
// Unified Auth Resolver (Session Cookie / Session Bearer / API Key / OAuth)
// ============================================================================
export interface AuthContext {
  authType: 'session' | 'api_key' | 'oauth';
  sessionId?: string;
  user?: UserRecord;
  profile?: UserProfileRecord | null;
  merchant: MerchantRecord | null;
  environment: 'test' | 'live';
  scopes: string[];
  workspaces?: Array<{ merchantId: string; businessName: string; role: string; approvalStatus: string }>;
}

function extractBearer(req: ServerRequest): string {
  const auth = getHeader(req, 'authorization');
  if (!auth.toLowerCase().startsWith('bearer ')) return '';
  return auth.slice(7).trim();
}

async function resolveAuthContext(
  req: ServerRequest,
  options: {
    allowApiKey?: boolean;
    allowOAuth?: boolean;
    requiredPermission?: ApiKeyPermission;
    requireMerchant?: boolean;
    requireAdmin?: boolean;
  } = {},
): Promise<AuthContext> {
  const ip = getClientIp(req);
  const xApiKey = getHeader(req, 'x-api-key');
  const bearer = extractBearer(req);

  // 1. Secret API Key (sk_test_... / sk_live_...)
  const candidateApiKey =
    xApiKey || (bearer.startsWith('sk_test_') || bearer.startsWith('sk_live_') ? bearer : '');
  if (candidateApiKey) {
    if (!options.allowApiKey) {
      throw new ApiError(
        403,
        'SESSION_REQUIRED',
        'Este endpoint requer uma sessão autenticada de utilizador.',
      );
    }
    enforceRateLimit({
      scopeKey: `apikey:${candidateApiKey.slice(0, 18)}:${ip}`,
      maxRequests: 120,
      windowMs: 60_000,
      ipAddress: ip,
    });
    const authRes = await authenticateSecretApiKey(candidateApiKey, options.requiredPermission);
    return {
      authType: 'api_key',
      merchant: authRes.merchant,
      environment: authRes.environment,
      scopes: authRes.apiKey.permissions,
    };
  }

  // 2. OAuth 2.0 Bearer Access Token (pgat_...)
  if (bearer.startsWith('pgat_')) {
    if (!options.allowOAuth) {
      throw new ApiError(403, 'OAUTH_NOT_ALLOWED_ON_ROUTE', 'Token OAuth não autorizado neste recurso.');
    }
    const intro = await introspectOAuthToken(bearer);
    if (!intro.active || !intro.merchant_id || !intro.sub) {
      throw new ApiError(401, 'INVALID_OAUTH_TOKEN', 'Access token OAuth inválido ou expirado.');
    }
    const grantedScopes = String(intro.scope || '').split(/\s+/).filter(Boolean);
    if (options.requiredPermission && !grantedScopes.includes(options.requiredPermission)) {
      throw new ApiError(
        403,
        'INSUFFICIENT_OAUTH_SCOPE',
        `Scope OAuth '${options.requiredPermission}' necessário.`,
      );
    }
    const merchant = await repo.findMerchantById(intro.merchant_id);
    const user = await repo.findUserById(intro.sub);
    if (!merchant) throw new ApiError(401, 'MERCHANT_NOT_FOUND', 'Comerciante não encontrado.');
    return {
      authType: 'oauth',
      user: user ?? undefined,
      merchant,
      environment: merchant.livePaymentsEnabled && merchant.approvalStatus === 'approved' ? 'live' : 'test',
      scopes: grantedScopes,
    };
  }

  // 3. Session Cookie, Session Bearer Token (pgs_...), or Better Auth Session Cookie
  const cookies = parseCookies(req);
  const sessionToken = bearer.startsWith('pgs_') ? bearer : cookies[SESSION_COOKIE_NAME] || '';
  if (!sessionToken) {
    const baSession = await resolveBetterAuthSession(req);
    if (!baSession) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Autenticação necessária.');
    }
    // CSRF defense on cookie-authenticated mutations
    verifyCsrfForCookieMutation(req);

    const mappedUser = await repo.findUserByEmail(baSession.email);
    if (!mappedUser || mappedUser.status !== 'active') {
      throw new ApiError(401, 'UNAUTHORIZED', 'Conta não associada ou inativa na plataforma.');
    }
    if (options.requireAdmin && !isAdminRole(mappedUser.role)) {
      throw new ApiError(403, 'ADMIN_REQUIRED', 'Acesso reservado a administradores da plataforma.');
    }
    const profile = await repo.findProfileByUserId(mappedUser.id);
    const merchantPairs = await repo.listMerchantsForUser(mappedUser.id);
    const workspaces = merchantPairs.map(({ merchant: m, membership: mem }) => ({
      merchantId: m.id,
      businessName: m.businessName,
      role: mem.role,
      approvalStatus: m.approvalStatus,
    }));
    const primaryMerchant: MerchantRecord | null = merchantPairs[0]?.merchant ?? null;
    if (options.requireMerchant && !primaryMerchant) {
      throw new ApiError(403, 'MERCHANT_WORKSPACE_REQUIRED', 'Espaço de comerciante não encontrado.');
    }
    return {
      authType: 'session',
      sessionId: baSession.sessionId,
      user: mappedUser,
      profile,
      merchant: primaryMerchant,
      environment: 'test',
      scopes: ['*'],
      workspaces,
    };
  }

  // CSRF defense on cookie-authenticated mutations
  if (!bearer) {
    verifyCsrfForCookieMutation(req);
  }

  const sessCtx = await authenticateSessionToken(sessionToken);

  if (options.requireAdmin && !isAdminRole(sessCtx.user.role)) {
    throw new ApiError(403, 'ADMIN_REQUIRED', 'Acesso reservado a administradores da plataforma.');
  }
  if (options.requireMerchant && !sessCtx.merchant) {
    throw new ApiError(403, 'MERCHANT_WORKSPACE_REQUIRED', 'Espaço de comerciante não encontrado.');
  }

  return {
    authType: 'session',
    sessionId: sessCtx.session.id,
    user: sessCtx.user,
    profile: sessCtx.profile,
    merchant: sessCtx.merchant,
    environment: 'test',
    scopes: ['*'],
    workspaces: sessCtx.workspaces,
  };
}

function resolveRequestedEnvironment(
  ctx: AuthContext,
  requested?: 'test' | 'live',
): 'test' | 'live' {
  // API keys are pinned to their prefix; OAuth/session callers may request an environment.
  const environment = ctx.authType === 'api_key'
    ? ctx.environment
    : requested === 'live'
      ? 'live'
      : 'test';

  if (environment === 'live') {
    if (
      !ctx.merchant ||
      ctx.merchant.approvalStatus !== 'approved' ||
      !ctx.merchant.livePaymentsEnabled ||
      Boolean(ctx.merchant.suspensionReason)
    ) {
      throw new ApiError(
        403,
        'LIVE_ENVIRONMENT_NOT_APPROVED',
        'Pagamentos reais indisponíveis: a conta do comerciante não está aprovada e activa.',
      );
    }
    return 'live';
  }
  return 'test';
}

// ============================================================================
// Health Endpoint: GET /api/health
// ============================================================================
export async function handleHealthCheck(req: ServerRequest, res: ServerResponse): Promise<void> {
  if ((req.method || 'GET').toUpperCase() !== 'GET') {
    res.status(405).json({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET.' } });
    return;
  }

  let dbHealth: { configured: boolean; connected: boolean; latencyMs?: number } = {
    configured: false,
    connected: false,
  };
  try {
    dbHealth = await checkDatabaseHealth();
  } catch {
    dbHealth = { configured: isNeonConfigured(), connected: false };
  }

  const liveGatewayConfigured = Boolean(
    (process.env.MOMENU_API_KEY || process.env.PAYMENT_GATEWAY_API_KEY || '').trim(),
  );
  const webhookSecretConfigured = Boolean(
    (
      process.env.MOMENU_API_KEY_WEBHOOK_SECRET ||
      process.env.MOMENU_WEBHOOK_SECRET ||
      process.env.PAYMENT_WEBHOOK_SECRET ||
      ''
    ).trim(),
  );

  const sessionSecretConfigured = Boolean(
    (process.env.SESSION_SECRET || process.env.AUTH_SESSION_SECRET || process.env.BETTER_AUTH_SECRET || '').trim(),
  );

  sendOk(res, {
    service: 'PAGUEI! Core API',
    version: '1.0.0',
    status: 'ok',
    timestamp: new Date().toISOString(),
    storageMode: getStorageMode(),
    platform: 'google-ai-studio',
    database: {
      configured: isNeonConfigured(),
      status: dbHealth.connected ? 'connected' : dbHealth.configured ? 'error' : 'unconfigured',
      ...(typeof dbHealth.latencyMs === 'number' ? { latencyMs: dbHealth.latencyMs } : {}),
    },
    secrets: {
      databaseUrlConfigured: isNeonConfigured(),
      sessionSecretConfigured,
      paymentsApiConfigured: liveGatewayConfigured,
      paymentsWebhookConfigured: webhookSecretConfigured,
    },
    providers: {
      sandbox: 'ready',
      liveGatewayConfigured,
      webhookSecretConfigured,
    },
    auth: {
      betterAuthConfigured: isBetterAuthConfigured(),
      basePath: '/api/auth',
    },
  });
}

// ============================================================================
// OAuth 2.0 + PKCE Endpoints: /oauth/:action
// ============================================================================
export async function handleOAuthRoute(
  req: ServerRequest,
  res: ServerResponse,
  action: string,
): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  const ip = getClientIp(req);

  try {
    await ensureNeonSchemaReady();
    enforceRateLimit({
      scopeKey: `oauth:${action}:${ip}`,
      maxRequests: 60,
      windowMs: 60_000,
      ipAddress: ip,
    });

    if (action === 'authorize') {
      const ctx = await resolveAuthContext(req, { requireMerchant: true });
      const query = getQueryMap(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

      const clientId = String(body.client_id ?? query.client_id ?? '');
      const redirectUri = String(body.redirect_uri ?? query.redirect_uri ?? '');
      const responseType = String(body.response_type ?? query.response_type ?? 'code');
      const scope = String(body.scope ?? query.scope ?? '');
      const state = String(body.state ?? query.state ?? '');
      const codeChallenge = String(body.code_challenge ?? query.code_challenge ?? '');
      const codeChallengeMethod = String(
        body.code_challenge_method ?? query.code_challenge_method ?? 'S256',
      );
      const approved = method === 'POST' ? body.approved !== false : query.approved === 'true';

      const result = await authorizeOAuthPkce({
        userId: ctx.user!.id,
        merchantId: ctx.merchant!.id,
        clientId,
        redirectUri,
        responseType,
        scope,
        state,
        codeChallenge,
        codeChallengeMethod,
        approved,
      });

      sendOk(res, result, 200);
      return;
    }

    if (action === 'token' && method === 'POST') {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const tokens = await exchangeOAuthToken({
        grantType: String(body.grant_type ?? ''),
        clientId: String(body.client_id ?? ''),
        code: body.code ? String(body.code) : undefined,
        redirectUri: body.redirect_uri ? String(body.redirect_uri) : undefined,
        codeVerifier: body.code_verifier ? String(body.code_verifier) : undefined,
        refreshToken: body.refresh_token ? String(body.refresh_token) : undefined,
      });
      res.status(200).json(tokens);
      return;
    }

    if (action === 'revoke' && method === 'POST') {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const rawToken = String(body.token ?? '');
      if (!rawToken) throw new ApiError(400, 'TOKEN_REQUIRED', 'Informe o token a revogar.');
      const result = await revokeOAuthToken(rawToken);
      sendOk(res, result, 200);
      return;
    }

    if (action === 'introspect' && method === 'POST') {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const rawToken = String(body.token ?? '');
      if (!rawToken) throw new ApiError(400, 'TOKEN_REQUIRED', 'Informe o token.');
      const result = await introspectOAuthToken(rawToken);
      res.status(200).json(result);
      return;
    }

    if (action === 'userinfo' && method === 'GET') {
      const bearer = extractBearer(req);
      if (!bearer) throw new ApiError(401, 'MISSING_BEARER_TOKEN', 'Authorization Bearer obrigatório.');
      const info = await getOAuthUserInfo(bearer);
      res.status(200).json(info);
      return;
    }

    throw new ApiError(404, 'OAUTH_ENDPOINT_NOT_FOUND', `Rota OAuth desconhecida: /oauth/${action}`);
  } catch (err) {
    sendError(res, err);
  }
}

// ============================================================================
// Versioned REST API Router: /api/v1/*
// ============================================================================
export async function handleV1Route(
  req: ServerRequest,
  res: ServerResponse,
  rawSegments: string[],
): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  const segments = rawSegments.map((s) => s.trim()).filter(Boolean);
  const ip = getClientIp(req);
  const userAgent = getHeader(req, 'user-agent');
  const query = getQueryMap(req);

  if (method === 'OPTIONS') {
    res.status(204).end?.();
    return;
  }

  try {
    await ensureNeonSchemaReady();
    const [resource, sub1, sub2, sub3] = segments;

    // ------------------------------------------------------------------------
    // 0. PUBLIC BOOTSTRAP, HOSTED PAYMENT LINKS & ANALYTICS (/api/v1/public/*)
    // ------------------------------------------------------------------------
    if (resource === 'public') {
      if (sub1 === 'bootstrap' && method === 'GET') {
        const [siteContent, announcements, settings] = await Promise.all([
          getPlatformSiteContent(),
          listPlatformAnnouncements(),
          getPlatformSystemSettings(),
        ]);
        sendOk(res, {
          siteContent,
          announcements: announcements.filter((a) => a.active !== false),
          settings: {
            feePercent: settings.feePercent,
            minPayoutAoa: settings.minPayoutAoa,
            maintenanceMode: settings.maintenanceMode,
            settlementWindow: settings.settlementWindow,
            supportWhatsapp: settings.supportWhatsapp,
            channels: settings.channels,
          },
          storageMode: getStorageMode(),
        });
        return;
      }

      if (sub1 === 'payment-links' && sub2 && method === 'GET') {
        const link = await findPublicPaymentLinkBySlug(sub2);
        if (!link) {
          throw new ApiError(404, 'PAYMENT_LINK_NOT_FOUND', 'Link de pagamento não encontrado.');
        }
        sendOk(res, { paymentLink: link });
        return;
      }

      if (sub1 === 'checkout-tokens' && method === 'POST') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'checkouts:create',
          requireMerchant: true,
        });
        const body = parseBody(z.object({
          productName: z.string().min(2).max(120),
          amountAoa: z.coerce.number().int().min(2500).max(50_000_000),
          allowCustomAmount: z.boolean().optional(),
          customFeePercent: z.coerce.number().min(0).max(20).optional(),
          feePayer: z.enum(['customer', 'merchant']).optional(),
          enabledMethods: z.array(z.enum(['mcx', 'reference'])).min(1).max(2).optional(),
          environment: z.enum(['test', 'live']).optional(),
          ttlDays: z.coerce.number().int().min(1).max(3650).optional(),
        }), req.body);
        const environment = resolveRequestedEnvironment(ctx, body.environment);
        const created = createPublicCheckoutToken({
          merchantId: ctx.merchant!.id,
          productName: body.productName,
          amountAoa: body.amountAoa,
          allowCustomAmount: body.allowCustomAmount,
          customFeePercent: body.customFeePercent,
          feePayer: body.feePayer,
          enabledMethods: body.enabledMethods,
          environment,
          ttlDays: body.ttlDays ?? 365,
        });
        sendOk(res, {
          token: created.token,
          expiresAt: new Date(created.payload.expiresAt * 1000).toISOString(),
          environment,
        }, 201);
        return;
      }

      if (sub1 === 'payments' && sub2 === 'status' && method === 'POST') {
        const body = parseBody(z.object({
          reference: z.string().min(2).max(80),
          checkoutToken: z.string().min(20).max(8192).optional(),
          paymentLinkSlug: z.string().min(2).max(100).optional(),
        }).refine((value) => Boolean(value.checkoutToken) !== Boolean(value.paymentLinkSlug), {
          message: 'Envie exactamente um checkoutToken ou paymentLinkSlug.',
        }), req.body);
        let merchantId = '';
        let rateKey = '';
        if (body.checkoutToken) {
          const token = verifyPublicCheckoutToken(body.checkoutToken);
          if (!token) throw new ApiError(401, 'PUBLIC_CHECKOUT_TOKEN_INVALID', 'O link de checkout é inválido ou expirou.');
          merchantId = token.merchantId;
          rateKey = token.tokenId;
        } else {
          const link = await findPublicPaymentLinkBySlug(body.paymentLinkSlug!);
          if (!link) throw new ApiError(404, 'PAYMENT_LINK_NOT_FOUND', 'Link de pagamento não encontrado.');
          merchantId = String(link.merchantId || '');
          rateKey = body.paymentLinkSlug!;
        }
        const merchant = merchantId ? await repo.findMerchantById(merchantId) : null;
        if (!merchant || merchant.suspensionReason) {
          throw new ApiError(404, 'PUBLIC_CHECKOUT_MERCHANT_UNAVAILABLE', 'Este checkout já não está disponível.');
        }
        enforceRateLimit({
          scopeKey: `public-payment-status:${rateKey}:${ip}`,
          maxRequests: 60,
          windowMs: 60_000,
          ipAddress: ip,
        });
        const stored = await findPaymentByReferenceOrProviderId({ reference: body.reference });
        if (!stored || stored.merchantId !== merchantId) {
          throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
        }
        const payment = await getPaymentById(merchantId, stored.id);
        sendOk(res, { payment });
        return;
      }

      if (sub1 === 'payments' && method === 'POST') {
        const body = parseBody(z.object({
          checkoutToken: z.string().min(20).max(8192),
          amountAoa: z.coerce.number().int().min(2500).max(50_000_000),
          methodCode: z.enum(['mcx_express', 'bank_reference']),
          customerPhone: z.string().min(9).max(24),
          customerName: z.string().max(120).optional(),
          reference: z.string().max(80).optional(),
        }), req.body);
        const token = verifyPublicCheckoutToken(body.checkoutToken);
        if (!token) throw new ApiError(401, 'PUBLIC_CHECKOUT_TOKEN_INVALID', 'O link de checkout é inválido ou expirou.');
        const merchant = await repo.findMerchantById(token.merchantId);
        if (!merchant || merchant.suspensionReason) {
          throw new ApiError(404, 'PUBLIC_CHECKOUT_MERCHANT_UNAVAILABLE', 'Este checkout já não está disponível.');
        }
        if (token.environment === 'live' && (merchant.approvalStatus !== 'approved' || !merchant.livePaymentsEnabled)) {
          throw new ApiError(403, 'PUBLIC_CHECKOUT_NOT_ACTIVE', 'A conta ainda não está autorizada a receber pagamentos reais.');
        }
        if (token.environment === 'test' && !merchant.sandboxEnabled) {
          throw new ApiError(403, 'PUBLIC_CHECKOUT_SANDBOX_DISABLED', 'O ambiente Sandbox deste comerciante está desactivado.');
        }
        const methodCode = body.methodCode;
        const methodKey = methodCode === 'mcx_express' ? 'mcx' : 'reference';
        if (!token.enabledMethods.includes(methodKey)) {
          throw new ApiError(400, 'PAYMENT_METHOD_NOT_ALLOWED', 'Este método de pagamento não está activo neste checkout.');
        }
        const baseAmount = token.allowCustomAmount ? body.amountAoa : token.amountAoa;
        if (!token.allowCustomAmount && body.amountAoa !== token.amountAoa) {
          throw new ApiError(400, 'CHECKOUT_AMOUNT_MISMATCH', 'O valor enviado não corresponde ao preço definido pelo comerciante.');
        }
        const customFee = token.feePayer === 'customer'
          ? Math.round(baseAmount * token.customFeePercent / 100)
          : 0;
        const idempotencyKey = getHeader(req, 'idempotency-key');
        if (!idempotencyKey || idempotencyKey.length > 200) {
          throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Envie Idempotency-Key para impedir cobranças duplicadas.');
        }
        enforceRateLimit({
          scopeKey: `public-checkout:${token.tokenId}:${ip}`,
          maxRequests: 30,
          windowMs: 60_000,
          ipAddress: ip,
        });
        const created = await createPayment({
          merchant,
          environment: token.environment,
          amountAoa: baseAmount + customFee,
          methodCode,
          productName: token.productName,
          customerPhone: body.customerPhone,
          customerName: body.customerName,
          reference: body.reference,
          idempotencyKey,
          ipAddress: ip,
          metadata: { publicCheckoutTokenId: token.tokenId, customFeePercent: token.customFeePercent, feePayer: token.feePayer },
        });
        sendOk(res, created, created.replayedFromIdempotency ? 200 : 201);
        return;
      }

      if (sub1 === 'payment-links' && sub2 && sub3 === 'payments' && method === 'POST') {
        const link = await findPublicPaymentLinkBySlug(sub2);
        if (!link) throw new ApiError(404, 'PAYMENT_LINK_NOT_FOUND', 'Link de pagamento não encontrado.');
        const merchantId = String(link.merchantId || '');
        const merchant = merchantId ? await repo.findMerchantById(merchantId) : null;
        if (!merchant || merchant.suspensionReason) {
          throw new ApiError(404, 'PAYMENT_LINK_MERCHANT_UNAVAILABLE', 'Este link de pagamento já não está disponível.');
        }
        const environment = link.environment === 'live' ? 'live' : 'test';
        if (environment === 'live' && (merchant.approvalStatus !== 'approved' || !merchant.livePaymentsEnabled)) {
          throw new ApiError(403, 'PAYMENT_LINK_NOT_ACTIVE', 'A conta ainda não está autorizada a receber pagamentos reais.');
        }
        if (environment === 'test' && !merchant.sandboxEnabled) {
          throw new ApiError(403, 'PAYMENT_LINK_SANDBOX_DISABLED', 'O ambiente Sandbox deste link está desactivado.');
        }
        const body = parseBody(z.object({
          amountAoa: z.coerce.number().int().min(2500).max(50_000_000),
          methodCode: z.enum(['mcx_express', 'bank_reference']),
          customerPhone: z.string().min(9).max(24),
          customerName: z.string().max(120).optional(),
          reference: z.string().max(80).optional(),
        }), req.body);
        const methods = Array.isArray(link.enabledMethods) ? link.enabledMethods : ['mcx', 'reference'];
        const methodKey = body.methodCode === 'mcx_express' ? 'mcx' : 'reference';
        if (!methods.includes(methodKey)) throw new ApiError(400, 'PAYMENT_METHOD_NOT_ALLOWED', 'Este método de pagamento não está activo neste link.');
        const baseAmount = link.allowCustomAmount ? body.amountAoa : Number(link.amount);
        if (!link.allowCustomAmount && body.amountAoa !== Number(link.amount)) {
          throw new ApiError(400, 'PAYMENT_LINK_AMOUNT_MISMATCH', 'O valor enviado não corresponde ao preço deste link.');
        }
        const customFeePercent = Math.max(0, Math.min(20, Number(link.customFeePercent) || 0));
        const feePayer = link.feePayer === 'merchant' ? 'merchant' : 'customer';
        const customFee = feePayer === 'customer' ? Math.round(baseAmount * customFeePercent / 100) : 0;
        const idempotencyKey = getHeader(req, 'idempotency-key');
        if (!idempotencyKey || idempotencyKey.length > 200) {
          throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Envie Idempotency-Key para impedir cobranças duplicadas.');
        }
        enforceRateLimit({
          scopeKey: `public-payment-link:${sub2}:${ip}`,
          maxRequests: 30,
          windowMs: 60_000,
          ipAddress: ip,
        });
        const created = await createPayment({
          merchant,
          environment,
          amountAoa: baseAmount + customFee,
          methodCode: body.methodCode,
          productName: String(link.productName || 'Pagamento'),
          customerPhone: body.customerPhone,
          customerName: body.customerName,
          reference: body.reference,
          idempotencyKey,
          ipAddress: ip,
          metadata: { paymentLinkId: link.id, paymentLinkSlug: sub2, customFeePercent, feePayer },
        });
        sendOk(res, created, created.replayedFromIdempotency ? 200 : 201);
        return;
      }

      if (sub1 === 'page-views' && method === 'POST') {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const channel = String(body.channel || 'landing');
        const validChannel =
          channel === 'merchantPanel' || channel === 'adminPanel' || channel === 'embedCheckout'
            ? channel
            : 'landing';
        const metrics = await recordPlatformPageView(validChannel);
        sendOk(res, { pageViews: metrics });
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 1. AUTHENTICATION (/api/v1/auth/*)
    // ------------------------------------------------------------------------
    if (resource === 'auth') {
      enforceRateLimit({
        scopeKey: `auth:${sub1 || 'root'}:${ip}`,
        maxRequests: 30,
        windowMs: 60_000,
        ipAddress: ip,
      });

      if (sub1 === 'admin-bootstrap-status' && method === 'GET') {
        const status = await getAdminBootstrapStatus();
        sendOk(res, status);
        return;
      }

      if (sub1 === 'admin-login' && method === 'POST') {
        const input = parseBody(loginSchema, req.body);
        const result = await loginAdminWithEmail({
          email: input.email,
          password: input.password,
          ipAddress: ip,
          userAgent,
        });
        setAuthCookies(req, res, result.sessionTokens.sessionToken, result.sessionTokens.refreshToken);
        sendOk(res, result, 200);
        return;
      }

      if (sub1 === 'register' && method === 'POST') {
        const input = parseBody(registerSchema, req.body);
        const result = await registerUser({ ...input, ipAddress: ip });
        if (result.provisioned?.sessionTokens) {
          setAuthCookies(
            req,
            res,
            result.provisioned.sessionTokens.sessionToken,
            result.provisioned.sessionTokens.refreshToken,
          );
        }
        sendOk(res, result, 201);
        return;
      }

      if (sub1 === 'verify-email' && method === 'POST') {
        const input = parseBody(verifyEmailSchema, req.body);
        const result = await verifyEmailAndAutoProvision({
          token: input.token,
          businessName: input.businessName,
          ipAddress: ip,
          userAgent,
        });
        setAuthCookies(req, res, result.sessionTokens.sessionToken, result.sessionTokens.refreshToken);
        sendOk(res, result, 200);
        return;
      }

      if (sub1 === 'login' && method === 'POST') {
        const input = parseBody(loginSchema, req.body);
        const result = await loginWithEmail({
          email: input.email,
          password: input.password,
          ipAddress: ip,
          userAgent,
        });
        setAuthCookies(req, res, result.sessionTokens.sessionToken, result.sessionTokens.refreshToken);
        sendOk(res, result, 200);
        return;
      }

      if (sub1 === 'logout' && method === 'POST') {
        const cookies = parseCookies(req);
        const token = extractBearer(req) || cookies[SESSION_COOKIE_NAME] || '';
        await revokeSessionByToken(token, ip);
        clearAuthCookies(req, res);
        sendOk(res, { loggedOut: true }, 200);
        return;
      }

      if (sub1 === 'refresh' && method === 'POST') {
        const cookies = parseCookies(req);
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const refreshToken = String(body.refreshToken ?? cookies[REFRESH_COOKIE_NAME] ?? '');
        if (!refreshToken) {
          throw new ApiError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token ausente.');
        }
        const tokens = await refreshSession({ refreshToken, ipAddress: ip, userAgent });
        setAuthCookies(req, res, tokens.sessionToken, tokens.refreshToken);
        sendOk(res, { sessionTokens: tokens }, 200);
        return;
      }

      if (sub1 === 'resend-verification' && method === 'POST') {
        const input = parseBody(forgotPasswordSchema, req.body);
        const result = await resendVerificationEmail(input.email, ip);
        sendOk(res, result, 200);
        return;
      }

      if (sub1 === 'forgot-password' && method === 'POST') {
        const input = parseBody(forgotPasswordSchema, req.body);
        const result = await requestPasswordReset(input.email, ip);
        sendOk(res, result, 200);
        return;
      }

      if (sub1 === 'reset-password' && method === 'POST') {
        const input = parseBody(resetPasswordSchema, req.body);
        const result = await resetPasswordWithToken({
          token: input.token,
          newPassword: input.newPassword,
          ipAddress: ip,
        });
        sendOk(res, result, 200);
        return;
      }

      throw new ApiError(404, 'AUTH_ROUTE_NOT_FOUND', 'Rota de autenticação não encontrada.');
    }

    // ------------------------------------------------------------------------
    // 2. USERS (/api/v1/users/me)
    // ------------------------------------------------------------------------
    if (resource === 'users' && sub1 === 'me') {
      const ctx = await resolveAuthContext(req);
      if (method === 'GET') {
        const merchantSettings = ctx.merchant
          ? await repo.findMerchantSettings(ctx.merchant.id)
          : null;
        sendOk(res, {
          user: {
            id: ctx.user!.id,
            email: ctx.user!.email,
            role: ctx.user!.role,
            status: ctx.user!.status,
            emailVerifiedAt: ctx.user!.emailVerifiedAt?.toISOString() ?? null,
          },
          profile: ctx.profile,
          merchant: ctx.merchant,
          merchantSettings,
          workspaces: ctx.workspaces ?? [],
        });
        return;
      }

      if (method === 'PATCH') {
        const input = parseBody(updateMeSchema, req.body);
        const merchantOnlyFields = [
          'businessName',
          'contactEmail',
          'bankName',
          'accountHolder',
          'accountMode',
          'iban',
          'expressPhone',
          'webhookUrl',
          'customFeePercent',
          'feePayer',
          'authorizedDomains',
        ] as const;
        if (!ctx.merchant && merchantOnlyFields.some((field) => input[field] !== undefined)) {
          throw new ApiError(
            409,
            'MERCHANT_PROFILE_NOT_FOUND',
            'Não existe um perfil de comerciante associado a esta sessão. Os dados bancários não foram gravados.',
          );
        }
        await repo.updateUserProfile(ctx.user!.id, {
          ...(input.fullName ? { fullName: input.fullName } : {}),
          ...(typeof input.phone === 'string' ? { phone: input.phone } : {}),
          ...(input.province ? { province: input.province } : {}),
          ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
          ...(typeof input.biNumber === 'string' ? { biNumber: input.biNumber } : {}),
        });
        if (ctx.merchant) {
          const prevMeta = (ctx.merchant.metadata ?? {}) as Record<string, unknown>;
          await repo.updateMerchant(ctx.merchant.id, {
            ...(input.businessName ? { businessName: input.businessName } : {}),
            ...(input.contactEmail ? { contactEmail: input.contactEmail } : {}),
            ...(input.bankName ? { bankName: input.bankName } : {}),
            ...(input.accountHolder ? { accountHolder: input.accountHolder } : {}),
            ...(input.accountMode ? { accountMode: input.accountMode } : {}),
            ...(typeof input.biNumber === 'string' ? { biNumber: input.biNumber } : {}),
            ...(typeof input.iban === 'string' ? { iban: input.iban } : {}),
            ...(typeof input.expressPhone === 'string' ? { expressPhone: input.expressPhone } : {}),
            ...(input.province ? { province: input.province } : {}),
            metadata: {
              ...prevMeta,
              ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
              ...(typeof input.webhookUrl === 'string' ? { webhookUrl: input.webhookUrl } : {}),
            },
          });
          if (
            typeof input.customFeePercent === 'number' ||
            input.feePayer ||
            Array.isArray(input.authorizedDomains)
          ) {
            await repo.upsertMerchantSettings(ctx.merchant.id, {
              ...(typeof input.customFeePercent === 'number'
                ? { customFeePercent: input.customFeePercent.toFixed(2) }
                : {}),
              ...(input.feePayer ? { feePayer: input.feePayer } : {}),
              ...(Array.isArray(input.authorizedDomains)
                ? { authorizedDomains: input.authorizedDomains }
                : {}),
            });
          }
        }
        await recordAuditLog({
          merchantId: ctx.merchant?.id ?? null,
          actorUserId: ctx.user!.id,
          actorRole: ctx.user!.role,
          action: 'user.profile_updated',
          resourceType: 'user',
          resourceId: ctx.user!.id,
          level: 'info',
          ipAddress: ip,
        });
        const refreshedMerchant = ctx.merchant ? await repo.findMerchantById(ctx.merchant.id) : null;
        const refreshedProfile = await repo.findProfileByUserId(ctx.user!.id);
        const refreshedSettings = ctx.merchant
          ? await repo.findMerchantSettings(ctx.merchant.id)
          : null;
        sendOk(res, {
          updated: true,
          profile: refreshedProfile,
          merchant: refreshedMerchant,
          merchantSettings: refreshedSettings,
        });
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 2B. MERCHANT PANEL DATA (/api/v1/merchant/transactions & /api/v1/support/tickets)
    // ------------------------------------------------------------------------
    if (resource === 'merchant' && sub1 === 'transactions' && method === 'GET') {
      const ctx = await resolveAuthContext(req, { requireMerchant: true });
      const items = await listFormattedTransactionsForMerchant(ctx.merchant!.id);
      sendOk(res, { items });
      return;
    }

    if (resource === 'support' && sub1 === 'tickets') {
      const ctx = await resolveAuthContext(req, { requireMerchant: true });
      if (method === 'GET') {
        const items = await listMerchantSupportTickets(ctx.merchant!.id, ctx.user?.id);
        sendOk(res, { items });
        return;
      }
      if (method === 'POST') {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const subject = String(body.subject || '').trim();
        const message = String(body.message || '').trim();
        if (subject.length < 2 || message.length < 3) {
          throw new ApiError(400, 'INVALID_TICKET', 'Indique o assunto e a mensagem do pedido de suporte.');
        }
        const ticket = await createMerchantSupportTicket({
          userId: ctx.user!.id,
          merchantId: ctx.merchant!.id,
          merchantName: ctx.merchant!.businessName,
          subject,
          message,
        });
        sendOk(res, { ticket }, 201);
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 3. DEVELOPER PORTAL & API KEYS (/api/v1/developer/*)
    // ------------------------------------------------------------------------
    if (resource === 'developer') {
      const ctx = await resolveAuthContext(req, { requireMerchant: true });

      if (sub1 === 'overview' && method === 'GET') {
        const overview = await getDeveloperOverview(ctx.merchant!.id);
        sendOk(res, {
          ...overview,
          catalogs: {
            apiKeyPermissions: ALL_API_KEY_PERMISSIONS,
            webhookEvents: WEBHOOK_EVENT_CATALOG,
            oauthScopes: OAUTH_SCOPES,
            integrationTypes: SUPPORTED_INTEGRATION_TYPES,
          },
        });
        return;
      }

      if (sub1 === 'keys') {
        if (!sub2 && method === 'GET') {
          const keys = await listMerchantApiKeys(ctx.merchant!.id);
          sendOk(res, { items: keys, availablePermissions: ALL_API_KEY_PERMISSIONS });
          return;
        }

        if (!sub2 && method === 'POST') {
          const input = parseBody(createApiKeySchema, req.body);
          const created = await createApiKeyForMerchant({
            merchant: ctx.merchant!,
            userId: ctx.user!.id,
            actorRole: ctx.user!.role,
            name: input.name,
            environment: input.environment,
            permissions: input.permissions,
            ipAddress: ip,
          });
          sendOk(res, created, 201);
          return;
        }

        if (sub2 && sub3 === 'rotate' && method === 'POST') {
          const rotated = await rotateMerchantApiKey({
            merchant: ctx.merchant!,
            keyId: sub2,
            userId: ctx.user!.id,
            actorRole: ctx.user!.role,
            ipAddress: ip,
          });
          sendOk(res, rotated, 200);
          return;
        }

        if (sub2 && sub3 === 'revoke' && method === 'POST') {
          const revoked = await revokeMerchantApiKey({
            merchantId: ctx.merchant!.id,
            keyId: sub2,
            actorUserId: ctx.user!.id,
            actorRole: ctx.user!.role,
            ipAddress: ip,
          });
          sendOk(res, { key: revoked }, 200);
          return;
        }
      }

      if (sub1 === 'audit-logs' && method === 'GET') {
        const logs = await listAuditLogs(ctx.merchant!.id, 80);
        sendOk(res, { items: logs });
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 4. PAYMENTS (/api/v1/payments & legacy alias /api/v1/charges)
    // ------------------------------------------------------------------------
    if (resource === 'payments' || resource === 'charges') {
      if (sub1 === 'by-reference' && sub2 && method === 'GET') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'payments:read',
          requireMerchant: true,
        });
        const payment = await findPaymentByReferenceOrProviderId({ reference: sub2 });
        if (!payment || payment.merchantId !== ctx.merchant!.id) {
          throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
        }
        const reconciled = await getPaymentById(ctx.merchant!.id, payment.id);
        sendOk(res, { payment: reconciled });
        return;
      }
      if (!sub1 && method === 'POST') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'payments:create',
          requireMerchant: true,
        });
        const input = parseBody(createPaymentSchema, req.body);
        const amountAoa = input.amountAoa ?? input.amount;
        const customerPhone = input.customerPhone ?? input.phone;
        if (!amountAoa) throw new ApiError(400, 'AMOUNT_REQUIRED', 'Informe amountAoa (mínimo obrigatório 2.500 AOA).');
        if (!customerPhone) {
          throw new ApiError(400, 'PHONE_REQUIRED', 'Informe customerPhone (9 dígitos angolanos).');
        }
        const methodCode: 'mcx_express' | 'bank_reference' =
          input.methodCode === 'bank_reference' ||
          input.method === 'reference' ||
          input.method === 'bank_reference'
            ? 'bank_reference'
            : 'mcx_express';
        const environment = resolveRequestedEnvironment(ctx, input.environment);
        const idempotencyKey = getHeader(req, 'idempotency-key') || undefined;

        const created = await createPayment({
          merchant: ctx.merchant!,
          environment,
          actorUserId: ctx.user?.id,
          amountAoa,
          methodCode,
          productName: input.productName,
          customerPhone,
          customerName: input.customerName,
          reference: input.reference,
          idempotencyKey,
          metadata: input.metadata,
          ipAddress: ip,
        });

        sendOk(res, created, created.replayedFromIdempotency ? 200 : 201);
        return;
      }

      if (!sub1 && method === 'GET') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'payments:read',
          requireMerchant: true,
        });
        const { page, limit, offset } = parsePagination(query);
        const envFilter =
          ctx.authType === 'api_key'
            ? ctx.environment
            : query.environment === 'live' || query.environment === 'test'
            ? query.environment
            : undefined;
        const result = await listPayments({
          merchantId: ctx.merchant!.id,
          environment: envFilter,
          status: query.status || undefined,
          offset,
          limit,
        });
        sendOk(res, { items: result.items }, 200, {
          page,
          limit,
          total: result.total,
        });
        return;
      }

      if (sub1 && !sub2 && method === 'GET') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'payments:read',
          requireMerchant: true,
        });
        const payment = await getPaymentById(ctx.merchant!.id, sub1);
        sendOk(res, { payment });
        return;
      }

      if (sub1 && sub2 === 'cancel' && method === 'POST') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'payments:cancel',
          requireMerchant: true,
        });
        const payment = await cancelPayment({
          merchantId: ctx.merchant!.id,
          paymentId: sub1,
          actorUserId: ctx.user?.id,
        });
        sendOk(res, { payment });
        return;
      }

      if (sub1 && sub2 === 'refund' && method === 'POST') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'payments:refund',
          requireMerchant: true,
        });
        const input = parseBody(refundPaymentSchema, req.body);
        const refunded = await refundPayment({
          merchantId: ctx.merchant!.id,
          paymentId: sub1,
          amountAoa: input.amountAoa,
          reason: input.reason,
          actorUserId: ctx.user?.id,
        });
        sendOk(res, refunded, 201);
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 5. CHECKOUTS (/api/v1/checkouts)
    // ------------------------------------------------------------------------
    if (resource === 'checkouts') {
      if (!sub1 && method === 'POST') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'checkouts:create',
          requireMerchant: true,
        });
        const input = parseBody(createCheckoutSchema, req.body);
        const environment = resolveRequestedEnvironment(ctx, input.environment);
        const checkout = await createCheckout({
          merchantId: ctx.merchant!.id,
          environment,
          actorUserId: ctx.user?.id,
          productName: input.productName,
          description: input.description,
          amountAoa: input.amountAoa,
          successUrl: input.successUrl,
          cancelUrl: input.cancelUrl,
          metadata: input.metadata,
        });
        sendOk(res, { checkout }, 201);
        return;
      }

      if (sub1 && method === 'GET') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'checkouts:read',
          requireMerchant: true,
        });
        const checkout = await getCheckoutById(ctx.merchant!.id, sub1);
        sendOk(res, { checkout });
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 6. PAYMENT LINKS (/api/v1/payment-links)
    // ------------------------------------------------------------------------
    if (resource === 'payment-links') {
      if (!sub1 && method === 'POST') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'payment_links:create',
          requireMerchant: true,
        });
        const input = parseBody(createPaymentLinkSchema, req.body);
        const environment = resolveRequestedEnvironment(ctx, input.environment);
        const link = await createPaymentLink({
          merchantId: ctx.merchant!.id,
          environment,
          actorUserId: ctx.user?.id,
          productName: input.productName,
          description: input.description,
          amountAoa: input.amountAoa,
          allowCustomAmount: input.allowCustomAmount,
          theme: input.theme,
          accentColor: input.accentColor,
          bannerUrl: input.bannerUrl,
          redirectUrl: input.redirectUrl,
        });
        sendOk(res, { paymentLink: link }, 201);
        return;
      }

      if (!sub1 && method === 'GET') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'payment_links:read',
          requireMerchant: true,
        });
        const items = await listPaymentLinks(ctx.merchant!.id);
        sendOk(res, { items });
        return;
      }

      if (sub1 === 'sync' && method === 'PUT') {
        const ctx = await resolveAuthContext(req, { requireMerchant: true });
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
          items?: Array<Record<string, unknown>>;
        };
        const saved = await syncMerchantPaymentLinks(ctx.merchant!, Array.isArray(body.items) ? body.items : []);
        sendOk(res, { items: saved });
        return;
      }

      if (sub1 && method === 'GET') {
        const ctx = await resolveAuthContext(req, {
          allowApiKey: true,
          allowOAuth: true,
          requiredPermission: 'payment_links:read',
          requireMerchant: true,
        });
        const paymentLink = await getPaymentLinkById(ctx.merchant!.id, sub1);
        sendOk(res, { paymentLink });
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 7. TRANSACTIONS & SETTLEMENTS (/api/v1/transactions, /api/v1/settlements)
    // ------------------------------------------------------------------------
    if (resource === 'transactions') {
      const ctx = await resolveAuthContext(req, {
        allowApiKey: true,
        allowOAuth: true,
        requiredPermission: 'transactions:read',
        requireMerchant: true,
      });

      if (!sub1 && method === 'GET') {
        const { page, limit, offset } = parsePagination(query);
        const result = await listTransactions({
          merchantId: ctx.merchant!.id,
          environment: ctx.authType === 'api_key' ? ctx.environment : undefined,
          offset,
          limit,
        });
        sendOk(res, { items: result.items }, 200, { page, limit, total: result.total });
        return;
      }

      if (sub1 && method === 'GET') {
        const transaction = await getTransactionById(ctx.merchant!.id, sub1);
        sendOk(res, { transaction });
        return;
      }
    }

    if (resource === 'settlements' && method === 'GET') {
      const ctx = await resolveAuthContext(req, {
        allowApiKey: true,
        allowOAuth: true,
        requiredPermission: 'reports:read',
        requireMerchant: true,
      });
      const summary = await getMerchantBalanceAndSettlements(ctx.merchant!.id);
      sendOk(res, summary);
      return;
    }

    // ------------------------------------------------------------------------
    // 8. WEBHOOKS (/api/v1/webhooks)
    // ------------------------------------------------------------------------
    if (resource === 'webhooks') {
      const ctx = await resolveAuthContext(req, {
        allowApiKey: true,
        allowOAuth: true,
        requiredPermission: 'webhooks:manage',
        requireMerchant: true,
      });

      if (!sub1 && method === 'GET') {
        const items = await listWebhookEndpoints(ctx.merchant!.id);
        sendOk(res, { items, eventCatalog: WEBHOOK_EVENT_CATALOG });
        return;
      }

      if (!sub1 && method === 'POST') {
        const input = parseBody(createWebhookSchema, req.body);
        const environment = resolveRequestedEnvironment(ctx, input.environment);
        const created = await createWebhookEndpoint({
          merchantId: ctx.merchant!.id,
          actorUserId: ctx.user?.id,
          environment,
          label: input.label,
          url: input.url,
          events: input.events,
          ipAddress: ip,
        });
        sendOk(res, created, 201);
        return;
      }

      if (sub1 === 'events' && method === 'GET') {
        const activity = await listWebhookEventsAndDeliveries(ctx.merchant!.id, 50);
        sendOk(res, activity);
        return;
      }

      if (sub1 && !sub2 && method === 'PATCH') {
        const input = parseBody(updateWebhookSchema, req.body);
        const endpoint = await updateWebhookEndpoint({
          merchantId: ctx.merchant!.id,
          endpointId: sub1,
          actorUserId: ctx.user?.id,
          patch: input,
        });
        sendOk(res, { endpoint });
        return;
      }

      if (sub1 && !sub2 && method === 'DELETE') {
        await deleteWebhookEndpoint({
          merchantId: ctx.merchant!.id,
          endpointId: sub1,
          actorUserId: ctx.user?.id,
        });
        sendOk(res, { deleted: true });
        return;
      }

      if (sub1 && sub2 === 'test' && method === 'POST') {
        const result = await testWebhookEndpoint({
          merchantId: ctx.merchant!.id,
          endpointId: sub1,
          actorUserId: ctx.user?.id,
        });
        sendOk(res, result);
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 9. INTEGRATIONS (/api/v1/integrations)
    // ------------------------------------------------------------------------
    if (resource === 'integrations') {
      const ctx = await resolveAuthContext(req, {
        allowApiKey: true,
        requiredPermission: 'integrations:manage',
        requireMerchant: true,
      });

      if (!sub1 && method === 'GET') {
        const items = await listIntegrations(ctx.merchant!.id);
        sendOk(res, { items, supportedTypes: SUPPORTED_INTEGRATION_TYPES });
        return;
      }

      if (!sub1 && method === 'POST') {
        const input = parseBody(createIntegrationSchema, req.body);
        const environment = resolveRequestedEnvironment(ctx, input.environment);
        const integration = await createIntegration({
          merchantId: ctx.merchant!.id,
          actorUserId: ctx.user?.id,
          type: input.type,
          name: input.name,
          environment,
          config: input.config,
        });
        sendOk(res, { integration }, 201);
        return;
      }

      if (sub1 && method === 'DELETE') {
        await deleteIntegration({
          merchantId: ctx.merchant!.id,
          integrationId: sub1,
          actorUserId: ctx.user?.id,
        });
        sendOk(res, { deleted: true });
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 10. OAUTH APPS MANAGEMENT (/api/v1/oauth/*)
    // ------------------------------------------------------------------------
    if (resource === 'oauth') {
      const ctx = await resolveAuthContext(req, { requireMerchant: true });

      if (sub1 === 'apps' && !sub2 && method === 'GET') {
        const apps = await listMerchantOAuthApps(ctx.merchant!.id);
        sendOk(res, { ...apps, availableScopes: OAUTH_SCOPES });
        return;
      }

      if (sub1 === 'clients' && !sub2 && method === 'POST') {
        const input = parseBody(createOAuthClientSchema, req.body);
        const created = await createOAuthClient({
          merchantId: ctx.merchant!.id,
          actorUserId: ctx.user!.id,
          name: input.name,
          redirectUris: input.redirectUris,
          scopes: input.scopes,
          isPublic: input.isPublic,
        });
        sendOk(res, created, 201);
        return;
      }

      if (sub1 === 'apps' && sub2 && sub3 === 'disconnect' && method === 'POST') {
        const resDisconnect = await disconnectOAuthApp({
          merchantId: ctx.merchant!.id,
          oauthClientId: sub2,
          actorUserId: ctx.user!.id,
        });
        sendOk(res, resDisconnect);
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 11. ADMIN PLATFORM OPERATIONS (/api/v1/admin/*)
    // ------------------------------------------------------------------------
    if (resource === 'admin') {
      const ctx = await resolveAuthContext(req, { requireAdmin: true });

      if (sub1 === 'overview' && method === 'GET') {
        const snapshot = await getAdminPlatformSnapshot();
        sendOk(res, snapshot);
        return;
      }

      if (sub1 === 'users' && !sub2 && method === 'GET') {
        const snapshot = await getAdminPlatformSnapshot();
        sendOk(res, { items: snapshot.users });
        return;
      }

      if (sub1 === 'users' && sub2 === 'password' && method === 'POST') {
        enforceRateLimit({
          scopeKey: `admin-pwd:${ctx.user!.id}:${ip}`,
          maxRequests: 25,
          windowMs: 10 * 60_000,
          ipAddress: ip,
        });
        const input = parseBody(adminUpdateUserPasswordSchema, req.body);
        const result = await adminUpdateUserPassword({
          actorUserId: ctx.user!.id,
          actorRole: ctx.user!.role,
          actorSessionId: ctx.sessionId,
          targetUserId: input.userId,
          targetMerchantId: input.merchantId,
          targetEmail: input.email,
          targetFullName: input.fullName,
          targetStaffRole: input.staffRole,
          currentPassword: input.currentPassword,
          newPassword: input.newPassword,
          requireCurrentPasswordForSelf: true,
          ipAddress: ip,
        });
        await appendPlatformSystemLog({
          level: 'security',
          source: 'admin',
          message: result.isSelf
            ? `Administrador atualizou a própria palavra-passe (${result.email})`
            : `Administrador atualizou a palavra-passe de ${result.email}`,
          detail: `Sessões revogadas: ${result.revokedSessions}`,
        });
        sendOk(res, result);
        return;
      }

      if (sub1 === 'me' && sub2 === 'password' && method === 'POST') {
        enforceRateLimit({
          scopeKey: `admin-own-pwd:${ctx.user!.id}:${ip}`,
          maxRequests: 15,
          windowMs: 10 * 60_000,
          ipAddress: ip,
        });
        const input = parseBody(adminUpdateOwnPasswordSchema, req.body);
        const result = await adminUpdateUserPassword({
          actorUserId: ctx.user!.id,
          actorRole: ctx.user!.role,
          actorSessionId: ctx.sessionId,
          targetUserId: ctx.user!.id,
          currentPassword: input.currentPassword,
          newPassword: input.newPassword,
          requireCurrentPasswordForSelf: true,
          ipAddress: ip,
        });
        await appendPlatformSystemLog({
          level: 'security',
          source: 'admin',
          message: `Administrador atualizou a própria palavra-passe (${result.email})`,
          detail: `Outras sessões revogadas: ${result.revokedSessions}`,
        });
        sendOk(res, result);
        return;
      }

      if (sub1 === 'merchants' && !sub2 && method === 'GET') {
        const items = await adminListMerchantsFormatted();
        sendOk(res, { items });
        return;
      }

      if (sub1 === 'merchants' && !sub2 && method === 'POST') {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const businessName = String(body.businessName || '').trim();
        const email = String(body.email || '').trim();
        if (!businessName || !email) {
          throw new ApiError(400, 'INVALID_MERCHANT', 'Nome da loja e e-mail são obrigatórios.');
        }
        const items = await adminCreateMerchantRecord({
          businessName,
          email,
          biNumber: body.biNumber ? String(body.biNumber) : undefined,
          iban: body.iban ? String(body.iban) : undefined,
          expressPhone: body.expressPhone ? String(body.expressPhone) : undefined,
          province: body.province ? String(body.province) : undefined,
          bankName: body.bankName ? String(body.bankName) : undefined,
          status: body.status ? String(body.status) : 'Ativo',
          actorUserId: ctx.user!.id,
        });
        sendOk(res, { items }, 201);
        return;
      }

      if (sub1 === 'merchants' && sub2 && !sub3 && method === 'PATCH') {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const items = await adminUpdateMerchantRecord(sub2, body, ctx.user!.id);
        sendOk(res, { items });
        return;
      }

      if (sub1 === 'merchants' && sub2 && !sub3 && method === 'DELETE') {
        const items = await adminDeleteMerchantRecord(sub2, ctx.user!.id);
        sendOk(res, { items });
        return;
      }

      if (sub1 === 'merchants' && sub2 && sub3 === 'status' && method === 'PATCH') {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const items = await adminUpdateMerchantRecord(
          sub2,
          { status: String(body.status || 'Ativo'), banReason: body.banReason ? String(body.banReason) : undefined },
          ctx.user!.id,
        );
        sendOk(res, { items });
        return;
      }

      if (sub1 === 'merchants' && sub2 && sub3 === 'approval' && method === 'PATCH') {
        const input = parseBody(adminApprovalSchema, req.body);
        const updated = await adminUpdateMerchantApproval({
          merchantId: sub2,
          approvalStatus: input.approvalStatus,
          livePaymentsEnabled: input.livePaymentsEnabled,
          reason: input.reason,
          actorUserId: ctx.user!.id,
          actorRole: ctx.user!.role,
        });
        sendOk(res, { merchant: updated });
        return;
      }

      if (sub1 === 'api-keys' && !sub2 && method === 'GET') {
        const snapshot = await getAdminPlatformSnapshot();
        sendOk(res, { items: snapshot.apiKeys });
        return;
      }

      if (sub1 === 'api-keys' && sub2 && sub3 === 'revoke' && method === 'POST') {
        const revoked = await revokeMerchantApiKey({
          merchantId: ctx.merchant?.id || 'admin',
          keyId: sub2,
          actorUserId: ctx.user!.id,
          actorRole: ctx.user!.role,
          isAdminOverride: true,
          ipAddress: ip,
        });
        sendOk(res, { key: revoked });
        return;
      }

      if (sub1 === 'payments' && method === 'GET') {
        const snapshot = await getAdminPlatformSnapshot();
        sendOk(res, { items: snapshot.payments, refunds: snapshot.refunds });
        return;
      }

      if (sub1 === 'transactions' && !sub2 && method === 'GET') {
        const items = await listAllFormattedTransactionsForAdmin();
        sendOk(res, { items });
        return;
      }

      if (sub1 === 'transactions' && sub2 && sub3 === 'status' && method === 'PATCH') {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const items = await adminUpdatePaymentStatus(sub2, String(body.status || 'Liquidado'), ctx.user!.id);
        sendOk(res, { items });
        return;
      }

      if (sub1 === 'settings') {
        if (method === 'GET') {
          const settings = await getPlatformSystemSettings();
          sendOk(res, { settings });
          return;
        }
        if (method === 'PUT') {
          const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
          const settings = await savePlatformSystemSettings(body, ctx.user!.id);
          sendOk(res, { settings });
          return;
        }
      }

      if (sub1 === 'cms') {
        if (method === 'GET') {
          const content = await getPlatformSiteContent();
          sendOk(res, { content });
          return;
        }
        if (method === 'PUT') {
          const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
          const content = await savePlatformSiteContent(body, ctx.user!.id);
          sendOk(res, { content });
          return;
        }
        if (method === 'DELETE') {
          const content = await resetPlatformSiteContent(ctx.user!.id);
          sendOk(res, { content });
          return;
        }
      }

      if (sub1 === 'announcements') {
        if (method === 'GET') {
          const items = await listPlatformAnnouncements();
          sendOk(res, { items });
          return;
        }
        if (method === 'PUT') {
          const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
            items?: Array<Record<string, unknown>>;
          };
          const items = await savePlatformAnnouncements(Array.isArray(body.items) ? body.items : [], ctx.user!.id);
          sendOk(res, { items });
          return;
        }
      }

      if (sub1 === 'staff') {
        if (method === 'GET') {
          const items = await listPlatformAdminStaff();
          sendOk(res, { items });
          return;
        }
        if (method === 'PUT') {
          const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
            items?: Array<Record<string, unknown>>;
          };
          const items = await savePlatformAdminStaff(Array.isArray(body.items) ? body.items : [], ctx.user!.id);
          sendOk(res, { items });
          return;
        }
      }

      if (sub1 === 'tickets') {
        if (!sub2 && method === 'GET') {
          const items = await listAllAdminSupportTickets();
          sendOk(res, { items });
          return;
        }
        if (sub2 && method === 'PATCH') {
          const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
          const rawStatus = String(body.status || 'Respondido');
          const status =
            rawStatus === 'Resolvido' || rawStatus === 'Respondido' || rawStatus === 'Em análise'
              ? rawStatus
              : 'Respondido';
          const items = await updateAdminSupportTicketStatus(sub2, status, ctx.user!.id);
          sendOk(res, { items });
          return;
        }
      }

      if (sub1 === 'logs') {
        if (method === 'GET') {
          const items = await listPlatformSystemLogs(150);
          sendOk(res, { items });
          return;
        }
        if (method === 'POST') {
          const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
          const entry = await appendPlatformSystemLog({
            level: (['info', 'warning', 'error', 'security'].includes(String(body.level))
              ? String(body.level)
              : 'info') as 'info' | 'warning' | 'error' | 'security',
            source: (['gateway', 'webhook', 'auth', 'admin', 'api', 'system'].includes(String(body.source))
              ? String(body.source)
              : 'admin') as 'gateway' | 'webhook' | 'auth' | 'admin' | 'api' | 'system',
            message: String(body.message || 'Evento registado'),
            detail: body.detail ? String(body.detail) : undefined,
          });
          sendOk(res, { log: entry }, 201);
          return;
        }
        if (method === 'PUT') {
          const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
            items?: Array<Record<string, unknown>>;
          };
          const items = await savePlatformSystemLogs(Array.isArray(body.items) ? body.items : []);
          sendOk(res, { items });
          return;
        }
      }

      if (sub1 === 'analytics') {
        if (!sub2 && method === 'GET') {
          const pageViews = await getPlatformPageViews();
          sendOk(res, { pageViews });
          return;
        }
        if (sub2 === 'reset' && method === 'POST') {
          const pageViews = await resetPlatformPageViews();
          sendOk(res, { pageViews });
          return;
        }
      }

      if (sub1 === 'purge' && method === 'POST') {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
          confirm?: string;
          tables?: string[];
        };
        if (body.confirm !== 'LIMPAR_DADOS') {
          throw new ApiError(400, 'CONFIRM_REQUIRED', 'Confirmação LIMPAR_DADOS obrigatória.');
        }
        const requestedTables = Array.isArray(body.tables) ? body.tables : [];
        const protectedSet = new Set<string>(PROTECTED_SENSITIVE_TABLES);
        const safeSet = new Set<string>(SAFE_PURGEABLE_TABLES);
        const blocked = requestedTables.filter((table) => protectedSet.has(table) || !safeSet.has(table));
        if (blocked.length > 0) {
          throw new ApiError(
            403,
            'PROTECTED_TABLE_BLOCKED',
            `Bloqueado: tabelas sensíveis protegidas não podem ser eliminadas (${blocked.join(', ')}).`,
          );
        }
        const resPurge = await purgeOperationalTables(requestedTables, ctx.user!.id);
        sendOk(res, resPurge);
        return;
      }

      if (sub1 === 'emails') {
        if (sub2 === 'status' && method === 'GET') {
          const env = getEnvConfig();
          sendOk(res, {
            provider: isResendConfigured() ? 'resend' : 'disabled',
            configured: isResendConfigured(),
            fromEmail: env.resendFromEmail,
            replyTo: env.resendReplyTo,
          });
          return;
        }

        if (sub2 === 'test' && method === 'POST') {
          enforceRateLimit({
            scopeKey: `admin-email-test:${ctx.user!.id}:${ip}`,
            maxRequests: 10,
            windowMs: 10 * 60_000,
            ipAddress: ip,
          });
          const input = parseBody(adminTestEmailSchema, req.body ?? {});
          const targetEmail = (input.to || ctx.user!.email).trim().toLowerCase();
          const result = await sendResendTestEmail({
            to: targetEmail,
            actorUserId: ctx.user!.id,
          });
          if (!result.sent) {
            throw new ApiError(
              result.skipped ? 503 : 502,
              result.skipped ? 'EMAIL_NOT_CONFIGURED' : 'EMAIL_SEND_FAILED',
              result.error || 'Serviço de e-mail externo desativado nesta instância.',
            );
          }
          await appendPlatformSystemLog({
            level: 'info',
            source: 'admin',
            message: `E-mail de teste enviado para ${targetEmail}`,
            detail: `Email ID: ${result.emailId ?? 'n/a'}`,
          });
          sendOk(res, { ...result, to: targetEmail });
          return;
        }

        if (sub2 === 'broadcast' && method === 'POST') {
          enforceRateLimit({
            scopeKey: `admin-email-broadcast:${ctx.user!.id}:${ip}`,
            maxRequests: 10,
            windowMs: 15 * 60_000,
            ipAddress: ip,
          });
          const input = parseBody(adminEmailBroadcastSchema, req.body);
          if (!isResendConfigured()) {
            throw new ApiError(
              503,
              'EMAIL_NOT_CONFIGURED',
              'O envio de e-mails externos está desativado nesta instância do Google AI Studio.',
            );
          }

          let recipients: Array<{ email: string; name: string; merchantId?: string }> = [];
          if (input.recipientEmails && input.recipientEmails.length > 0) {
            recipients = input.recipientEmails.map((em) => ({
              email: em.trim().toLowerCase(),
              name: em.split('@')[0],
            }));
          } else {
            const allMerchants = await repo.listMerchants();
            const filtered = allMerchants.filter((m) => {
              if (!m.contactEmail) return false;
              if (input.target === 'active') return m.approvalStatus === 'approved';
              if (input.target === 'pending_kyc') return m.approvalStatus === 'pending_review';
              return true;
            });
            const seen = new Set<string>();
            for (const m of filtered) {
              const em = m.contactEmail.trim().toLowerCase();
              if (!seen.has(em)) {
                seen.add(em);
                recipients.push({ email: em, name: m.businessName, merchantId: m.id });
              }
            }
          }

          if (recipients.length === 0) {
            throw new ApiError(
              400,
              'NO_RECIPIENTS',
              'Nenhum destinatário encontrado para o público selecionado.',
            );
          }

          const broadcastId = input.broadcastId || `bc_${Date.now()}`;
          const summary = await sendAnnouncementBroadcastEmail({
            broadcastId,
            title: input.title,
            message: input.message,
            ctaLabel: input.ctaLabel,
            ctaUrl: input.ctaUrl,
            recipients,
            actorUserId: ctx.user!.id,
          });

          await appendPlatformSystemLog({
            level: summary.failedCount > 0 ? 'warning' : 'info',
            source: 'admin',
            message: `Comunicado por e-mail "${input.title}": ${summary.sentCount}/${summary.totalRecipients} enviados via Resend`,
            detail: summary.emailIds.length > 0 ? `IDs: ${summary.emailIds.slice(0, 3).join(', ')}` : undefined,
          });

          sendOk(res, { broadcastId, ...summary });
          return;
        }
      }

      if (sub1 === 'apigrade') {
        if (sub2 === 'overview' && method === 'GET') {
          sendOk(res, await getAdminApiGradeOverview());
          return;
        }
        if (sub2 === 'connect' && method === 'POST') {
          const idem = getHeader(req, 'idempotency-key');
          sendOk(
            res,
            await registerOrSyncApiGradeConnection({
              actorUserId: ctx.user!.id,
              actorRole: ctx.user!.role,
              ipAddress: ip,
              idempotencyKey: idem,
            }),
          );
          return;
        }
        if (sub2 === 'health-check' && method === 'POST') {
          sendOk(
            res,
            await runApiGradeHealthCheck({
              actorUserId: ctx.user!.id,
              actorRole: ctx.user!.role,
              ipAddress: ip,
            }),
          );
          return;
        }
        if (sub2 === 'sync-catalog' && method === 'POST') {
          const idem = getHeader(req, 'idempotency-key');
          sendOk(
            res,
            await registerOrSyncApiGradeConnection({
              actorUserId: ctx.user!.id,
              actorRole: ctx.user!.role,
              ipAddress: ip,
              idempotencyKey: idem || `ag_cat_${Math.floor(Date.now() / 60_000)}`,
            }),
          );
          return;
        }
        if (sub2 === 'credentials' && sub3 === 'rotate' && method === 'POST') {
          sendOk(
            res,
            await rotateApiGradeCredentialState({
              actorUserId: ctx.user!.id,
              ipAddress: ip,
            }),
          );
          return;
        }
        if (sub2 === 'credentials' && sub3 === 'revoke' && method === 'POST') {
          sendOk(
            res,
            await revokeApiGradeCredentialState({
              actorUserId: ctx.user!.id,
              ipAddress: ip,
            }),
          );
          return;
        }
        if (sub2 === 'integrations' && !sub3 && method === 'GET') {
          const overview = await getAdminApiGradeOverview();
          const q = (query.q || '').trim().toLowerCase();
          const items = q
            ? overview.integrations.filter(
                (i) =>
                  i.name.toLowerCase().includes(q) ||
                  i.merchantId.toLowerCase().includes(q) ||
                  i.providerSlug.toLowerCase().includes(q) ||
                  i.endpointUrl.toLowerCase().includes(q),
              )
            : overview.integrations;
          sendOk(res, { items, metrics: overview.metrics });
          return;
        }
        if (sub2 === 'integrations' && sub3 && segments[4] === 'status' && method === 'PATCH') {
          const body = parseBody(
            z.object({ status: z.enum(['suspended', 'active', 'awaiting_connection']) }),
            req.body,
          );
          sendOk(
            res,
            await adminSetIntegrationStatus({
              integrationId: sub3,
              status: body.status,
              actorUserId: ctx.user!.id,
              ipAddress: ip,
            }),
          );
          return;
        }
        if (sub2 === 'deliveries' && !sub3 && method === 'GET') {
          const overview = await getAdminApiGradeOverview();
          const statusFilter = (query.status || '').trim();
          const items = statusFilter
            ? overview.deliveries.filter((d) => d.status === statusFilter)
            : overview.deliveries;
          sendOk(res, { items, metrics: overview.metrics });
          return;
        }
        if (sub2 === 'deliveries' && sub3 && segments[4] === 'retry' && method === 'POST') {
          sendOk(
            res,
            await replayApiGradeDelivery({
              deliveryId: sub3,
              actorUserId: ctx.user!.id,
              ipAddress: ip,
            }),
          );
          return;
        }
        if (sub2 === 'queue' && sub3 === 'process' && method === 'POST') {
          sendOk(res, await processApiGradeRetryQueue());
          return;
        }
        if (sub2 === 'audit-logs' && method === 'GET') {
          const overview = await getAdminApiGradeOverview();
          sendOk(res, { items: overview.auditLogs });
          return;
        }
      }

      if (sub1 === 'audit-logs' && method === 'GET') {
        const logs = await listAuditLogs(undefined, 150);
        sendOk(res, { items: logs });
        return;
      }
    }

    // ========================================================================
    // Merchant PAGUEI! Connect (ApiGrade) Routes: /api/v1/apigrade/*
    // ========================================================================
    if (resource === 'apigrade') {
      const ctx = await resolveAuthContext(req, { requireMerchant: true });
      const merchantId = ctx.merchant!.id;

      if (sub1 === 'status' && method === 'GET') {
        sendOk(res, await getMerchantApiGradeStatus(merchantId));
        return;
      }

      if (sub1 === 'integrations' && !sub2 && method === 'GET') {
        sendOk(res, { items: await listMerchantApiGradeIntegrations(merchantId) });
        return;
      }

      if (sub1 === 'integrations' && !sub2 && method === 'POST') {
        const input = parseBody(
          z.object({
            name: z.string().min(2).max(100),
            description: z.string().max(300).optional(),
            providerSlug: z.string().max(48).optional(),
            environment: z.enum(['test', 'live']).optional(),
            endpointUrl: z.string().url().max(500),
            events: z.array(z.string()).min(1).max(25),
            externalCredential: z.string().max(512).optional(),
          }),
          req.body,
        );
        const created = await createMerchantApiGradeIntegration({
          merchantId,
          actorUserId: ctx.user?.id,
          ipAddress: ip,
          ...input,
        });
        sendOk(res, created, 201);
        return;
      }

      if (sub1 === 'integrations' && sub2 && !sub3 && method === 'PATCH') {
        const input = parseBody(
          z.object({
            name: z.string().min(2).max(100).optional(),
            description: z.string().max(300).optional(),
            endpointUrl: z.string().url().max(500).optional(),
            events: z.array(z.string()).min(1).max(25).optional(),
            active: z.boolean().optional(),
            externalCredential: z.string().max(512).optional(),
          }),
          req.body,
        );
        sendOk(
          res,
          await updateMerchantApiGradeIntegration({
            merchantId,
            integrationId: sub2,
            actorUserId: ctx.user?.id,
            patch: input,
            ipAddress: ip,
          }),
        );
        return;
      }

      if (sub1 === 'integrations' && sub2 && !sub3 && method === 'DELETE') {
        sendOk(
          res,
          await deleteMerchantApiGradeIntegration({
            merchantId,
            integrationId: sub2,
            actorUserId: ctx.user?.id,
            ipAddress: ip,
          }),
        );
        return;
      }

      if (sub1 === 'integrations' && sub2 && sub3 === 'test' && method === 'POST') {
        sendOk(
          res,
          await testMerchantApiGradeIntegration({
            merchantId,
            integrationId: sub2,
            actorUserId: ctx.user?.id,
            ipAddress: ip,
          }),
        );
        return;
      }

      if (sub1 === 'events' && !sub2 && method === 'GET') {
        sendOk(res, { items: await listMerchantDeliveries(merchantId, 50) });
        return;
      }

      if (sub1 === 'settings' && method === 'GET') {
        sendOk(res, await getIntegrationSettings(merchantId));
        return;
      }

      if (sub1 === 'settings' && method === 'PATCH') {
        const input = parseBody(
          z.object({
            autoRetryEnabled: z.boolean().optional(),
            maxRetries: z.number().int().min(1).max(10).optional(),
            backoffBaseSeconds: z.number().int().min(5).max(600).optional(),
            retentionDays: z.number().int().min(7).max(365).optional(),
            authorizedEndpoints: z.array(z.string().url()).max(20).optional(),
          }),
          req.body,
        );
        sendOk(
          res,
          await updateIntegrationSettings({
            merchantId,
            actorUserId: ctx.user?.id,
            patch: input,
          }),
        );
        return;
      }
    }

    throw new ApiError(
      404,
      'ENDPOINT_NOT_FOUND',
      `Endpoint não encontrado: ${method} /api/v1/${segments.join('/')}`,
    );
  } catch (err) {
    sendError(res, err);
  }
}
