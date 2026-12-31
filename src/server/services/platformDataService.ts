import { and, desc, eq, ne } from 'drizzle-orm';
import { getDatabaseHostLabel, getDb, isNeonConfigured } from '../db/client.ts';
import * as schema from '../db/schema.ts';
import { formatAngolaDateTime, generateId, hashPassword } from '../lib/crypto.ts';
import { ApiError } from '../lib/http.ts';
import {
  getMemoryStore,
  getStorageMode,
  repo,
  type AdminStaffRecord,
  type MerchantRecord,
  type PageViewsRecord,
  type PaymentLinkRecord,
  type PlatformAnnouncementRecord,
  type SupportTicketRecord,
  type SystemLogRecord,
} from '../storage/store.ts';
import { recordAuditLog } from './auditService.ts';

// ============================================================================
// Default Platform Seed Records (Clean Portuguese Angola Defaults)
// ============================================================================
export const DEFAULT_SERVER_SITE_CONTENT: Record<string, unknown> = {
  brandName: 'PAGUEI!',
  navHowItWorks: 'Como funciona',
  navChannels: 'Formas de pagar',
  navFee: 'Taxa 4%',
  heroBadgeLocation: 'Angola',
  heroBadgeNoBureaucracy: 'Zero papelada',
  heroTitle: 'Recebe pagamentos em Angola em 2 minutos. Simples assim.',
  heroSubtitle:
    'Rápido, fácil e sem complicações. Não precisas de conta empresa nem ir ao banco — só o teu BI, IBAN e Multicaixa Express.',
  heroPrimaryCta: 'Criar minha conta grátis',
  heroSecondaryCta: 'Já tenho conta →',
  stepsKicker: 'Como funciona',
  stepsTitle: '3 passos fáceis. Zero papelada.',
  feeKicker: 'Tudo às claras',
  feeTitle: 'Só 4% quando venderes.',
  feeSubtitle:
    'Sem mensalidade nem taxas escondidas. Puxa a barra e vê quanto cai direto no teu banco.',
  partnersLabel: 'Lojas e negócios em Angola que já usam PAGUEI!',
  ctaBannerTitle: 'Rápido. Fácil. Direto no teu banco.',
  ctaBannerSubtitle: 'Cria a tua conta em 2 minutos e começa já hoje a receber em Kwanzas.',
  ctaBannerButton: 'Começar grátis agora',
  footerTagline: 'Pagamentos fáceis e rápidos em Angola · Kwanzas (AOA)',
  footerCopyright: 'PAGUEI! Angola. Todos os direitos reservados.',
  contactEmail: 'suporte@paguei.ao',
  contactPhone: '+244 923 000 000',
  contactAddress: 'Luanda, Angola',
};

export function createDefaultServerSystemSettings(): Record<string, unknown> {
  return {
    feePercent: 4,
    minPayoutAoa: 5000,
    autoApproveMerchants: false,
    maintenanceMode: false,
    settlementWindow: 'Imediato',
    supportWhatsapp: '+244 923 000 000',
    channels: {
      express: true,
      bankReference: true,
      whatsappLinks: true,
      qrCode: false,
      apiRest: true,
      mcpAgent: true,
      embedIframe: true,
    },
    gateway: {
      environment: 'production',
      instantWithdraw: true,
      splitEnabled: true,
      defaultIva: 0,
      webhookEndpointUrl: `${(process.env.APIGRADE_BASE_URL || '').replace(/\/+$/, '')}/api/webhooks/providers/${(process.env.PAYMENT_PROVIDER_CODE || 'momenu').split(',')[0].trim() || 'momenu'}`,
      webhookEvents: ['payment.confirmed', 'invoice.created', 'payment.failed'],
      authorizedDomains: ['paguei.ao'],
    },
    platformBankAccounts: [],
    databaseSync: {
      enabled: true,
      maskSensitivePreviews: true,
      tables: {
        transactions: true,
        merchant_profiles: true,
        payment_links: true,
        webhook_endpoints: true,
        support_tickets: true,
        system_settings: true,
        site_content: true,
        platform_announcements: true,
        admin_staff: true,
        system_logs: true,
        page_views: true,
      },
      updatedAt: formatAngolaDateTime(),
    },
    updatedAt: formatAngolaDateTime(),
  };
}

function createEmptyDailyHistory(): Array<{ day: string; landing: number; merchant: number; embed: number }> {
  return [
    { day: 'Seg', landing: 0, merchant: 0, embed: 0 },
    { day: 'Ter', landing: 0, merchant: 0, embed: 0 },
    { day: 'Qua', landing: 0, merchant: 0, embed: 0 },
    { day: 'Qui', landing: 0, merchant: 0, embed: 0 },
    { day: 'Sex', landing: 0, merchant: 0, embed: 0 },
    { day: 'Sáb', landing: 0, merchant: 0, embed: 0 },
    { day: 'Dom', landing: 0, merchant: 0, embed: 0 },
  ];
}

function slugifySafe(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return base || `loja-${Math.floor(1000 + Math.random() * 8999)}`;
}

// ============================================================================
// 1. System Settings (Neon `system_settings`)
// ============================================================================
function removeLegacyDemoPlatformBankAccounts(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  const compact = (entry: unknown) => String(entry ?? '').replace(/\s/g, '').toUpperCase();
  return value.filter((entry: unknown) => {
    if (!entry || typeof entry !== 'object') return true;
    const account = entry as Record<string, unknown>;
    const isLegacyDemo =
      String(account.label ?? '') === 'Conta Principal Recebimento de Taxas (4%)' &&
      String(account.bankName ?? '') === 'BAI - Banco Angolano de Investimentos' &&
      String(account.accountHolder ?? '') === 'PAGUEI! Pagamentos Angola' &&
      compact(account.iban) === 'AO06004000008821004019203' &&
      compact(account.nif) === '5417092814' &&
      compact(account.expressPhone) === '923000100';
    return !isLegacyDemo;
  });
}

export async function getPlatformSystemSettings(): Promise<Record<string, unknown>> {
  const defaults = createDefaultServerSystemSettings();
  const db = getDb();
  if (db) {
    const rows = await db
      .select()
      .from(schema.systemSettings)
      .where(eq(schema.systemSettings.id, 'global'))
      .limit(1);
    const row = rows[0];
    if (!row) return defaults;
    const savedConfig = (row.config ?? {}) as Record<string, unknown>;
    return {
      ...defaults,
      ...savedConfig,
      platformBankAccounts: removeLegacyDemoPlatformBankAccounts(
        savedConfig.platformBankAccounts ?? defaults.platformBankAccounts,
      ),
      feePercent: Number(row.feePercent ?? defaults.feePercent),
      minPayoutAoa: Number(row.minPayoutAoa ?? defaults.minPayoutAoa),
      autoApproveMerchants: row.autoApproveMerchants,
      maintenanceMode: row.maintenanceMode,
      updatedAt: formatAngolaDateTime(row.updatedAt),
    };
  }

  const mem = getMemoryStore().systemSettings;
  if (!mem) return defaults;
  const savedConfig = (mem.config ?? {}) as Record<string, unknown>;
  return {
    ...defaults,
    ...savedConfig,
    platformBankAccounts: removeLegacyDemoPlatformBankAccounts(
      savedConfig.platformBankAccounts ?? defaults.platformBankAccounts,
    ),
    feePercent: Number(mem.feePercent ?? defaults.feePercent),
    minPayoutAoa: Number(mem.minPayoutAoa ?? defaults.minPayoutAoa),
    autoApproveMerchants: mem.autoApproveMerchants,
    maintenanceMode: mem.maintenanceMode,
    updatedAt: formatAngolaDateTime(mem.updatedAt),
  };
}

export async function savePlatformSystemSettings(
  input: Record<string, unknown>,
  actorUserId?: string,
): Promise<Record<string, unknown>> {
  const current = await getPlatformSystemSettings();
  const merged: Record<string, unknown> = {
    ...current,
    ...input,
    updatedAt: formatAngolaDateTime(),
  };
  merged.platformBankAccounts = removeLegacyDemoPlatformBankAccounts(merged.platformBankAccounts);

  const feePercent = Math.max(2.5, Math.min(25, Number(merged.feePercent ?? 4)));
  const minPayoutAoa = Math.max(500, Math.round(Number(merged.minPayoutAoa ?? 5000)));
  const autoApproveMerchants = Boolean(merged.autoApproveMerchants);
  const maintenanceMode = Boolean(merged.maintenanceMode);
  const now = new Date();

  const row = {
    id: 'global',
    feePercent: feePercent.toFixed(2),
    minPayoutAoa,
    autoApproveMerchants,
    maintenanceMode,
    config: merged,
    updatedAt: now,
  };

  const db = getDb();
  if (!db && process.env.NODE_ENV === 'production') {
    throw new ApiError(
      503,
      'PERSISTENT_DATABASE_UNAVAILABLE',
      'A base de dados permanente não está disponível. As alterações não foram guardadas. Tente novamente quando a ligação à Neon estiver restabelecida.',
    );
  }
  if (db) {
    await db
      .insert(schema.systemSettings)
      .values(row)
      .onConflictDoUpdate({
        target: schema.systemSettings.id,
        set: {
          feePercent: row.feePercent,
          minPayoutAoa: row.minPayoutAoa,
          autoApproveMerchants: row.autoApproveMerchants,
          maintenanceMode: row.maintenanceMode,
          config: row.config,
          updatedAt: now,
        },
      });
  } else {
    getMemoryStore().systemSettings = row;
  }

  await recordAuditLog({
    actorUserId,
    actorRole: 'admin',
    action: 'admin.system_settings_updated',
    resourceType: 'system_settings',
    resourceId: 'global',
    level: 'info',
    metadata: {
      feePercent,
      minPayoutAoa,
      maintenanceMode,
      platformBankAccountCount: Array.isArray(merged.platformBankAccounts)
        ? merged.platformBankAccounts.length
        : 0,
    },
  });

  return merged;
}

// ============================================================================
// 2. Site CMS Content (Neon `site_content`)
// ============================================================================
export async function getPlatformSiteContent(): Promise<Record<string, unknown>> {
  const db = getDb();
  if (db) {
    const rows = await db
      .select()
      .from(schema.siteContent)
      .where(eq(schema.siteContent.id, 'main'))
      .limit(1);
    if (rows[0]?.content && Object.keys(rows[0].content).length > 0) {
      return { ...DEFAULT_SERVER_SITE_CONTENT, ...rows[0].content };
    }
    return { ...DEFAULT_SERVER_SITE_CONTENT };
  }

  const mem = getMemoryStore().siteContent;
  if (mem?.content && Object.keys(mem.content).length > 0) {
    return { ...DEFAULT_SERVER_SITE_CONTENT, ...mem.content };
  }
  return { ...DEFAULT_SERVER_SITE_CONTENT };
}

export async function savePlatformSiteContent(
  content: Record<string, unknown>,
  actorUserId?: string,
): Promise<Record<string, unknown>> {
  const merged = { ...DEFAULT_SERVER_SITE_CONTENT, ...content };
  const now = new Date();
  const db = getDb();
  if (db) {
    await db
      .insert(schema.siteContent)
      .values({ id: 'main', content: merged, updatedAt: now })
      .onConflictDoUpdate({
        target: schema.siteContent.id,
        set: { content: merged, updatedAt: now },
      });
  } else {
    getMemoryStore().siteContent = { id: 'main', content: merged, updatedAt: now };
  }

  await recordAuditLog({
    actorUserId,
    actorRole: 'admin',
    action: 'admin.cms_updated',
    resourceType: 'site_content',
    resourceId: 'main',
    level: 'info',
  });

  return merged;
}

export async function resetPlatformSiteContent(actorUserId?: string): Promise<Record<string, unknown>> {
  return savePlatformSiteContent({ ...DEFAULT_SERVER_SITE_CONTENT }, actorUserId);
}

// ============================================================================
// 3. Platform Announcements (Neon `platform_announcements`)
// ============================================================================
export async function listPlatformAnnouncements(): Promise<Array<Record<string, unknown>>> {
  const db = getDb();
  let rows: PlatformAnnouncementRecord[];
  if (db) {
    rows = await db
      .select()
      .from(schema.platformAnnouncements)
      .orderBy(desc(schema.platformAnnouncements.createdAt));
  } else {
    rows = Array.from(getMemoryStore().platformAnnouncements.values()).sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
  }

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    message: r.message,
    type: r.type,
    target: r.target,
    variant: r.variant,
    ctaLabel: r.ctaLabel ?? undefined,
    ctaUrl: r.ctaUrl ?? undefined,
    mediaUrl: r.mediaUrl ?? undefined,
    mediaType: r.mediaType ?? undefined,
    active: r.active,
    dismissible: r.dismissible,
    createdAt: r.createdAtLabel || formatAngolaDateTime(r.createdAt),
  }));
}

export async function savePlatformAnnouncements(
  items: Array<Record<string, unknown>>,
  actorUserId?: string,
): Promise<Array<Record<string, unknown>>> {
  const now = new Date();
  const normalized: PlatformAnnouncementRecord[] = items.slice(0, 100).map((item) => ({
    id: String(item.id || generateId('ann')),
    title: String(item.title || 'Aviso PAGUEI!').slice(0, 160),
    message: String(item.message || '').slice(0, 1000),
    type: ['banner', 'modal', 'toast'].includes(String(item.type)) ? String(item.type) : 'banner',
    target: ['all', 'landing', 'merchant'].includes(String(item.target)) ? String(item.target) : 'all',
    variant: ['orange', 'green', 'blue', 'red', 'dark'].includes(String(item.variant))
      ? String(item.variant)
      : 'orange',
    ctaLabel: item.ctaLabel ? String(item.ctaLabel).slice(0, 80) : null,
    ctaUrl: item.ctaUrl ? String(item.ctaUrl).slice(0, 400) : null,
    mediaUrl: item.mediaUrl ? String(item.mediaUrl).slice(0, 400000) : null,
    mediaType: item.mediaType === 'video' ? 'video' : item.mediaType === 'image' ? 'image' : null,
    active: item.active !== false,
    dismissible: item.dismissible !== false,
    createdAtLabel: String(item.createdAt || formatAngolaDateTime(now)),
    createdAt: now,
  }));

  const db = getDb();
  if (db) {
    await db.transaction(async (tx) => {
      await tx.delete(schema.platformAnnouncements);
      if (normalized.length > 0) {
        await tx.insert(schema.platformAnnouncements).values(normalized);
      }
    });
  } else {
    const map = getMemoryStore().platformAnnouncements;
    map.clear();
    for (const rec of normalized) map.set(rec.id, rec);
  }

  await recordAuditLog({
    actorUserId,
    actorRole: 'admin',
    action: 'admin.announcements_saved',
    resourceType: 'platform_announcements',
    level: 'info',
    metadata: { count: normalized.length },
  });

  return listPlatformAnnouncements();
}

// ============================================================================
// 4. Admin Staff & RBAC (Neon `admin_staff`)
// ============================================================================
export async function listPlatformAdminStaff(): Promise<Array<Record<string, unknown>>> {
  const db = getDb();
  let rows: AdminStaffRecord[];
  if (db) {
    rows = await db.select().from(schema.adminStaff).orderBy(desc(schema.adminStaff.createdAt));
  } else {
    rows = Array.from(getMemoryStore().adminStaff.values()).sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
  }

  if (rows.length === 0) {
    const bootstrapEmail = (process.env.ADMIN_BOOTSTRAP_EMAIL || process.env.PAGUEI_ADMIN_BOOTSTRAP_EMAIL || '').trim().toLowerCase();
    if (bootstrapEmail) {
      return [
        {
          id: 'staff-bootstrap',
          name: 'Administrador Principal',
          email: bootstrapEmail,
          role: 'Super Admin',
          active: true,
          permissions: {
            manageUsers: true,
            manageTransactions: true,
            manageSystem: true,
            manageCms: true,
            manageAnnouncements: true,
            manageStaff: true,
            viewLogs: true,
            manageGateway: true,
          },
          lastActive: formatAngolaDateTime(),
          createdAt: formatAngolaDateTime(),
        },
      ];
    }
  }

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role,
    active: r.active,
    permissions: r.permissions,
    lastActive: r.lastActive || formatAngolaDateTime(r.createdAt),
    createdAt: r.createdAtLabel || formatAngolaDateTime(r.createdAt),
  }));
}

export async function savePlatformAdminStaff(
  items: Array<Record<string, unknown>>,
  actorUserId?: string,
): Promise<Array<Record<string, unknown>>> {
  const now = new Date();
  const seenEmails = new Set<string>();
  const normalized: AdminStaffRecord[] = [];

  for (const item of items.slice(0, 100)) {
    const email = String(item.email || '').trim().toLowerCase();
    if (!email || seenEmails.has(email)) continue;
    seenEmails.add(email);
    normalized.push({
      id: String(item.id || generateId('stf')),
      name: String(item.name || email.split('@')[0]).slice(0, 120),
      email,
      role: String(item.role || 'Operações').slice(0, 40),
      active: item.active !== false,
      permissions:
        item.permissions && typeof item.permissions === 'object'
          ? (item.permissions as Record<string, boolean>)
          : {},
      lastActive: String(item.lastActive || formatAngolaDateTime(now)),
      createdAtLabel: String(item.createdAt || formatAngolaDateTime(now)),
      createdAt: now,
    });
  }

  const db = getDb();
  if (db) {
    await db.transaction(async (tx) => {
      await tx.delete(schema.adminStaff);
      if (normalized.length > 0) {
        await tx.insert(schema.adminStaff).values(normalized);
      }
    });
  } else {
    const map = getMemoryStore().adminStaff;
    map.clear();
    for (const rec of normalized) map.set(rec.id, rec);
  }

  await recordAuditLog({
    actorUserId,
    actorRole: 'admin',
    action: 'admin.staff_updated',
    resourceType: 'admin_staff',
    level: 'security',
    metadata: { count: normalized.length },
  });

  return listPlatformAdminStaff();
}

// ============================================================================
// 5. System Logs (Neon `system_logs`)
// ============================================================================
export async function listPlatformSystemLogs(limit = 150): Promise<Array<Record<string, unknown>>> {
  const db = getDb();
  let rows: SystemLogRecord[];
  if (db) {
    rows = await db
      .select()
      .from(schema.systemLogs)
      .orderBy(desc(schema.systemLogs.createdAt))
      .limit(limit);
  } else {
    rows = getMemoryStore().systemLogs.slice(0, limit);
  }

  return rows.map((r) => ({
    id: r.id,
    level: r.level,
    source: r.source,
    message: r.message,
    detail: r.detail ?? undefined,
    resolved: r.resolved,
    timestamp: r.timestampLabel || formatAngolaDateTime(r.createdAt),
  }));
}

export async function appendPlatformSystemLog(params: {
  level: 'info' | 'warning' | 'error' | 'security';
  source: 'gateway' | 'webhook' | 'auth' | 'admin' | 'api' | 'system';
  message: string;
  detail?: string;
}): Promise<Record<string, unknown>> {
  const now = new Date();
  const rec: SystemLogRecord = {
    id: generateId('log'),
    level: params.level,
    source: params.source,
    message: params.message.slice(0, 240),
    detail: params.detail ? params.detail.slice(0, 500) : null,
    resolved: params.level === 'info',
    timestampLabel: formatAngolaDateTime(now),
    createdAt: now,
  };

  const db = getDb();
  if (db) {
    await db.insert(schema.systemLogs).values(rec);
  } else {
    const list = getMemoryStore().systemLogs;
    list.unshift(rec);
    if (list.length > 300) list.length = 300;
  }

  return {
    id: rec.id,
    level: rec.level,
    source: rec.source,
    message: rec.message,
    detail: rec.detail ?? undefined,
    resolved: rec.resolved,
    timestamp: rec.timestampLabel,
  };
}

export async function savePlatformSystemLogs(
  items: Array<Record<string, unknown>>,
): Promise<Array<Record<string, unknown>>> {
  const now = new Date();
  const normalized: SystemLogRecord[] = items.slice(0, 200).map((item) => ({
    id: String(item.id || generateId('log')),
    level: ['info', 'warning', 'error', 'security'].includes(String(item.level))
      ? String(item.level)
      : 'info',
    source: ['gateway', 'webhook', 'auth', 'admin', 'api', 'system'].includes(String(item.source))
      ? String(item.source)
      : 'system',
    message: String(item.message || '').slice(0, 240),
    detail: item.detail ? String(item.detail).slice(0, 500) : null,
    resolved: Boolean(item.resolved),
    timestampLabel: String(item.timestamp || formatAngolaDateTime(now)),
    createdAt: now,
  }));

  // Security events are append-only and cannot be removed through the admin log editor.
  const operationalLogs = normalized.filter((item) => item.level !== 'security');
  const db = getDb();
  if (db) {
    await db.transaction(async (tx) => {
      await tx.delete(schema.systemLogs).where(ne(schema.systemLogs.level, 'security'));
      if (operationalLogs.length > 0) {
        await tx.insert(schema.systemLogs).values(operationalLogs);
      }
    });
  } else {
    const securityLogs = getMemoryStore().systemLogs.filter((item) => item.level === 'security');
    getMemoryStore().systemLogs = [...operationalLogs, ...securityLogs].slice(0, 500);
  }

  return listPlatformSystemLogs(500);
}

// ============================================================================
// 6. Page Views Analytics (Neon `page_views`)
// ============================================================================
export async function getPlatformPageViews(): Promise<{
  landing: number;
  merchantPanel: number;
  adminPanel: number;
  embedCheckout: number;
  dailyHistory: Array<{ day: string; landing: number; merchant: number; embed: number }>;
  lastUpdated: string;
}> {
  const db = getDb();
  let row: PageViewsRecord | null = null;
  if (db) {
    const rows = await db
      .select()
      .from(schema.pageViews)
      .where(eq(schema.pageViews.id, 'global'))
      .limit(1);
    row = rows[0] ?? null;
  } else {
    row = getMemoryStore().pageViews;
  }

  if (!row) {
    return {
      landing: 0,
      merchantPanel: 0,
      adminPanel: 0,
      embedCheckout: 0,
      dailyHistory: createEmptyDailyHistory(),
      lastUpdated: formatAngolaDateTime(),
    };
  }

  return {
    landing: row.landing,
    merchantPanel: row.merchantPanel,
    adminPanel: row.adminPanel,
    embedCheckout: row.embedCheckout,
    dailyHistory:
      Array.isArray(row.dailyHistory) && row.dailyHistory.length === 7
        ? row.dailyHistory
        : createEmptyDailyHistory(),
    lastUpdated: formatAngolaDateTime(row.updatedAt),
  };
}

export async function recordPlatformPageView(
  channel: 'landing' | 'merchantPanel' | 'adminPanel' | 'embedCheckout',
) {
  const cur = await getPlatformPageViews();
  const next = { ...cur, dailyHistory: cur.dailyHistory.map((d) => ({ ...d })) };
  next[channel] += 1;

  const jsDay = new Date().getDay();
  const idx = jsDay === 0 ? 6 : jsDay - 1;
  const bucket = next.dailyHistory[idx];
  if (bucket) {
    if (channel === 'landing') bucket.landing += 1;
    if (channel === 'merchantPanel') bucket.merchant += 1;
    if (channel === 'embedCheckout') bucket.embed += 1;
  }

  const now = new Date();
  const rec: PageViewsRecord = {
    id: 'global',
    landing: next.landing,
    merchantPanel: next.merchantPanel,
    adminPanel: next.adminPanel,
    embedCheckout: next.embedCheckout,
    dailyHistory: next.dailyHistory,
    updatedAt: now,
  };

  const db = getDb();
  if (db) {
    await db
      .insert(schema.pageViews)
      .values(rec)
      .onConflictDoUpdate({
        target: schema.pageViews.id,
        set: {
          landing: rec.landing,
          merchantPanel: rec.merchantPanel,
          adminPanel: rec.adminPanel,
          embedCheckout: rec.embedCheckout,
          dailyHistory: rec.dailyHistory,
          updatedAt: now,
        },
      });
  } else {
    getMemoryStore().pageViews = rec;
  }

  return { ...next, lastUpdated: formatAngolaDateTime(now) };
}

export async function resetPlatformPageViews() {
  const now = new Date();
  const rec: PageViewsRecord = {
    id: 'global',
    landing: 0,
    merchantPanel: 0,
    adminPanel: 0,
    embedCheckout: 0,
    dailyHistory: createEmptyDailyHistory(),
    updatedAt: now,
  };
  const db = getDb();
  if (db) {
    await db
      .insert(schema.pageViews)
      .values(rec)
      .onConflictDoUpdate({
        target: schema.pageViews.id,
        set: {
          landing: 0,
          merchantPanel: 0,
          adminPanel: 0,
          embedCheckout: 0,
          dailyHistory: rec.dailyHistory,
          updatedAt: now,
        },
      });
  } else {
    getMemoryStore().pageViews = rec;
  }
  return getPlatformPageViews();
}

// ============================================================================
// 7. Support Tickets (Neon `support_tickets`, strict tenant isolation)
// ============================================================================
export async function listMerchantSupportTickets(merchantId: string, userId?: string) {
  const db = getDb();
  let rows: SupportTicketRecord[];
  if (db) {
    rows = await db
      .select()
      .from(schema.supportTickets)
      .where(eq(schema.supportTickets.merchantId, merchantId))
      .orderBy(desc(schema.supportTickets.createdAt));
  } else {
    rows = Array.from(getMemoryStore().supportTickets.values())
      .filter((t) => t.merchantId === merchantId || (userId && t.userId === userId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  return rows.map((r) => ({
    id: r.id,
    merchantId: r.merchantId ?? undefined,
    merchantName: r.merchantName ?? undefined,
    subject: r.subject,
    message: r.message,
    status: r.status,
    createdAt: r.createdAtLabel || formatAngolaDateTime(r.createdAt),
  }));
}

export async function listAllAdminSupportTickets() {
  const db = getDb();
  let rows: SupportTicketRecord[];
  if (db) {
    rows = await db
      .select()
      .from(schema.supportTickets)
      .orderBy(desc(schema.supportTickets.createdAt))
      .limit(200);
  } else {
    rows = Array.from(getMemoryStore().supportTickets.values()).sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
  }

  return rows.map((r) => ({
    id: r.id,
    merchantId: r.merchantId ?? undefined,
    merchantName: r.merchantName ?? undefined,
    subject: r.subject,
    message: r.message,
    status: r.status,
    createdAt: r.createdAtLabel || formatAngolaDateTime(r.createdAt),
  }));
}

export async function createMerchantSupportTicket(params: {
  userId: string;
  merchantId: string;
  merchantName: string;
  subject: string;
  message: string;
}) {
  const now = new Date();
  const rec: SupportTicketRecord = {
    id: generateId('tkt'),
    userId: params.userId,
    merchantId: params.merchantId,
    merchantName: params.merchantName.slice(0, 120),
    subject: params.subject.trim().slice(0, 160),
    message: params.message.trim().slice(0, 2000),
    status: 'Em análise',
    createdAtLabel: formatAngolaDateTime(now),
    createdAt: now,
    updatedAt: now,
  };

  const db = getDb();
  if (db) {
    await db.insert(schema.supportTickets).values(rec);
  } else {
    getMemoryStore().supportTickets.set(rec.id, rec);
  }

  return {
    id: rec.id,
    merchantId: rec.merchantId ?? undefined,
    merchantName: rec.merchantName ?? undefined,
    subject: rec.subject,
    message: rec.message,
    status: rec.status,
    createdAt: rec.createdAtLabel,
  };
}

export async function updateAdminSupportTicketStatus(
  ticketId: string,
  status: 'Em análise' | 'Respondido' | 'Resolvido',
  actorUserId?: string,
) {
  const now = new Date();
  const db = getDb();
  if (db) {
    const [updated] = await db
      .update(schema.supportTickets)
      .set({ status, updatedAt: now })
      .where(eq(schema.supportTickets.id, ticketId))
      .returning();
    if (!updated) throw new ApiError(404, 'TICKET_NOT_FOUND', 'Ticket não encontrado.');
  } else {
    const cur = getMemoryStore().supportTickets.get(ticketId);
    if (!cur) throw new ApiError(404, 'TICKET_NOT_FOUND', 'Ticket não encontrado.');
    getMemoryStore().supportTickets.set(ticketId, { ...cur, status, updatedAt: now });
  }

  await recordAuditLog({
    actorUserId,
    actorRole: 'admin',
    action: 'admin.ticket_status_updated',
    resourceType: 'support_ticket',
    resourceId: ticketId,
    level: 'info',
    metadata: { status },
  });

  return listAllAdminSupportTickets();
}

// ============================================================================
// 8. Payment Links Public Lookup & Full Sync (Neon `payment_links`)
// ============================================================================
export async function findPublicPaymentLinkBySlug(slug: string): Promise<Record<string, unknown> | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return null;

  const db = getDb();
  let link: PaymentLinkRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.paymentLinks)
      .where(and(eq(schema.paymentLinks.slug, cleanSlug), eq(schema.paymentLinks.active, true)))
      .limit(1);
    link = rows[0];
  } else {
    for (const item of getMemoryStore().paymentLinks.values()) {
      if (item.slug === cleanSlug && item.active) {
        link = item;
        break;
      }
    }
  }
  if (!link) return null;

  const merchant = await repo.findMerchantById(link.merchantId);
  const meta = (link.metadata ?? {}) as Record<string, unknown>;

  return {
    id: link.id,
    slug: link.slug,
    url: link.url,
    productName: link.productName,
    description: link.description ?? undefined,
    amount: link.amountAoa,
    allowCustomAmount: link.allowCustomAmount,
    customFeePercent: Number(meta.customFeePercent ?? 0),
    feePayer: meta.feePayer === 'merchant' ? 'merchant' : 'customer',
    theme: link.theme === 'light' ? 'light' : 'black',
    accentColor: (meta.accentColor as string | undefined) || link.accentColor || 'orange',
    ctaText: meta.ctaText as string | undefined,
    logoUrl: meta.logoUrl as string | undefined,
    bannerUrl: link.bannerUrl ?? (meta.bannerUrl as string | undefined),
    enabledMethods: meta.enabledMethods as Record<string, boolean> | undefined,
    successMessage: meta.successMessage as string | undefined,
    redirectUrl: link.redirectUrl ?? undefined,
    merchantId: link.merchantId,
    merchantName: merchant?.businessName || (meta.merchantName as string | undefined),
    merchantIban: merchant?.iban || (meta.merchantIban as string | undefined),
    merchantBi: merchant?.biNumber || (meta.merchantBi as string | undefined),
    merchantExpress: merchant?.expressPhone || (meta.merchantExpress as string | undefined),
    active: link.active,
    clicks: link.clicks,
    paidCount: link.paidCount,
    createdAt: formatAngolaDateTime(link.createdAt),
  };
}

export async function syncMerchantPaymentLinks(
  merchant: MerchantRecord,
  items: Array<Record<string, unknown>>,
): Promise<PaymentLinkRecord[]> {
  const now = new Date();
  const normalized: PaymentLinkRecord[] = items.slice(0, 200).map((item) => {
    const slug = slugifySafe(String(item.slug || item.productName || 'pagamento'));
    const metadata: Record<string, unknown> = {
      customFeePercent: Number(item.customFeePercent ?? 0),
      feePayer: item.feePayer === 'merchant' ? 'merchant' : 'customer',
      accentColor: item.accentColor ?? 'orange',
      ctaText: item.ctaText ?? undefined,
      logoUrl: item.logoUrl ?? undefined,
      enabledMethods: item.enabledMethods ?? undefined,
      successMessage: item.successMessage ?? undefined,
      merchantName: merchant.businessName,
      merchantIban: merchant.iban || undefined,
      merchantBi: merchant.biNumber || undefined,
      merchantExpress: merchant.expressPhone || undefined,
    };
    return {
      id: String(item.id || generateId('plink')),
      merchantId: merchant.id,
      environment: merchant.livePaymentsEnabled && merchant.approvalStatus === 'approved' ? 'live' : 'test',
      slug,
      url: String(item.url || `https://${slug}.paguei.ao`),
      productName: String(item.productName || 'Pagamento').slice(0, 120),
      description: item.description ? String(item.description).slice(0, 300) : null,
      amountAoa: Math.max(0, Math.round(Number(item.amount ?? item.amountAoa ?? 0))),
      allowCustomAmount: Boolean(item.allowCustomAmount),
      theme: item.theme === 'light' ? 'light' : 'black',
      accentColor: String(item.accentColor || 'orange').slice(0, 30),
      bannerUrl: item.bannerUrl ? String(item.bannerUrl).slice(0, 400000) : null,
      redirectUrl: item.redirectUrl ? String(item.redirectUrl).slice(0, 300) : null,
      active: item.active !== false,
      clicks: Math.max(0, Number(item.clicks ?? 0)),
      paidCount: Math.max(0, Number(item.paidCount ?? 0)),
      metadata,
      createdAt: now,
    };
  });

  const db = getDb();
  if (db) {
    return db.transaction(async (tx) => {
      await tx.delete(schema.paymentLinks).where(eq(schema.paymentLinks.merchantId, merchant.id));
      if (normalized.length > 0) {
        await tx.insert(schema.paymentLinks).values(normalized).onConflictDoNothing();
      }
      return tx
        .select()
        .from(schema.paymentLinks)
        .where(eq(schema.paymentLinks.merchantId, merchant.id))
        .orderBy(desc(schema.paymentLinks.createdAt));
    });
  }

  const map = getMemoryStore().paymentLinks;
  for (const [key, val] of map.entries()) {
    if (val.merchantId === merchant.id) map.delete(key);
  }
  for (const rec of normalized) map.set(rec.id, rec);
  return normalized;
}

// ============================================================================
// 9. Admin Merchants CRUD (Neon `merchants` + `users` + `merchant_settings`)
// ============================================================================
export function mapApprovalToUiStatus(approvalStatus: string): 'Ativo' | 'Pendente KYC' | 'Suspenso' | 'Banido' {
  switch (approvalStatus) {
    case 'approved':
      return 'Ativo';
    case 'suspended':
      return 'Suspenso';
    case 'rejected':
      return 'Banido';
    default:
      return 'Pendente KYC';
  }
}

export function mapUiStatusToApproval(status: string): {
  approvalStatus: 'approved' | 'pending_review' | 'suspended' | 'rejected';
  livePaymentsEnabled: boolean;
} {
  switch (status) {
    case 'Ativo':
      return { approvalStatus: 'approved', livePaymentsEnabled: true };
    case 'Suspenso':
      return { approvalStatus: 'suspended', livePaymentsEnabled: false };
    case 'Banido':
      return { approvalStatus: 'rejected', livePaymentsEnabled: false };
    default:
      return { approvalStatus: 'pending_review', livePaymentsEnabled: false };
  }
}

export async function adminListMerchantsFormatted() {
  const [merchants, allKeys] = await Promise.all([repo.listMerchants(), repo.listAllApiKeys()]);
  const db = getDb();
  let allPayments: Array<{ merchantId: string; amountAoa: number; status: string }> = [];
  if (db) {
    allPayments = await db
      .select({
        merchantId: schema.payments.merchantId,
        amountAoa: schema.payments.amountAoa,
        status: schema.payments.status,
      })
      .from(schema.payments);
  } else {
    allPayments = Array.from(getMemoryStore().payments.values());
  }

  const out = [];
  for (const m of merchants) {
    const settings = await repo.findMerchantSettings(m.id);
    const meta = (m.metadata ?? {}) as Record<string, unknown>;
    const mPayments = allPayments.filter((p) => p.merchantId === m.id);
    const mKeys = allKeys.filter((k) => k.merchantId === m.id && k.status === 'active');
    out.push({
      id: m.id,
      merchantId: m.id,
      slug: m.slug,
      businessName: m.businessName,
      email: m.contactEmail,
      biNumber: m.biNumber || '',
      bankName: m.bankName || 'BAI - Banco Angolano de Investimentos',
      accountHolder: m.accountHolder || m.businessName,
      iban: m.iban || '',
      expressPhone: m.expressPhone || '',
      province: m.province || 'Luanda',
      status: mapApprovalToUiStatus(m.approvalStatus),
      approvalStatus: m.approvalStatus,
      livePaymentsEnabled: m.livePaymentsEnabled,
      banReason: m.suspensionReason ?? (meta.banReason as string | undefined),
      totalVolume: mPayments
        .filter((p) => p.status === 'succeeded')
        .reduce((sum, p) => sum + p.amountAoa, 0),
      txCount: mPayments.length,
      apiKeysCount: mKeys.length,
      authorizedDomains: settings?.authorizedDomains ?? [`${m.slug}.paguei.ao`],
      createdAt: formatAngolaDateTime(m.createdAt),
    });
  }
  return out;
}

export async function adminCreateMerchantRecord(params: {
  businessName: string;
  email: string;
  biNumber?: string;
  iban?: string;
  expressPhone?: string;
  province?: string;
  bankName?: string;
  status?: string;
  actorUserId?: string;
}) {
  const email = params.email.trim().toLowerCase();
  const now = new Date();

  let user = await repo.findUserByEmail(email);
  if (!user) {
    const tempHash = await hashPassword(`Pg_${generateId('pwd')}_${Date.now()}`);
    user = await repo.insertUser({
      id: generateId('usr'),
      email,
      passwordHash: tempHash,
      role: 'merchant',
      status: 'active',
      emailVerifiedAt: now,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    });
    await repo.insertUserProfile({
      id: generateId('prf'),
      userId: user.id,
      fullName: params.businessName.trim().slice(0, 120),
      phone: params.expressPhone || null,
      avatarUrl: null,
      biNumber: params.biNumber || null,
      province: params.province || 'Luanda',
      locale: 'pt-AO',
      createdAt: now,
      updatedAt: now,
    });
  }

  const requestedStatus = params.status || 'Pendente KYC';
  const hasValidBi = /^[A-Z0-9]{8,20}$/i.test((params.biNumber || '').trim());
  const hasValidIban = /^AO\d{23}$/.test((params.iban || '').replace(/\s/g, '').toUpperCase());
  const hasValidPhone = /^9\d{8}$/.test((params.expressPhone || '').replace(/\D/g, ''));
  if (requestedStatus === 'Ativo' && (!hasValidBi || !hasValidIban || !hasValidPhone)) {
    throw new ApiError(
      422,
      'MERCHANT_KYC_INCOMPLETE',
      'Não é possível activar pagamentos reais: BI, IBAN angolano e telefone Multicaixa Express válidos são obrigatórios.',
    );
  }
  const mapped = mapUiStatusToApproval(requestedStatus);
  const slug = `${slugifySafe(params.businessName)}-${Math.floor(1000 + Math.random() * 8999)}`;
  const merchant: MerchantRecord = {
    id: generateId('mrc'),
    ownerUserId: user.id,
    slug,
    businessName: params.businessName.trim().slice(0, 120),
    contactEmail: email,
    accountMode: 'Particular (BI)',
    biNumber: params.biNumber?.trim() || '',
    bankName: params.bankName?.trim() || '',
    accountHolder: params.businessName.trim().slice(0, 120),
    iban: params.iban?.replace(/\\s/g, '').toUpperCase() || '',
    expressPhone: params.expressPhone?.replace(/\\D/g, '') || '',
    province: params.province || 'Luanda',
    approvalStatus: mapped.approvalStatus,
    livePaymentsEnabled: mapped.livePaymentsEnabled,
    sandboxEnabled: true,
    suspensionReason: null,
    metadata: {},
    createdAt: now,
    updatedAt: now,
  };
  await repo.insertMerchant(merchant);
  await repo.insertMerchantMember({
    id: generateId('mem'),
    merchantId: merchant.id,
    userId: user.id,
    role: 'merchant',
    permissions: ['*'],
    status: 'active',
    createdAt: now,
  });
  await repo.upsertMerchantSettings(merchant.id, {
    authorizedDomains: [`${slug}.paguei.ao`],
  });

  await recordAuditLog({
    merchantId: merchant.id,
    actorUserId: params.actorUserId,
    actorRole: 'admin',
    action: 'admin.merchant_created',
    resourceType: 'merchant',
    resourceId: merchant.id,
    level: 'info',
  });

  return adminListMerchantsFormatted();
}

export async function adminUpdateMerchantRecord(
  merchantId: string,
  patch: Record<string, unknown>,
  actorUserId?: string,
) {
  const existing = await repo.findMerchantById(merchantId);
  if (!existing) throw new ApiError(404, 'MERCHANT_NOT_FOUND', 'Comerciante não encontrado.');

  const statusPatch =
    typeof patch.status === 'string' ? mapUiStatusToApproval(patch.status) : null;

  await repo.updateMerchant(merchantId, {
    ...(typeof patch.businessName === 'string' ? { businessName: patch.businessName } : {}),
    ...(typeof patch.email === 'string' ? { contactEmail: patch.email.trim().toLowerCase() } : {}),
    ...(typeof patch.biNumber === 'string' ? { biNumber: patch.biNumber } : {}),
    ...(typeof patch.bankName === 'string' ? { bankName: patch.bankName } : {}),
    ...(typeof patch.iban === 'string' ? { iban: patch.iban } : {}),
    ...(typeof patch.expressPhone === 'string' ? { expressPhone: patch.expressPhone } : {}),
    ...(typeof patch.province === 'string' ? { province: patch.province } : {}),
    ...(statusPatch ?? {}),
    ...(typeof patch.banReason === 'string' ? { suspensionReason: patch.banReason } : {}),
  });

  if (Array.isArray(patch.authorizedDomains)) {
    await repo.upsertMerchantSettings(merchantId, {
      authorizedDomains: patch.authorizedDomains.map(String),
    });
  }

  await recordAuditLog({
    merchantId,
    actorUserId,
    actorRole: 'admin',
    action: 'admin.merchant_updated',
    resourceType: 'merchant',
    resourceId: merchantId,
    level: 'info',
  });

  return adminListMerchantsFormatted();
}

export async function adminDeleteMerchantRecord(merchantId: string, actorUserId?: string) {
  const deleted = await repo.deleteMerchant(merchantId);
  if (!deleted) throw new ApiError(404, 'MERCHANT_NOT_FOUND', 'Comerciante não encontrado.');

  await recordAuditLog({
    merchantId,
    actorUserId,
    actorRole: 'admin',
    action: 'admin.merchant_deleted',
    resourceType: 'merchant',
    resourceId: merchantId,
    level: 'security',
  });

  return adminListMerchantsFormatted();
}

// ============================================================================
// 10. Transactions Formatting & Global Admin View
// ============================================================================
export function mapPaymentStatusToUi(status: string): 'Liquidado' | 'Confirmado' | 'Pendente' | 'Estornado' {
  switch (status) {
    case 'succeeded':
      return 'Liquidado';
    case 'refunded':
    case 'failed':
    case 'cancelled':
      return 'Estornado';
    default:
      return 'Pendente';
  }
}

export function mapUiStatusToPaymentStatus(status: string): string {
  switch (status) {
    case 'Liquidado':
    case 'Confirmado':
      return 'succeeded';
    case 'Estornado':
      return 'refunded';
    default:
      return 'pending';
  }
}

export async function listFormattedTransactionsForMerchant(merchantId: string) {
  const db = getDb();
  const merchant = await repo.findMerchantById(merchantId);
  let payments = [];
  if (db) {
    payments = await db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.merchantId, merchantId))
      .orderBy(desc(schema.payments.createdAt))
      .limit(200);
  } else {
    payments = Array.from(getMemoryStore().payments.values())
      .filter((p) => p.merchantId === merchantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  return payments.map((p) => ({
    id: p.id,
    merchantId: p.merchantId,
    merchantName: merchant?.businessName || 'Loja PAGUEI!',
    gatewayTransactionId: p.providerTransactionId ?? undefined,
    entity: p.entityCode ?? undefined,
    referenceNumber: p.atmReferenceNumber ?? undefined,
    invoiceUrl: p.invoiceUrl ?? undefined,
    reference: p.reference,
    customer: p.customerName || 'Cliente Angola',
    phone: p.customerPhone || '923000000',
    product: p.productName,
    channel: p.methodCode === 'bank_reference' ? 'Referência Bancária' : 'Multicaixa Express',
    grossAmount: p.amountAoa,
    feeAmount: p.feeAoa,
    netAmount: p.netAoa,
    status: mapPaymentStatusToUi(p.status),
    timestampLabel: formatAngolaDateTime(p.createdAt),
    periodBucket: 'hoje' as const,
  }));
}

export async function listAllFormattedTransactionsForAdmin() {
  const db = getDb();
  const [merchants, payments] = await Promise.all([
    repo.listMerchants(),
    db
      ? db.select().from(schema.payments).orderBy(desc(schema.payments.createdAt)).limit(300)
      : Promise.resolve(
          Array.from(getMemoryStore().payments.values()).sort(
            (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
          ),
        ),
  ]);

  const merchantMap = new Map(merchants.map((m) => [m.id, m.businessName]));
  return payments.map((p) => ({
    id: p.id,
    merchantId: p.merchantId,
    merchantName: merchantMap.get(p.merchantId) || 'Loja PAGUEI!',
    gatewayTransactionId: p.providerTransactionId ?? undefined,
    entity: p.entityCode ?? undefined,
    referenceNumber: p.atmReferenceNumber ?? undefined,
    invoiceUrl: p.invoiceUrl ?? undefined,
    reference: p.reference,
    customer: p.customerName || 'Cliente Angola',
    phone: p.customerPhone || '923000000',
    product: p.productName,
    channel: p.methodCode === 'bank_reference' ? 'Referência Bancária' : 'Multicaixa Express',
    grossAmount: p.amountAoa,
    feeAmount: p.feeAoa,
    netAmount: p.netAoa,
    status: mapPaymentStatusToUi(p.status),
    timestampLabel: formatAngolaDateTime(p.createdAt),
    periodBucket: 'hoje' as const,
  }));
}

export async function adminUpdatePaymentStatus(
  paymentId: string,
  uiStatus: string,
  actorUserId?: string,
) {
  const nextStatus = mapUiStatusToPaymentStatus(uiStatus);
  const now = new Date();
  const db = getDb();
  if (db) {
    await db
      .update(schema.payments)
      .set({ status: nextStatus, updatedAt: now })
      .where(eq(schema.payments.id, paymentId));
    await db
      .update(schema.transactions)
      .set({ status: nextStatus })
      .where(eq(schema.transactions.paymentId, paymentId));
  } else {
    const p = getMemoryStore().payments.get(paymentId);
    if (p) getMemoryStore().payments.set(paymentId, { ...p, status: nextStatus, updatedAt: now });
    for (const [tid, t] of getMemoryStore().transactions.entries()) {
      if (t.paymentId === paymentId) {
        getMemoryStore().transactions.set(tid, { ...t, status: nextStatus });
      }
    }
  }

  await recordAuditLog({
    actorUserId,
    actorRole: 'admin',
    action: 'admin.transaction_status_updated',
    resourceType: 'payment',
    resourceId: paymentId,
    level: 'info',
    metadata: { status: uiStatus },
  });

  return listAllFormattedTransactionsForAdmin();
}

// ============================================================================
// 11. Safe Operational Purge (NEVER deletes sensitive tables!)
// ============================================================================
export const SAFE_PURGEABLE_TABLES = [
  'system_logs',
  'page_views',
] as const;

export const PROTECTED_SENSITIVE_TABLES = [
  'users',
  'user_profiles',
  'sessions',
  'merchants',
  'merchant_profiles',
  'merchant_settings',
  'api_keys',
  'system_settings',
  'admin_staff',
  'webhook_endpoints',
  'webhook_events',
  'webhook_deliveries',
  'provider_webhook_receipts',
  'site_content',
  'platform_announcements',
  'payment_links',
  'support_tickets',
  'payments',
  'payment_intents',
  'transactions',
  'commissions',
  'transfers',
  'settlements',
  'refunds',
  'audit_logs',
  'notifications',
  'integrations',
  'applications',
  'oauth_clients',
  'oauth_access_tokens',
  'oauth_refresh_tokens',
] as const;

export async function purgeOperationalTables(
  tables: string[],
  actorUserId?: string,
): Promise<{
  clearedRemote: number;
  results: Array<{ table: string; status: 'cleared' | 'protected' | 'error'; note: string }>;
}> {
  const db = getDb();
  const results: Array<{ table: string; status: 'cleared' | 'protected' | 'error'; note: string }> = [];

  for (const table of tables) {
    if (!(SAFE_PURGEABLE_TABLES as readonly string[]).includes(table)) {
      results.push({
        table,
        status: 'protected',
        note: 'Tabela fora da lista de limpeza manual — os registos são preservados.',
      });
      continue;
    }

    try {
      if (table === 'system_logs') {
        if (db) {
          await db.delete(schema.systemLogs).where(ne(schema.systemLogs.level, 'security'));
        } else {
          getMemoryStore().systemLogs = getMemoryStore().systemLogs.filter((entry) => entry.level === 'security');
        }
        results.push({ table, status: 'cleared', note: 'Logs operacionais limpos; logs de segurança preservados.' });
      } else if (table === 'page_views') {
        await resetPlatformPageViews();
        results.push({ table, status: 'cleared', note: 'Contadores de visualizações zerados.' });
      }
    } catch {
      results.push({ table, status: 'error', note: 'Erro ao limpar tabela.' });
    }
  }

  await recordAuditLog({
    actorUserId,
    actorRole: 'admin',
    action: 'admin.operational_purge',
    resourceType: 'database',
    level: 'security',
    metadata: { tables, storageMode: getStorageMode() },
  });

  return {
    clearedRemote: results.filter((r) => r.status === 'cleared').length,
    results,
  };
}

// ============================================================================
// 12. Database Inspector for AdminDatabaseModule (Neon PostgreSQL / Memory-Dev)
// ============================================================================
const INSPECTABLE_TABLES = [
  'transactions',
  'merchant_profiles',
  'payment_links',
  'webhook_endpoints',
  'system_settings',
  'support_tickets',
  'site_content',
  'platform_announcements',
  'admin_staff',
  'system_logs',
  'page_views',
] as const;

export type InspectableTableKey = (typeof INSPECTABLE_TABLES)[number];

function maskPreviewRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (/(secret|password|hash|token)/i.test(k)) {
      out[k] = '•••••••• (protegido)';
    } else if ((k === 'iban' || k === 'biNumber') && typeof v === 'string' && v.length > 8) {
      out[k] = `${v.slice(0, 4)}••••${v.slice(-4)}`;
    } else if (v instanceof Date) {
      out[k] = formatAngolaDateTime(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function inspectPlatformDatabase(requestedTable?: string, limit = 8) {
  const db = getDb();
  const storageMode = getStorageMode();
  const neonConfigured = isNeonConfigured();

  const fetchRows = async (key: InspectableTableKey): Promise<Array<Record<string, unknown>>> => {
    if (db) {
      switch (key) {
        case 'transactions':
          return (await db.select().from(schema.payments).orderBy(desc(schema.payments.createdAt)).limit(50)) as unknown as Record<string, unknown>[];
        case 'merchant_profiles':
          return (await db.select().from(schema.merchants).orderBy(desc(schema.merchants.createdAt)).limit(50)) as unknown as Record<string, unknown>[];
        case 'payment_links':
          return (await db.select().from(schema.paymentLinks).orderBy(desc(schema.paymentLinks.createdAt)).limit(50)) as unknown as Record<string, unknown>[];
        case 'webhook_endpoints':
          return (await db.select().from(schema.webhookEndpoints).orderBy(desc(schema.webhookEndpoints.createdAt)).limit(50)) as unknown as Record<string, unknown>[];
        case 'system_settings':
          return (await db.select().from(schema.systemSettings).limit(5)) as unknown as Record<string, unknown>[];
        case 'support_tickets':
          return (await db.select().from(schema.supportTickets).orderBy(desc(schema.supportTickets.createdAt)).limit(50)) as unknown as Record<string, unknown>[];
        case 'site_content':
          return (await db.select().from(schema.siteContent).limit(5)) as unknown as Record<string, unknown>[];
        case 'platform_announcements':
          return (await db.select().from(schema.platformAnnouncements).orderBy(desc(schema.platformAnnouncements.createdAt)).limit(50)) as unknown as Record<string, unknown>[];
        case 'admin_staff':
          return (await db.select().from(schema.adminStaff).orderBy(desc(schema.adminStaff.createdAt)).limit(50)) as unknown as Record<string, unknown>[];
        case 'system_logs':
          return (await db.select().from(schema.systemLogs).orderBy(desc(schema.systemLogs.createdAt)).limit(50)) as unknown as Record<string, unknown>[];
        case 'page_views':
          return (await db.select().from(schema.pageViews).limit(5)) as unknown as Record<string, unknown>[];
      }
    }

    const mem = getMemoryStore();
    switch (key) {
      case 'transactions':
        return Array.from(mem.payments.values()) as unknown as Record<string, unknown>[];
      case 'merchant_profiles':
        return Array.from(mem.merchants.values()) as unknown as Record<string, unknown>[];
      case 'payment_links':
        return Array.from(mem.paymentLinks.values()) as unknown as Record<string, unknown>[];
      case 'webhook_endpoints':
        return Array.from(mem.webhookEndpoints.values()) as unknown as Record<string, unknown>[];
      case 'system_settings':
        return mem.systemSettings ? [mem.systemSettings as unknown as Record<string, unknown>] : [];
      case 'support_tickets':
        return Array.from(mem.supportTickets.values()) as unknown as Record<string, unknown>[];
      case 'site_content':
        return mem.siteContent ? [mem.siteContent as unknown as Record<string, unknown>] : [];
      case 'platform_announcements':
        return Array.from(mem.platformAnnouncements.values()) as unknown as Record<string, unknown>[];
      case 'admin_staff':
        return Array.from(mem.adminStaff.values()) as unknown as Record<string, unknown>[];
      case 'system_logs':
        return mem.systemLogs as unknown as Record<string, unknown>[];
      case 'page_views':
        return mem.pageViews ? [mem.pageViews as unknown as Record<string, unknown>] : [];
    }
  };

  const tables = await Promise.all(
    INSPECTABLE_TABLES.map(async (table) => {
      try {
        const rows = await fetchRows(table);
        return {
          table,
          exists: true,
          accessible: true,
          rowCount: rows.length,
          httpStatus: 200,
        };
      } catch {
        return {
          table,
          exists: false,
          accessible: false,
          rowCount: 0,
          httpStatus: 500,
        };
      }
    }),
  );

  let preview: {
    table: string;
    exists: boolean;
    rowCount: number;
    rows: Record<string, unknown>[];
    note?: string;
  } | null = null;

  if (requestedTable && (INSPECTABLE_TABLES as readonly string[]).includes(requestedTable)) {
    try {
      const rows = await fetchRows(requestedTable as InspectableTableKey);
      preview = {
        table: requestedTable,
        exists: true,
        rowCount: rows.length,
        rows: rows.slice(0, limit).map(maskPreviewRow),
      };
    } catch {
      preview = {
        table: requestedTable,
        exists: false,
        rowCount: 0,
        rows: [],
        note: 'Execute a migração Drizzle (Ativar Tabelas Neon) para criar esta tabela no PostgreSQL.',
      };
    }
  }

  const host = getDatabaseHostLabel();

  const tablesReady = tables.filter((t) => t.exists).length;
  return {
    ok: true,
    configured: neonConfigured,
    connected: true,
    storageMode,
    schemaReady: tablesReady === INSPECTABLE_TABLES.length,
    host,
    hasPostgresUrl: neonConfigured,
    tablesReady,
    tablesTotal: INSPECTABLE_TABLES.length,
    totalRows: tables.reduce((acc, t) => acc + t.rowCount, 0),
    tables,
    preview,
    checkedAt: new Date().toISOString(),
  };
}
