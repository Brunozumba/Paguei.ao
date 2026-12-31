import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Home,
  ImagePlus,
  Landmark,
  Link2,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Receipt,
  RefreshCw,
  Save,
  Search,
  Send,
  Smartphone,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  checkPaymentStatus,
  computeSplitAmounts,
  createBankReferencePayment,
  initiateExpressPayment,
  MIN_CHARGE_AMOUNT_AOA,
  type GatewayPaymentResult,
} from '../services/paymentGateway';
import type {
  CheckoutAccentColor,
  CheckoutPaymentMethod,
  GeneratedPaymentLink,
  MerchantProfile,
  PaymentChannel,
  PaymentGatewayConfig,
  PaymentStatus,
  PlatformAnnouncement,
  SupportTicket,
  TransactionRecord,
  WebhookDeliveryLog,
  WebhookEndpoint,
} from '../types/paguei';
import {
  getInitials,
  isSafeAvatarSrc,
  isSafeBannerSrc,
  processLinkBannerFile,
  processProfilePhotoFile,
} from '../utils/avatarHelper';
import {
  buildChargeSubdomainUrl,
  buildPaymentPageUrl,
  MERCHANT_TAB_SUBDOMAINS,
  MERCHANT_TAB_TITLES,
  MERCHANT_TAB_TO_PATH,
  navigateToPath,
  parseAppRoute,
  SYSTEM_ROOT_DOMAIN,
  toSubdomainSlug,
} from '../utils/appRouter';
import {
  downloadTransactionsCsv,
  formatAngolanBI,
  formatAngolanIBAN,
  formatAngolanPhone,
  formatEventDateTime,
  formatKwanza,
  isValidAngolanBI,
  isValidAngolanIBAN,
  isValidAngolanPhone,
  slugifyProductName,
} from '../utils/formatters';
import { exportMonthlyStatementPdf } from '../utils/pdfStatement';
import { Cta3DButton } from './Cta3DButton';
import { EmbeddedCheckoutView } from './EmbeddedCheckoutView';
import { DeveloperPortal } from './DeveloperPortal';
import { MerchantDeveloperHub } from './MerchantDeveloperHub';
import { ProfileNotificationsStrip } from './PlatformAnnouncementsOverlay';
import { SuccessConfetti } from './SuccessConfetti';
import { WebhookSettingsManager } from './WebhookSettingsManager';
import { ApiGradeConnectPanel } from './ApiGradeConnectPanel';

type WorkspacePage =
  | 'inicio'
  | 'vendas'
  | 'cobrar'
  | 'links'
  | 'conta'
  | 'site'
  | 'ajuda';

interface MerchantWorkspaceProps {
  profile: MerchantProfile;
  initialPage?: WorkspacePage;
  justRegistered: boolean;
  isDark: boolean;
  feePercent?: number;
  announcements?: PlatformAnnouncement[];
  gatewayConfig?: PaymentGatewayConfig;
  onToggleTheme: () => void;
  links: GeneratedPaymentLink[];
  transactions: TransactionRecord[];
  tickets: SupportTicket[];
  webhooks: WebhookEndpoint[];
  deliveryLogs: WebhookDeliveryLog[];
  onUpdateProfile: (updated: MerchantProfile) => void | Promise<void>;
  onAddLink: (link: GeneratedPaymentLink) => Promise<void>;
  onToggleLink: (id: string) => void;
  onDeleteLink: (id: string) => void;
  onAddWebhook: (endpoint: WebhookEndpoint) => Promise<void>;
  onToggleWebhook: (id: string) => void;
  onDeleteWebhook: (id: string) => void;
  onTestWebhook: (endpoint: WebhookEndpoint) => void;
  onSimulateSale: (
    gross: number,
    options?: {
      customer?: string;
      phone?: string;
      product?: string;
      channel?: PaymentChannel;
      linkId?: string;
      gatewayTransactionId?: string;
      entity?: string;
      referenceNumber?: string;
      invoiceUrl?: string;
      status?: PaymentStatus;
      statusReason?: string;
      confirmedBy?: 'webhook' | 'gateway' | 'pendente';
    },
  ) => void;
  onAddTicket: (ticket: SupportTicket) => Promise<void>;
  onBackToLanding: () => void;
  onOpenPublicDocs?: (section?: string) => void;
  onLogout: () => void;
  onNotify: (title: string, description?: string, variant?: 'success' | 'info' | 'warning' | 'error') => void;
}

const ANGOLA_BANKS = [
  'BAI - Banco Angolano de Investimentos',
  'BFA - Banco de Fomento Angola',
  'BIC - Banco BIC',
  'Banco Millennium Atlântico',
  'Standard Bank Angola',
  'Banco Sol',
  'BNI - Banco de Negócios Internacional',
  'Banco Keve',
  'BPC - Banco de Poupança e Crédito',
  'YETU - Banco Yetu',
];

const ANGOLA_PROVINCES = [
  'Luanda',
  'Benguela',
  'Huíla',
  'Huambo',
  'Cabinda',
  'Namibe',
  'Cuanza Sul',
  'Uíge',
  'Malanje',
  'Lunda Sul',
];

function formatCompactKz(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace('.', ',')}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

function formatFriendlyChannel(channel: PaymentChannel): string {
  if (channel === 'API REST' || channel === 'MCP Agent' || channel === 'Embed / iFrame') {
    return 'Site / Loja Online';
  }
  return channel;
}

export function MerchantWorkspace({
  profile,
  initialPage = 'inicio',
  justRegistered,
  isDark,
  feePercent = 4,
  announcements = [],
  gatewayConfig,
  onToggleTheme,
  links,
  transactions,
  tickets,
  webhooks,
  deliveryLogs,
  onUpdateProfile,
  onAddLink,
  onToggleLink,
  onDeleteLink,
  onAddWebhook,
  onToggleWebhook,
  onDeleteWebhook,
  onTestWebhook,
  onSimulateSale,
  onAddTicket,
  onBackToLanding,
  onOpenPublicDocs,
  onLogout,
  onNotify,
}: MerchantWorkspaceProps) {
  const [activePage, setActivePage] = useState<WorkspacePage>(initialPage);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showWelcomeConfetti, setShowWelcomeConfetti] = useState(justRegistered);

  useEffect(() => {
    navigateToPath(MERCHANT_TAB_TO_PATH[activePage], MERCHANT_TAB_TITLES[activePage]);
  }, [activePage]);

  useEffect(() => {
    const onPop = () => {
      const parsed = parseAppRoute(window.location.pathname, window.location.search);
      if (parsed.view === 'merchant') {
        setActivePage(parsed.merchantTab);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Page: Minha Conta & Banco
  const [biNumber, setBiNumber] = useState(profile.biNumber);
  const [bankName, setBankName] = useState(profile.bankName || ANGOLA_BANKS[0]);
  const [accountHolder, setAccountHolder] = useState(profile.accountHolder || profile.businessName);
  const [expressPhone, setExpressPhone] = useState(profile.expressPhone);
  const [iban, setIban] = useState(profile.iban);
  const [businessName, setBusinessName] = useState(profile.businessName);
  const [contactEmail, setContactEmail] = useState(profile.contactEmail);
  const [province, setProvince] = useState(profile.province);
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(profile.avatarUrl);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');

  useEffect(() => {
    setBiNumber(profile.biNumber);
    setBankName(profile.bankName || ANGOLA_BANKS[0]);
    setAccountHolder(profile.accountHolder || profile.businessName);
    setExpressPhone(profile.expressPhone);
    setIban(profile.iban);
    setBusinessName(profile.businessName);
    setContactEmail(profile.contactEmail);
    setProvince(profile.province);
    setAvatarUrl(profile.avatarUrl);
    setNewPageCustomFee(String(profile.customFeePercent ?? 0));
  }, [
    profile.biNumber,
    profile.bankName,
    profile.accountHolder,
    profile.expressPhone,
    profile.iban,
    profile.businessName,
    profile.contactEmail,
    profile.province,
    profile.avatarUrl,
    profile.customFeePercent,
  ]);

  // Page: Início (Chart period)
  const [granularity, setGranularity] = useState<'diaria' | 'semanal'>('diaria');

  // Page: Minhas Vendas (Filters)
  const [salesSearch, setSalesSearch] = useState('');
  const [salesFilter, setSalesFilter] = useState<'todos' | 'express' | 'atm' | 'links'>('todos');

  // Page: Checkout, Páginas & Links de Pagamento
  const [newProductName, setNewProductName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newAmount, setNewAmount] = useState('25000');
  const [newAllowCustomAmount, setNewAllowCustomAmount] = useState(false);
  const [newBannerUrl, setNewBannerUrl] = useState('');
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [showAdvancedLinkOptions, setShowAdvancedLinkOptions] = useState(false);
  const [newPageCustomFee, setNewPageCustomFee] = useState(String(profile.customFeePercent ?? 0));
  const [newTheme, setNewTheme] = useState<'black' | 'light'>('black');
  const [newAccentColor, setNewAccentColor] = useState<CheckoutAccentColor>('orange');
  const [newCtaText, setNewCtaText] = useState('Pagar Agora');
  const [newEnabledMethods, setNewEnabledMethods] = useState<CheckoutPaymentMethod[]>([
    'mcx',
    'reference',
  ]);
  const [newSuccessMessage, setNewSuccessMessage] = useState('');
  const [newRedirectUrl, setNewRedirectUrl] = useState('');
  const [newShowLogo, setNewShowLogo] = useState(true);
  const [selectedLinkId, setSelectedLinkId] = useState<string>(links[0]?.id ?? '');
  const [previewPageLink, setPreviewPageLink] = useState<GeneratedPaymentLink | null>(null);

  // Page: Cobrar Agora (Live Production Terminal)
  const [checkoutMethod, setCheckoutMethod] = useState<'mcx' | 'reference'>('mcx');
  const [checkoutAmount, setCheckoutAmount] = useState('15000');
  const [checkoutProduct, setCheckoutProduct] = useState('Venda Balcão');
  const [checkoutBuyerPhone, setCheckoutBuyerPhone] = useState('');
  const [checkoutBuyerName, setCheckoutBuyerName] = useState('');
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [lastGatewayResult, setLastGatewayResult] = useState<GatewayPaymentResult | null>(null);
  const [checkingChargeStatus, setCheckingChargeStatus] = useState(false);

  // Page: Ligar ao Meu Site (sub-tab between site button/keys and automatic alerts)
  const [siteSubTab, setSiteSubTab] = useState<'site' | 'avisos' | 'apigrade'>('site');

  // Page: Ajuda 24h
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');

  // Copy feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const totals = useMemo(() => {
    const gross = transactions.reduce((sum, tx) => sum + tx.grossAmount, 0);
    const fee = transactions.reduce((sum, tx) => sum + tx.feeAmount, 0);
    const net = transactions.reduce((sum, tx) => sum + tx.netAmount, 0);
    return {
      gross,
      fee,
      net,
      activeLinksCount: links.filter((l) => l.active).length,
      txCount: transactions.length,
    };
  }, [transactions, links]);

  const filteredTransactions = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (salesFilter === 'express' && tx.channel !== 'Multicaixa Express') return false;
      if (salesFilter === 'atm' && tx.channel !== 'Referência Bancária') return false;
      if (
        salesFilter === 'links' &&
        tx.channel !== 'Link WhatsApp' &&
        tx.channel !== 'Embed / iFrame'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        tx.customer.toLowerCase().includes(q) ||
        tx.product.toLowerCase().includes(q) ||
        tx.reference.toLowerCase().includes(q)
      );
    });
  }, [transactions, salesSearch, salesFilter]);

  const chartData = useMemo(() => {
    const liveOnly = transactions.filter((tx) => tx.id.startsWith('live-'));
    const liveGross = liveOnly.reduce((s, t) => s + t.grossAmount, 0);
    const liveNet = liveOnly.reduce((s, t) => s + t.netAmount, 0);

    if (granularity === 'diaria') {
      return [
        { label: '08h', gross: 65000, net: 62400 },
        { label: '10h', gross: 142000, net: 136320 },
        { label: '12h', gross: 215000, net: 206400 },
        { label: '14h', gross: 184000, net: 176640 },
        { label: '16h', gross: 298000, net: 286080 },
        { label: '18h', gross: 360000, net: 345600 },
        { label: 'Agora', gross: 95000 + liveGross, net: 91200 + liveNet },
      ];
    }

    return [
      { label: 'Seg', gross: 680000, net: 652800 },
      { label: 'Ter', gross: 845000, net: 811200 },
      { label: 'Qua', gross: 790000, net: 758400 },
      { label: 'Qui', gross: 1120000, net: 1075200 },
      { label: 'Sex', gross: 1480000, net: 1420800 },
      { label: 'Sáb', gross: 1640000, net: 1574400 },
      { label: 'Dom', gross: 1459000 + liveGross, net: 1400640 + liveNet },
    ];
  }, [granularity, transactions]);

  const selectedLink = links.find((l) => l.id === selectedLinkId) ?? links[0];
  const userDisplayName = (profile.accountHolder || profile.businessName || 'Utilizador').trim();

  const handleCopy = (value: string, key: string, label: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    onNotify(`${label} copiado!`, undefined, 'info');
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleCheckLastChargeStatus = async () => {
    if (!lastGatewayResult) return;
    setCheckingChargeStatus(true);
    try {
      const statusRes = await checkPaymentStatus(
        lastGatewayResult.transactionId,
        lastGatewayResult.externalReference,
      );
      if (statusRes.status === 'paid') {
        setLastGatewayResult((prev) =>
          prev
            ? {
                ...prev,
                status: 'confirmed',
                invoiceUrl: statusRes.invoiceUrl || prev.invoiceUrl,
                rawMessage: 'Pagamento confirmado e liquidado na sua conta!',
              }
            : prev,
        );
        onNotify('Pagamento confirmado com sucesso!', undefined, 'success');
      } else if (statusRes.status === 'failed') {
        setLastGatewayResult((prev) =>
          prev
            ? {
                ...prev,
                status: 'failed',
                rawMessage: 'O pagamento não foi concluído ou expirou.',
              }
            : prev,
        );
        onNotify('Pagamento não concluído.', undefined, 'info');
      } else {
        onNotify('Ainda à espera da confirmação do cliente.', undefined, 'info');
      }
    } finally {
      setCheckingChargeStatus(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    if (!isValidAngolanBI(biNumber)) {
      setProfileError(
        'BI inválido. Use 9 números + 2 letras da província + 3 números (ex: 004512890LA042).',
      );
      return;
    }
    if (!isValidAngolanPhone(expressPhone)) {
      setProfileError(
        'Número Multicaixa Express inválido. Deve ter 9 dígitos e começar por 9.',
      );
      return;
    }
    if (!isValidAngolanIBAN(iban)) {
      setProfileError(
        'IBAN inválido. Use AO06 seguido de 21 números (ex: AO06 0040 0000 1234 5678 9012 3).',
      );
      return;
    }
    if (businessName.trim().length < 2) {
      setProfileError('Indique o nome da sua loja ou negócio.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      setProfileError('Indique um endereço de e-mail válido.');
      return;
    }

    setProfileError('');
    const slug = slugifyProductName(businessName);
    const updated: MerchantProfile = {
      ...profile,
      avatarUrl,
      biNumber: biNumber.trim().toUpperCase(),
      bankName,
      accountHolder: accountHolder.trim() || businessName.trim(),
      expressPhone: formatAngolanPhone(expressPhone),
      iban: iban.trim().toUpperCase(),
      businessName: businessName.trim(),
      contactEmail: contactEmail.trim(),
      province,
      checkoutUrl: buildPaymentPageUrl(slug),
      updatedAt: formatEventDateTime(),
    };

    setSavingProfile(true);
    try {
      await onUpdateProfile(updated);
      setProfileError('');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível guardar os dados da conta.';
      setProfileError(message);
      onNotify('Não foi possível guardar os dados', message, 'info');
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    setProfileError('');
    try {
      const processed = await processProfilePhotoFile(file);
      setAvatarUrl(processed);
      const updated: MerchantProfile = {
        ...profile,
        avatarUrl: processed,
        updatedAt: formatEventDateTime(),
      };
      await onUpdateProfile(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar foto de perfil.';
      setProfileError(msg);
      onNotify('Foto não carregada', msg, 'info');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = () => {
    setAvatarUrl(undefined);
    const updated: MerchantProfile = {
      ...profile,
      avatarUrl: undefined,
      updatedAt: formatEventDateTime(),
    };
    void Promise.resolve(onUpdateProfile(updated)).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : 'Não foi possível guardar a foto.';
      setProfileError(message);
      onNotify('Não foi possível guardar a foto', message, 'info');
    });
  };

  const toggleCheckoutMethod = (methodKey: CheckoutPaymentMethod) => {
    setNewEnabledMethods((prev) => {
      if (prev.includes(methodKey)) {
        if (prev.length === 1) return prev;
        return prev.filter((m) => m !== methodKey);
      }
      return [...prev, methodKey];
    });
  };

  const escapeHtmlAttr = (val: string) =>
    val.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const buildLinkIframeSnippet = (link: GeneratedPaymentLink) => {
    const safeSrc = escapeHtmlAttr(link.url);
    const safeTitle = escapeHtmlAttr(`Pagar ${link.productName}`);
    return `<iframe src="${safeSrc}" title="${safeTitle}" width="100%" height="600" style="border:0;border-radius:16px;max-width:460px;overflow:hidden;" allow="payment"></iframe>`;
  };

  const handleLinkBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingBanner(true);
    try {
      const processed = await processLinkBannerFile(file);
      setNewBannerUrl(processed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não deu para carregar a imagem.';
      onNotify(msg, undefined, 'info');
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleCreateDashboardLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newProductName.trim();
    const rawNumeric = Number(newAmount.replace(/\D/g, '')) || 0;
    if (cleanName.length < 2 || (!newAllowCustomAmount && rawNumeric < MIN_CHARGE_AMOUNT_AOA)) {
      onNotify('Escreve o nome e um valor mínimo obrigatório de 2.500 Kz.', undefined, 'info');
      return;
    }
    const numeric = newAllowCustomAmount
      ? Math.max(MIN_CHARGE_AMOUNT_AOA, rawNumeric || MIN_CHARGE_AMOUNT_AOA)
      : rawNumeric;

    const cleanRedirect = newRedirectUrl.trim();
    if (cleanRedirect) {
      try {
        const parsed = new URL(cleanRedirect);
        if (parsed.protocol !== 'https:') {
          onNotify('O link após pagamento tem de começar com https://', undefined, 'info');
          return;
        }
      } catch {
        onNotify('Coloca um link válido com https://', undefined, 'info');
        return;
      }
    }

    const trimmedBanner = newBannerUrl.trim();
    if (trimmedBanner && !isSafeBannerSrc(trimmedBanner)) {
      onNotify('A imagem precisa ser carregada ou um link https:// válido.', undefined, 'info');
      return;
    }

    const baseSlug = toSubdomainSlug(cleanName);
    const alreadyExists = links.some((l) => l.slug === baseSlug);
    const slug = alreadyExists ? `${baseSlug}-${Math.random().toString(36).slice(2, 5)}` : baseSlug;
    const customFee = Math.max(0, Math.min(25, Number(newPageCustomFee) || 0));

    const created: GeneratedPaymentLink = {
      id: `lnk-${Date.now()}`,
      slug,
      url: buildPaymentPageUrl(slug),
      productName: cleanName,
      description: newDescription.trim() || undefined,
      amount: numeric,
      allowCustomAmount: newAllowCustomAmount,
      customFeePercent: customFee,
      feePayer: profile.feePayer ?? 'customer',
      theme: newTheme,
      accentColor: newAccentColor,
      ctaText: newCtaText.trim() || undefined,
      logoUrl: newShowLogo ? avatarUrl ?? profile.avatarUrl : undefined,
      bannerUrl: trimmedBanner || undefined,
      enabledMethods: newEnabledMethods.length > 0 ? newEnabledMethods : ['mcx', 'reference'],
      successMessage: newSuccessMessage.trim() || undefined,
      redirectUrl: cleanRedirect || undefined,
      merchantId: profile.merchantId,
      merchantName: profile.accountHolder || profile.businessName,
      merchantIban: profile.iban,
      merchantBi: profile.biNumber,
      merchantExpress: profile.expressPhone,
      createdAt: formatEventDateTime(),
      active: true,
      clicks: 1,
      paidCount: 0,
    };

    try {
      await onAddLink(created);
      setSelectedLinkId(created.id);
      setNewProductName('');
      setNewDescription('');
      setNewBannerUrl('');
      setNewSuccessMessage('');
      setNewRedirectUrl('');
    } catch (error) {
      onNotify(
        'O link não foi guardado.',
        error instanceof Error ? error.message : 'Verifique a ligação e tente novamente.',
        'error',
      );
    }
  };

  const handleLiveChargeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(checkoutAmount.replace(/\D/g, '')) || 0;
    if (numeric < MIN_CHARGE_AMOUNT_AOA) {
      setCheckoutError('O valor mínimo obrigatório para cobrança é 2.500 Kz.');
      return;
    }
    if (!isValidAngolanPhone(checkoutBuyerPhone)) {
      setCheckoutError('Escreva um número angolano válido de 9 dígitos (ex: 923 456 789).');
      return;
    }

    setCheckoutError('');
    setCheckoutSubmitting(true);
    try {
      const reqPayload = {
        amount: numeric,
        phoneNumber: checkoutBuyerPhone,
        productName: checkoutProduct.trim() || 'Pagamento PAGUEI!',
        customerName: checkoutBuyerName.trim() || 'Cliente',
        merchantId: profile.merchantId,
        merchantName: profile.accountHolder || profile.businessName,
        merchantIban: profile.iban,
        merchantBiOrNif: profile.biNumber,
        feePercent,
        merchantCustomFeePercent: profile.customFeePercent ?? 0,
        feePayer: profile.feePayer ?? 'customer',
        splitEnabled: gatewayConfig?.splitEnabled ?? true,
        defaultIva: gatewayConfig?.defaultIva ?? 0,
      };

      const res =
        checkoutMethod === 'mcx'
          ? await initiateExpressPayment(reqPayload, gatewayConfig)
          : await createBankReferencePayment(reqPayload, gatewayConfig);

      setLastGatewayResult(res);

      if (!res.success) {
        setCheckoutError(res.rawMessage);
        const isNetErr =
          /rede|network|timeout|indisponível|servidor|500|502|503|504/i.test(res.rawMessage);
        onSimulateSale(numeric, {
          customer: checkoutBuyerName.trim() || 'Cliente',
          phone: formatAngolanPhone(checkoutBuyerPhone),
          product: checkoutProduct.trim() || 'Pagamento PAGUEI!',
          channel: checkoutMethod === 'mcx' ? 'Multicaixa Express' : 'Referência Bancária',
          gatewayTransactionId: res.transactionId || undefined,
          status: isNetErr ? 'Erro de Rede' : 'Falhado',
          statusReason: res.rawMessage,
          confirmedBy: 'pendente',
        });
        return;
      }

      onSimulateSale(res.chargedAmount, {
        customer: checkoutBuyerName.trim() || 'Cliente',
        phone: formatAngolanPhone(checkoutBuyerPhone),
        product: checkoutProduct.trim() || 'Pagamento PAGUEI!',
        channel: checkoutMethod === 'mcx' ? 'Multicaixa Express' : 'Referência Bancária',
        gatewayTransactionId: res.transactionId,
        entity: res.entity,
        referenceNumber: res.referenceNumber,
        invoiceUrl: res.invoiceUrl,
        status: res.status === 'confirmed' ? 'Liquidado' : 'Pendente',
        statusReason:
          res.recordedInNeon === false
            ? 'O MoMenu recebeu o pedido, mas o Paguei! não conseguiu guardá-lo na Neon. Não repitas a cobrança; contacta o suporte.'
            : res.status === 'confirmed'
              ? 'Pagamento confirmado pelo fornecedor MoMenu.'
              : checkoutMethod === 'mcx'
                ? 'Pedido enviado ao Express — aguardando confirmação automática via webhook'
                : 'Referência ATM emitida — aguardando confirmação automática via webhook',
        confirmedBy: res.status === 'confirmed' ? 'gateway' : 'pendente',
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erro de rede ao contactar o servidor de pagamentos.';
      setCheckoutError(msg);
      onSimulateSale(numeric, {
        customer: checkoutBuyerName.trim() || 'Cliente',
        phone: formatAngolanPhone(checkoutBuyerPhone),
        product: checkoutProduct.trim() || 'Pagamento PAGUEI!',
        channel: checkoutMethod === 'mcx' ? 'Multicaixa Express' : 'Referência Bancária',
        status: 'Erro de Rede',
        statusReason: msg,
        confirmedBy: 'pendente',
      });
    } finally {
      setCheckoutSubmitting(false);
    }
  };

  const handleRequestPayout = () => {
    if (!isValidAngolanIBAN(profile.iban)) {
      setActivePage('conta');
      onNotify('Adiciona primeiro o teu IBAN em Minha Conta.', undefined, 'info');
      return;
    }
    onNotify('Transferência solicitada com sucesso!', undefined, 'success');
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketMessage.trim()) return;
    try {
      await onAddTicket({
        id: `tkt-${Date.now()}`,
        subject: ticketSubject.trim(),
        message: ticketMessage.trim(),
        createdAt: formatEventDateTime(),
        status: 'Em análise',
      });
      setTicketSubject('');
      setTicketMessage('');
      onNotify('Mensagem enviada e registada com sucesso!', undefined, 'success');
    } catch (error) {
      onNotify(
        'Não foi possível enviar o pedido.',
        error instanceof Error ? error.message : 'Tente novamente dentro de alguns instantes.',
        'error',
      );
    }
  };

  const grossBarColor = isDark ? '#475569' : '#0A0A0C';
  const gridStroke = isDark ? '#1C1F2A' : '#E2E8F0';
  const axisStroke = isDark ? '#94A3B8' : '#475569';

  const navItems: {
    id: WorkspacePage;
    label: string;
    subtitle: string;
    icon: typeof Home;
  }[] = [
    {
      id: 'inicio',
      label: 'Início',
      subtitle: 'Resumo do teu saldo e das vendas de hoje',
      icon: Home,
    },
    {
      id: 'cobrar',
      label: 'Cobrar Agora',
      subtitle: 'Pede pagamento no Multicaixa Express ou cria Referência ATM na hora',
      icon: CreditCard,
    },
    {
      id: 'links',
      label: 'Checkout & Links',
      subtitle: 'Cria links rápidos com imagem ou banner e subdomínio próprio',
      icon: Link2,
    },
    {
      id: 'vendas',
      label: 'Minhas Vendas',
      subtitle: 'Vê tudo o que entrou e baixa o teu extrato',
      icon: Receipt,
    },
    {
      id: 'conta',
      label: 'Minha Conta',
      subtitle: 'Tua foto, BI, Multicaixa Express e conta bancária (IBAN)',
      icon: Landmark,
    },
    {
      id: 'site',
      label: 'Desenvolvedor / API',
      subtitle: 'API Keys, REST, Webhooks, OAuth, Connect, MCP, Sandbox e Integrações',
      icon: Code2,
    },
    {
      id: 'ajuda',
      label: 'Ajuda 24h',
      subtitle: 'Fala com a nossa equipa em Angola sempre que precisares',
      icon: MessageSquare,
    },
  ];

  const currentMeta = navItems.find((n) => n.id === activePage) ?? navItems[0];

  const liveCheckoutSplit = useMemo(
    () =>
      computeSplitAmounts(
        Number(checkoutAmount) || 0,
        feePercent,
        profile.customFeePercent ?? 0,
        profile.feePayer ?? 'customer',
      ),
    [checkoutAmount, feePercent, profile.customFeePercent, profile.feePayer],
  );

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col lg:flex-row bg-[#F0F9FF] dark:bg-[#0E1015] text-[#0A0A0C] dark:text-slate-100 transition-colors">
      {showWelcomeConfetti && <SuccessConfetti />}

      {/* Mobile Drawer Backdrop */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/60 lg:hidden"
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        aria-label="Menu do Painel"
        className={`fixed lg:static top-0 left-0 z-50 h-screen w-64 shrink-0 bg-white dark:bg-[#0A0A0C] border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between transition-transform duration-200 ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          {/* Brand + Business Name */}
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <button
                type="button"
                onClick={onBackToLanding}
                aria-label="Voltar para a página inicial PAGUEI!"
                className="font-display text-xl font-extrabold tracking-tight text-[#0A0A0C] dark:text-white hover:opacity-80 transition-opacity cursor-pointer block text-left"
              >
                PAGUEI<span className="text-[#FF5A1F]">!</span>
              </button>
              <div className="mt-2.5 flex items-center gap-2.5 min-w-0">
                {isSafeAvatarSrc(avatarUrl ?? profile.avatarUrl) ? (
                  <img
                    src={avatarUrl ?? profile.avatarUrl}
                    alt={`Foto de ${profile.businessName}`}
                    className="w-9 h-9 rounded-full object-cover border-2 border-[#FF5A1F] shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-[#0A0A0C] dark:bg-[#181A22] border border-[#FF5A1F]/60 text-[#FF5A1F] font-display text-xs font-extrabold flex items-center justify-center shrink-0">
                    {getInitials(profile.businessName)}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                    {profile.businessName}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {profile.province} · Taxa {feePercent}% · Mín. 2.500 Kz
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              aria-label="Fechar menu"
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#0A0A0C] dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* 7 Dedicated Pages Navigation */}
          <nav aria-label="Páginas do painel" className="flex-1 overflow-y-auto paguei-scroll p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActivePage(item.id);
                    setMobileSidebarOpen(false);
                  }}
                  className={`w-full min-h-[42px] px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-3 cursor-pointer text-left transition-colors ${
                    isActive
                      ? 'bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C]'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-[#F0F9FF] dark:hover:bg-slate-800/80 hover:text-[#0A0A0C] dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Sidebar Controls */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-[#F0F9FF] dark:bg-[#14161D] border border-slate-200 dark:border-slate-700 hover:border-[#0A0A0C] dark:hover:border-[#FF5A1F] text-xs font-semibold text-[#0A0A0C] dark:text-slate-100 flex items-center gap-2.5 cursor-pointer transition-colors"
          >
            {isDark ? (
              <>
                <Sun className="w-4 h-4 text-[#FF5A1F] shrink-0" aria-hidden="true" />
                <span>Modo Claro</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Modo Escuro</span>
              </>
            )}
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onBackToLanding}
              className="min-h-[38px] px-2.5 py-2 rounded-xl bg-[#F0F9FF] dark:bg-[#14161D] border border-slate-200 dark:border-slate-700 hover:border-[#0A0A0C] dark:hover:border-[#FF5A1F] text-[11px] font-semibold text-[#0A0A0C] dark:text-slate-100 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Site</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="min-h-[38px] px-2.5 py-2 rounded-xl bg-[#0A0A0C] dark:bg-[#1C1F2A] text-[11px] font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" aria-hidden="true" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Right Main Viewport — Fixed Height on Desktop so Each Function Fits One Page */}
      <div className="flex-1 min-w-0 flex flex-col lg:h-screen lg:overflow-hidden">
        {/* Contextual Top Bar */}
        <header className="shrink-0 bg-white/95 dark:bg-[#0A0A0C]/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Abrir menu do painel"
              className="lg:hidden min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F0F9FF] dark:bg-[#14161D] text-xs font-bold inline-flex items-center gap-2 cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
              <span>Menu</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="font-display text-base sm:text-lg font-extrabold text-[#0A0A0C] dark:text-white truncate leading-tight">
                  {activePage === 'inicio' ? `Bem-vindo, ${userDisplayName}!` : currentMeta.label}
                </h1>
                <span className="hidden md:inline font-mono text-[11px] font-semibold text-[#0284C7] dark:text-[#7DD3FC] shrink-0">
                  {MERCHANT_TAB_SUBDOMAINS[activePage]}
                </span>
              </div>
              <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
                {currentMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activePage !== 'cobrar' && (
              <button
                type="button"
                onClick={() => setActivePage('cobrar')}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cobrar Agora</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Single-Screen Workspace Body */}
        <main className="flex-1 min-h-0 overflow-y-auto paguei-scroll px-4 sm:px-6 py-5">
          <div className="max-w-[1160px] mx-auto min-h-full flex flex-col gap-4 pb-4">
            {/* Compact Admin Notices (dismissible) */}
            <ProfileNotificationsStrip announcements={announcements} target="merchant" />

            {/* Welcome Banner right after signup */}
            {showWelcomeConfetti && (
              <div className="p-4 sm:p-5 rounded-2xl bg-[#0A0A0C] border border-[#FF5A1F]/40 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                <div className="flex items-start sm:items-center gap-3">
                  <CheckCircle2 className="w-6 h-6 text-[#FF5A1F] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                  <div className="text-xs sm:text-sm space-y-0.5">
                    <div className="font-display text-base font-extrabold text-white">
                      Bem-vindo, {userDisplayName}!
                    </div>
                    <p className="text-zinc-300">
                      A tua conta já está pronta. Podes{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setShowWelcomeConfetti(false);
                          setActivePage('links');
                        }}
                        className="underline font-bold text-[#FF5A1F] cursor-pointer"
                      >
                        criar o teu primeiro link
                      </button>{' '}
                      ou adicionar o teu IBAN em{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setShowWelcomeConfetti(false);
                          setActivePage('conta');
                        }}
                        className="underline font-bold text-[#7DD3FC] cursor-pointer"
                      >
                        Minha Conta
                      </button>
                      .
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWelcomeConfetti(false)}
                  className="text-xs font-semibold text-zinc-300 hover:text-white cursor-pointer self-end sm:self-center shrink-0"
                >
                  Fechar
                </button>
              </div>
            )}

            {/* =================================================================
                PAGE 1: INÍCIO (RESUMO + GRÁFICO + ATALHOS RÁPIDOS)
            ================================================================= */}
            {activePage === 'inicio' && (
              <div className="flex-1 flex flex-col gap-4 min-h-0">
                {/* 4 Clean KPI Cards */}
                <section
                  aria-label="Resumo financeiro"
                  className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0"
                >
                  <div className="p-4 rounded-2xl bg-[#0A0A0C] border border-[#FF5A1F]/40 text-white">
                    <div className="flex items-center justify-between text-xs text-[#FF5A1F] font-semibold">
                      <span>Disponível ({100 - feePercent}%)</span>
                      <Landmark className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="font-mono text-xl sm:text-2xl font-extrabold text-white tabular-nums mt-1">
                      {formatKwanza(totals.net)}
                    </div>
                    <button
                      type="button"
                      onClick={handleRequestPayout}
                      className="mt-2 text-[11px] font-bold text-[#7DD3FC] hover:text-[#FF5A1F] cursor-pointer"
                    >
                      Enviar para o meu banco →
                    </button>
                  </div>

                  <div className="p-4 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Total Vendido</div>
                    <div className="font-mono text-xl sm:text-2xl font-extrabold text-[#0A0A0C] dark:text-white tabular-nums mt-1">
                      {formatKwanza(totals.gross)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 font-mono tabular-nums">
                      Taxa {feePercent}%: {formatKwanza(totals.fee)} · Mín. cobrança: 2.500 Kz
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Vendas Pagas</div>
                    <div className="font-mono text-xl sm:text-2xl font-extrabold text-[#0A0A0C] dark:text-white tabular-nums mt-1">
                      {totals.txCount}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActivePage('vendas')}
                      className="mt-2 text-[11px] font-bold text-[#D9440D] dark:text-[#FF5A1F] hover:underline cursor-pointer"
                    >
                      Ver histórico completo →
                    </button>
                  </div>

                  <div className="p-4 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Links Ativos</div>
                    <div className="font-mono text-xl sm:text-2xl font-extrabold text-[#0A0A0C] dark:text-white tabular-nums mt-1">
                      {totals.activeLinksCount}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActivePage('links')}
                      className="mt-2 text-[11px] font-bold text-[#D9440D] dark:text-[#FF5A1F] hover:underline cursor-pointer"
                    >
                      Criar novo link →
                    </button>
                  </div>
                </section>

                {/* Chart + Quick Action Side Panel (fits neatly in 1 screen) */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-[300px]">
                  <div className="lg:col-span-8 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 flex flex-col">
                    <div className="flex items-center justify-between gap-3 mb-4">
                      <div>
                        <h2 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
                          Evolução das Suas Vendas (Kwanzas)
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Compare o valor vendido com o valor que cai na sua conta.
                        </p>
                      </div>

                      <div className="inline-flex p-1 rounded-lg bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-700 shrink-0">
                        <button
                          type="button"
                          onClick={() => setGranularity('diaria')}
                          className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                            granularity === 'diaria'
                              ? 'bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C]'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Hoje
                        </button>
                        <button
                          type="button"
                          onClick={() => setGranularity('semanal')}
                          className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                            granularity === 'semanal'
                              ? 'bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C]'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Semana
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 min-h-[220px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                          <XAxis dataKey="label" tick={{ fill: axisStroke, fontSize: 12 }} axisLine={false} tickLine={false} />
                          <YAxis tickFormatter={formatCompactKz} tick={{ fill: axisStroke, fontSize: 11 }} axisLine={false} tickLine={false} width={44} />
                          <Tooltip
                            formatter={(val: unknown) => formatKwanza(Number(val) || 0)}
                            contentStyle={{
                              backgroundColor: isDark ? '#0A0A0C' : '#FFFFFF',
                              borderColor: isDark ? '#334155' : '#E2E8F0',
                              borderRadius: '12px',
                              fontSize: '12px',
                            }}
                          />
                          <Legend wrapperStyle={{ fontSize: '12px' }} />
                          <Bar dataKey="gross" name="Total Vendido" fill={grossBarColor} radius={[5, 5, 0, 0]} maxBarSize={28} />
                          <Bar dataKey="net" name={`Seu Ganho (${100 - feePercent}%)`} fill="#FF5A1F" radius={[5, 5, 0, 0]} maxBarSize={28} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Right Quick Actions Card */}
                  <div className="lg:col-span-4 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <h2 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
                        O que deseja fazer agora?
                      </h2>

                      {[
                        {
                          page: 'cobrar' as const,
                          title: 'Cobrar um Cliente',
                          desc: 'Pedir pagamento no Multicaixa Express ou gerar Referência ATM.',
                          icon: CreditCard,
                        },
                        {
                          page: 'links' as const,
                          title: 'Criar Link de Pagamento',
                          desc: 'Link rápido com imagem ou banner e subdomínio próprio.',
                          icon: Link2,
                        },
                        {
                          page: 'conta' as const,
                          title: 'Dados da Conta Bancária',
                          desc: profile.iban
                            ? `${profile.bankName.split(' - ')[0]} · ${profile.iban.slice(0, 14)}...`
                            : 'Adicione o seu IBAN para receber automaticamente.',
                          icon: Landmark,
                        },
                      ].map((action) => {
                        const Icon = action.icon;
                        return (
                          <button
                            key={action.page}
                            type="button"
                            onClick={() => setActivePage(action.page)}
                            className="w-full p-3.5 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 hover:border-[#FF5A1F] text-left flex items-center justify-between gap-3 cursor-pointer transition-colors"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-[#0A0A0C] text-[#FF5A1F] flex items-center justify-center shrink-0">
                                <Icon className="w-4 h-4" aria-hidden="true" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold text-[#0A0A0C] dark:text-white">
                                  {action.title}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {action.desc}
                                </div>
                              </div>
                            </div>
                            <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                          </button>
                        );
                      })}
                    </div>

                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Taxa do sistema</span>
                      <span className="font-mono font-extrabold text-[#D9440D] dark:text-[#FF5A1F]">
                        {feePercent}% · 0 Kz/mês
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* =================================================================
                PAGE 2: COBRAR CLIENTE (PRODUÇÃO REAL, 2 COLUNAS SEM SCROLL)
            ================================================================= */}
            {activePage === 'cobrar' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left Form */}
                <div className="lg:col-span-7 p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutMethod('mcx');
                        setCheckoutError('');
                      }}
                      className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                        checkoutMethod === 'mcx'
                          ? 'bg-[#FF5A1F] text-[#0A0A0C] border-[#FF5A1F]'
                          : 'bg-[#F0F9FF] dark:bg-[#0E1015] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Smartphone className="w-4 h-4" aria-hidden="true" />
                      <span>Multicaixa Express</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutMethod('reference');
                        setCheckoutError('');
                      }}
                      className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                        checkoutMethod === 'reference'
                          ? 'bg-[#7DD3FC] text-[#0A0A0C] border-[#7DD3FC]'
                          : 'bg-[#F0F9FF] dark:bg-[#0E1015] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Building2 className="w-4 h-4" aria-hidden="true" />
                      <span>Referência ATM</span>
                    </button>
                  </div>

                  <form onSubmit={handleLiveChargeSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label htmlFor="chk-prod" className="block text-xs font-semibold mb-1">
                          O que está a cobrar?
                        </label>
                        <input
                          id="chk-prod"
                          type="text"
                          value={checkoutProduct}
                          onChange={(e) => setCheckoutProduct(e.target.value)}
                          placeholder="Ex: Corte de Cabelo ou Roupa"
                          className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                        />
                      </div>
                      <div>
                        <label htmlFor="chk-amt" className="block text-xs font-semibold mb-1">
                          Valor em Kwanzas (Kz) · Mínimo 2.500 Kz
                        </label>
                        <input
                          id="chk-amt"
                          type="text"
                          inputMode="numeric"
                          value={checkoutAmount}
                          onChange={(e) => {
                            setCheckoutAmount(e.target.value.replace(/\D/g, '').slice(0, 9));
                            if (checkoutError) setCheckoutError('');
                          }}
                          className={`w-full min-h-[42px] px-3 py-2 text-sm font-mono font-bold bg-[#F0F9FF] dark:bg-[#0E1015] border rounded-xl ${
                            (Number(checkoutAmount) || 0) < MIN_CHARGE_AMOUNT_AOA
                              ? 'border-rose-500 text-rose-600 dark:text-rose-400'
                              : 'border-slate-300 dark:border-slate-700'
                          }`}
                        />
                        <p
                          className={`mt-1 text-[11px] ${
                            (Number(checkoutAmount) || 0) < MIN_CHARGE_AMOUNT_AOA
                              ? 'text-rose-600 dark:text-rose-400 font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {(Number(checkoutAmount) || 0) < MIN_CHARGE_AMOUNT_AOA
                            ? 'O valor mínimo obrigatório para cobrança é 2.500 Kz.'
                            : 'Cobrança mínima obrigatória: 2.500 Kz.'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label htmlFor="chk-name" className="block text-xs font-semibold mb-1">
                          Nome do Cliente (Opcional)
                        </label>
                        <input
                          id="chk-name"
                          type="text"
                          value={checkoutBuyerName}
                          onChange={(e) => setCheckoutBuyerName(e.target.value)}
                          placeholder="Ex: Maria Fernandes"
                          className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                        />
                      </div>
                      <div>
                        <label htmlFor="chk-phone" className="block text-xs font-semibold mb-1">
                          {checkoutMethod === 'mcx'
                            ? 'Telemóvel Multicaixa Express do Cliente'
                            : 'Telemóvel do Cliente (Angola)'}
                        </label>
                        <div className="relative">
                          <input
                            id="chk-phone"
                            type="tel"
                            maxLength={11}
                            required
                            value={checkoutBuyerPhone}
                            onChange={(e) => {
                              setCheckoutBuyerPhone(formatAngolanPhone(e.target.value));
                              if (checkoutError) setCheckoutError('');
                            }}
                            placeholder="923 456 789"
                            className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm font-mono bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                          />
                          <Smartphone
                            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                            aria-hidden="true"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-[#0A0A0C] text-white flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <span className="text-zinc-400">Taxa do sistema ({feePercent}%):</span>{' '}
                        <span className="font-mono font-bold">-{formatKwanza(liveCheckoutSplit.systemFeeAmount)}</span>
                      </div>
                      <div>
                        <span className="text-[#7DD3FC] font-semibold">Cai direto no seu banco:</span>{' '}
                        <span className="font-mono text-base font-extrabold text-[#FF5A1F] tabular-nums">
                          {formatKwanza(liveCheckoutSplit.merchantNetAmount)}
                        </span>
                      </div>
                    </div>

                    {checkoutError && (
                      <div
                        role="alert"
                        className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-semibold text-rose-600 dark:text-rose-400 flex items-start gap-2.5"
                      >
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{checkoutError}</span>
                      </div>
                    )}

                    <Cta3DButton
                      type="submit"
                      variant="primary"
                      size="lg"
                      className="w-full"
                      disabled={checkoutSubmitting || (Number(checkoutAmount) || 0) < MIN_CHARGE_AMOUNT_AOA}
                    >
                      {checkoutSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          <span>A enviar cobrança real...</span>
                        </>
                      ) : (
                        <span>
                          {checkoutMethod === 'mcx'
                            ? `Cobrar ${formatKwanza(liveCheckoutSplit.chargedAmount)} no Express`
                            : `Gerar Referência ATM (${formatKwanza(liveCheckoutSplit.chargedAmount)})`}
                        </span>
                      )}
                    </Cta3DButton>
                  </form>
                </div>

                {/* Right Live Result / Receipt Panel */}
                <div className="lg:col-span-5 p-5 sm:p-6 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-800">
                    <span className="font-display text-sm font-extrabold text-white">
                      Estado do Pagamento
                    </span>
                    <span className="text-[11px] font-bold text-[#7DD3FC]">Produção Real</span>
                  </div>

                  {!lastGatewayResult ? (
                    <div className="py-6 space-y-3 text-xs text-zinc-300">
                      <p className="leading-relaxed">
                        Preencha o valor e o número do cliente ao lado. O dinheiro cai diretamente na sua conta:
                      </p>
                      <div className="p-3.5 rounded-xl bg-[#14161D] border border-zinc-800 space-y-1">
                        <div className="text-[11px] text-zinc-400">Banco de destino</div>
                        <div className="font-bold text-white">{profile.bankName}</div>
                        <div className="font-mono text-[11px] text-[#7DD3FC]">
                          {profile.iban || 'Ainda sem IBAN configurado'}
                        </div>
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        No Multicaixa Express, o cliente recebe o pedido no telemóvel na hora. Na Referência ATM, pode pagar em qualquer caixa Multicaixa.
                      </p>
                    </div>
                  ) : !lastGatewayResult.success ? (
                    <div className="py-4 space-y-3 text-xs">
                      <div className="flex items-center gap-2 text-rose-400 font-bold">
                        <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Pagamento não aprovado</span>
                      </div>
                      <p className="text-zinc-300 leading-relaxed">{lastGatewayResult.rawMessage}</p>
                    </div>
                  ) : (
                    <div className="space-y-4 text-xs">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-full bg-[#FF5A1F] text-[#0A0A0C] flex items-center justify-center shrink-0">
                          <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div>
                          <div className="font-display text-sm font-extrabold text-white">
                            {lastGatewayResult.status === 'confirmed'
                              ? 'Pagamento Confirmado!'
                              : lastGatewayResult.method === 'mcx'
                              ? 'Cobrança Express Enviada!'
                              : 'Referência ATM Pronta!'}
                          </div>
                          <div className="text-[11px] text-zinc-400">
                            Pedido {lastGatewayResult.externalReference}
                          </div>
                        </div>
                      </div>

                      <p className="text-zinc-300 leading-relaxed">{lastGatewayResult.rawMessage}</p>

                      <div className="px-3 py-2 rounded-xl bg-[#14161D] border border-zinc-800 flex items-center justify-between text-[11px] font-mono">
                        <span className="text-zinc-400">Data e Hora</span>
                        <span className="text-zinc-200">
                          {lastGatewayResult.eventDateTime || formatEventDateTime()}
                        </span>
                      </div>

                      {lastGatewayResult.referenceNumber && (
                        <div className="p-3.5 rounded-xl bg-[#14161D] border border-[#7DD3FC]/30 space-y-2 font-mono">
                          <div className="flex justify-between">
                            <span className="text-zinc-400">Entidade</span>
                            <span className="font-bold text-[#7DD3FC]">{lastGatewayResult.entity}</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-zinc-400">Referência</span>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopy(lastGatewayResult.referenceNumber!, 'last-ref', 'Referência ATM')
                              }
                              className="font-extrabold text-[#FF5A1F] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>{lastGatewayResult.referenceNumber}</span>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-zinc-400">Validade</span>
                            <span>{lastGatewayResult.dueDate || '48h'}</span>
                          </div>
                        </div>
                      )}

                      {(() => {
                        const chargeUrl = buildChargeSubdomainUrl(
                          checkoutProduct || 'cobranca',
                          lastGatewayResult.externalReference,
                        );
                        return (
                          <div className="p-3 rounded-xl bg-[#14161D] border border-zinc-800 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[10px] text-zinc-400">Link desta cobrança</div>
                              <div className="font-mono text-[11px] text-[#7DD3FC] truncate">
                                {chargeUrl}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(chargeUrl, 'charge-url', 'Link de cobrança')}
                              className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              {copiedKey === 'charge-url' ? (
                                <Check className="w-3 h-3 text-[#7DD3FC]" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>Copiar</span>
                            </button>
                          </div>
                        );
                      })()}

                      {(lastGatewayResult.status === 'pending' || lastGatewayResult.status === 'open') && (
                        <button
                          type="button"
                          disabled={checkingChargeStatus}
                          onClick={() => void handleCheckLastChargeStatus()}
                          className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {checkingChargeStatus ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{checkingChargeStatus ? 'A verificar...' : 'Verificar Confirmação Agora'}</span>
                        </button>
                      )}

                      {lastGatewayResult.invoiceUrl &&
                        lastGatewayResult.invoiceUrl.startsWith('https://') && (
                          <a
                            href={lastGatewayResult.invoiceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-[#7DD3FC] text-[#0A0A0C] font-extrabold flex items-center justify-center gap-1.5"
                          >
                            <span>Abrir Comprovativo</span>
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </a>
                        )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* =================================================================
                PAGE 3: CHECKOUT, PÁGINAS CUSTOMIZÁVEIS & LINKS RÁPIDOS
            ================================================================= */}
            {activePage === 'links' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start flex-1 min-h-0">
                {/* Left: Fast & Easy Link Builder with Optional Banner & Advanced Options */}
                <div className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-3.5">
                  <div>
                    <h2 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
                      Criar Link Rápido
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Coloca o nome, o preço e uma imagem ou banner se quiseres. O link fica pronto na hora.
                    </p>
                  </div>

                  <form onSubmit={handleCreateDashboardLink} className="space-y-3">
                    <div>
                      <label htmlFor="dash-prod" className="block text-xs font-semibold mb-1">
                        Nome do produto ou cobrança
                      </label>
                      <input
                        id="dash-prod"
                        type="text"
                        required
                        value={newProductName}
                        onChange={(e) => setNewProductName(e.target.value)}
                        placeholder="Ex: Ténis Nike, Curso Online ou Mensalidade"
                        className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                      <div className="mt-1 font-mono text-[11px] text-[#0284C7] dark:text-[#7DD3FC] truncate">
                        https://{toSubdomainSlug(newProductName || 'teu-link')}.{SYSTEM_ROOT_DOMAIN}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                        <div>
                          <label htmlFor="dash-amount" className="block text-xs font-semibold mb-1">
                            Preço (Kz) · Mínimo 2.500 Kz
                          </label>
                          <input
                            id="dash-amount"
                            type="text"
                            inputMode="numeric"
                            disabled={newAllowCustomAmount}
                            value={newAmount}
                            onChange={(e) => setNewAmount(e.target.value.replace(/\D/g, '').slice(0, 9))}
                            className={`w-full min-h-[40px] px-3 py-2 text-sm font-mono font-bold bg-[#F0F9FF] dark:bg-[#0E1015] border rounded-xl disabled:opacity-50 ${
                              !newAllowCustomAmount && (Number(newAmount) || 0) < MIN_CHARGE_AMOUNT_AOA
                                ? 'border-rose-500 text-rose-600 dark:text-rose-400'
                                : 'border-slate-300 dark:border-slate-700'
                            }`}
                          />
                        </div>

                        <label className="min-h-[40px] px-3 py-2 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-700 flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newAllowCustomAmount}
                            onChange={(e) => setNewAllowCustomAmount(e.target.checked)}
                            className="accent-[#FF5A1F] w-4 h-4 cursor-pointer shrink-0"
                          />
                          <span>Cliente escolhe o valor</span>
                        </label>
                      </div>
                      <p
                        className={`text-[11px] ${
                          !newAllowCustomAmount && (Number(newAmount) || 0) < MIN_CHARGE_AMOUNT_AOA
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {!newAllowCustomAmount && (Number(newAmount) || 0) < MIN_CHARGE_AMOUNT_AOA
                          ? 'O preço do link de pagamento tem de ser no mínimo 2.500 Kz.'
                          : 'Valor mínimo obrigatório de cobrança: 2.500 Kz (incluindo links de valor livre).'}
                      </p>
                    </div>

                    {/* Easy Image / Banner Uploader */}
                    <div className="p-3 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0A0A0C] dark:text-white">
                          Imagem ou Banner (Opcional)
                        </span>
                        {newBannerUrl && (
                          <button
                            type="button"
                            onClick={() => setNewBannerUrl('')}
                            className="text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                          >
                            Remover
                          </button>
                        )}
                      </div>

                      {isSafeBannerSrc(newBannerUrl) && (
                        <div className="w-full aspect-[2/1] max-h-32 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-[#0A0A0C]">
                          <img
                            src={newBannerUrl}
                            alt="Pré-visualização do banner"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row gap-2">
                        <label className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0">
                          {uploadingBanner ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{uploadingBanner ? 'A carregar...' : 'Escolher Imagem'}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => void handleLinkBannerUpload(e)}
                            className="hidden"
                          />
                        </label>
                        <input
                          type="url"
                          value={newBannerUrl.startsWith('data:') ? '' : newBannerUrl}
                          onChange={(e) => setNewBannerUrl(e.target.value)}
                          placeholder="Ou cola link da imagem (https://...)"
                          className="flex-1 min-h-[36px] px-2.5 py-1 text-xs bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                    </div>

                    {/* Collapsible Advanced Customization so link creation stays fast */}
                    <button
                      type="button"
                      onClick={() => setShowAdvancedLinkOptions((prev) => !prev)}
                      className="w-full min-h-[36px] px-3 py-1.5 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between cursor-pointer"
                    >
                      <span>Personalizar cores, botão e detalhes (Opcional)</span>
                      {showAdvancedLinkOptions ? (
                        <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                      )}
                    </button>

                    {showAdvancedLinkOptions && (
                      <div className="p-3 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 space-y-2.5">
                        <div>
                          <label htmlFor="dash-desc" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                            Descrição curta
                          </label>
                          <input
                            id="dash-desc"
                            type="text"
                            value={newDescription}
                            onChange={(e) => setNewDescription(e.target.value)}
                            placeholder="Ex: Entrega grátis em Luanda no mesmo dia"
                            className="w-full min-h-[34px] px-2.5 py-1 text-xs bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-700 rounded-lg"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                              Fundo da Página
                            </div>
                            <div className="grid grid-cols-2 gap-1">
                              {(
                                [
                                  { id: 'black', label: 'Escuro' },
                                  { id: 'light', label: 'Claro' },
                                ] as const
                              ).map((t) => (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => setNewTheme(t.id)}
                                  className={`min-h-[30px] px-2 rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
                                    newTheme === t.id
                                      ? 'bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] border-transparent'
                                      : 'bg-white dark:bg-[#14161D] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {t.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div>
                            <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                              Cor do Botão
                            </div>
                            <div className="flex items-center gap-1.5">
                              {(
                                [
                                  { id: 'orange', label: 'Laranja', dot: 'bg-[#FF5A1F]' },
                                  { id: 'blue', label: 'Azul', dot: 'bg-[#0284C7]' },
                                  { id: 'emerald', label: 'Verde', dot: 'bg-emerald-500' },
                                  { id: 'purple', label: 'Roxo', dot: 'bg-violet-500' },
                                ] as const
                              ).map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  title={c.label}
                                  aria-label={`Cor ${c.label}`}
                                  onClick={() => setNewAccentColor(c.id)}
                                  className={`w-7 h-7 rounded-lg flex items-center justify-center border-2 cursor-pointer transition-transform ${
                                    newAccentColor === c.id
                                      ? 'border-[#0A0A0C] dark:border-white scale-105'
                                      : 'border-transparent opacity-75 hover:opacity-100'
                                  }`}
                                >
                                  <span className={`w-5 h-5 rounded-md ${c.dot}`} />
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                              Formas de pagar
                            </div>
                            <div className="grid grid-cols-2 gap-1">
                              {(
                                [
                                  { id: 'mcx', label: 'Express' },
                                  { id: 'reference', label: 'Ref. ATM' },
                                ] as const
                              ).map((m) => {
                                const active = newEnabledMethods.includes(m.id);
                                return (
                                  <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => toggleCheckoutMethod(m.id)}
                                    className={`min-h-[30px] px-2 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                                      active
                                        ? 'bg-[#FF5A1F] text-[#0A0A0C] border-[#FF5A1F]'
                                        : 'bg-white dark:bg-[#14161D] border-slate-200 dark:border-slate-700 text-slate-500'
                                    }`}
                                  >
                                    {m.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div>
                            <label htmlFor="dash-fee" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                              Tua Taxa Extra (%)
                            </label>
                            <input
                              id="dash-fee"
                              type="number"
                              step="0.5"
                              min="0"
                              max="25"
                              value={newPageCustomFee}
                              onChange={(e) => setNewPageCustomFee(e.target.value)}
                              className="w-full min-h-[30px] px-2.5 py-1 text-xs font-mono font-bold bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-700 rounded-lg"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label htmlFor="dash-cta" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                              Texto do Botão
                            </label>
                            <input
                              id="dash-cta"
                              type="text"
                              maxLength={32}
                              value={newCtaText}
                              onChange={(e) => setNewCtaText(e.target.value)}
                              placeholder="Ex: Comprar Agora"
                              className="w-full min-h-[34px] px-2.5 py-1 text-xs bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-700 rounded-lg"
                            />
                          </div>
                          <div>
                            <label htmlFor="dash-thanks" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                              Mensagem de Obrigado
                            </label>
                            <input
                              id="dash-thanks"
                              type="text"
                              maxLength={80}
                              value={newSuccessMessage}
                              onChange={(e) => setNewSuccessMessage(e.target.value)}
                              placeholder="Ex: Obrigado! Já vamos entregar."
                              className="w-full min-h-[34px] px-2.5 py-1 text-xs bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-700 rounded-lg"
                            />
                          </div>
                        </div>

                        <div>
                          <label htmlFor="dash-redirect" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                            Abrir link depois de pagar
                          </label>
                          <input
                            id="dash-redirect"
                            type="url"
                            value={newRedirectUrl}
                            onChange={(e) => setNewRedirectUrl(e.target.value)}
                            placeholder="https://tualoja.ao/obrigado"
                            className="w-full min-h-[34px] px-2.5 py-1 text-xs font-mono bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-700 rounded-lg"
                          />
                        </div>

                        <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newShowLogo}
                            onChange={(e) => setNewShowLogo(e.target.checked)}
                            className="accent-[#FF5A1F] w-3.5 h-3.5 cursor-pointer"
                          />
                          <span>Mostrar a foto da minha loja no topo</span>
                        </label>
                      </div>
                    )}

                    <Cta3DButton type="submit" variant="primary" size="md" className="w-full">
                      <Link2 className="w-4 h-4" aria-hidden="true" />
                      <span>Criar Link Agora</span>
                    </Cta3DButton>
                  </form>
                </div>

                {/* Right: Selected Link Card (with Banner Preview) + Your Links List */}
                <div className="lg:col-span-7 flex flex-col gap-4 min-h-0">
                  {selectedLink && (
                    <div className="rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white overflow-hidden">
                      {isSafeBannerSrc(selectedLink.bannerUrl) && (
                        <div className="w-full aspect-[2/1] max-h-40 overflow-hidden border-b border-zinc-800">
                          <img
                            src={selectedLink.bannerUrl}
                            alt={selectedLink.productName}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                      <div className="p-4 sm:p-5 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-[#7DD3FC]">
                              Link Pronto para Receber
                            </div>
                            <div className="font-display text-base font-extrabold truncate">
                              {selectedLink.productName} ·{' '}
                              {selectedLink.allowCustomAmount
                                ? 'Valor livre'
                                : formatKwanza(selectedLink.amount)}
                            </div>
                            <div className="font-mono text-xs text-[#FF5A1F] truncate mt-0.5">
                              {selectedLink.url}
                            </div>
                            <div className="font-mono text-[10px] text-zinc-400 mt-1">
                              Criado em {selectedLink.createdAt}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewPageLink(selectedLink)}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#FF5A1F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Abrir Página</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(selectedLink.url, 'sel-url', 'Link')}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {copiedKey === 'sel-url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>Copiar Link</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(buildLinkIframeSnippet(selectedLink), 'sel-iframe', 'Código iFrame')
                            }
                            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {copiedKey === 'sel-iframe' ? (
                              <Check className="w-3.5 h-3.5 text-[#7DD3FC]" />
                            ) : (
                              <Code2 className="w-3.5 h-3.5 text-[#7DD3FC]" />
                            )}
                            <span>Copiar iFrame</span>
                          </button>
                          <a
                            href={`https://wa.me/?text=${encodeURIComponent(`Paga ${selectedLink.productName} (${selectedLink.allowCustomAmount ? 'valor à escolha' : formatKwanza(selectedLink.amount)}) aqui: ${selectedLink.url}`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#7DD3FC] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5"
                          >
                            <span>WhatsApp</span>
                          </a>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 flex-1 min-h-0 flex flex-col">
                    <h3 className="font-display text-sm font-extrabold text-[#0A0A0C] dark:text-white mb-3">
                      Teus Links e Páginas ({links.length})
                    </h3>
                    <div className="space-y-2.5 lg:max-h-[340px] overflow-y-auto paguei-scroll pr-1">
                      {links.map((link) => {
                        const isSelected = selectedLink?.id === link.id;
                        return (
                          <div
                            key={link.id}
                            className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                              isSelected
                                ? 'bg-[#F0F9FF] dark:bg-[#0E1015] border-[#FF5A1F]'
                                : 'bg-[#F0F9FF] dark:bg-[#0E1015] border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {isSafeBannerSrc(link.bannerUrl) ? (
                                <img
                                  src={link.bannerUrl}
                                  alt={link.productName}
                                  className="w-12 h-9 rounded-lg object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-lg bg-[#0A0A0C] text-[#FF5A1F] flex items-center justify-center shrink-0">
                                  <Link2 className="w-4 h-4" aria-hidden="true" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-display text-xs font-bold truncate">
                                    {link.productName}
                                  </span>
                                  <span className="font-mono text-xs font-extrabold text-[#D9440D] dark:text-[#FF5A1F] tabular-nums shrink-0">
                                    {link.allowCustomAmount ? 'Valor livre' : formatKwanza(link.amount)}
                                  </span>
                                </div>
                                <div className="font-mono text-[10px] text-[#0284C7] dark:text-[#7DD3FC] truncate">
                                  {link.slug}.{SYSTEM_ROOT_DOMAIN}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {link.paidCount} pagos · {link.active ? 'Ativo' : 'Pausado'} · {link.createdAt}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedLinkId(link.id);
                                  setPreviewPageLink(link);
                                }}
                                className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold cursor-pointer"
                              >
                                Ver
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopy(link.url, link.id, 'Link')}
                                className="min-h-[30px] px-2.5 py-1 rounded-lg bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                {copiedKey === link.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                <span>Copiar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onToggleLink(link.id)}
                                className="min-h-[30px] px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold cursor-pointer"
                              >
                                {link.active ? 'Pausar' : 'Ativar'}
                              </button>
                              {links.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteLink(link.id)}
                                  aria-label={`Remover ${link.productName}`}
                                  className="min-h-[30px] px-2 py-1 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* =================================================================
                PAGE 4: MINHAS VENDAS (HISTÓRICO COMPLETO + FILTROS + EXPORTAÇÃO)
            ================================================================= */}
            {activePage === 'vendas' && (
              <div className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 flex-1 min-h-0 flex flex-col gap-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 shrink-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                      <input
                        type="search"
                        value={salesSearch}
                        onChange={(e) => setSalesSearch(e.target.value)}
                        placeholder="Procurar cliente, produto ou nº..."
                        className="min-h-[38px] pl-9 pr-3 py-1.5 text-xs bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-700 rounded-xl w-56"
                      />
                    </div>

                    <div className="inline-flex p-1 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-700">
                      {(
                        [
                          { id: 'todos', label: 'Todos' },
                          { id: 'express', label: 'Express' },
                          { id: 'atm', label: 'ATM' },
                          { id: 'links', label: 'Links' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setSalesFilter(tab.id)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                            salesFilter === tab.id
                              ? 'bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C]'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        exportMonthlyStatementPdf(transactions, profile);
                        onNotify('Extrato PDF pronto!', 'O seu extrato mensal foi descarregado.', 'success');
                      }}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#0A0A0C] dark:bg-[#1C1F2A] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
                      <span>Extrato PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        downloadTransactionsCsv(transactions);
                        onNotify('Excel (CSV) exportado!', 'Lista de vendas descarregada.', 'success');
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Excel</span>
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-auto paguei-scroll">
                  {filteredTransactions.length === 0 ? (
                    <div className="py-12 text-center space-y-2">
                      <p className="text-sm font-bold text-[#0A0A0C] dark:text-white">
                        Nenhuma venda encontrada
                      </p>
                      <p className="text-xs text-slate-500">
                        Quando os seus clientes pagarem por Multicaixa Express, Link ou Referência ATM, tudo aparecerá aqui.
                      </p>
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-white dark:bg-[#14161D]">
                        <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 pr-4 font-semibold">Pedido</th>
                          <th className="py-2.5 pr-4 font-semibold">Data e Hora</th>
                          <th className="py-2.5 pr-4 font-semibold">Cliente / Produto</th>
                          <th className="py-2.5 pr-4 font-semibold">Forma de Pagamento</th>
                          <th className="py-2.5 pr-4 font-semibold text-right">Valor Pago</th>
                          <th className="py-2.5 pr-4 font-semibold text-right">Seu Ganho</th>
                          <th className="py-2.5 font-semibold text-right">Estado / Webhook</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredTransactions.map((tx) => {
                          const isConfirmed = tx.status === 'Liquidado' || tx.status === 'Confirmado';
                          const isError = tx.status === 'Erro de Rede' || tx.status === 'Falhado' || tx.status === 'Estornado';
                          return (
                            <tr key={tx.id}>
                              <td className="py-3 pr-4 font-mono font-bold text-[#0A0A0C] dark:text-white whitespace-nowrap">
                                {tx.reference}
                              </td>
                              <td className="py-3 pr-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {tx.timestampLabel}
                              </td>
                              <td className="py-3 pr-4">
                                <div className="font-semibold text-[#0A0A0C] dark:text-slate-100">
                                  {tx.customer}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {tx.product}
                                </div>
                              </td>
                              <td className="py-3 pr-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {formatFriendlyChannel(tx.channel)}
                              </td>
                              <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {formatKwanza(tx.grossAmount)}
                              </td>
                              <td className="py-3 pr-4 text-right font-mono font-bold tabular-nums text-[#D9440D] dark:text-[#FF5A1F] whitespace-nowrap">
                                +{formatKwanza(tx.netAmount)}
                              </td>
                              <td className="py-3 text-right">
                                <div
                                  className={`font-bold whitespace-nowrap ${
                                    isConfirmed
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : isError
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  {tx.status}
                                </div>
                                <div className="text-[10px] text-slate-500 dark:text-slate-400 max-w-[240px] ml-auto truncate" title={tx.statusReason}>
                                  {tx.statusReason || (isConfirmed ? 'Confirmado via webhook' : 'Aguardando confirmação automática via webhook')}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}

            {/* =================================================================
                PAGE 5: MINHA CONTA & BANCO (1 ECRÃ COMPACTO SEM SCROLL)
            ================================================================= */}
            {activePage === 'conta' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <form
                  onSubmit={handleSaveProfile}
                  className="lg:col-span-8 p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-4"
                >
                  {/* Profile Photo Upload */}
                  <div className="p-3.5 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      {isSafeAvatarSrc(avatarUrl) ? (
                        <img
                          src={avatarUrl}
                          alt={`Foto de perfil de ${businessName || profile.businessName}`}
                          className="w-14 h-14 rounded-full object-cover border-2 border-[#FF5A1F] shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-full bg-[#0A0A0C] border-2 border-[#FF5A1F]/70 text-[#FF5A1F] font-display text-base font-extrabold flex items-center justify-center shrink-0">
                          {getInitials(businessName || profile.businessName)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0A0A0C] dark:text-white">
                          Foto de Perfil
                        </div>
                        <div className="text-[11px] text-slate-500">
                          JPG, PNG ou WebP até 4 MB. Exibida no seu painel e na gestão.
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <label className="min-h-[34px] px-3 py-1.5 rounded-xl bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90">
                        {uploadingPhoto ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{avatarUrl ? 'Alterar Foto' : 'Adicionar Foto'}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => void handlePhotoUpload(e)}
                          className="sr-only"
                        />
                      </label>
                      {avatarUrl && (
                        <button
                          type="button"
                          onClick={handleRemovePhoto}
                          className="min-h-[34px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="p-biz" className="block text-xs font-semibold mb-1">
                        Nome da Loja ou Negócio
                      </label>
                      <input
                        id="p-biz"
                        type="text"
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        placeholder="Ex: Luanda Modas"
                        className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                    <div>
                      <label htmlFor="p-bi" className="block text-xs font-semibold mb-1">
                        Bilhete de Identidade (BI Angola)
                      </label>
                      <input
                        id="p-bi"
                        type="text"
                        maxLength={14}
                        value={biNumber}
                        onChange={(e) => setBiNumber(formatAngolanBI(e.target.value))}
                        placeholder="004512890LA042"
                        className="w-full min-h-[40px] px-3 py-2 text-sm font-mono bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="p-bank" className="block text-xs font-semibold mb-1">
                        O Seu Banco em Angola
                      </label>
                      <select
                        id="p-bank"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                      >
                        {ANGOLA_BANKS.map((bank) => (
                          <option key={bank} value={bank}>
                            {bank}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="p-holder" className="block text-xs font-semibold mb-1">
                        Nome do Titular da Conta
                      </label>
                      <input
                        id="p-holder"
                        type="text"
                        value={accountHolder}
                        onChange={(e) => setAccountHolder(e.target.value)}
                        placeholder="Nome completo conforme BI"
                        className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="p-iban" className="block text-xs font-semibold mb-1">
                        O Seu IBAN ({100 - feePercent}% de cada venda cai aqui)
                      </label>
                      <input
                        id="p-iban"
                        type="text"
                        maxLength={31}
                        value={iban}
                        onChange={(e) => setIban(formatAngolanIBAN(e.target.value))}
                        placeholder="AO06 0040 0000 1234 5678 9012 3"
                        className="w-full min-h-[40px] px-3 py-2 text-sm font-mono bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                    <div>
                      <label htmlFor="p-express" className="block text-xs font-semibold mb-1">
                        O Seu Número Multicaixa Express
                      </label>
                      <input
                        id="p-express"
                        type="tel"
                        maxLength={11}
                        value={expressPhone}
                        onChange={(e) => setExpressPhone(formatAngolanPhone(e.target.value))}
                        placeholder="923 456 789"
                        className="w-full min-h-[40px] px-3 py-2 text-sm font-mono bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                  </div>

                  {/* Direct Split Settlement Status */}
                  {(() => {
                    const cleanIban = iban.replace(/\s+/g, '').toUpperCase();
                    const cleanNif = biNumber.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
                    const ready =
                      /^AO\d{23}$/.test(cleanIban) &&
                      cleanNif.length >= 9 &&
                      (accountHolder.trim().length >= 2 || businessName.trim().length >= 2);
                    return (
                      <div
                        className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                          ready
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        <span>
                          {ready
                            ? `Repasse direto ativo: ${100 - feePercent}% de cada pagamento entra automaticamente neste IBAN (${feePercent}% taxa total).`
                            : 'Registe um IBAN angolano válido (AO + 23 dígitos), Titular e BI/NIF para receber os ganhos diretamente na sua conta.'}
                        </span>
                        <span className="font-mono text-[10px] font-extrabold shrink-0">
                          {ready ? 'DIRETO ATIVO' : 'INCOMPLETO'}
                        </span>
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="p-province" className="block text-xs font-semibold mb-1">
                        Província
                      </label>
                      <select
                        id="p-province"
                        value={province}
                        onChange={(e) => setProvince(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                      >
                        {ANGOLA_PROVINCES.map((prov) => (
                          <option key={prov} value={prov}>
                            {prov}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="p-email" className="block text-xs font-semibold mb-1">
                        E-mail para Avisos de Venda
                      </label>
                      <input
                        id="p-email"
                        type="email"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                  </div>

                  {profileError && (
                    <p className="text-xs font-semibold text-[#DC2626] dark:text-rose-400" role="alert">
                      {profileError}
                    </p>
                  )}

                  <div className="pt-1 flex items-center justify-between gap-4">
                    <span className="text-[11px] text-slate-500">
                      Atualizado: {profile.updatedAt}
                    </span>
                    <Cta3DButton type="submit" variant="primary" size="md" disabled={savingProfile}>
                      {savingProfile ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Save className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>{savingProfile ? 'A guardar e confirmar...' : 'Guardar Dados Bancários'}</span>
                    </Cta3DButton>
                  </div>
                </form>

                {/* Right: Plain Explanation Card */}
                <div className="lg:col-span-4 p-5 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white space-y-4 text-xs">
                  <div className="font-display text-sm font-extrabold text-[#7DD3FC]">
                    Como recebe o seu dinheiro
                  </div>
                  <p className="text-zinc-300 leading-relaxed">
                    Sempre que um cliente paga, <strong>{100 - feePercent}% do valor</strong> segue diretamente para o seu IBAN acima. Apenas <strong>{feePercent}%</strong> fica como taxa do serviço PAGUEI!.
                  </p>
                  <div className="p-3.5 rounded-xl bg-[#14161D] border border-zinc-800 space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-zinc-400">Mensalidade</span>
                      <span className="font-bold text-[#7DD3FC]">0 Kz (Grátis)</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-400">Taxa por venda</span>
                      <span className="font-bold text-[#FF5A1F]">{feePercent}%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-400">Recebimento</span>
                      <span className="font-bold text-white">Direto no IBAN</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* =================================================================
                PAGE 6: DESENVOLVEDOR / API E INTEGRAÇÕES (14 SECÇÕES)
            ================================================================= */}
            {activePage === 'site' && (
              <div className="space-y-4">
                <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setSiteSubTab('site')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      siteSubTab === 'site'
                        ? 'bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C]'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    DESENVOLVEDOR / API E INTEGRAÇÕES
                  </button>
                  <button
                    type="button"
                    onClick={() => setSiteSubTab('avisos')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      siteSubTab === 'avisos'
                        ? 'bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C]'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Embed Rápido &amp; Avisos ({webhooks.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSiteSubTab('apigrade')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      siteSubTab === 'apigrade'
                        ? 'bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C]'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    ApiGrade Connect
                  </button>
                </div>

                {siteSubTab === 'site' ? (
                  <DeveloperPortal
                    merchantName={profile.businessName}
                    merchantEmail={profile.contactEmail}
                    onOpenPublicDocs={onOpenPublicDocs}
                    onNotify={(msg) => onNotify(msg, undefined, 'success')}
                  />
                ) : siteSubTab === 'apigrade' ? (
                  <ApiGradeConnectPanel onNotify={onNotify} />
                ) : (
                  <div className="space-y-6">
                    <MerchantDeveloperHub
                      profile={profile}
                      feePercent={feePercent}
                      gateway={gatewayConfig}
                      onUpdateProfile={onUpdateProfile}
                      onNotify={onNotify}
                    />
                    <WebhookSettingsManager
                      webhooks={webhooks}
                      deliveryLogs={deliveryLogs}
                      onAddWebhook={onAddWebhook}
                      onToggleWebhook={onToggleWebhook}
                      onDeleteWebhook={onDeleteWebhook}
                      onTestWebhook={onTestWebhook}
                      onNotify={onNotify}
                    />
                  </div>
                )}
              </div>
            )}

            {/* =================================================================
                PAGE 7: AJUDA 24H (2 COLUNAS SEM SCROLL)
            ================================================================= */}
            {activePage === 'ajuda' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5 p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800">
                  <h2 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white mb-1">
                    Precisa de ajuda?
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                    A nossa equipa em Angola responde todos os dias, 24 horas por dia.
                  </p>

                  <form onSubmit={handleSubmitTicket} className="space-y-3.5">
                    <div>
                      <label htmlFor="tkt-subj" className="block text-xs font-semibold mb-1">
                        Assunto
                      </label>
                      <input
                        id="tkt-subj"
                        type="text"
                        required
                        value={ticketSubject}
                        onChange={(e) => setTicketSubject(e.target.value)}
                        placeholder="Ex: Dúvida sobre transferência para o meu banco"
                        className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                    <div>
                      <label htmlFor="tkt-msg" className="block text-xs font-semibold mb-1">
                        Como podemos ajudar?
                      </label>
                      <textarea
                        id="tkt-msg"
                        rows={4}
                        required
                        value={ticketMessage}
                        onChange={(e) => setTicketMessage(e.target.value)}
                        placeholder="Explique a sua dúvida com as suas palavras..."
                        className="w-full px-3 py-2 text-sm bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                    <Cta3DButton type="submit" variant="primary" size="md" className="w-full">
                      <Send className="w-4 h-4" aria-hidden="true" />
                      <span>Enviar Mensagem</span>
                    </Cta3DButton>
                  </form>
                </div>

                <div className="lg:col-span-7 p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white mb-4">
                    Os Seus Pedidos de Apoio ({tickets.length})
                  </h3>
                  <div className="space-y-2.5 lg:max-h-[380px] overflow-y-auto paguei-scroll pr-1">
                    {tickets.map((t) => (
                      <div
                        key={t.id}
                        className="p-4 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-display text-sm font-bold text-[#0A0A0C] dark:text-white">
                            {t.subject}
                          </span>
                          <span className="text-[11px] font-bold text-[#D9440D] dark:text-[#FF5A1F]">
                            {t.status} · {t.createdAt}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                          {t.message}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Hosted Payment Page Modal */}
      {previewPageLink && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Página de pagamento ${previewPageLink.productName}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm overflow-y-auto paguei-scroll"
        >
          <div className="w-full max-w-2xl rounded-2xl bg-[#0A0A0C] border border-zinc-800 overflow-hidden shadow-2xl my-auto">
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">
                  {previewPageLink.productName}
                </div>
                <div className="font-mono text-[11px] text-[#7DD3FC] truncate">
                  {previewPageLink.url}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopy(previewPageLink.url, `modal-${previewPageLink.id}`, 'Link da página')}
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-[#14161D] border border-zinc-700 hover:border-[#7DD3FC] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === `modal-${previewPageLink.id}` ? (
                    <Check className="w-3.5 h-3.5 text-[#7DD3FC]" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Copiar Link</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewPageLink(null)}
                  aria-label="Fechar página de pagamento"
                  className="p-2 rounded-lg border border-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="max-h-[82vh] overflow-y-auto paguei-scroll">
              <EmbeddedCheckoutView
                merchantName={previewPageLink.merchantName || profile.businessName}
                merchantId={previewPageLink.merchantId || profile.merchantId}
                merchantIban={previewPageLink.merchantIban || profile.iban}
                merchantBi={profile.biNumber}
                merchantExpress={previewPageLink.merchantExpress || profile.expressPhone}
                productName={previewPageLink.productName}
                description={previewPageLink.description}
                amount={previewPageLink.amount}
                allowCustomAmount={previewPageLink.allowCustomAmount}
                customFeePercent={previewPageLink.customFeePercent ?? profile.customFeePercent}
                feePayer={previewPageLink.feePayer ?? profile.feePayer}
                theme={previewPageLink.theme ?? 'black'}
                accentColor={previewPageLink.accentColor ?? 'orange'}
                ctaText={previewPageLink.ctaText}
                logoUrl={previewPageLink.logoUrl}
                bannerUrl={previewPageLink.bannerUrl}
                enabledMethods={previewPageLink.enabledMethods}
                successMessage={previewPageLink.successMessage}
                redirectUrl={previewPageLink.redirectUrl}
                feePercent={feePercent}
                gateway={gatewayConfig}
                onPaymentRecorded={(result, details) => {
                  onSimulateSale(details.amount, {
                    customer: details.customer,
                    phone: details.phone,
                    product: details.product,
                    channel: details.method === 'mcx' ? 'Multicaixa Express' : 'Referência Bancária',
                    linkId: previewPageLink.id,
                    gatewayTransactionId: result.transactionId,
                    entity: result.entity,
                    referenceNumber: result.referenceNumber,
                    invoiceUrl: result.invoiceUrl,
                  });
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
