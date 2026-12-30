export interface AuthUser {
  id: string;
  email: string;
  role?: 'merchant' | 'admin';
  staffRole?: AdminRoleLevel;
  createdAt: string;
}

export interface AuthSession {
  accessToken: string;
  user: AuthUser;
}

export interface EmailAuthCredentials {
  name?: string;
  email: string;
  password: string;
}

export type PaymentChannel =
  | 'Multicaixa Express'
  | 'Referência Bancária'
  | 'Link WhatsApp'
  | 'API REST'
  | 'MCP Agent'
  | 'Embed / iFrame';

export type PaymentStatus =
  | 'Liquidado'
  | 'Confirmado'
  | 'Pendente'
  | 'Estornado'
  | 'Falhado'
  | 'Erro de Rede';

export type PeriodFilter = 'hoje' | '7dias' | '30dias';

export interface TransactionRecord {
  id: string;
  merchantId?: string;
  merchantName?: string;
  gatewayTransactionId?: string;
  entity?: string;
  referenceNumber?: string;
  invoiceUrl?: string;
  reference: string;
  customer: string;
  phone: string;
  product: string;
  channel: PaymentChannel;
  grossAmount: number;
  feeAmount: number;
  merchantFeeAmount?: number;
  netAmount: number;
  status: PaymentStatus;
  statusReason?: string;
  confirmedBy?: 'webhook' | 'gateway' | 'pendente';
  timestampLabel: string;
  createdAtIso?: string;
  periodBucket: PeriodFilter;
}

export type CheckoutAccentColor = 'orange' | 'blue' | 'emerald' | 'purple';
export type CheckoutPaymentMethod = 'mcx' | 'reference';

export interface GeneratedPaymentLink {
  id: string;
  slug: string;
  url: string;
  productName: string;
  description?: string;
  amount: number;
  allowCustomAmount?: boolean;
  customFeePercent?: number;
  feePayer?: 'customer' | 'merchant';
  theme?: 'black' | 'light';
  accentColor?: CheckoutAccentColor;
  ctaText?: string;
  logoUrl?: string;
  bannerUrl?: string;
  enabledMethods?: CheckoutPaymentMethod[];
  successMessage?: string;
  redirectUrl?: string;
  merchantId?: string;
  merchantName?: string;
  merchantIban?: string;
  merchantBi?: string;
  merchantExpress?: string;
  createdAt: string;
  active: boolean;
  clicks: number;
  paidCount: number;
}

export interface MerchantApiKey {
  id: string;
  name: string;
  key: string;
  active: boolean;
  environment: 'production' | 'sandbox';
  customFeePercent: number;
  feePayer: 'customer' | 'merchant';
  requestsCount: number;
  createdAt: string;
}

export interface OnboardingSubmission {
  biNumber: string;
  iban: string;
  expressPhone: string;
  businessName: string;
  contactEmail: string;
  merchantId: string;
  apiKeyPreview: string;
  mcpEndpoint: string;
  checkoutUrl: string;
}

export interface MerchantProfile extends OnboardingSubmission {
  bankName: string;
  accountHolder: string;
  avatarUrl?: string;
  customFeePercent: number;
  feePayer: 'customer' | 'merchant';
  webhookUrl: string;
  province: string;
  accountMode: 'Particular (BI)' | 'Comercial';
  authorizedDomains?: string[];
  apiKeys?: MerchantApiKey[];
  updatedAt: string;
}

export type MerchantAccountStatus = 'Ativo' | 'Pendente KYC' | 'Suspenso' | 'Banido';

export interface AdminMerchantRecord {
  id: string;
  merchantId: string;
  businessName: string;
  email: string;
  avatarUrl?: string;
  biNumber: string;
  bankName?: string;
  iban: string;
  expressPhone: string;
  province: string;
  status: MerchantAccountStatus;
  banReason?: string;
  totalVolume: number;
  txCount: number;
  apiKeysCount?: number;
  authorizedDomains?: string[];
  createdAt: string;
}

export interface PlatformBankAccount {
  id: string;
  label: string;
  bankName: string;
  accountHolder: string;
  iban: string;
  nif: string;
  expressPhone: string;
  isPrimary: boolean;
  active: boolean;
  createdAt: string;
}

export type AdminRoleLevel =
  | 'Super Admin'
  | 'Operações'
  | 'Financeiro'
  | 'Suporte'
  | 'Editor CMS';

export interface AdminPermissions {
  manageUsers: boolean;
  manageTransactions: boolean;
  manageSystem: boolean;
  manageCms: boolean;
  manageAnnouncements: boolean;
  manageStaff: boolean;
  viewLogs: boolean;
  manageGateway: boolean;
}

export interface AdminStaffMember {
  id: string;
  name: string;
  email: string;
  role: AdminRoleLevel;
  active: boolean;
  permissions: AdminPermissions;
  lastActive: string;
  createdAt: string;
}

export type AnnouncementType = 'banner' | 'popup' | 'notification';
export type AnnouncementTarget = 'all' | 'landing' | 'merchant' | 'admin';
export type AnnouncementMediaType = 'none' | 'image' | 'video';
export type AnnouncementMediaFrame = 'auto' | '16:9' | '4:3' | '1:1' | '9:16';

export interface PlatformAnnouncement {
  id: string;
  title: string;
  message: string;
  type: AnnouncementType;
  target: AnnouncementTarget;
  variant: 'orange' | 'blue' | 'black';
  mediaType?: AnnouncementMediaType;
  mediaUrl?: string;
  mediaFrame?: AnnouncementMediaFrame;
  autoplayVideo?: boolean;
  ctaLabel?: string;
  ctaUrl?: string;
  active: boolean;
  dismissible: boolean;
  createdAt: string;
}

export interface SiteContentConfig {
  brandName: string;
  navHowItWorks: string;
  navChannels: string;
  navFee: string;
  heroBadgeLocation: string;
  heroBadgeNoBureaucracy: string;
  heroTitle: string;
  heroSubtitle: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  stepsKicker: string;
  stepsTitle: string;
  feeKicker: string;
  feeTitle: string;
  feeSubtitle: string;
  partnersLabel: string;
  ctaBannerTitle: string;
  ctaBannerSubtitle: string;
  ctaBannerButton: string;
  footerTagline: string;
  footerCopyright: string;
  contactEmail: string;
  contactPhone: string;
  contactAddress: string;
}

export interface PaymentGatewayConfig {
  environment: 'production' | 'sandbox';
  instantWithdraw: boolean;
  splitEnabled: boolean;
  defaultIva: number;
  webhookEndpointUrl: string;
  webhookEvents: string[];
  authorizedDomains: string[];
  lastWebhookTestAt?: string;
}

export type SystemLogLevel = 'info' | 'warning' | 'error' | 'security';
export type SystemLogSource = 'gateway' | 'webhook' | 'auth' | 'admin' | 'api' | 'system';

export interface SystemLogEntry {
  id: string;
  level: SystemLogLevel;
  source: SystemLogSource;
  message: string;
  detail?: string;
  timestamp: string;
  resolved: boolean;
}

export interface PageViewMetrics {
  landing: number;
  merchantPanel: number;
  adminPanel: number;
  embedCheckout: number;
  dailyHistory: {
    day: string;
    landing: number;
    merchant: number;
    embed: number;
  }[];
  lastUpdated: string;
}

export interface SystemChannelConfig {
  express: boolean;
  bankReference: boolean;
  whatsappLinks: boolean;
  qrCode: boolean;
  apiRest: boolean;
  mcpAgent: boolean;
  embedIframe: boolean;
}

export type DatabaseTableKey =
  | 'transactions'
  | 'merchant_profiles'
  | 'payment_links'
  | 'webhook_endpoints'
  | 'support_tickets'
  | 'system_settings'
  | 'site_content'
  | 'platform_announcements'
  | 'admin_staff'
  | 'system_logs'
  | 'page_views';

/**
 * Operational tables that can be safely cleared by Admin.
 * Strictly excludes sensitive tables (system_settings, admin_staff, webhook_endpoints, site_content).
 */
export type PurgeableTableKey =
  | 'merchant_profiles'
  | 'transactions'
  | 'payment_links'
  | 'support_tickets'
  | 'platform_announcements'
  | 'system_logs'
  | 'page_views';

export interface DatabaseSyncPolicy {
  enabled: boolean;
  maskSensitivePreviews: boolean;
  tables: Record<DatabaseTableKey, boolean>;
  updatedAt?: string;
}

export type DatabaseSyncEventStatus = 'enviado' | 'bloqueado' | 'local' | 'erro';

export interface DatabaseSyncEvent {
  id: string;
  table: DatabaseTableKey;
  operation: 'gravar' | 'atualizar' | 'eliminar' | 'sincronizar';
  status: DatabaseSyncEventStatus;
  recordCount: number;
  summary: string;
  detail?: string;
  timestamp: string;
}

export interface SystemSettings {
  feePercent: number;
  minPayoutAoa: number;
  autoApproveMerchants: boolean;
  maintenanceMode: boolean;
  settlementWindow: 'Imediato' | 'Mesmo dia (D+0)' | '24 horas (D+1)';
  supportWhatsapp: string;
  channels: SystemChannelConfig;
  gateway: PaymentGatewayConfig;
  platformBankAccounts: PlatformBankAccount[];
  databaseSync?: DatabaseSyncPolicy;
  updatedAt: string;
}

export interface SupportTicket {
  id: string;
  merchantName?: string;
  subject: string;
  message: string;
  createdAt: string;
  status: 'Respondido' | 'Em análise' | 'Resolvido';
}

export type WebhookEventType =
  | 'payment.confirmed'
  | 'invoice.created'
  | 'payment.failed'
  | 'transaction.approved'
  | 'transaction.settled'
  | 'link.paid';

export interface WebhookEndpoint {
  id: string;
  label: string;
  url: string;
  secret: string;
  environment?: 'test' | 'live';
  events: WebhookEventType[];
  active: boolean;
  createdAt: string;
  lastDeliveredAt?: string;
}

export interface WebhookDeliveryLog {
  id: string;
  webhookId: string;
  webhookLabel: string;
  url: string;
  event: WebhookEventType;
  reference: string;
  amount: number;
  statusLabel: string;
  timestamp: string;
}
