import { boolean, index, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

// ============================================================================
// PAGUEI! — Better Auth Namespaced Tables for Neon PostgreSQL (Drizzle ORM)
// Prefixed with `ba_` so they coexist cleanly with the existing 44 core tables.
// ============================================================================

export const baUser = pgTable(
  'ba_user',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('ba_user_email_unique_idx').on(t.email)],
);

export const baSession = pgTable(
  'ba_session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    token: text('token').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => baUser.id, { onDelete: 'cascade' }),
  },
  (t) => [
    uniqueIndex('ba_session_token_unique_idx').on(t.token),
    index('ba_session_user_id_idx').on(t.userId),
    index('ba_session_expires_at_idx').on(t.expiresAt),
  ],
);

export const baAccount = pgTable(
  'ba_account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => baUser.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ba_account_user_id_idx').on(t.userId),
    uniqueIndex('ba_account_provider_account_unique_idx').on(t.providerId, t.accountId),
  ],
);

export const baVerification = pgTable(
  'ba_verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ba_verification_identifier_idx').on(t.identifier),
    index('ba_verification_expires_at_idx').on(t.expiresAt),
  ],
);

export const betterAuthSchema = {
  user: baUser,
  session: baSession,
  account: baAccount,
  verification: baVerification,
};
