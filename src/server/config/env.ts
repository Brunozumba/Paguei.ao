import crypto from 'node:crypto';

// Ephemeral in-memory fallbacks used only in local dev/testing when no runtime secrets exist.
const ephemeralFallbackSecrets = {
  session: crypto.randomBytes(32).toString('hex'),
  pepper: crypto.randomBytes(32).toString('hex'),
  encryption: crypto.randomBytes(32).toString('hex'),
  oauth: crypto.randomBytes(32).toString('hex'),
  webhook: crypto.randomBytes(32).toString('hex'),
};

function deriveScopedSecret(purpose: string, fallback: string): string {
  const masterSeed = (
    process.env.SESSION_SECRET ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.PAYMENT_PROVIDER_WEBHOOK_SECRET ||
    process.env.PAGUEI_WEBHOOK_SECRET ||
    process.env.PAYMENT_WEBHOOK_SECRET ||
    ''
  ).trim();

  if (!masterSeed) return fallback;
  return crypto
    .createHmac('sha256', masterSeed)
    .update(`paguei:v1:${purpose}`)
    .digest('hex');
}

export function resolveDatabaseUrl(): string {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.NEON_DATABASE_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.DIRECT_URL ||
    process.env.POSTGRES_URL_NON_POOLING ||
    ''
  ).trim();
}

export function resolveDirectDatabaseUrl(): string {
  return (
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.DIRECT_URL ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.NEON_DATABASE_URL ||
    ''
  ).trim();
}

export function getEnvConfig() {
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    // Minimal Google AI Studio + Neon setup: only DATABASE_URL is strictly required to boot.
    // DIRECT_URL falls back automatically to DATABASE_URL, scoped crypto secrets derive
    // from SESSION_SECRET (or DATABASE_URL), and payment keys stay optional until added.
    const required: Array<[string, string]> = [
      ['DATABASE_URL', resolveDatabaseUrl()],
    ];
    const missing = required.filter(([, value]) => !value.trim()).map(([name]) => name);
    if (missing.length > 0) {
      throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
    }
  }
  const appUrl = (
    process.env.APP_URL ||
    process.env.BETTER_AUTH_URL ||
    'https://paguei.ao'
  )
    .trim()
    .replace(/\/+$/, '');
  const apiBaseUrl = (process.env.API_BASE_URL || `${appUrl}/api/v1`).trim().replace(/\/+$/, '');

  return {
    isProd,
    appUrl,
    apiBaseUrl,
    databaseUrl: resolveDatabaseUrl(),
    directUrl: resolveDirectDatabaseUrl(),
    sessionSecret:
      (process.env.SESSION_SECRET || process.env.AUTH_SESSION_SECRET || '').trim() ||
      deriveScopedSecret('session', ephemeralFallbackSecrets.session),
    apiKeyPepper:
      (process.env.API_KEY_PEPPER || '').trim() ||
      deriveScopedSecret('api_key_pepper', ephemeralFallbackSecrets.pepper),
    encryptionKey:
      (process.env.ENCRYPTION_KEY || process.env.WEBHOOK_ENCRYPTION_KEY || '').trim() ||
      deriveScopedSecret('encryption', ephemeralFallbackSecrets.encryption),
    oauthTokenSecret:
      (process.env.OAUTH_TOKEN_SECRET || process.env.OAUTH_JWT_SECRET || '').trim() ||
      deriveScopedSecret('oauth', ephemeralFallbackSecrets.oauth),
    webhookSigningSecret:
      (process.env.WEBHOOK_SIGNING_SECRET || process.env.PAGUEI_WEBHOOK_SECRET || '').trim() ||
      deriveScopedSecret('webhook', ephemeralFallbackSecrets.webhook),
    paymentProviderCode: (process.env.PAYMENT_PROVIDER_CODE || 'custom_http').trim().toLowerCase(),
    paymentProviderFallbackCode: (process.env.PAYMENT_PROVIDER_FALLBACK_CODE || '').trim().toLowerCase(),
    paymentProviderApiKey: (process.env.PAYMENT_PROVIDER_API_KEY || '').trim(),
    paymentProviderBaseUrl: (process.env.PAYMENT_PROVIDER_BASE_URL || '').trim().replace(/\/+$/, ''),
    paymentProviderCreatePath: (process.env.PAYMENT_PROVIDER_CREATE_PATH || '').trim(),
    paymentProviderStatusPath: (process.env.PAYMENT_PROVIDER_STATUS_PATH || '').trim(),
    paymentProviderAuthHeader: (process.env.PAYMENT_PROVIDER_AUTH_HEADER || 'Authorization').trim(),
    paymentProviderAuthScheme: (process.env.PAYMENT_PROVIDER_AUTH_SCHEME || 'Bearer').trim(),
    paymentProviderWebhookSecret: (process.env.PAYMENT_PROVIDER_WEBHOOK_SECRET || process.env.PAGUEI_WEBHOOK_SECRET || '').trim(),
    paymentProviderTimeoutMs: Math.min(60000, Math.max(3000, Number(process.env.PAYMENT_PROVIDER_TIMEOUT_MS || 20000) || 20000)),
    iziPayBaseUrl: (process.env.IZIPAY_BASE_URL || 'https://pay.izipay.ao').trim().replace(/\/+$/, ''),
    iziPayClientId: (process.env.IZIPAY_CLIENT_ID || '').trim(),
    iziPayClientSecret: (process.env.IZIPAY_CLIENT_SECRET || '').trim(),
    iziPayScope: (process.env.IZIPAY_SCOPE || 'izi-api').trim(),
    iziPayWebhookSecret: (process.env.IZIPAY_WEBHOOK_SECRET || process.env.PAYMENT_PROVIDER_WEBHOOK_SECRET || '').trim(),
    iziPayWebhookAccessKey: (process.env.IZIPAY_WEBHOOK_ACCESS_KEY || '').trim(),
    iziPaySandboxBaseUrl: (process.env.IZIPAY_SANDBOX_BASE_URL || 'https://pay-sandbox.izipay.ao').trim().replace(/\/+$/, ''),
    iziPaySandboxClientId: (process.env.IZIPAY_SANDBOX_CLIENT_ID || '').trim(),
    iziPaySandboxClientSecret: (process.env.IZIPAY_SANDBOX_CLIENT_SECRET || '').trim(),
    iziPaySandboxScope: (process.env.IZIPAY_SANDBOX_SCOPE || 'izi-api').trim(),
    iziPaySandboxWebhookSecret: (process.env.IZIPAY_SANDBOX_WEBHOOK_SECRET || '').trim(),
    iziPaySandboxWebhookAccessKey: (process.env.IZIPAY_SANDBOX_WEBHOOK_ACCESS_KEY || '').trim(),
    appyPayBaseUrl: (process.env.APPYPAY_BASE_URL || 'https://gwy-api.appypay.co.ao').trim().replace(/\/+$/, ''),
    appyPayTokenUrl: (process.env.APPYPAY_TOKEN_URL || '').trim(),
    appyPayResourceId: (process.env.APPYPAY_RESOURCE_ID || '').trim(),
    appyPayClientId: (process.env.APPYPAY_CLIENT_ID || '').trim(),
    appyPayClientSecret: (process.env.APPYPAY_CLIENT_SECRET || '').trim(),
    appyPayGpoApiKey: (process.env.APPYPAY_GPO_API_KEY || '').trim(),
    appyPayRefApiKey: (process.env.APPYPAY_REF_API_KEY || '').trim(),
    appyPayWebhookUsername: (process.env.APPYPAY_WEBHOOK_USERNAME || '').trim(),
    appyPayWebhookPassword: (process.env.APPYPAY_WEBHOOK_PASSWORD || '').trim(),
    appyPaySandboxBaseUrl: (process.env.APPYPAY_SANDBOX_BASE_URL || 'https://gwy-api-tst.appypay.co.ao').trim().replace(/\/+$/, ''),
    appyPaySandboxTokenUrl: (process.env.APPYPAY_SANDBOX_TOKEN_URL || 'https://login.microsoftonline.com/appypaydev.onmicrosoft.com/oauth2/token').trim(),
    appyPaySandboxResourceId: (process.env.APPYPAY_SANDBOX_RESOURCE_ID || '2aed7612-de64-46b5-9e59-1f48f8902d14').trim(),
    appyPaySandboxClientId: (process.env.APPYPAY_SANDBOX_CLIENT_ID || '').trim(),
    appyPaySandboxClientSecret: (process.env.APPYPAY_SANDBOX_CLIENT_SECRET || '').trim(),
    appyPaySandboxGpoApiKey: (process.env.APPYPAY_SANDBOX_GPO_API_KEY || '').trim(),
    appyPaySandboxRefApiKey: (process.env.APPYPAY_SANDBOX_REF_API_KEY || '').trim(),
    appyPaySandboxWebhookUsername: (process.env.APPYPAY_SANDBOX_WEBHOOK_USERNAME || '').trim(),
    appyPaySandboxWebhookPassword: (process.env.APPYPAY_SANDBOX_WEBHOOK_PASSWORD || '').trim(),
    resendApiKey: (process.env.RESEND_API_KEY || '').trim(),
    resendFromEmail: (
      process.env.RESEND_FROM_EMAIL || 'PAGUEI! <onboarding@resend.dev>'
    ).trim(),
    resendReplyTo: (process.env.RESEND_REPLY_TO || 'suporte@paguei.ao').trim(),
    authorizedDomains: (process.env.AUTHORIZED_DOMAINS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    adminBootstrapEmail: (
      process.env.ADMIN_BOOTSTRAP_EMAIL ||
      process.env.PAGUEI_ADMIN_BOOTSTRAP_EMAIL ||
      process.env.ADMIN_EMAIL ||
      ''
    )
      .trim()
      .toLowerCase(),
    adminBootstrapPasscode: (
      process.env.ADMIN_BOOTSTRAP_PASSCODE ||
      process.env.ADMIN_BOOTSTRAP_PASSWORD ||
      process.env.ADMIN_PASSWORD ||
      ''
    ).trim(),
    betterAuthSecret: (process.env.BETTER_AUTH_SECRET || '').trim(),
    betterAuthUrl: (process.env.BETTER_AUTH_URL || '').trim().replace(/\/+$/, ''),
  };
}
