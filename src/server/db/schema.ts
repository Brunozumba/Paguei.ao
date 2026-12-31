import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ============================================================================
// PAGUEI! — Relational Multitenant Schema for Neon PostgreSQL (Drizzle ORM)
// All 38 core tables with PKs, FKs, indexes, constraints, and timestamps.
// ============================================================================

// 1. users
export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull().default('merchant'), // super_admin | admin | operator | support | merchant | developer | team_member
    status: text('status').notNull().default('active'), // active | suspended | banned
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_email_unique_idx').on(t.email)],
);

// 2. user_profiles
export const userProfiles = pgTable(
  'user_profiles',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    avatarUrl: text('avatar_url'),
    biNumber: text('bi_number'),
    province: text('province').notNull().default('Luanda'),
    locale: text('locale').notNull().default('pt-AO'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('user_profiles_user_id_unique_idx').on(t.userId)],
);

// 3. sessions
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    activeMerchantId: text('active_merchant_id'),
    tokenHash: text('token_hash').notNull(),
    refreshTokenHash: text('refresh_token_hash').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_unique_idx').on(t.tokenHash),
    index('sessions_user_id_idx').on(t.userId),
  ],
);

// 4. email_verifications
export const emailVerifications = pgTable(
  'email_verifications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('email_verifications_token_hash_idx').on(t.tokenHash),
    index('email_verifications_user_id_idx').on(t.userId),
  ],
);

// 5. password_resets
export const passwordResets = pgTable(
  'password_resets',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('password_resets_token_hash_idx').on(t.tokenHash),
    index('password_resets_user_id_idx').on(t.userId),
  ],
);

// 6. merchants (Tenant root)
export const merchants = pgTable(
  'merchants',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    slug: text('slug').notNull(),
    businessName: text('business_name').notNull(),
    contactEmail: text('contact_email').notNull(),
    accountMode: text('account_mode').notNull().default('Particular (BI)'),
    biNumber: text('bi_number').default(''),
    bankName: text('bank_name').default('BAI - Banco Angolano de Investimentos'),
    accountHolder: text('account_holder').default(''),
    iban: text('iban').default(''),
    expressPhone: text('express_phone').default(''),
    province: text('province').notNull().default('Luanda'),
    approvalStatus: text('approval_status').notNull().default('pending_review'), // pending_review | approved | suspended | rejected
    livePaymentsEnabled: boolean('live_payments_enabled').notNull().default(false),
    sandboxEnabled: boolean('sandbox_enabled').notNull().default(true),
    suspensionReason: text('suspension_reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('merchants_slug_unique_idx').on(t.slug),
    index('merchants_owner_user_id_idx').on(t.ownerUserId),
  ],
);

// 7. merchant_members (Multi-workspace RBAC)
export const merchantMembers = pgTable(
  'merchant_members',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('merchant'), // merchant | developer | team_member | admin | operator | support
    permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('merchant_members_unique_idx').on(t.merchantId, t.userId),
    index('merchant_members_user_idx').on(t.userId),
  ],
);

// 8. merchant_settings
export const merchantSettings = pgTable(
  'merchant_settings',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    feePercent: numeric('fee_percent', { precision: 5, scale: 2 }).notNull().default('4.00'),
    customFeePercent: numeric('custom_fee_percent', { precision: 5, scale: 2 }).notNull().default('0.00'),
    feePayer: text('fee_payer').notNull().default('customer'),
    authorizedDomains: jsonb('authorized_domains').$type<string[]>().notNull().default([]),
    settlementMode: text('settlement_mode').notNull().default('controlled_payout'),
    defaultCurrency: text('default_currency').notNull().default('AOA'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('merchant_settings_merchant_unique_idx').on(t.merchantId)],
);

// 9. api_keys (Secret keys stored ONLY as HMAC-SHA256 hash — never plaintext)
export const apiKeys = pgTable(
  'api_keys',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    applicationId: text('application_id'),
    name: text('name').notNull(),
    environment: text('environment').notNull().default('test'), // test | live
    keyType: text('key_type').notNull().default('secret'), // public | secret
    publicKey: text('public_key').notNull(),
    keyPrefix: text('key_prefix').notNull(), // e.g. sk_test_9f8a...
    secretHash: text('secret_hash').notNull(),
    lastFour: text('last_four').notNull(),
    status: text('status').notNull().default('active'), // active | rotated | revoked
    requestsCount: bigint('requests_count', { mode: 'number' }).notNull().default(0),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('api_keys_secret_hash_unique_idx').on(t.secretHash),
    uniqueIndex('api_keys_public_key_unique_idx').on(t.publicKey),
    index('api_keys_merchant_env_idx').on(t.merchantId, t.environment),
  ],
);

// 10. api_key_permissions
export const apiKeyPermissions = pgTable(
  'api_key_permissions',
  {
    id: text('id').primaryKey(),
    apiKeyId: text('api_key_id')
      .notNull()
      .references(() => apiKeys.id, { onDelete: 'cascade' }),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    permission: text('permission').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('api_key_permissions_unique_idx').on(t.apiKeyId, t.permission),
    index('api_key_permissions_merchant_idx').on(t.merchantId),
  ],
);

// 11. applications
export const applications = pgTable(
  'applications',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    environment: text('environment').notNull().default('test'),
    status: text('status').notNull().default('active'),
    websiteUrl: text('website_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('applications_merchant_idx').on(t.merchantId)],
);

// 12. integrations
export const integrations = pgTable(
  'integrations',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // rest_api | woocommerce | shopify_external | oauth_app | embed_iframe | payment_links | payment_button | mcp
    name: text('name').notNull(),
    environment: text('environment').notNull().default('test'),
    status: text('status').notNull().default('active'), // active | paused | disconnected
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('integrations_merchant_idx').on(t.merchantId)],
);

// 13. oauth_clients
export const oauthClients = pgTable(
  'oauth_clients',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull(),
    clientSecretHash: text('client_secret_hash'),
    name: text('name').notNull(),
    isPublic: boolean('is_public').notNull().default(true),
    allowedScopes: jsonb('allowed_scopes').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('oauth_clients_client_id_unique_idx').on(t.clientId),
    index('oauth_clients_merchant_idx').on(t.merchantId),
  ],
);

// 14. oauth_redirect_uris
export const oauthRedirectUris = pgTable(
  'oauth_redirect_uris',
  {
    id: text('id').primaryKey(),
    oauthClientId: text('oauth_client_id')
      .notNull()
      .references(() => oauthClients.id, { onDelete: 'cascade' }),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    uri: text('uri').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('oauth_redirect_uris_unique_idx').on(t.oauthClientId, t.uri),
    index('oauth_redirect_uris_merchant_idx').on(t.merchantId),
  ],
);

// 15. oauth_authorization_codes
export const oauthAuthorizationCodes = pgTable(
  'oauth_authorization_codes',
  {
    id: text('id').primaryKey(),
    codeHash: text('code_hash').notNull(),
    oauthClientId: text('oauth_client_id')
      .notNull()
      .references(() => oauthClients.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    redirectUri: text('redirect_uri').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
    codeChallenge: text('code_challenge').notNull(),
    codeChallengeMethod: text('code_challenge_method').notNull().default('S256'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('oauth_auth_codes_hash_unique_idx').on(t.codeHash),
    index('oauth_auth_codes_merchant_idx').on(t.merchantId),
  ],
);

// 16. oauth_consents
export const oauthConsents = pgTable(
  'oauth_consents',
  {
    id: text('id').primaryKey(),
    oauthClientId: text('oauth_client_id')
      .notNull()
      .references(() => oauthClients.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('oauth_consents_unique_idx').on(t.oauthClientId, t.userId, t.merchantId),
    index('oauth_consents_merchant_idx').on(t.merchantId),
  ],
);

// 17. oauth_access_tokens
export const oauthAccessTokens = pgTable(
  'oauth_access_tokens',
  {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull(),
    familyId: text('family_id').notNull(),
    oauthClientId: text('oauth_client_id')
      .notNull()
      .references(() => oauthClients.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('oauth_access_tokens_hash_idx').on(t.tokenHash),
    index('oauth_access_tokens_family_idx').on(t.familyId),
    index('oauth_access_tokens_merchant_idx').on(t.merchantId),
  ],
);

// 18. oauth_refresh_tokens
export const oauthRefreshTokens = pgTable(
  'oauth_refresh_tokens',
  {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull(),
    familyId: text('family_id').notNull(),
    oauthClientId: text('oauth_client_id')
      .notNull()
      .references(() => oauthClients.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    rotatedAt: timestamp('rotated_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('oauth_refresh_tokens_hash_idx').on(t.tokenHash),
    index('oauth_refresh_tokens_family_idx').on(t.familyId),
    index('oauth_refresh_tokens_merchant_idx').on(t.merchantId),
  ],
);

// 19. payment_methods
export const paymentMethods = pgTable(
  'payment_methods',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull(), // mcx_express | bank_reference | payment_link
    name: text('name').notNull(),
    country: text('country').notNull().default('AO'),
    currency: text('currency').notNull().default('AOA'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('payment_methods_code_unique_idx').on(t.code)],
);

// 20. payment_providers
export const paymentProviders = pgTable(
  'payment_providers',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull(), // momenu | sandbox_internal
    displayName: text('display_name').notNull(),
    supportsSplit: boolean('supports_split').notNull().default(false),
    supportsRefunds: boolean('supports_refunds').notNull().default(false),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('payment_providers_code_unique_idx').on(t.code)],
);

// 21. provider_accounts
export const providerAccounts = pgTable(
  'provider_accounts',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    providerId: text('provider_id')
      .notNull()
      .references(() => paymentProviders.id, { onDelete: 'restrict' }),
    externalAccountId: text('external_account_id'),
    status: text('status').notNull().default('pending'),
    capabilities: jsonb('capabilities').$type<Record<string, boolean>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('provider_accounts_merchant_idx').on(t.merchantId)],
);

// 22. payment_intents
export const paymentIntents = pgTable(
  'payment_intents',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    environment: text('environment').notNull().default('test'),
    reference: text('reference').notNull(),
    amountAoa: bigint('amount_aoa', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('AOA'),
    methodCode: text('method_code').notNull().default('mcx_express'),
    status: text('status').notNull().default('created'), // created | pending | succeeded | failed | cancelled
    customerName: text('customer_name'),
    customerPhone: text('customer_phone'),
    description: text('description'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('payment_intents_merchant_ref_idx').on(t.merchantId, t.reference),
    index('payment_intents_merchant_status_idx').on(t.merchantId, t.status),
  ],
);

// 23. payments
export const payments = pgTable(
  'payments',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    paymentIntentId: text('payment_intent_id').references(() => paymentIntents.id, {
      onDelete: 'set null',
    }),
    environment: text('environment').notNull().default('test'), // test | live
    providerCode: text('provider_code').notNull().default('sandbox_internal'),
    providerTransactionId: text('provider_transaction_id'),
    reference: text('reference').notNull(),
    methodCode: text('method_code').notNull(), // mcx_express | bank_reference
    amountAoa: bigint('amount_aoa', { mode: 'number' }).notNull(),
    feeAoa: bigint('fee_aoa', { mode: 'number' }).notNull().default(0),
    netAoa: bigint('net_aoa', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('AOA'),
    status: text('status').notNull().default('pending'), // created | pending | succeeded | failed | cancelled | refunded
    failureReason: text('failure_reason'),
    customerName: text('customer_name'),
    customerPhone: text('customer_phone'),
    productName: text('product_name').notNull(),
    entityCode: text('entity_code'),
    atmReferenceNumber: text('atm_reference_number'),
    invoiceUrl: text('invoice_url'),
    confirmedSource: text('confirmed_source').notNull().default('pending'), // pending | provider_webhook | sandbox_sim
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('payments_merchant_ref_unique_idx').on(t.merchantId, t.reference),
    index('payments_provider_tx_idx').on(t.providerTransactionId),
    index('payments_merchant_env_created_idx').on(t.merchantId, t.environment, t.createdAt),
  ],
);

// 24. transactions (Immutable ledger entries)
export const transactions = pgTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    paymentId: text('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    environment: text('environment').notNull().default('test'),
    type: text('type').notNull().default('charge'), // charge | refund | fee | transfer | settlement
    reference: text('reference').notNull(),
    grossAmountAoa: bigint('gross_amount_aoa', { mode: 'number' }).notNull(),
    feeAmountAoa: bigint('fee_amount_aoa', { mode: 'number' }).notNull().default(0),
    netAmountAoa: bigint('net_amount_aoa', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('AOA'),
    status: text('status').notNull().default('pending'),
    eventDatetimeLabel: text('event_datetime_label').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('transactions_merchant_created_idx').on(t.merchantId, t.createdAt),
    index('transactions_payment_idx').on(t.paymentId),
  ],
);

// 25. refunds
export const refunds = pgTable(
  'refunds',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    paymentId: text('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    environment: text('environment').notNull().default('test'),
    amountAoa: bigint('amount_aoa', { mode: 'number' }).notNull(),
    reason: text('reason'),
    status: text('status').notNull().default('pending'), // pending | succeeded | failed
    providerRefundId: text('provider_refund_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('refunds_merchant_idx').on(t.merchantId),
    index('refunds_payment_idx').on(t.paymentId),
  ],
);

// 26. payment_links
export const paymentLinks = pgTable(
  'payment_links',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    environment: text('environment').notNull().default('test'),
    slug: text('slug').notNull(),
    url: text('url').notNull(),
    productName: text('product_name').notNull(),
    description: text('description'),
    amountAoa: bigint('amount_aoa', { mode: 'number' }).notNull(),
    allowCustomAmount: boolean('allow_custom_amount').notNull().default(false),
    theme: text('theme').notNull().default('black'),
    accentColor: text('accent_color').notNull().default('orange'),
    bannerUrl: text('banner_url'),
    redirectUrl: text('redirect_url'),
    active: boolean('active').notNull().default(true),
    clicks: integer('clicks').notNull().default(0),
    paidCount: integer('paid_count').notNull().default(0),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('payment_links_slug_unique_idx').on(t.slug),
    index('payment_links_merchant_idx').on(t.merchantId),
  ],
);

// 27. checkouts
export const checkouts = pgTable(
  'checkouts',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    environment: text('environment').notNull().default('test'),
    paymentId: text('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    productName: text('product_name').notNull(),
    description: text('description'),
    amountAoa: bigint('amount_aoa', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('AOA'),
    status: text('status').notNull().default('open'), // open | completed | expired | cancelled
    checkoutUrl: text('checkout_url').notNull(),
    successUrl: text('success_url'),
    cancelUrl: text('cancel_url'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('checkouts_merchant_idx').on(t.merchantId)],
);

// 28. webhook_endpoints
export const webhookEndpoints = pgTable(
  'webhook_endpoints',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    environment: text('environment').notNull().default('test'),
    label: text('label').notNull(),
    url: text('url').notNull(),
    signingSecretEncrypted: text('signing_secret_encrypted').notNull(),
    secretPreview: text('secret_preview').notNull(),
    events: jsonb('events').$type<string[]>().notNull().default([]),
    active: boolean('active').notNull().default(true),
    lastDeliveredAt: timestamp('last_delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('webhook_endpoints_merchant_idx').on(t.merchantId)],
);

// 29. webhook_events
export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    environment: text('environment').notNull().default('test'),
    eventType: text('event_type').notNull(),
    resourceId: text('resource_id').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('webhook_events_merchant_created_idx').on(t.merchantId, t.createdAt)],
);

// 30. webhook_deliveries
export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    webhookEndpointId: text('webhook_endpoint_id')
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: 'cascade' }),
    webhookEventId: text('webhook_event_id')
      .notNull()
      .references(() => webhookEvents.id, { onDelete: 'cascade' }),
    attemptNumber: integer('attempt_number').notNull().default(1),
    status: text('status').notNull().default('pending'), // pending | delivered | failed
    httpStatus: integer('http_status'),
    responseSnippet: text('response_snippet'),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('webhook_deliveries_merchant_idx').on(t.merchantId),
    index('webhook_deliveries_endpoint_idx').on(t.webhookEndpointId),
  ],
);

// 31. commissions
export const commissions = pgTable(
  'commissions',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    paymentId: text('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'cascade' }),
    providerFeeAoa: bigint('provider_fee_aoa', { mode: 'number' }).notNull().default(0),
    platformFeeAoa: bigint('platform_fee_aoa', { mode: 'number' }).notNull().default(0),
    totalFeeAoa: bigint('total_fee_aoa', { mode: 'number' }).notNull().default(0),
    feePercent: numeric('fee_percent', { precision: 5, scale: 2 }).notNull().default('4.00'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('commissions_payment_unique_idx').on(t.paymentId),
    index('commissions_merchant_idx').on(t.merchantId),
  ],
);

// 32. transfers
export const transfers = pgTable(
  'transfers',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    paymentId: text('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    environment: text('environment').notNull().default('test'),
    amountAoa: bigint('amount_aoa', { mode: 'number' }).notNull(),
    destinationIbanMasked: text('destination_iban_masked'),
    providerTransferId: text('provider_transfer_id'),
    mode: text('mode').notNull().default('controlled_settlement'), // provider_split | controlled_settlement
    status: text('status').notNull().default('pending'), // pending | processing | completed | failed
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('transfers_merchant_idx').on(t.merchantId)],
);

// 33. settlements
export const settlements = pgTable(
  'settlements',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    environment: text('environment').notNull().default('test'),
    totalAmountAoa: bigint('total_amount_aoa', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('AOA'),
    status: text('status').notNull().default('scheduled'), // scheduled | processing | completed | failed
    settledAt: timestamp('settled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('settlements_merchant_idx').on(t.merchantId)],
);

// 34. idempotency_keys
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    requestHash: text('request_hash').notNull(),
    responseStatus: integer('response_status').notNull(),
    responseBody: jsonb('response_body').$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('idempotency_keys_merchant_key_unique_idx').on(t.merchantId, t.key)],
);

// 35. audit_logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id'),
    actorUserId: text('actor_user_id'),
    actorRole: text('actor_role').notNull().default('system'),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    level: text('level').notNull().default('info'), // info | warning | error | security
    ipAddress: text('ip_address'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_merchant_created_idx').on(t.merchantId, t.createdAt),
    index('audit_logs_action_idx').on(t.action),
  ],
);

// 36. rate_limit_records
export const rateLimitRecords = pgTable(
  'rate_limit_records',
  {
    id: text('id').primaryKey(),
    scopeKey: text('scope_key').notNull(), // ip:<ip> | user:<id> | key:<id>
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    requestCount: integer('request_count').notNull().default(1),
    blockedUntil: timestamp('blocked_until', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('rate_limit_scope_window_unique_idx').on(t.scopeKey, t.windowStart)],
);

// 37. system_settings
export const systemSettings = pgTable('system_settings', {
  id: text('id').primaryKey().default('global'),
  feePercent: numeric('fee_percent', { precision: 5, scale: 2 }).notNull().default('4.00'),
  minPayoutAoa: integer('min_payout_aoa').notNull().default(5000),
  autoApproveMerchants: boolean('auto_approve_merchants').notNull().default(false),
  maintenanceMode: boolean('maintenance_mode').notNull().default(false),
  config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 38. notifications
export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    merchantId: text('merchant_id'),
    title: text('title').notNull(),
    message: text('message').notNull(),
    category: text('category').notNull().default('system'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('notifications_user_created_idx').on(t.userId, t.createdAt)],
);

// 39. site_content (CMS public landing content)
export const siteContent = pgTable('site_content', {
  id: text('id').primaryKey().default('main'),
  content: jsonb('content').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 40. platform_announcements (Banners, notices, modal announcements)
export const platformAnnouncements = pgTable(
  'platform_announcements',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    type: text('type').notNull().default('banner'), // banner | modal | toast
    target: text('target').notNull().default('all'), // all | landing | merchant
    variant: text('variant').notNull().default('orange'), // orange | green | blue | red | dark
    ctaLabel: text('cta_label'),
    ctaUrl: text('cta_url'),
    mediaUrl: text('media_url'),
    mediaType: text('media_type'), // image | video
    active: boolean('active').notNull().default(true),
    dismissible: boolean('dismissible').notNull().default(true),
    createdAtLabel: text('created_at_label').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('platform_announcements_active_idx').on(t.active, t.createdAt)],
);

// 41. admin_staff (Platform operators & RBAC permissions)
export const adminStaff = pgTable(
  'admin_staff',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    role: text('role').notNull().default('Operações'),
    active: boolean('active').notNull().default(true),
    permissions: jsonb('permissions').$type<Record<string, boolean>>().notNull().default({}),
    lastActive: text('last_active').notNull().default(''),
    createdAtLabel: text('created_at_label').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('admin_staff_email_unique_idx').on(t.email)],
);

// 42. support_tickets (Merchant 24h support center)
export const supportTickets = pgTable(
  'support_tickets',
  {
    id: text('id').primaryKey(),
    userId: text('user_id'),
    merchantId: text('merchant_id'),
    merchantName: text('merchant_name'),
    subject: text('subject').notNull(),
    message: text('message').notNull(),
    status: text('status').notNull().default('Em análise'), // Em análise | Respondido | Resolvido
    createdAtLabel: text('created_at_label').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('support_tickets_merchant_idx').on(t.merchantId, t.createdAt),
    index('support_tickets_user_idx').on(t.userId, t.createdAt),
  ],
);

// 43. page_views (Aggregated traffic analytics)
export const pageViews = pgTable('page_views', {
  id: text('id').primaryKey().default('global'),
  landing: integer('landing').notNull().default(0),
  merchantPanel: integer('merchant_panel').notNull().default(0),
  adminPanel: integer('admin_panel').notNull().default(0),
  embedCheckout: integer('embed_checkout').notNull().default(0),
  dailyHistory: jsonb('daily_history')
    .$type<Array<{ day: string; landing: number; merchant: number; embed: number }>>()
    .notNull()
    .default([]),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 44. system_logs (Operational events & gateway/webhook monitor logs)
export const systemLogs = pgTable(
  'system_logs',
  {
    id: text('id').primaryKey(),
    level: text('level').notNull().default('info'), // info | warning | error | security
    source: text('source').notNull().default('system'), // gateway | webhook | auth | admin | api | system
    message: text('message').notNull(),
    detail: text('detail'),
    resolved: boolean('resolved').notNull().default(true),
    timestampLabel: text('timestamp_label').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('system_logs_created_idx').on(t.createdAt)],
);

// ============================================================================
// PAGUEI! Connect — ApiGrade Native Integration Tables (45–51)
// Zero plaintext secrets stored; sensitive credentials encrypted at rest.
// ============================================================================

// 45. apigrade_connections
export const apigradeConnections = pgTable(
  'apigrade_connections',
  {
    id: text('id').primaryKey(),
    applicationId: text('application_id').notNull(),
    organizationId: text('organization_id').notNull().default('default'),
    environment: text('environment').notNull().default('production'),
    baseUrl: text('base_url'),
    protocolConfirmed: boolean('protocol_confirmed').notNull().default(false),
    status: text('status').notNull().default('unconfigured'),
    credentialPreview: text('credential_preview'),
    credentialVersion: integer('credential_version').notNull().default(1),
    credentialExpiresAt: timestamp('credential_expires_at', { withTimezone: true }),
    credentialRevokedAt: timestamp('credential_revoked_at', { withTimezone: true }),
    permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
    capabilities: jsonb('capabilities').$type<string[]>().notNull().default([]),
    publishedEvents: jsonb('published_events').$type<string[]>().notNull().default([]),
    lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
    lastHeartbeatAt: timestamp('last_heartbeat_at', { withTimezone: true }),
    lastLatencyMs: integer('last_latency_ms'),
    lastErrorCode: text('last_error_code'),
    lastErrorMessage: text('last_error_message'),
    remoteConnectionId: text('remote_connection_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('apigrade_connections_app_env_unique_idx').on(t.applicationId, t.environment)],
);

// 46. app_integrations
export const appIntegrations = pgTable(
  'app_integrations',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    applicationId: text('application_id').notNull(),
    connectionId: text('connection_id').references(() => apigradeConnections.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(),
    description: text('description'),
    providerSlug: text('provider_slug').notNull().default('custom'),
    environment: text('environment').notNull().default('live'),
    endpointUrl: text('endpoint_url').notNull(),
    externalCredentialEncrypted: text('external_credential_encrypted'),
    externalCredentialPreview: text('external_credential_preview'),
    remoteIntegrationId: text('remote_integration_id'),
    status: text('status').notNull().default('awaiting_connection'),
    lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
    lastTestOk: boolean('last_test_ok'),
    lastTestLatencyMs: integer('last_test_latency_ms'),
    lastErrorMessage: text('last_error_message'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    retentionUntil: timestamp('retention_until', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('app_integrations_merchant_idx').on(t.merchantId, t.createdAt),
    index('app_integrations_status_idx').on(t.status),
  ],
);

// 47. integration_settings
export const integrationSettings = pgTable('integration_settings', {
  id: text('id').primaryKey(),
  merchantId: text('merchant_id').references(() => merchants.id, { onDelete: 'cascade' }),
  scope: text('scope').notNull().default('merchant'),
  autoRetryEnabled: boolean('auto_retry_enabled').notNull().default(true),
  maxRetries: integer('max_retries').notNull().default(5),
  backoffBaseSeconds: integer('backoff_base_seconds').notNull().default(30),
  retentionDays: integer('retention_days').notNull().default(90),
  authorizedEndpoints: jsonb('authorized_endpoints').$type<string[]>().notNull().default([]),
  updatedByUserId: text('updated_by_user_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 48. integration_event_subscriptions
export const integrationEventSubscriptions = pgTable(
  'integration_event_subscriptions',
  {
    id: text('id').primaryKey(),
    integrationId: text('integration_id')
      .notNull()
      .references(() => appIntegrations.id, { onDelete: 'cascade' }),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('integration_event_subs_unique_idx').on(t.integrationId, t.eventType),
    index('integration_event_subs_merchant_idx').on(t.merchantId, t.eventType),
  ],
);

// 49. integration_delivery_status
export const integrationDeliveryStatus = pgTable(
  'integration_delivery_status',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    correlationId: text('correlation_id').notNull(),
    direction: text('direction').notNull().default('outbound'),
    merchantId: text('merchant_id').references(() => merchants.id, { onDelete: 'cascade' }),
    integrationId: text('integration_id').references(() => appIntegrations.id, {
      onDelete: 'set null',
    }),
    applicationId: text('application_id').notNull(),
    eventType: text('event_type').notNull(),
    eventVersion: text('event_version').notNull().default('1.0'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    lastHttpStatus: integer('last_http_status'),
    lastLatencyMs: integer('last_latency_ms'),
    lastErrorCode: text('last_error_code'),
    lastErrorMessage: text('last_error_message'),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('integration_delivery_merchant_idx').on(t.merchantId, t.createdAt),
    index('integration_delivery_queue_idx').on(t.status, t.nextRetryAt),
  ],
);

// 50. integration_audit_logs
export const integrationAuditLogs = pgTable(
  'integration_audit_logs',
  {
    id: text('id').primaryKey(),
    merchantId: text('merchant_id').references(() => merchants.id, { onDelete: 'set null' }),
    integrationId: text('integration_id').references(() => appIntegrations.id, {
      onDelete: 'set null',
    }),
    connectionId: text('connection_id').references(() => apigradeConnections.id, {
      onDelete: 'set null',
    }),
    actorUserId: text('actor_user_id'),
    actorRole: text('actor_role').notNull().default('system'),
    action: text('action').notNull(),
    level: text('level').notNull().default('info'),
    message: text('message').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('integration_audit_logs_created_idx').on(t.createdAt),
    index('integration_audit_logs_merchant_idx').on(t.merchantId, t.createdAt),
  ],
);

// 51. integration_sync_jobs
export const integrationSyncJobs = pgTable(
  'integration_sync_jobs',
  {
    id: text('id').primaryKey(),
    connectionId: text('connection_id').references(() => apigradeConnections.id, {
      onDelete: 'set null',
    }),
    jobType: text('job_type').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    status: text('status').notNull().default('pending'),
    triggeredByUserId: text('triggered_by_user_id'),
    summary: text('summary'),
    errorMessage: text('error_message'),
    latencyMs: integer('latency_ms'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('integration_sync_jobs_started_idx').on(t.startedAt),
    uniqueIndex('integration_sync_jobs_idem_unique_idx').on(t.idempotencyKey),
  ],
);


