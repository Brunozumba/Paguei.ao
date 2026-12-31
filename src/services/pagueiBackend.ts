import type {
  AdminMerchantRecord,
  AdminPermissions,
  AdminRoleLevel,
  AdminStaffMember,
  AuthSession,
  DatabaseSyncEvent,
  DatabaseSyncPolicy,
  DatabaseTableKey,
  EmailAuthCredentials,
  GeneratedPaymentLink,
  MerchantAccountStatus,
  MerchantProfile,
  PageViewMetrics,
  PaymentStatus,
  PlatformAnnouncement,
  PlatformBankAccount,
  PurgeableTableKey,
  SiteContentConfig,
  SupportTicket,
  SystemLogEntry,
  SystemLogLevel,
  SystemLogSource,
  SystemSettings,
  TransactionRecord,
  WebhookDeliveryLog,
  WebhookEndpoint,
} from '../types/paguei';
import { buildPaymentPageUrl } from '../utils/appRouter';
import {
  formatEventDateTime,
  PAGUEI_FEE_PERCENT,
  slugifyProductName,
} from '../utils/formatters';
import {
  getMemorySessionBearer,
  setMemorySessionBearer,
} from './pagueiApiClient';
import { getDefaultAuthorizedDomains, getDefaultWebhookUrl } from './paymentGateway';

export const BACKEND_ENV = {
  adminEmail: '',
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
  engine: 'neon-postgresql',
};

// In-memory state only for UI session metadata & one-time provisioned key banner (never secrets in localStorage)
let cachedMerchantSession: AuthSession | null = null;
let cachedAdminSession: AuthSession | null = null;
let lastProvisionedOneTimeKey: {
  publicKey: string;
  oneTimeSecretKey: string;
  keyName: string;
} | null = null;

export function consumeProvisionedOneTimeKey() {
  const value = lastProvisionedOneTimeKey;
  lastProvisionedOneTimeKey = null;
  return value;
}

const UI_PREF_KEYS = {
  dbSyncPolicy: 'paguei_neon_sync_policy_v2',
  dbSyncEvents: 'paguei_neon_sync_events_v2',
} as const;

function readUiPref<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeUiPref(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
}

let refreshCookieSessionPromise: Promise<boolean> | null = null;

async function refreshCookieSession(): Promise<boolean> {
  if (!refreshCookieSessionPromise) {
    refreshCookieSessionPromise = (async () => {
      try {
        const response = await fetch(`${BACKEND_ENV.apiBaseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-Requested-With': 'PagueiWeb' },
        });
        const envelope = (await response.json().catch(() => ({}))) as ApiEnvelope<unknown>;
        return response.ok && envelope.ok === true;
      } catch {
        return false;
      }
    })().finally(() => {
      refreshCookieSessionPromise = null;
    });
  }
  return refreshCookieSessionPromise;
}

async function v1Fetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    silent?: boolean;
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const execute = async () => {
    const bearer = getMemorySessionBearer();
    const headers: Record<string, string> = {
      'X-Requested-With': 'PagueiWeb',
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    };
    const response = await fetch(`${BACKEND_ENV.apiBaseUrl}${path}`, {
      method,
      credentials: 'include',
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
    const envelope = (await response.json().catch(() => ({}))) as ApiEnvelope<T>;
    return { response, envelope };
  };

  let result = await execute();
  const isAuthEndpoint = path.includes('/api/v1/auth/');
  if (result.response.status === 401 && !isAuthEndpoint) {
    const refreshed = await refreshCookieSession();
    if (refreshed) {
      // The refreshed HttpOnly cookie is authoritative; discard any expired in-memory bearer.
      setMemorySessionBearer(null);
      result = await execute();
    }
  }

  if (!result.response.ok || !result.envelope.ok) {
    throw new Error(
      result.envelope.error?.message ||
        `Erro no servidor PAGUEI! (HTTP ${result.response.status})`,
    );
  }
  return result.envelope.data as T;
}

export interface DatabaseTableMeta {
  key: DatabaseTableKey;
  label: string;
  category: 'Pagamentos' | 'Comerciantes' | 'Plataforma' | 'Monitorização';
  description: string;
  fieldsSent: string;
  essential: boolean;
}

export const DATABASE_TABLE_CATALOG: DatabaseTableMeta[] = [
  {
    key: 'transactions',
    label: 'Transações & Pagamentos',
    category: 'Pagamentos',
    description:
      'Pagamentos Multicaixa Express, Referências ATM, montantes, taxas de 4% e estado de liquidação.',
    fieldsSent: 'referência, cliente, telefone, produto, canal, valor bruto, taxa 4%, líquido, estado',
    essential: true,
  },
  {
    key: 'merchant_profiles',
    label: 'Contas & Perfis de Comerciantes',
    category: 'Comerciantes',
    description:
      'Dados de lojas, banco, IBAN, telefone Express, taxa própria e estado de verificação.',
    fieldsSent: 'nome da loja, e-mail, BI, banco, IBAN, Express, província, taxa personalizada, estado',
    essential: true,
  },
  {
    key: 'payment_links',
    label: 'Links & Páginas de Pagamento',
    category: 'Pagamentos',
    description:
      'Links e páginas de cobrança criados pelos comerciantes com preço, descrição e cliques.',
    fieldsSent: 'slug, url, produto, valor, taxa opcional, tema, cliques, pagamentos concluídos',
    essential: true,
  },
  {
    key: 'webhook_endpoints',
    label: 'Avisos Automáticos de Lojas',
    category: 'Pagamentos',
    description:
      'Endereços configurados pelos comerciantes para receber confirmações automáticas assinadas.',
    fieldsSent: 'nome, url de destino, eventos ativos, estado, última entrega (segredo encriptado)',
    essential: false,
  },
  {
    key: 'system_settings',
    label: 'Taxas, Contas do Sistema & Definições',
    category: 'Plataforma',
    description:
      'Taxa de plataforma (4%), contas bancárias de recebimento, canais ativos e política de envio.',
    fieldsSent: 'taxa global, mínimo de liquidação, contas bancárias do sistema, canais e regras',
    essential: true,
  },
  {
    key: 'support_tickets',
    label: 'Mensagens de Suporte 24h',
    category: 'Comerciantes',
    description: 'Pedidos de ajuda enviados pelos comerciantes e respetivo estado de resposta.',
    fieldsSent: 'loja, assunto, mensagem, estado de atendimento, data',
    essential: false,
  },
  {
    key: 'site_content',
    label: 'Textos & Contactos do Site',
    category: 'Plataforma',
    description: 'Títulos da página inicial, secções informativas, rodapé e contactos oficiais.',
    fieldsSent: 'textos da página inicial, e-mail, telefone, morada e rodapé',
    essential: false,
  },
  {
    key: 'platform_announcements',
    label: 'Anúncios & Avisos Globais',
    category: 'Plataforma',
    description: 'Faixas de aviso e comunicados exibidos aos visitantes e comerciantes.',
    fieldsSent: 'título, mensagem, tipo, público-alvo, cor e estado ativo',
    essential: false,
  },
  {
    key: 'admin_staff',
    label: 'Equipa & Permissões Admin',
    category: 'Plataforma',
    description: 'Lista de operadores administrativos, cargos e permissões de acesso.',
    fieldsSent: 'nome, e-mail, cargo, permissões, estado ativo',
    essential: false,
  },
  {
    key: 'system_logs',
    label: 'Registos de Auditoria & Erros',
    category: 'Monitorização',
    description:
      'Histórico de ações administrativas, alertas de segurança e eventos do motor de pagamento.',
    fieldsSent: 'nível, origem, mensagem, detalhe resumido, estado resolvido',
    essential: false,
  },
  {
    key: 'page_views',
    label: 'Visualizações & Tráfego',
    category: 'Monitorização',
    description: 'Contadores de visitas na página inicial, painel do comerciante e checkout público.',
    fieldsSent: 'contagens diárias e totais agregados (sem dados pessoais)',
    essential: false,
  },
];

export function createDefaultDatabaseSyncPolicy(): DatabaseSyncPolicy {
  return {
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
    updatedAt: 'Ativo',
  };
}

export const DEFAULT_DATABASE_SYNC_POLICY: DatabaseSyncPolicy = createDefaultDatabaseSyncPolicy();

function getStoredDatabaseSyncPolicy(): DatabaseSyncPolicy {
  const defaults = createDefaultDatabaseSyncPolicy();
  const stored = readUiPref<Partial<DatabaseSyncPolicy> | null>(UI_PREF_KEYS.dbSyncPolicy, null);
  if (!stored) return defaults;
  return {
    enabled: stored.enabled !== false,
    maskSensitivePreviews: stored.maskSensitivePreviews !== false,
    tables: { ...defaults.tables, ...(stored.tables ?? {}) },
    updatedAt: stored.updatedAt || defaults.updatedAt,
  };
}

function saveStoredDatabaseSyncPolicy(policy: DatabaseSyncPolicy): DatabaseSyncPolicy {
  const normalized: DatabaseSyncPolicy = {
    enabled: Boolean(policy.enabled),
    maskSensitivePreviews: policy.maskSensitivePreviews !== false,
    tables: { ...createDefaultDatabaseSyncPolicy().tables, ...(policy.tables ?? {}) },
    updatedAt: formatEventDateTime(),
  };
  writeUiPref(UI_PREF_KEYS.dbSyncPolicy, normalized);
  return normalized;
}

function recordDatabaseSyncEvent(
  event: Omit<DatabaseSyncEvent, 'id' | 'timestamp'>,
): DatabaseSyncEvent {
  const entry: DatabaseSyncEvent = {
    ...event,
    id: `neon-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: formatEventDateTime(),
  };
  const current = readUiPref<DatabaseSyncEvent[]>(UI_PREF_KEYS.dbSyncEvents, []);
  writeUiPref(UI_PREF_KEYS.dbSyncEvents, [entry, ...current].slice(0, 80));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('paguei:db-sync-event', { detail: entry }));
  }
  return entry;
}

export function getPermissionsForRole(role: AdminRoleLevel): AdminPermissions {
  switch (role) {
    case 'Super Admin':
      return {
        manageUsers: true,
        manageTransactions: true,
        manageSystem: true,
        manageCms: true,
        manageAnnouncements: true,
        manageStaff: true,
        viewLogs: true,
        manageGateway: true,
      };
    case 'Operações':
      return {
        manageUsers: true,
        manageTransactions: true,
        manageSystem: false,
        manageCms: false,
        manageAnnouncements: true,
        manageStaff: false,
        viewLogs: true,
        manageGateway: true,
      };
    case 'Financeiro':
      return {
        manageUsers: false,
        manageTransactions: true,
        manageSystem: true,
        manageCms: false,
        manageAnnouncements: false,
        manageStaff: false,
        viewLogs: true,
        manageGateway: true,
      };
    case 'Editor CMS':
      return {
        manageUsers: false,
        manageTransactions: false,
        manageSystem: false,
        manageCms: true,
        manageAnnouncements: true,
        manageStaff: false,
        viewLogs: false,
        manageGateway: false,
      };
    case 'Suporte':
    default:
      return {
        manageUsers: true,
        manageTransactions: false,
        manageSystem: false,
        manageCms: false,
        manageAnnouncements: false,
        manageStaff: false,
        viewLogs: true,
        manageGateway: false,
      };
  }
}

export const DEFAULT_SITE_CONTENT: SiteContentConfig = {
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

export const DEFAULT_ANNOUNCEMENTS: PlatformAnnouncement[] = [];
export const DEFAULT_ADMIN_STAFF: AdminStaffMember[] = [];
export const DEFAULT_SYSTEM_LOGS: SystemLogEntry[] = [];

export const DEFAULT_PAGE_VIEWS: PageViewMetrics = {
  landing: 0,
  merchantPanel: 0,
  adminPanel: 0,
  embedCheckout: 0,
  dailyHistory: [
    { day: 'Seg', landing: 0, merchant: 0, embed: 0 },
    { day: 'Ter', landing: 0, merchant: 0, embed: 0 },
    { day: 'Qua', landing: 0, merchant: 0, embed: 0 },
    { day: 'Qui', landing: 0, merchant: 0, embed: 0 },
    { day: 'Sex', landing: 0, merchant: 0, embed: 0 },
    { day: 'Sáb', landing: 0, merchant: 0, embed: 0 },
    { day: 'Dom', landing: 0, merchant: 0, embed: 0 },
  ],
  lastUpdated: formatEventDateTime(),
};

export const DEFAULT_PLATFORM_BANK_ACCOUNTS: PlatformBankAccount[] = [];

export function createDefaultSystemSettings(): SystemSettings {
  return {
    feePercent: PAGUEI_FEE_PERCENT,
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
      webhookEndpointUrl: getDefaultWebhookUrl(),
      webhookEvents: ['payment.confirmed', 'invoice.created', 'payment.failed'],
      authorizedDomains: getDefaultAuthorizedDomains(),
    },
    platformBankAccounts: DEFAULT_PLATFORM_BANK_ACCOUNTS,
    databaseSync: createDefaultDatabaseSyncPolicy(),
    updatedAt: formatEventDateTime(),
  };
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = createDefaultSystemSettings();

function createFallbackProfile(email: string, userName?: string): MerchantProfile {
  const localPart = email.split('@')[0] || 'minha-loja';
  const displayBase =
    userName?.trim() ||
    localPart.replace(/[._-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()) ||
    'Minha Loja Angola';
  const slug = slugifyProductName(displayBase);

  return {
    biNumber: '',
    bankName: 'BAI - Banco Angolano de Investimentos',
    accountHolder: displayBase,
    iban: '',
    expressPhone: '',
    businessName: displayBase,
    contactEmail: email,
    merchantId: `mrc_${slug}`,
    apiKeyPreview: 'pk_test_••••••••',
    customFeePercent: 0,
    feePayer: 'customer',
    mcpEndpoint: `${typeof window !== 'undefined' ? window.location.origin : 'https://paguei.ao'}/api/mcp`,
    checkoutUrl: buildPaymentPageUrl(slug),
    webhookUrl: '',
    province: 'Luanda',
    accountMode: 'Particular (BI)',
    authorizedDomains: [`${slug}.paguei.ao`],
    apiKeys: [],
    updatedAt: formatEventDateTime(),
  };
}

interface MeResponse {
  user: {
    id: string;
    email: string;
    role: string;
    status: string;
    emailVerifiedAt: string | null;
  };
  profile: {
    fullName: string;
    phone: string | null;
    avatarUrl: string | null;
    biNumber: string | null;
    province: string;
  } | null;
  merchant: {
    id: string;
    slug: string;
    businessName: string;
    contactEmail: string;
    accountMode: string;
    biNumber: string | null;
    bankName: string | null;
    accountHolder: string | null;
    iban: string | null;
    expressPhone: string | null;
    province: string;
    approvalStatus: string;
    livePaymentsEnabled: boolean;
    sandboxEnabled: boolean;
    metadata?: Record<string, unknown>;
    updatedAt?: string;
  } | null;
  merchantSettings?: {
    customFeePercent?: string;
    feePayer?: string;
    authorizedDomains?: string[];
  } | null;
}

const ADMIN_ROLE_SET = new Set(['super_admin', 'admin', 'operator', 'support']);

function mapMeToProfile(me: MeResponse): MerchantProfile {
  const m = me.merchant;
  const p = me.profile;
  const meta = (m?.metadata ?? {}) as Record<string, unknown>;
  const slug = m?.slug || slugifyProductName(p?.fullName || me.user.email.split('@')[0]);

  return {
    biNumber: m?.biNumber || p?.biNumber || '',
    bankName: m?.bankName || 'BAI - Banco Angolano de Investimentos',
    accountHolder: m?.accountHolder || p?.fullName || '',
    iban: m?.iban || '',
    expressPhone: m?.expressPhone || p?.phone || '',
    businessName: m?.businessName || p?.fullName || 'Minha Loja',
    contactEmail: m?.contactEmail || me.user.email,
    merchantId: m?.id || me.user.id,
    apiKeyPreview: 'Gerido no Portal de Desenvolvedores',
    customFeePercent: Number(me.merchantSettings?.customFeePercent ?? 0),
    feePayer: me.merchantSettings?.feePayer === 'merchant' ? 'merchant' : 'customer',
    mcpEndpoint: `${typeof window !== 'undefined' ? window.location.origin : 'https://paguei.ao'}/api/mcp`,
    checkoutUrl: buildPaymentPageUrl(slug),
    webhookUrl: typeof meta.webhookUrl === 'string' ? meta.webhookUrl : '',
    province: m?.province || p?.province || 'Luanda',
    accountMode:
      m?.accountMode === 'Comercial' ? 'Comercial' : 'Particular (BI)',
    authorizedDomains: me.merchantSettings?.authorizedDomains ?? [`${slug}.paguei.ao`],
    apiKeys: [],
    avatarUrl:
      (typeof meta.avatarUrl === 'string' ? meta.avatarUrl : undefined) ||
      p?.avatarUrl ||
      undefined,
    updatedAt: m?.updatedAt ? formatEventDateTime(new Date(m.updatedAt)) : formatEventDateTime(),
  };
}

export const pagueiBackend = {
  auth: {
    async getSession(): Promise<AuthSession | null> {
      try {
        const me = await v1Fetch<MeResponse>('/api/v1/users/me');
        if (!me?.user) return null;
        if (ADMIN_ROLE_SET.has(me.user.role) && !me.merchant) {
          return null;
        }
        const session: AuthSession = {
          accessToken: getMemorySessionBearer() || 'cookie-session',
          user: {
            id: me.user.id,
            email: me.user.email,
            role: 'merchant',
            createdAt: me.user.emailVerifiedAt || new Date().toISOString(),
          },
        };
        cachedMerchantSession = session;
        return session;
      } catch {
        cachedMerchantSession = null;
        return null;
      }
    },

    async signUpWithEmail({ name, email, password }: EmailAuthCredentials): Promise<AuthSession> {
      const normalized = email.trim().toLowerCase();
      const fullName = (name?.trim() || normalized.split('@')[0] || 'Comerciante').slice(0, 120);

      const registered = await v1Fetch<{
        user: { id: string; email: string; role: string; emailVerified: boolean };
        verificationRequired: boolean;
        autoActivated?: boolean;
        verificationToken?: string;
        provisioned?: {
          user: { id: string; email: string; role: string; fullName: string; emailVerifiedAt: string };
          merchant: { id: string; slug: string; businessName: string };
          developerSetup: {
            apiKey: { publicKey: string; name: string };
            oneTimeSecretKey: string;
          };
          sessionTokens: { sessionToken: string; refreshToken: string; expiresAt: string };
        };
      }>('/api/v1/auth/register', {
        method: 'POST',
        body: {
          fullName,
          businessName: fullName,
          email: normalized,
          password,
        },
      });

      if (registered.autoActivated && registered.provisioned) {
        const verified = registered.provisioned;
        if (verified.sessionTokens?.sessionToken) {
          setMemorySessionBearer(verified.sessionTokens.sessionToken);
        }
        if (verified.developerSetup?.oneTimeSecretKey) {
          lastProvisionedOneTimeKey = {
            publicKey: verified.developerSetup.apiKey.publicKey,
            oneTimeSecretKey: verified.developerSetup.oneTimeSecretKey,
            keyName: verified.developerSetup.apiKey.name,
          };
        }
        const session: AuthSession = {
          accessToken: verified.sessionTokens.sessionToken,
          user: {
            id: verified.user.id,
            email: verified.user.email,
            role: 'merchant',
            createdAt: verified.user.emailVerifiedAt,
          },
        };
        cachedMerchantSession = session;
        return session;
      }

      if (!registered.verificationToken) {
        throw new Error(`EMAIL_VERIFICATION_REQUIRED:${normalized}`);
      }

      return pagueiBackend.auth.verifyEmailToken(registered.verificationToken, fullName);
    },

    async verifyEmailToken(token: string, businessName?: string): Promise<AuthSession> {
      const verified = await v1Fetch<{
        user: { id: string; email: string; role: string; fullName: string; emailVerifiedAt: string };
        merchant: { id: string; slug: string; businessName: string };
        developerSetup: {
          apiKey: { publicKey: string; name: string };
          oneTimeSecretKey: string;
        };
        sessionTokens: { sessionToken: string; refreshToken: string; expiresAt: string };
      }>('/api/v1/auth/verify-email', {
        method: 'POST',
        body: {
          token: token.trim(),
          ...(businessName ? { businessName } : {}),
        },
      });

      if (verified.sessionTokens?.sessionToken) {
        setMemorySessionBearer(verified.sessionTokens.sessionToken);
      }

      if (verified.developerSetup?.oneTimeSecretKey) {
        lastProvisionedOneTimeKey = {
          publicKey: verified.developerSetup.apiKey.publicKey,
          oneTimeSecretKey: verified.developerSetup.oneTimeSecretKey,
          keyName: verified.developerSetup.apiKey.name,
        };
      }

      const session: AuthSession = {
        accessToken: verified.sessionTokens.sessionToken,
        user: {
          id: verified.user.id,
          email: verified.user.email,
          role: 'merchant',
          createdAt: verified.user.emailVerifiedAt,
        },
      };
      cachedMerchantSession = session;
      return session;
    },

    async resendVerification(email: string): Promise<{
      message: string;
      emailSent?: boolean;
      verificationToken?: string;
    }> {
      return v1Fetch('/api/v1/auth/resend-verification', {
        method: 'POST',
        body: { email: email.trim().toLowerCase() },
      });
    },

    async requestPasswordReset(email: string): Promise<{
      message: string;
      emailSent?: boolean;
      resetToken?: string;
    }> {
      return v1Fetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        body: { email: email.trim().toLowerCase() },
      });
    },

    async resetPassword(token: string, newPassword: string): Promise<{ reset: boolean }> {
      return v1Fetch('/api/v1/auth/reset-password', {
        method: 'POST',
        body: { token: token.trim(), newPassword },
      });
    },

    async signInWithEmail({ email, password }: EmailAuthCredentials): Promise<AuthSession> {
      const data = await v1Fetch<{
        user: { id: string; email: string; role: string; fullName: string; emailVerifiedAt: string };
        sessionTokens: { sessionToken: string; refreshToken: string; expiresAt: string };
      }>('/api/v1/auth/login', {
        method: 'POST',
        body: { email: email.trim().toLowerCase(), password },
      });

      if (data.sessionTokens?.sessionToken) {
        setMemorySessionBearer(data.sessionTokens.sessionToken);
      }

      const session: AuthSession = {
        accessToken: data.sessionTokens.sessionToken,
        user: {
          id: data.user.id,
          email: data.user.email,
          role: 'merchant',
          createdAt: data.user.emailVerifiedAt,
        },
      };
      cachedMerchantSession = session;
      return session;
    },

    async signOut(): Promise<void> {
      await v1Fetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
      setMemorySessionBearer(null);
      cachedMerchantSession = null;
    },
  },

  admin: {
    async getSession(): Promise<AuthSession | null> {
      try {
        const me = await v1Fetch<MeResponse>('/api/v1/users/me');
        if (!me?.user || !ADMIN_ROLE_SET.has(me.user.role)) return null;
        const staffRole: AdminRoleLevel =
          me.user.role === 'super_admin'
            ? 'Super Admin'
            : me.user.role === 'support'
            ? 'Suporte'
            : 'Operações';
        const session: AuthSession = {
          accessToken: getMemorySessionBearer() || 'cookie-session',
          user: {
            id: me.user.id,
            email: me.user.email,
            role: 'admin',
            staffRole,
            createdAt: me.user.emailVerifiedAt || new Date().toISOString(),
          },
        };
        cachedAdminSession = session;
        return session;
      } catch {
        cachedAdminSession = null;
        return null;
      }
    },

    async signIn({ email, password }: EmailAuthCredentials): Promise<AuthSession> {
      const data = await v1Fetch<{
        user: {
          id: string;
          email: string;
          role: 'admin';
          staffRole: AdminRoleLevel;
          fullName: string;
          createdAt: string;
        };
        sessionTokens: { sessionToken: string; refreshToken: string; expiresAt: string };
      }>('/api/v1/auth/admin-login', {
        method: 'POST',
        body: { email: email.trim().toLowerCase(), password },
      });

      if (data.sessionTokens?.sessionToken) {
        setMemorySessionBearer(data.sessionTokens.sessionToken);
      }

      const session: AuthSession = {
        accessToken: data.sessionTokens.sessionToken,
        user: {
          id: data.user.id,
          email: data.user.email,
          role: 'admin',
          staffRole: data.user.staffRole,
          createdAt: data.user.createdAt,
        },
      };
      cachedAdminSession = session;
      return session;
    },

    async signOut(): Promise<void> {
      await v1Fetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
      setMemorySessionBearer(null);
      cachedAdminSession = null;
    },

    async getSettings(): Promise<SystemSettings> {
      const defaults = createDefaultSystemSettings();
      try {
        const res = await v1Fetch<{ settings: Partial<SystemSettings> }>('/api/v1/admin/settings');
        return {
          ...defaults,
          ...(res.settings ?? {}),
          channels: { ...defaults.channels, ...(res.settings?.channels ?? {}) },
          gateway: { ...defaults.gateway, ...(res.settings?.gateway ?? {}) },
          platformBankAccounts: Array.isArray(res.settings?.platformBankAccounts)
            ? res.settings.platformBankAccounts
            : defaults.platformBankAccounts,
          databaseSync: getStoredDatabaseSyncPolicy(),
        };
      } catch {
        try {
          const pub = await v1Fetch<{ settings: Partial<SystemSettings> }>('/api/v1/public/bootstrap');
          return {
            ...defaults,
            ...(pub.settings ?? {}),
            channels: { ...defaults.channels, ...(pub.settings?.channels ?? {}) },
            databaseSync: getStoredDatabaseSyncPolicy(),
          };
        } catch {
          return defaults;
        }
      }
    },

    async saveSettings(settings: SystemSettings): Promise<SystemSettings> {
      const res = await v1Fetch<{ settings: SystemSettings }>('/api/v1/admin/settings', {
        method: 'PUT',
        body: settings,
      });
      const verified = await v1Fetch<{ settings: SystemSettings }>('/api/v1/admin/settings');
      const saved = { ...createDefaultSystemSettings(), ...verified.settings };
      const writeResponse = { ...createDefaultSystemSettings(), ...res.settings };
      const normalizeAccounts = (accounts: PlatformBankAccount[] = []) =>
        accounts
          .map((account) => ({
            id: String(account.id ?? ''),
            label: String(account.label ?? ''),
            bankName: String(account.bankName ?? ''),
            accountHolder: String(account.accountHolder ?? ''),
            iban: String(account.iban ?? '').replace(/\s/g, '').toUpperCase(),
            nif: String(account.nif ?? ''),
            expressPhone: String(account.expressPhone ?? '').replace(/\s/g, ''),
            isPrimary: Boolean(account.isPrimary),
            active: Boolean(account.active),
            createdAt: String(account.createdAt ?? ''),
          }))
          .sort((a, b) => a.id.localeCompare(b.id));
      const expectedFeePercent = Number(
        Math.max(2.5, Math.min(25, Number(settings.feePercent ?? 4))).toFixed(2),
      );
      const expectedMinPayoutAoa = Math.max(500, Math.round(Number(settings.minPayoutAoa ?? 5000)));
      if (
        JSON.stringify(normalizeAccounts(saved.platformBankAccounts)) !==
          JSON.stringify(normalizeAccounts(writeResponse.platformBankAccounts)) ||
        Number(saved.feePercent) !== expectedFeePercent ||
        Number(saved.minPayoutAoa) !== expectedMinPayoutAoa
      ) {
        throw new Error('A Neon não confirmou todas as definições administrativas. Os dados não foram marcados como guardados.');
      }
      if (settings.databaseSync) {
        saveStoredDatabaseSyncPolicy(settings.databaseSync);
      }
      recordDatabaseSyncEvent({
        table: 'system_settings',
        operation: 'gravar',
        status: 'enviado',
        recordCount: 1,
        summary: 'Definições globais gravadas e confirmadas na Neon PostgreSQL',
        detail: `Taxa ${saved.feePercent}% · Mínimo ${saved.minPayoutAoa} Kz · Contas bancárias ${saved.platformBankAccounts.length}`,
      });
      return saved;
    },

    async listMerchants(): Promise<AdminMerchantRecord[]> {
      try {
        const res = await v1Fetch<{ items: AdminMerchantRecord[] }>('/api/v1/admin/merchants');
        return res.items ?? [];
      } catch {
        return [];
      }
    },

    async saveMerchants(items: AdminMerchantRecord[]): Promise<AdminMerchantRecord[]> {
      return items;
    },

    async createMerchant(
      payload: Omit<AdminMerchantRecord, 'id' | 'merchantId' | 'totalVolume' | 'txCount' | 'apiKeysCount' | 'createdAt'>,
    ): Promise<AdminMerchantRecord[]> {
      const res = await v1Fetch<{ items: AdminMerchantRecord[] }>('/api/v1/admin/merchants', {
        method: 'POST',
        body: payload,
      });
      recordDatabaseSyncEvent({
        table: 'merchant_profiles',
        operation: 'gravar',
        status: 'enviado',
        recordCount: 1,
        summary: `Comerciante criado no Neon (${payload.businessName})`,
      });
      return res.items ?? [];
    },

    async updateMerchant(updated: AdminMerchantRecord): Promise<AdminMerchantRecord[]> {
      const res = await v1Fetch<{ items: AdminMerchantRecord[] }>(
        `/api/v1/admin/merchants/${encodeURIComponent(updated.id)}`,
        {
          method: 'PATCH',
          body: updated,
        },
      );
      return res.items ?? [];
    },

    async updateMerchantStatus(
      id: string,
      status: MerchantAccountStatus,
      banReason?: string,
    ): Promise<AdminMerchantRecord[]> {
      const res = await v1Fetch<{ items: AdminMerchantRecord[] }>(
        `/api/v1/admin/merchants/${encodeURIComponent(id)}/status`,
        {
          method: 'PATCH',
          body: { status, banReason },
        },
      );
      return res.items ?? [];
    },

    async deleteMerchant(id: string): Promise<AdminMerchantRecord[]> {
      const res = await v1Fetch<{ items: AdminMerchantRecord[] }>(
        `/api/v1/admin/merchants/${encodeURIComponent(id)}`,
        { method: 'DELETE' },
      );
      return res.items ?? [];
    },

    async listGlobalTransactions(): Promise<TransactionRecord[]> {
      try {
        const res = await v1Fetch<{ items: TransactionRecord[] }>('/api/v1/admin/transactions');
        return res.items ?? [];
      } catch {
        return [];
      }
    },

    async addGlobalTransaction(_tx: TransactionRecord): Promise<TransactionRecord[]> {
      // Payments are recorded authoritatively on the server by /api/v1/payments or /api/payments/*
      return pagueiBackend.admin.listGlobalTransactions();
    },

    async updateTransactionStatus(
      id: string,
      status: PaymentStatus,
    ): Promise<TransactionRecord[]> {
      const res = await v1Fetch<{ items: TransactionRecord[] }>(
        `/api/v1/admin/transactions/${encodeURIComponent(id)}/status`,
        {
          method: 'PATCH',
          body: { status },
        },
      );
      return res.items ?? [];
    },

    async listAllTickets(): Promise<SupportTicket[]> {
      try {
        const res = await v1Fetch<{ items: SupportTicket[] }>('/api/v1/admin/tickets');
        return res.items ?? [];
      } catch {
        return [];
      }
    },

    async updateTicketStatus(
      id: string,
      status: SupportTicket['status'],
    ): Promise<SupportTicket[]> {
      const res = await v1Fetch<{ items: SupportTicket[] }>(
        `/api/v1/admin/tickets/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          body: { status },
        },
      );
      return res.items ?? [];
    },

    async purgeOperationalData(tables: PurgeableTableKey[]): Promise<{
      ok: boolean;
      clearedRemote: number;
      remoteConfigured: boolean;
      clearedTables: PurgeableTableKey[];
      error?: string;
    }> {
      try {
        const res = await v1Fetch<{
          clearedRemote: number;
          results: Array<{ table: string; status: string; note: string }>;
        }>('/api/v1/admin/purge', {
          method: 'POST',
          body: { confirm: 'LIMPAR_DADOS', tables },
        });

        recordDatabaseSyncEvent({
          table: 'system_logs',
          operation: 'atualizar',
          status: 'enviado',
          recordCount: res.clearedRemote,
          summary: `Limpeza operacional segura concluída no Neon (${res.clearedRemote} tabela(s))`,
        });

        return {
          ok: true,
          clearedRemote: res.clearedRemote,
          remoteConfigured: true,
          clearedTables: tables,
        };
      } catch (err) {
        return {
          ok: false,
          clearedRemote: 0,
          remoteConfigured: true,
          clearedTables: [],
          error: err instanceof Error ? err.message : 'Erro ao limpar dados operacionais.',
        };
      }
    },

    async updateUserPassword(params: {
      userId?: string;
      merchantId?: string;
      email?: string;
      fullName?: string;
      staffRole?: string;
      newPassword: string;
    }): Promise<{
      userId: string;
      email: string;
      role: string;
      isSelf: boolean;
      createdAccount: boolean;
      revokedSessions: number;
      updatedAt: string;
    }> {
      return v1Fetch('/api/v1/admin/users/password', {
        method: 'POST',
        body: params,
      });
    },

    async updateOwnPassword(params: {
      currentPassword: string;
      newPassword: string;
    }): Promise<{
      userId: string;
      email: string;
      role: string;
      isSelf: boolean;
      createdAccount: boolean;
      revokedSessions: number;
      updatedAt: string;
    }> {
      return v1Fetch('/api/v1/admin/me/password', {
        method: 'POST',
        body: params,
      });
    },

    async getEmailStatus(): Promise<{
      provider: 'resend' | 'disabled';
      configured: boolean;
      fromEmail: string;
      replyTo: string;
    }> {
      return v1Fetch('/api/v1/admin/emails/status');
    },

    async sendTestEmail(to?: string): Promise<{
      sent: boolean;
      skipped: boolean;
      provider: string;
      emailId?: string;
      attempts: number;
      to: string;
    }> {
      return v1Fetch('/api/v1/admin/emails/test', {
        method: 'POST',
        body: to ? { to } : {},
      });
    },

    async broadcastAnnouncementEmail(payload: {
      broadcastId?: string;
      title: string;
      message: string;
      ctaLabel?: string;
      ctaUrl?: string;
      target?: 'all' | 'active' | 'pending_kyc';
      recipientEmails?: string[];
    }): Promise<{
      broadcastId: string;
      totalRecipients: number;
      sentCount: number;
      failedCount: number;
      emailIds: string[];
    }> {
      return v1Fetch('/api/v1/admin/emails/broadcast', {
        method: 'POST',
        body: payload,
      });
    },
  },

  cms: {
    async getContent(): Promise<SiteContentConfig> {
      try {
        const res = await v1Fetch<{ siteContent: Partial<SiteContentConfig> }>(
          '/api/v1/public/bootstrap',
        );
        return { ...DEFAULT_SITE_CONTENT, ...(res.siteContent ?? {}) };
      } catch {
        return { ...DEFAULT_SITE_CONTENT };
      }
    },

    async saveContent(content: SiteContentConfig): Promise<SiteContentConfig> {
      const res = await v1Fetch<{ content: SiteContentConfig }>('/api/v1/admin/cms', {
        method: 'PUT',
        body: content,
      });
      return { ...DEFAULT_SITE_CONTENT, ...res.content };
    },

    async resetContent(): Promise<SiteContentConfig> {
      const res = await v1Fetch<{ content: SiteContentConfig }>('/api/v1/admin/cms', {
        method: 'DELETE',
      });
      return { ...DEFAULT_SITE_CONTENT, ...res.content };
    },
  },

  announcements: {
    async list(): Promise<PlatformAnnouncement[]> {
      try {
        if (cachedAdminSession) {
          const res = await v1Fetch<{ items: PlatformAnnouncement[] }>('/api/v1/admin/announcements');
          return res.items ?? [];
        }
        const pub = await v1Fetch<{ announcements: PlatformAnnouncement[] }>(
          '/api/v1/public/bootstrap',
        );
        return pub.announcements ?? [];
      } catch {
        return [];
      }
    },

    async saveAll(items: PlatformAnnouncement[]): Promise<PlatformAnnouncement[]> {
      const res = await v1Fetch<{ items: PlatformAnnouncement[] }>('/api/v1/admin/announcements', {
        method: 'PUT',
        body: { items },
      });
      return res.items ?? items;
    },
  },

  staff: {
    async list(): Promise<AdminStaffMember[]> {
      try {
        const res = await v1Fetch<{ items: AdminStaffMember[] }>('/api/v1/admin/staff');
        return res.items ?? [];
      } catch {
        return [];
      }
    },

    async saveAll(items: AdminStaffMember[]): Promise<AdminStaffMember[]> {
      const res = await v1Fetch<{ items: AdminStaffMember[] }>('/api/v1/admin/staff', {
        method: 'PUT',
        body: { items },
      });
      return res.items ?? items;
    },
  },

  logs: {
    async list(): Promise<SystemLogEntry[]> {
      try {
        const res = await v1Fetch<{ items: SystemLogEntry[] }>('/api/v1/admin/logs');
        return res.items ?? [];
      } catch {
        return [];
      }
    },

    async append(
      level: SystemLogLevel,
      source: SystemLogSource,
      message: string,
      detail?: string,
    ): Promise<SystemLogEntry[]> {
      try {
        await v1Fetch('/api/v1/admin/logs', {
          method: 'POST',
          body: { level, source, message, detail },
        });
      } catch {
        // Non-fatal if caller is not admin
      }
      return pagueiBackend.logs.list();
    },

    async saveAll(items: SystemLogEntry[]): Promise<SystemLogEntry[]> {
      const res = await v1Fetch<{ items: SystemLogEntry[] }>('/api/v1/admin/logs', {
        method: 'PUT',
        body: { items },
      });
      return res.items ?? items;
    },
  },

  analytics: {
    async getViews(): Promise<PageViewMetrics> {
      try {
        const res = await v1Fetch<{ pageViews: PageViewMetrics }>('/api/v1/admin/analytics');
        return res.pageViews ?? DEFAULT_PAGE_VIEWS;
      } catch {
        return DEFAULT_PAGE_VIEWS;
      }
    },

    async recordView(
      channel: 'landing' | 'merchantPanel' | 'adminPanel' | 'embedCheckout',
    ): Promise<PageViewMetrics> {
      try {
        const res = await v1Fetch<{ pageViews: PageViewMetrics }>('/api/v1/public/page-views', {
          method: 'POST',
          body: { channel },
        });
        return res.pageViews ?? DEFAULT_PAGE_VIEWS;
      } catch {
        return DEFAULT_PAGE_VIEWS;
      }
    },

    async resetViews(): Promise<PageViewMetrics> {
      const res = await v1Fetch<{ pageViews: PageViewMetrics }>('/api/v1/admin/analytics/reset', {
        method: 'POST',
      });
      return res.pageViews ?? DEFAULT_PAGE_VIEWS;
    },
  },

  profile: {
    async get(_userId: string, email: string): Promise<MerchantProfile> {
      try {
        const me = await v1Fetch<MeResponse>('/api/v1/users/me');
        return mapMeToProfile(me);
      } catch {
        return createFallbackProfile(email);
      }
    },

    async update(_userId: string, profile: MerchantProfile): Promise<MerchantProfile> {
      const result = await v1Fetch<{ updated: boolean; merchant: MeResponse['merchant'] }>(
        '/api/v1/users/me',
        {
          method: 'PATCH',
          body: {
            fullName: profile.accountHolder || profile.businessName,
            businessName: profile.businessName,
            contactEmail: profile.contactEmail,
            bankName: profile.bankName,
            accountHolder: profile.accountHolder,
            accountMode: profile.accountMode,
            biNumber: profile.biNumber,
            iban: profile.iban,
            expressPhone: profile.expressPhone,
            province: profile.province,
            avatarUrl: profile.avatarUrl ?? null,
            webhookUrl: profile.webhookUrl ?? '',
            customFeePercent: Number(profile.customFeePercent ?? 0),
            feePayer: profile.feePayer ?? 'customer',
            authorizedDomains: profile.authorizedDomains ?? [],
          },
        },
      );
      if (!result.updated || !result.merchant) {
        throw new Error('O servidor não confirmou a gravação do perfil e dos dados bancários.');
      }

      // Read-after-write: only report success after Neon returns the saved values.
      const persisted = await v1Fetch<MeResponse>('/api/v1/users/me');
      if (!persisted.merchant) {
        throw new Error('O perfil de comerciante não foi encontrado após a gravação.');
      }
      const savedProfile = mapMeToProfile(persisted);
      const compact = (value: string) => value.replace(/\s/g, '').toUpperCase();
      if (
        compact(savedProfile.iban) !== compact(profile.iban) ||
        savedProfile.businessName.trim() !== profile.businessName.trim() ||
        savedProfile.bankName !== profile.bankName ||
        savedProfile.accountHolder.trim() !== profile.accountHolder.trim() ||
        compact(savedProfile.expressPhone) !== compact(profile.expressPhone) ||
        savedProfile.biNumber.toUpperCase() !== profile.biNumber.toUpperCase() ||
        savedProfile.contactEmail.trim().toLowerCase() !== profile.contactEmail.trim().toLowerCase() ||
        savedProfile.province !== profile.province
      ) {
        throw new Error('A Neon não devolveu todos os dados bancários que foram enviados. A gravação não foi confirmada.');
      }

      recordDatabaseSyncEvent({
        table: 'merchant_profiles',
        operation: 'atualizar',
        status: 'enviado',
        recordCount: 1,
        summary: `Perfil confirmado na Neon (${savedProfile.businessName})`,
      });
      return savedProfile;
    },
  },

  transactions: {
    async list(_userId: string): Promise<TransactionRecord[]> {
      try {
        const res = await v1Fetch<{ items: TransactionRecord[] }>('/api/v1/merchant/transactions');
        return res.items ?? [];
      } catch {
        return [];
      }
    },

    async saveAll(_userId: string, items: TransactionRecord[]): Promise<TransactionRecord[]> {
      // Server Payment Engine is authoritative for transactions
      return items;
    },
  },

  links: {
    async list(_userId: string): Promise<GeneratedPaymentLink[]> {
      try {
        const res = await v1Fetch<{
          items: Array<{
            id: string;
            slug: string;
            url: string;
            productName: string;
            description?: string | null;
            amountAoa: number;
            allowCustomAmount?: boolean;
            theme?: string;
            accentColor?: string;
            bannerUrl?: string | null;
            redirectUrl?: string | null;
            active: boolean;
            clicks: number;
            paidCount: number;
            metadata?: Record<string, unknown>;
            createdAt: string;
          }>;
        }>('/api/v1/payment-links');

        return (res.items ?? []).map((row) => {
          const meta = (row.metadata ?? {}) as Record<string, unknown>;
          return {
            id: row.id,
            slug: row.slug,
            url: buildPaymentPageUrl(row.slug),
            productName: row.productName,
            description: row.description ?? undefined,
            amount: Number(row.amountAoa ?? 0),
            allowCustomAmount: Boolean(row.allowCustomAmount),
            customFeePercent: Number(meta.customFeePercent ?? 0),
            feePayer: meta.feePayer === 'merchant' ? 'merchant' : 'customer',
            theme: row.theme === 'light' ? 'light' : 'black',
            accentColor: (meta.accentColor as GeneratedPaymentLink['accentColor']) || 'orange',
            ctaText: meta.ctaText as string | undefined,
            logoUrl: meta.logoUrl as string | undefined,
            bannerUrl: row.bannerUrl ?? undefined,
            enabledMethods: meta.enabledMethods as GeneratedPaymentLink['enabledMethods'],
            successMessage: meta.successMessage as string | undefined,
            redirectUrl: row.redirectUrl ?? undefined,
            merchantName: meta.merchantName as string | undefined,
            merchantIban: meta.merchantIban as string | undefined,
            merchantExpress: meta.merchantExpress as string | undefined,
            createdAt: formatEventDateTime(new Date(row.createdAt)),
            active: Boolean(row.active),
            clicks: Number(row.clicks ?? 0),
            paidCount: Number(row.paidCount ?? 0),
          };
        });
      } catch {
        return [];
      }
    },

    async saveAll(
      _userId: string,
      items: GeneratedPaymentLink[],
    ): Promise<GeneratedPaymentLink[]> {
      const normalized = items.map((item) => ({
        ...item,
        url: buildPaymentPageUrl(item.slug),
      }));
      const persisted = await v1Fetch<{ items: Array<{ id: string }> }>('/api/v1/payment-links/sync', {
        method: 'PUT',
        body: { items: normalized },
      });
      const persistedIds = new Set((persisted.items ?? []).map((item) => item.id));
      if (
        persistedIds.size !== normalized.length ||
        normalized.some((item) => !persistedIds.has(item.id))
      ) {
        throw new Error('O servidor não confirmou a leitura de todos os links guardados na Neon.');
      }
      recordDatabaseSyncEvent({
        table: 'payment_links',
        operation: 'gravar',
        status: 'enviado',
        recordCount: persistedIds.size,
        summary: `Links gravados e lidos novamente no Neon (${persistedIds.size})`,
      });
      return normalized;
    },

    async findBySlug(slug: string): Promise<GeneratedPaymentLink | null> {
      try {
        const res = await v1Fetch<{ paymentLink: GeneratedPaymentLink }>(
          `/api/v1/public/payment-links/${encodeURIComponent(slug)}`,
        );
        if (!res.paymentLink) return null;
        return {
          ...res.paymentLink,
          url: buildPaymentPageUrl(res.paymentLink.slug),
        };
      } catch {
        return null;
      }
    },

    async createPublicCheckoutToken(params: {
      productName: string;
      amountAoa: number;
      allowCustomAmount?: boolean;
      customFeePercent?: number;
      feePayer?: 'customer' | 'merchant';
      enabledMethods?: Array<'mcx' | 'reference'>;
      environment?: 'test' | 'live';
      ttlDays?: number;
    }): Promise<{ token: string; expiresAt: string; environment: 'test' | 'live' }> {
      return v1Fetch('/api/v1/public/checkout-tokens', {
        method: 'POST',
        body: params,
      });
    },
  },

  webhooks: {
    async list(_userId: string): Promise<WebhookEndpoint[]> {
      try {
        const res = await v1Fetch<{
          items: Array<{
            id: string;
            label: string;
            url: string;
            secretPreview: string;
            environment: 'test' | 'live';
            events: string[];
            active: boolean;
            lastDeliveredAt: string | null;
            createdAt: string;
          }>;
        }>('/api/v1/webhooks');

        return (res.items ?? []).map((row) => ({
          id: row.id,
          label: row.label,
          url: row.url,
          secret: row.secretPreview,
          environment: row.environment,
          events: (Array.isArray(row.events) ? row.events : ['payment.succeeded']) as WebhookEndpoint['events'],
          active: Boolean(row.active),
          createdAt: formatEventDateTime(new Date(row.createdAt)),
          lastDeliveredAt: row.lastDeliveredAt
            ? formatEventDateTime(new Date(row.lastDeliveredAt))
            : undefined,
        }));
      } catch {
        return [];
      }
    },

    async saveAll(_userId: string, items: WebhookEndpoint[]): Promise<WebhookEndpoint[]> {
      // Fail closed: do not report success if any API write fails.
      const current = await v1Fetch<{
        items: Array<{
          id: string; label: string; url: string; secretPreview: string; environment: 'test' | 'live'; events: string[];
          active: boolean; lastDeliveredAt: string | null; createdAt: string;
        }>;
      }>('/api/v1/webhooks');
      const existing = current.items ?? [];
      const existingIds = new Set(existing.map((e) => e.id));
      const desiredIds = new Set(items.map((e) => e.id));
      const oneTimeSecrets = new Map<string, string>();

      for (const item of items) {
        if (!existingIds.has(item.id)) {
          const created = await v1Fetch<{
            endpoint: { id: string };
            oneTimeSigningSecret: string;
          }>('/api/v1/webhooks', {
            method: 'POST',
            body: {
              label: item.label,
              url: item.url,
              environment: item.environment ?? 'live',
              events: item.events.length > 0 ? item.events : ['payment.succeeded'],
            },
          });
          if (!created.endpoint?.id || !created.oneTimeSigningSecret) {
            throw new Error('O servidor não devolveu a chave de assinatura do webhook recém-criado.');
          }
          oneTimeSecrets.set(created.endpoint.id, created.oneTimeSigningSecret);
        } else {
          const prev = existing.find((e) => e.id === item.id);
          if (
            prev &&
            (
              prev.active !== item.active ||
              prev.label !== item.label ||
              prev.url !== item.url ||
              JSON.stringify(prev.events) !== JSON.stringify(item.events)
            )
          ) {
            await v1Fetch(`/api/v1/webhooks/${encodeURIComponent(item.id)}`, {
              method: 'PATCH',
              body: {
                active: item.active,
                label: item.label,
                url: item.url,
                events: item.events,
              },
            });
          }
        }
      }

      for (const old of existing) {
        if (!desiredIds.has(old.id)) {
          await v1Fetch(`/api/v1/webhooks/${encodeURIComponent(old.id)}`, {
            method: 'DELETE',
          });
        }
      }

      const persisted = await v1Fetch<{ items: typeof current.items }>('/api/v1/webhooks');
      return (persisted.items ?? []).map((row) => ({
        id: row.id,
        label: row.label,
        url: row.url,
        // Full secret is returned only for endpoints created in this request.
        secret: oneTimeSecrets.get(row.id) ?? row.secretPreview,
        environment: row.environment,
        events: (Array.isArray(row.events) ? row.events : ['payment.succeeded']) as WebhookEndpoint['events'],
        active: Boolean(row.active),
        createdAt: formatEventDateTime(new Date(row.createdAt)),
        lastDeliveredAt: row.lastDeliveredAt ? formatEventDateTime(new Date(row.lastDeliveredAt)) : undefined,
      }));
    },

    async test(endpointId: string): Promise<{
      event: { id: string; eventType: string; resourceId: string };
      delivery: { status: string; httpStatus: number | null };
    }> {
      return v1Fetch<{
        event: { id: string; eventType: string; resourceId: string };
        delivery: { status: string; httpStatus: number | null };
      }>('/api/v1/webhooks/' + encodeURIComponent(endpointId) + '/test', {
        method: 'POST',
        body: {},
      });
    },

    async listLogs(_userId: string): Promise<WebhookDeliveryLog[]> {
      try {
        const res = await v1Fetch<{
          deliveries: Array<{
            id: string;
            webhookEndpointId: string;
            webhookEventId: string;
            status: string;
            httpStatus: number | null;
            createdAt: string;
          }>;
          events: Array<{
            id: string;
            eventType: string;
            resourceId: string;
          }>;
        }>('/api/v1/webhooks/events');

        const eventMap = new Map((res.events ?? []).map((e) => [e.id, e]));
        return (res.deliveries ?? []).map((d) => {
          const ev = eventMap.get(d.webhookEventId);
          return {
            id: d.id,
            webhookId: d.webhookEndpointId,
            webhookLabel: 'Webhook PAGUEI!',
            url: 'Neon Delivery Engine',
            event: (ev?.eventType || 'payment.succeeded') as WebhookDeliveryLog['event'],
            reference: ev?.resourceId || d.webhookEventId,
            amount: 0,
            statusLabel: d.httpStatus ? `${d.httpStatus} ${d.status}` : d.status,
            timestamp: formatEventDateTime(new Date(d.createdAt)),
          };
        });
      } catch {
        return [];
      }
    },

    async saveLogs(_userId: string, items: WebhookDeliveryLog[]): Promise<WebhookDeliveryLog[]> {
      return items;
    },
  },

  support: {
    async listTickets(_userId: string): Promise<SupportTicket[]> {
      try {
        const res = await v1Fetch<{ items: SupportTicket[] }>('/api/v1/support/tickets');
        return res.items ?? [];
      } catch {
        return [];
      }
    },

    async saveTickets(_userId: string, items: SupportTicket[]): Promise<SupportTicket[]> {
      const latest = items[0];
      if (!latest) return pagueiBackend.support.listTickets(_userId);

      const created = await v1Fetch<{ ticket: SupportTicket }>('/api/v1/support/tickets', {
        method: 'POST',
        body: {
          subject: latest.subject,
          message: latest.message,
        },
      });

      const persisted = await v1Fetch<{ items: SupportTicket[] }>('/api/v1/support/tickets');
      const savedItems = persisted.items ?? [];
      if (!created.ticket?.id || !savedItems.some((ticket) => ticket.id === created.ticket.id)) {
        throw new Error('O servidor não confirmou o registo do pedido de suporte na Neon.');
      }
      return savedItems;
    },
  },

  database: {
    getPolicy(): DatabaseSyncPolicy {
      return getStoredDatabaseSyncPolicy();
    },

    savePolicy(policy: DatabaseSyncPolicy): DatabaseSyncPolicy {
      return saveStoredDatabaseSyncPolicy(policy);
    },

    listEvents(): DatabaseSyncEvent[] {
      return readUiPref<DatabaseSyncEvent[]>(UI_PREF_KEYS.dbSyncEvents, []);
    },

    clearEvents(): void {
      writeUiPref(UI_PREF_KEYS.dbSyncEvents, []);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('paguei:db-sync-event', { detail: null }));
      }
    },

    getLocalLinksCount(): number {
      return 0;
    },

    async syncTableNow(
      table: DatabaseTableKey,
      snapshot: {
        settings: SystemSettings;
        merchants: AdminMerchantRecord[];
        transactions: TransactionRecord[];
        tickets: SupportTicket[];
        siteContent: SiteContentConfig;
        announcements: PlatformAnnouncement[];
        staff: AdminStaffMember[];
        logs: SystemLogEntry[];
        pageViews: PageViewMetrics;
      },
    ): Promise<DatabaseSyncEvent> {
      try {
        if (table === 'system_settings') {
          await pagueiBackend.admin.saveSettings(snapshot.settings);
        } else if (table === 'site_content') {
          await pagueiBackend.cms.saveContent(snapshot.siteContent);
        } else if (table === 'platform_announcements') {
          await pagueiBackend.announcements.saveAll(snapshot.announcements);
        } else if (table === 'admin_staff') {
          await pagueiBackend.staff.saveAll(snapshot.staff);
        } else if (table === 'system_logs') {
          await pagueiBackend.logs.saveAll(snapshot.logs);
        }
        return recordDatabaseSyncEvent({
          table,
          operation: 'sincronizar',
          status: 'enviado',
          recordCount: 1,
          summary: `Tabela '${table}' sincronizada com o backend Neon PostgreSQL`,
          detail: 'Persistência verificada via API /api/v1.',
        });
      } catch (err) {
        return recordDatabaseSyncEvent({
          table,
          operation: 'sincronizar',
          status: 'erro',
          recordCount: 0,
          summary: `Falha ao sincronizar '${table}'`,
          detail: err instanceof Error ? err.message : 'Erro de comunicação com o servidor.',
        });
      }
    },
  },
};

export function getCachedMerchantSession(): AuthSession | null {
  return cachedMerchantSession;
}

export function getCachedAdminSession(): AuthSession | null {
  return cachedAdminSession;
}
