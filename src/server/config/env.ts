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
    process.env.MOMENU_API_KEY_WEBHOOK_SECRET ||
    process.env.MOMENU_WEBHOOK_SECRET ||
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
  const requiresProductionSecrets = process.env.VERCEL_ENV
    ? process.env.VERCEL_ENV === 'production'
    : isProd;
  if (requiresProductionSecrets) {
    const required: Array<[string, string]> = [
      ['DATABASE_URL', resolveDatabaseUrl()],
      [
        'DIRECT_URL (or DATABASE_URL_UNPOOLED)',
        process.env.DATABASE_URL_UNPOOLED || process.env.DIRECT_URL || process.env.POSTGRES_URL_NON_POOLING || '',
      ],
      ['SESSION_SECRET', process.env.SESSION_SECRET || process.env.AUTH_SESSION_SECRET || ''],
      ['API_KEY_PEPPER', process.env.API_KEY_PEPPER || ''],
      ['ENCRYPTION_KEY', process.env.ENCRYPTION_KEY || process.env.WEBHOOK_ENCRYPTION_KEY || ''],
      ['OAUTH_TOKEN_SECRET', process.env.OAUTH_TOKEN_SECRET || process.env.OAUTH_JWT_SECRET || ''],
      ['WEBHOOK_SIGNING_SECRET', process.env.WEBHOOK_SIGNING_SECRET || process.env.PAGUEI_WEBHOOK_SECRET || ''],
      ['MOMENU_API_KEY', process.env.MOMENU_API_KEY || process.env.PAYMENT_GATEWAY_API_KEY || ''],
      ['MOMENU_WEBHOOK_SECRET', process.env.MOMENU_API_KEY_WEBHOOK_SECRET || process.env.MOMENU_WEBHOOK_SECRET || process.env.PAYMENT_WEBHOOK_SECRET || ''],
      ['RESEND_API_KEY', process.env.RESEND_API_KEY || ''],
      ['RESEND_FROM_EMAIL', process.env.RESEND_FROM_EMAIL || ''],
    ];
    const missing = required.filter(([, value]) => !value.trim()).map(([name]) => name);
    if (missing.length > 0) {
      throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
    }
  }
  const appUrl = (
    process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '') ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
    'https://pagueiao.vercel.app'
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
    momenuApiKey: (process.env.MOMENU_API_KEY || process.env.PAYMENT_GATEWAY_API_KEY || '').trim(),
    momenuApiBaseUrl: (
      process.env.MOMENU_API_BASE_URL ||
      process.env.MOMENU_BASE_URL ||
      'https://api.momenu.online'
    )
      .trim()
      .replace(/\/+$/, ''),
    momenuWebhookSecret: (
      process.env.MOMENU_API_KEY_WEBHOOK_SECRET ||
      process.env.MOMENU_WEBHOOK_SECRET ||
      process.env.PAYMENT_WEBHOOK_SECRET ||
      ''
    ).trim(),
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
      process.env.VITE_ADMIN_EMAIL ||
      ''
    )
      .trim()
      .toLowerCase(),
    adminBootstrapPasscode: (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim(),
    betterAuthSecret: (process.env.BETTER_AUTH_SECRET || '').trim(),
    betterAuthUrl: (process.env.BETTER_AUTH_URL || '').trim().replace(/\/+$/, ''),
  };
}
