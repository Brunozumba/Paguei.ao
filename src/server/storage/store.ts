import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import { getDb, isNeonConfigured } from '../db/client.ts';
import * as schema from '../db/schema.ts';

// ============================================================================
// Dual-Mode Storage Layer:
// - When DATABASE_URL (Neon PostgreSQL) is configured: persists directly in Neon via Drizzle ORM.
// - When DATABASE_URL is unset (local preview / automated tests): uses an isolated
//   in-memory store with identical multitenant invariants and clearly reports
//   `storageMode: "memory-dev"` in /api/health (never pretends Neon is connected).
// ============================================================================

export type UserRecord = typeof schema.users.$inferSelect;
export type UserProfileRecord = typeof schema.userProfiles.$inferSelect;
export type SessionRecord = typeof schema.sessions.$inferSelect;
export type EmailVerificationRecord = typeof schema.emailVerifications.$inferSelect;
export type PasswordResetRecord = typeof schema.passwordResets.$inferSelect;
export type MerchantRecord = typeof schema.merchants.$inferSelect;
export type MerchantMemberRecord = typeof schema.merchantMembers.$inferSelect;
export type MerchantSettingsRecord = typeof schema.merchantSettings.$inferSelect;
export type ApiKeyRecord = typeof schema.apiKeys.$inferSelect;
export type ApiKeyPermissionRecord = typeof schema.apiKeyPermissions.$inferSelect;
export type ApplicationRecord = typeof schema.applications.$inferSelect;
export type IntegrationRecord = typeof schema.integrations.$inferSelect;
export type OAuthClientRecord = typeof schema.oauthClients.$inferSelect;
export type OAuthRedirectUriRecord = typeof schema.oauthRedirectUris.$inferSelect;
export type OAuthAuthCodeRecord = typeof schema.oauthAuthorizationCodes.$inferSelect;
export type OAuthConsentRecord = typeof schema.oauthConsents.$inferSelect;
export type OAuthAccessTokenRecord = typeof schema.oauthAccessTokens.$inferSelect;
export type OAuthRefreshTokenRecord = typeof schema.oauthRefreshTokens.$inferSelect;
export type PaymentIntentRecord = typeof schema.paymentIntents.$inferSelect;
export type PaymentRecord = typeof schema.payments.$inferSelect;
export type TransactionLedgerRecord = typeof schema.transactions.$inferSelect;
export type RefundRecord = typeof schema.refunds.$inferSelect;
export type PaymentLinkRecord = typeof schema.paymentLinks.$inferSelect;
export type CheckoutRecord = typeof schema.checkouts.$inferSelect;
export type WebhookEndpointRecord = typeof schema.webhookEndpoints.$inferSelect;
export type WebhookEventRecord = typeof schema.webhookEvents.$inferSelect;
export type WebhookDeliveryRecord = typeof schema.webhookDeliveries.$inferSelect;
export type CommissionRecord = typeof schema.commissions.$inferSelect;
export type TransferRecord = typeof schema.transfers.$inferSelect;
export type SettlementRecord = typeof schema.settlements.$inferSelect;
export type IdempotencyRecord = typeof schema.idempotencyKeys.$inferSelect;
export type AuditLogRecord = typeof schema.auditLogs.$inferSelect;
export type NotificationRecord = typeof schema.notifications.$inferSelect;
export type SystemSettingsRecord = typeof schema.systemSettings.$inferSelect;
export type SiteContentRecord = typeof schema.siteContent.$inferSelect;
export type PlatformAnnouncementRecord = typeof schema.platformAnnouncements.$inferSelect;
export type AdminStaffRecord = typeof schema.adminStaff.$inferSelect;
export type SupportTicketRecord = typeof schema.supportTickets.$inferSelect;
export type PageViewsRecord = typeof schema.pageViews.$inferSelect;
export type SystemLogRecord = typeof schema.systemLogs.$inferSelect;

interface MemoryState {
  users: Map<string, UserRecord>;
  userProfiles: Map<string, UserProfileRecord>;
  sessions: Map<string, SessionRecord>;
  emailVerifications: Map<string, EmailVerificationRecord>;
  passwordResets: Map<string, PasswordResetRecord>;
  merchants: Map<string, MerchantRecord>;
  merchantMembers: Map<string, MerchantMemberRecord>;
  merchantSettings: Map<string, MerchantSettingsRecord>;
  apiKeys: Map<string, ApiKeyRecord>;
  apiKeyPermissions: Map<string, ApiKeyPermissionRecord>;
  applications: Map<string, ApplicationRecord>;
  integrations: Map<string, IntegrationRecord>;
  oauthClients: Map<string, OAuthClientRecord>;
  oauthRedirectUris: Map<string, OAuthRedirectUriRecord>;
  oauthAuthorizationCodes: Map<string, OAuthAuthCodeRecord>;
  oauthConsents: Map<string, OAuthConsentRecord>;
  oauthAccessTokens: Map<string, OAuthAccessTokenRecord>;
  oauthRefreshTokens: Map<string, OAuthRefreshTokenRecord>;
  paymentIntents: Map<string, PaymentIntentRecord>;
  payments: Map<string, PaymentRecord>;
  transactions: Map<string, TransactionLedgerRecord>;
  refunds: Map<string, RefundRecord>;
  paymentLinks: Map<string, PaymentLinkRecord>;
  checkouts: Map<string, CheckoutRecord>;
  webhookEndpoints: Map<string, WebhookEndpointRecord>;
  webhookEvents: Map<string, WebhookEventRecord>;
  webhookDeliveries: Map<string, WebhookDeliveryRecord>;
  commissions: Map<string, CommissionRecord>;
  transfers: Map<string, TransferRecord>;
  settlements: Map<string, SettlementRecord>;
  idempotencyKeys: Map<string, IdempotencyRecord>;
  auditLogs: AuditLogRecord[];
  notifications: NotificationRecord[];
  systemSettings: SystemSettingsRecord | null;
  siteContent: SiteContentRecord | null;
  platformAnnouncements: Map<string, PlatformAnnouncementRecord>;
  adminStaff: Map<string, AdminStaffRecord>;
  supportTickets: Map<string, SupportTicketRecord>;
  pageViews: PageViewsRecord | null;
  systemLogs: SystemLogRecord[];
  rateLimits: Map<string, { count: number; windowStartMs: number; blockedUntilMs?: number }>;
}

function createEmptyMemoryState(): MemoryState {
  return {
    users: new Map(),
    userProfiles: new Map(),
    sessions: new Map(),
    emailVerifications: new Map(),
    passwordResets: new Map(),
    merchants: new Map(),
    merchantMembers: new Map(),
    merchantSettings: new Map(),
    apiKeys: new Map(),
    apiKeyPermissions: new Map(),
    applications: new Map(),
    integrations: new Map(),
    oauthClients: new Map(),
    oauthRedirectUris: new Map(),
    oauthAuthorizationCodes: new Map(),
    oauthConsents: new Map(),
    oauthAccessTokens: new Map(),
    oauthRefreshTokens: new Map(),
    paymentIntents: new Map(),
    payments: new Map(),
    transactions: new Map(),
    refunds: new Map(),
    paymentLinks: new Map(),
    checkouts: new Map(),
    webhookEndpoints: new Map(),
    webhookEvents: new Map(),
    webhookDeliveries: new Map(),
    commissions: new Map(),
    transfers: new Map(),
    settlements: new Map(),
    idempotencyKeys: new Map(),
    auditLogs: [],
    notifications: [],
    systemSettings: null,
    siteContent: null,
    platformAnnouncements: new Map(),
    adminStaff: new Map(),
    supportTickets: new Map(),
    pageViews: null,
    systemLogs: [],
    rateLimits: new Map(),
  };
}

const globalKey = '__paguei_server_memory_store__';
const g = globalThis as unknown as Record<string, MemoryState | undefined>;
if (!g[globalKey]) {
  g[globalKey] = createEmptyMemoryState();
}

export function getMemoryStore(): MemoryState {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('MEMORY_STORAGE_DISABLED_IN_PRODUCTION');
  }
  return g[globalKey]!;
}

export function resetMemoryStoreForTests(): void {
  g[globalKey] = createEmptyMemoryState();
}

export function getStorageMode(): 'neon-postgres' | 'memory-dev' {
  return isNeonConfigured() ? 'neon-postgres' : 'memory-dev';
}

// Helper for Drizzle vs memory execution cleanly
export const repo = {
  // ---------------- USERS ----------------
  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const clean = email.trim().toLowerCase();
    const db = getDb();
    if (db) {
      const rows = await db.select().from(schema.users).where(eq(schema.users.email, clean)).limit(1);
      return rows[0] ?? null;
    }
    for (const u of getMemoryStore().users.values()) {
      if (u.email === clean) return u;
    }
    return null;
  },

  async findUserById(id: string): Promise<UserRecord | null> {
    const db = getDb();
    if (db) {
      const rows = await db.select().from(schema.users).where(eq(schema.users.id, id)).limit(1);
      return rows[0] ?? null;
    }
    return getMemoryStore().users.get(id) ?? null;
  },

  async insertUser(rec: UserRecord): Promise<UserRecord> {
    const db = getDb();
    if (db) {
      const [inserted] = await db.insert(schema.users).values(rec).returning();
      return inserted;
    }
    getMemoryStore().users.set(rec.id, rec);
    return rec;
  },

  async updateUser(id: string, patch: Partial<UserRecord>): Promise<UserRecord | null> {
    const db = getDb();
    if (db) {
      const [updated] = await db
        .update(schema.users)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(schema.users.id, id))
        .returning();
      return updated ?? null;
    }
    const cur = getMemoryStore().users.get(id);
    if (!cur) return null;
    const next = { ...cur, ...patch, updatedAt: new Date() };
    getMemoryStore().users.set(id, next);
    return next;
  },

  async listUsers(): Promise<UserRecord[]> {
    const db = getDb();
    if (db) {
      return db.select().from(schema.users).orderBy(desc(schema.users.createdAt)).limit(200);
    }
    return Array.from(getMemoryStore().users.values()).sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
  },

  // ---------------- USER PROFILES ----------------
  async insertUserProfile(rec: UserProfileRecord): Promise<UserProfileRecord> {
    const db = getDb();
    if (db) {
      const [inserted] = await db.insert(schema.userProfiles).values(rec).returning();
      return inserted;
    }
    getMemoryStore().userProfiles.set(rec.userId, rec);
    return rec;
  },

  async findProfileByUserId(userId: string): Promise<UserProfileRecord | null> {
    const db = getDb();
    if (db) {
      const rows = await db
        .select()
        .from(schema.userProfiles)
        .where(eq(schema.userProfiles.userId, userId))
        .limit(1);
      return rows[0] ?? null;
    }
    return getMemoryStore().userProfiles.get(userId) ?? null;
  },

  async updateUserProfile(userId: string, patch: Partial<UserProfileRecord>): Promise<UserProfileRecord | null> {
    const db = getDb();
    if (db) {
      const [updated] = await db
        .update(schema.userProfiles)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(schema.userProfiles.userId, userId))
        .returning();
      return updated ?? null;
    }
    const cur = getMemoryStore().userProfiles.get(userId);
    if (!cur) return null;
    const next = { ...cur, ...patch, updatedAt: new Date() };
    getMemoryStore().userProfiles.set(userId, next);
    return next;
  },

  // ---------------- SESSIONS ----------------
  async insertSession(rec: SessionRecord): Promise<SessionRecord> {
    const db = getDb();
    if (db) {
      const [inserted] = await db.insert(schema.sessions).values(rec).returning();
      return inserted;
    }
    getMemoryStore().sessions.set(rec.id, rec);
    return rec;
  },

  async findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const db = getDb();
    if (db) {
      const rows = await db
        .select()
        .from(schema.sessions)
        .where(eq(schema.sessions.tokenHash, tokenHash))
        .limit(1);
      return rows[0] ?? null;
    }
    for (const s of getMemoryStore().sessions.values()) {
      if (s.tokenHash === tokenHash) return s;
    }
    return null;
  },

  async findSessionByRefreshHash(refreshHash: string): Promise<SessionRecord | null> {
    const db = getDb();
    if (db) {
      const rows = await db
        .select()
        .from(schema.sessions)
        .where(eq(schema.sessions.refreshTokenHash, refreshHash))
        .limit(1);
      return rows[0] ?? null;
    }
    for (const s of getMemoryStore().sessions.values()) {
      if (s.refreshTokenHash === refreshHash) return s;
    }
    return null;
  },

  async updateSession(id: string, patch: Partial<SessionRecord>): Promise<void> {
    const db = getDb();
    if (db) {
      await db.update(schema.sessions).set(patch).where(eq(schema.sessions.id, id));
      return;
    }
    const cur = getMemoryStore().sessions.get(id);
    if (cur) getMemoryStore().sessions.set(id, { ...cur, ...patch });
  },

  async revokeUserSessions(userId: string, exceptSessionId?: string): Promise<number> {
    const now = new Date();
    const db = getDb();
    if (db) {
      const condition = exceptSessionId
        ? and(
            eq(schema.sessions.userId, userId),
            isNull(schema.sessions.revokedAt),
            ne(schema.sessions.id, exceptSessionId),
          )
        : and(eq(schema.sessions.userId, userId), isNull(schema.sessions.revokedAt));
      const updated = await db
        .update(schema.sessions)
        .set({ revokedAt: now })
        .where(condition)
        .returning({ id: schema.sessions.id });
      return updated.length;
    }
    let count = 0;
    for (const [id, sess] of getMemoryStore().sessions.entries()) {
      if (sess.userId === userId && !sess.revokedAt && id !== exceptSessionId) {
        getMemoryStore().sessions.set(id, { ...sess, revokedAt: now });
        count += 1;
      }
    }
    return count;
  },

  // ---------------- EMAIL VERIFICATIONS & PASSWORD RESETS ----------------
  async insertEmailVerification(rec: EmailVerificationRecord): Promise<void> {
    const db = getDb();
    if (db) {
      await db.insert(schema.emailVerifications).values(rec);
      return;
    }
    getMemoryStore().emailVerifications.set(rec.tokenHash, rec);
  },

  async findEmailVerificationByHash(tokenHash: string): Promise<EmailVerificationRecord | null> {
    const db = getDb();
    if (db) {
      const rows = await db
        .select()
        .from(schema.emailVerifications)
        .where(eq(schema.emailVerifications.tokenHash, tokenHash))
        .limit(1);
      return rows[0] ?? null;
    }
    return getMemoryStore().emailVerifications.get(tokenHash) ?? null;
  },

  async markEmailVerificationUsed(id: string, tokenHash: string): Promise<void> {
    const now = new Date();
    const db = getDb();
    if (db) {
      await db
        .update(schema.emailVerifications)
        .set({ verifiedAt: now })
        .where(eq(schema.emailVerifications.id, id));
      return;
    }
    const cur = getMemoryStore().emailVerifications.get(tokenHash);
    if (cur) getMemoryStore().emailVerifications.set(tokenHash, { ...cur, verifiedAt: now });
  },

  async insertPasswordReset(rec: PasswordResetRecord): Promise<void> {
    const db = getDb();
    if (db) {
      await db.insert(schema.passwordResets).values(rec);
      return;
    }
    getMemoryStore().passwordResets.set(rec.tokenHash, rec);
  },

  async findPasswordResetByHash(tokenHash: string): Promise<PasswordResetRecord | null> {
    const db = getDb();
    if (db) {
      const rows = await db
        .select()
        .from(schema.passwordResets)
        .where(eq(schema.passwordResets.tokenHash, tokenHash))
        .limit(1);
      return rows[0] ?? null;
    }
    return getMemoryStore().passwordResets.get(tokenHash) ?? null;
  },

  async markPasswordResetUsed(id: string, tokenHash: string): Promise<void> {
    const now = new Date();
    const db = getDb();
    if (db) {
      await db
        .update(schema.passwordResets)
        .set({ usedAt: now })
        .where(eq(schema.passwordResets.id, id));
      return;
    }
    const cur = getMemoryStore().passwordResets.get(tokenHash);
    if (cur) getMemoryStore().passwordResets.set(tokenHash, { ...cur, usedAt: now });
  },

  // ---------------- MERCHANTS & MEMBERS ----------------
  async insertMerchant(rec: MerchantRecord): Promise<MerchantRecord> {
    const db = getDb();
    if (db) {
      const [inserted] = await db.insert(schema.merchants).values(rec).returning();
      return inserted;
    }
    getMemoryStore().merchants.set(rec.id, rec);
    return rec;
  },

  async findMerchantById(id: string): Promise<MerchantRecord | null> {
    const db = getDb();
    if (db) {
      const rows = await db.select().from(schema.merchants).where(eq(schema.merchants.id, id)).limit(1);
      return rows[0] ?? null;
    }
    return getMemoryStore().merchants.get(id) ?? null;
  },

  async updateMerchant(id: string, patch: Partial<MerchantRecord>): Promise<MerchantRecord | null> {
    const db = getDb();
    if (db) {
      const [updated] = await db
        .update(schema.merchants)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(schema.merchants.id, id))
        .returning();
      return updated ?? null;
    }
    const cur = getMemoryStore().merchants.get(id);
    if (!cur) return null;
    const next = { ...cur, ...patch, updatedAt: new Date() };
    getMemoryStore().merchants.set(id, next);
    return next;
  },

  async listMerchants(): Promise<MerchantRecord[]> {
    const db = getDb();
    if (db) {
      return db.select().from(schema.merchants).orderBy(desc(schema.merchants.createdAt)).limit(200);
    }
    return Array.from(getMemoryStore().merchants.values()).sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
  },

  async insertMerchantMember(rec: MerchantMemberRecord): Promise<void> {
    const db = getDb();
    if (db) {
      await db.insert(schema.merchantMembers).values(rec);
      return;
    }
    getMemoryStore().merchantMembers.set(rec.id, rec);
  },

  async listMerchantsForUser(userId: string): Promise<Array<{ merchant: MerchantRecord; membership: MerchantMemberRecord }>> {
    const db = getDb();
    if (db) {
      const memberships = await db
        .select()
        .from(schema.merchantMembers)
        .where(eq(schema.merchantMembers.userId, userId));
      const out: Array<{ merchant: MerchantRecord; membership: MerchantMemberRecord }> = [];
      for (const m of memberships) {
        const merchant = await repo.findMerchantById(m.merchantId);
        if (merchant) out.push({ merchant, membership: m });
      }
      return out;
    }
    const out: Array<{ merchant: MerchantRecord; membership: MerchantMemberRecord }> = [];
    for (const mem of getMemoryStore().merchantMembers.values()) {
      if (mem.userId === userId) {
        const merchant = getMemoryStore().merchants.get(mem.merchantId);
        if (merchant) out.push({ merchant, membership: mem });
      }
    }
    return out;
  },

  async insertMerchantSettings(rec: MerchantSettingsRecord): Promise<void> {
    const db = getDb();
    if (db) {
      await db.insert(schema.merchantSettings).values(rec);
      return;
    }
    getMemoryStore().merchantSettings.set(rec.merchantId, rec);
  },

  async findMerchantSettings(merchantId: string): Promise<MerchantSettingsRecord | null> {
    const db = getDb();
    if (db) {
      const rows = await db
        .select()
        .from(schema.merchantSettings)
        .where(eq(schema.merchantSettings.merchantId, merchantId))
        .limit(1);
      return rows[0] ?? null;
    }
    return getMemoryStore().merchantSettings.get(merchantId) ?? null;
  },

  async upsertMerchantSettings(
    merchantId: string,
    patch: Partial<MerchantSettingsRecord>,
  ): Promise<MerchantSettingsRecord> {
    const existing = await repo.findMerchantSettings(merchantId);
    const next: MerchantSettingsRecord = {
      id: existing?.id ?? `mset_${merchantId}`,
      merchantId,
      feePercent: patch.feePercent ?? existing?.feePercent ?? '4.00',
      customFeePercent: patch.customFeePercent ?? existing?.customFeePercent ?? '0.00',
      feePayer: patch.feePayer ?? existing?.feePayer ?? 'customer',
      authorizedDomains: patch.authorizedDomains ?? existing?.authorizedDomains ?? [],
      settlementMode: patch.settlementMode ?? existing?.settlementMode ?? 'controlled_payout',
      defaultCurrency: patch.defaultCurrency ?? existing?.defaultCurrency ?? 'AOA',
      updatedAt: new Date(),
    };
    const db = getDb();
    if (db) {
      await db
        .insert(schema.merchantSettings)
        .values(next)
        .onConflictDoUpdate({
          target: schema.merchantSettings.merchantId,
          set: {
            feePercent: next.feePercent,
            customFeePercent: next.customFeePercent,
            feePayer: next.feePayer,
            authorizedDomains: next.authorizedDomains,
            settlementMode: next.settlementMode,
            defaultCurrency: next.defaultCurrency,
            updatedAt: next.updatedAt,
          },
        });
      return next;
    }
    getMemoryStore().merchantSettings.set(merchantId, next);
    return next;
  },

  async findMerchantBySlug(slug: string): Promise<MerchantRecord | null> {
    const clean = slug.trim().toLowerCase();
    const db = getDb();
    if (db) {
      const rows = await db
        .select()
        .from(schema.merchants)
        .where(eq(schema.merchants.slug, clean))
        .limit(1);
      return rows[0] ?? null;
    }
    for (const m of getMemoryStore().merchants.values()) {
      if (m.slug === clean) return m;
    }
    return null;
  },

  async deleteMerchant(id: string): Promise<boolean> {
    const db = getDb();
    if (db) {
      const deleted = await db
        .delete(schema.merchants)
        .where(eq(schema.merchants.id, id))
        .returning();
      return deleted.length > 0;
    }
    return getMemoryStore().merchants.delete(id);
  },

  // ---------------- APPLICATIONS & INTEGRATIONS ----------------
  async insertApplication(rec: ApplicationRecord): Promise<ApplicationRecord> {
    const db = getDb();
    if (db) {
      const [inserted] = await db.insert(schema.applications).values(rec).returning();
      return inserted;
    }
    getMemoryStore().applications.set(rec.id, rec);
    return rec;
  },

  async listApplicationsByMerchant(merchantId: string): Promise<ApplicationRecord[]> {
    const db = getDb();
    if (db) {
      return db
        .select()
        .from(schema.applications)
        .where(eq(schema.applications.merchantId, merchantId))
        .orderBy(desc(schema.applications.createdAt));
    }
    return Array.from(getMemoryStore().applications.values()).filter((a) => a.merchantId === merchantId);
  },

  async insertIntegration(rec: IntegrationRecord): Promise<IntegrationRecord> {
    const db = getDb();
    if (db) {
      const [inserted] = await db.insert(schema.integrations).values(rec).returning();
      return inserted;
    }
    getMemoryStore().integrations.set(rec.id, rec);
    return rec;
  },

  async listIntegrationsByMerchant(merchantId: string): Promise<IntegrationRecord[]> {
    const db = getDb();
    if (db) {
      return db
        .select()
        .from(schema.integrations)
        .where(eq(schema.integrations.merchantId, merchantId))
        .orderBy(desc(schema.integrations.createdAt));
    }
    return Array.from(getMemoryStore().integrations.values()).filter((i) => i.merchantId === merchantId);
  },

  async deleteIntegration(merchantId: string, id: string): Promise<boolean> {
    const db = getDb();
    if (db) {
      const rows = await db
        .delete(schema.integrations)
        .where(and(eq(schema.integrations.id, id), eq(schema.integrations.merchantId, merchantId)))
        .returning();
      return rows.length > 0;
    }
    const existing = getMemoryStore().integrations.get(id);
    if (!existing || existing.merchantId !== merchantId) return false;
    getMemoryStore().integrations.delete(id);
    return true;
  },

  // ---------------- API KEYS & PERMISSIONS ----------------
  async insertApiKey(rec: ApiKeyRecord, permissions: string[]): Promise<ApiKeyRecord> {
    const db = getDb();
    if (db) {
      const [inserted] = await db.insert(schema.apiKeys).values(rec).returning();
      if (permissions.length > 0) {
        await db.insert(schema.apiKeyPermissions).values(
          permissions.map((p, idx) => ({
            id: `${rec.id}_p_${idx}`,
            apiKeyId: rec.id,
            merchantId: rec.merchantId,
            permission: p,
            createdAt: new Date(),
          })),
        );
      }
      return inserted;
    }
    getMemoryStore().apiKeys.set(rec.id, rec);
    permissions.forEach((p, idx) => {
      const permRec: ApiKeyPermissionRecord = {
        id: `${rec.id}_p_${idx}`,
        apiKeyId: rec.id,
        merchantId: rec.merchantId,
        permission: p,
        createdAt: new Date(),
      };
      getMemoryStore().apiKeyPermissions.set(permRec.id, permRec);
    });
    return rec;
  },

  async listApiKeysByMerchant(merchantId: string): Promise<Array<ApiKeyRecord & { permissions: string[] }>> {
    const db = getDb();
    if (db) {
      const keys = await db
        .select()
        .from(schema.apiKeys)
        .where(eq(schema.apiKeys.merchantId, merchantId))
        .orderBy(desc(schema.apiKeys.createdAt));
      const perms = await db
        .select()
        .from(schema.apiKeyPermissions)
        .where(eq(schema.apiKeyPermissions.merchantId, merchantId));
      return keys.map((k) => ({
        ...k,
        permissions: perms.filter((p) => p.apiKeyId === k.id).map((p) => p.permission),
      }));
    }
    const keys = Array.from(getMemoryStore().apiKeys.values())
      .filter((k) => k.merchantId === merchantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const perms = Array.from(getMemoryStore().apiKeyPermissions.values()).filter(
      (p) => p.merchantId === merchantId,
    );
    return keys.map((k) => ({
      ...k,
      permissions: perms.filter((p) => p.apiKeyId === k.id).map((p) => p.permission),
    }));
  },

  async listAllApiKeys(): Promise<Array<ApiKeyRecord & { permissions: string[] }>> {
    const db = getDb();
    if (db) {
      const keys = await db.select().from(schema.apiKeys).orderBy(desc(schema.apiKeys.createdAt)).limit(200);
      const perms = await db.select().from(schema.apiKeyPermissions).limit(1000);
      return keys.map((k) => ({
        ...k,
        permissions: perms.filter((p) => p.apiKeyId === k.id).map((p) => p.permission),
      }));
    }
    const perms = Array.from(getMemoryStore().apiKeyPermissions.values());
    return Array.from(getMemoryStore().apiKeys.values())
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((k) => ({
        ...k,
        permissions: perms.filter((p) => p.apiKeyId === k.id).map((p) => p.permission),
      }));
  },

  async findApiKeyBySecretHash(secretHash: string): Promise<(ApiKeyRecord & { permissions: string[] }) | null> {
    const db = getDb();
    if (db) {
      const rows = await db
        .select()
        .from(schema.apiKeys)
        .where(eq(schema.apiKeys.secretHash, secretHash))
        .limit(1);
      const key = rows[0];
      if (!key) return null;
      const perms = await db
        .select()
        .from(schema.apiKeyPermissions)
        .where(eq(schema.apiKeyPermissions.apiKeyId, key.id));
      return { ...key, permissions: perms.map((p) => p.permission) };
    }
    for (const k of getMemoryStore().apiKeys.values()) {
      if (k.secretHash === secretHash) {
        const perms = Array.from(getMemoryStore().apiKeyPermissions.values())
          .filter((p) => p.apiKeyId === k.id)
          .map((p) => p.permission);
        return { ...k, permissions: perms };
      }
    }
    return null;
  },

  async findApiKeyById(id: string): Promise<(ApiKeyRecord & { permissions: string[] }) | null> {
    const db = getDb();
    if (db) {
      const rows = await db.select().from(schema.apiKeys).where(eq(schema.apiKeys.id, id)).limit(1);
      const key = rows[0];
      if (!key) return null;
      const perms = await db
        .select()
        .from(schema.apiKeyPermissions)
        .where(eq(schema.apiKeyPermissions.apiKeyId, key.id));
      return { ...key, permissions: perms.map((p) => p.permission) };
    }
    const key = getMemoryStore().apiKeys.get(id);
    if (!key) return null;
    const perms = Array.from(getMemoryStore().apiKeyPermissions.values())
      .filter((p) => p.apiKeyId === key.id)
      .map((p) => p.permission);
    return { ...key, permissions: perms };
  },

  async updateApiKey(id: string, patch: Partial<ApiKeyRecord>): Promise<void> {
    const db = getDb();
    if (db) {
      await db.update(schema.apiKeys).set(patch).where(eq(schema.apiKeys.id, id));
      return;
    }
    const cur = getMemoryStore().apiKeys.get(id);
    if (cur) getMemoryStore().apiKeys.set(id, { ...cur, ...patch });
  },

  // ---------------- AUDIT LOGS & NOTIFICATIONS ----------------
  async insertAuditLog(rec: AuditLogRecord): Promise<void> {
    const db = getDb();
    if (db) {
      await db.insert(schema.auditLogs).values(rec);
      return;
    }
    getMemoryStore().auditLogs.unshift(rec);
    if (getMemoryStore().auditLogs.length > 500) {
      getMemoryStore().auditLogs.length = 500;
    }
  },

  async listAuditLogs(merchantId?: string, limit = 100): Promise<AuditLogRecord[]> {
    const db = getDb();
    if (db) {
      if (merchantId) {
        return db
          .select()
          .from(schema.auditLogs)
          .where(eq(schema.auditLogs.merchantId, merchantId))
          .orderBy(desc(schema.auditLogs.createdAt))
          .limit(limit);
      }
      return db
        .select()
        .from(schema.auditLogs)
        .orderBy(desc(schema.auditLogs.createdAt))
        .limit(limit);
    }
    const all = getMemoryStore().auditLogs;
    const filtered = merchantId ? all.filter((l) => l.merchantId === merchantId) : all;
    return filtered.slice(0, limit);
  },

  async insertNotification(rec: NotificationRecord): Promise<void> {
    const db = getDb();
    if (db) {
      await db.insert(schema.notifications).values(rec);
      return;
    }
    getMemoryStore().notifications.unshift(rec);
  },
};
