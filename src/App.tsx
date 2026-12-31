import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Navbar } from './components/Navbar';
import { HeroSection } from './components/HeroSection';
import { TestimonialsAndPartners } from './components/TestimonialsAndPartners';
import { Cta3DBanner } from './components/Cta3DBanner';
import { ActivationModal, type ModalTab } from './components/ActivationModal';
import { AdminLoginModal } from './components/AdminLoginModal';
import type { PublicDocsSection } from './components/PublicDevelopersPortal';
import { PlatformAnnouncementsOverlay } from './components/PlatformAnnouncementsOverlay';
import { Footer } from './components/Footer';
import { ToastContainer, type ToastMessage } from './components/ToastContainer';
import { LegalPages, type LegalPageType } from './components/LegalPages';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { OfflineIndicator } from './components/PWAInstallButton';
import { applyRouteSeo } from './utils/seoManager';
import {
  DEFAULT_ADMIN_STAFF,
  DEFAULT_ANNOUNCEMENTS,
  DEFAULT_PAGE_VIEWS,
  DEFAULT_SITE_CONTENT,
  DEFAULT_SYSTEM_LOGS,
  DEFAULT_SYSTEM_SETTINGS,
  pagueiBackend,
} from './services/pagueiBackend';
import type {
  AdminMerchantRecord,
  AdminStaffMember,
  AuthSession,
  CheckoutAccentColor,
  CheckoutPaymentMethod,
  GeneratedPaymentLink,
  MerchantAccountStatus,
  MerchantProfile,
  PageViewMetrics,
  PaymentChannel,
  PaymentStatus,
  PlatformAnnouncement,
  PurgeableTableKey,
  SiteContentConfig,
  SupportTicket,
  SystemLogEntry,
  SystemLogLevel,
  SystemSettings,
  TransactionRecord,
  WebhookDeliveryLog,
  WebhookEndpoint,
} from './types/paguei';
import {
  calculateFeeBreakdown,
  formatEventDateTime,
  formatFeePercentLabel,
  formatKwanza,
} from './utils/formatters';
import {
  ADMIN_TAB_TITLES,
  ADMIN_TAB_TO_PATH,
  MERCHANT_TAB_TITLES,
  MERCHANT_TAB_TO_PATH,
  navigateToPath,
  parseAppRoute,
  type AdminRouteTab,
  type MerchantRouteTab,
} from './utils/appRouter';

const HOME_TITLE = 'PAGUEI! — Pagamentos Online Imediatos em Angola';
const CorePillars3D = lazy(() => import('./components/CorePillars3D').then((m) => ({ default: m.CorePillars3D })));
const AdminDashboard = lazy(() => import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const MerchantWorkspace = lazy(() => import('./components/MerchantWorkspace').then((m) => ({ default: m.MerchantWorkspace })));
const EmbeddedCheckoutView = lazy(() => import('./components/EmbeddedCheckoutView').then((m) => ({ default: m.EmbeddedCheckoutView })));
const DocsPage = lazy(() => import('./components/DocsPage').then((m) => ({ default: m.DocsPage })));
const PublicDevelopersPortal = lazy(() => import('./components/PublicDevelopersPortal').then((m) => ({ default: m.PublicDevelopersPortal })));

export default function App() {
  const [locationKey, setLocationKey] = useState<string>(() =>
    typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/',
  );

  const initialRoute = useMemo(() => {
    if (typeof window === 'undefined') {
      return parseAppRoute('/', '');
    }
    return parseAppRoute(window.location.pathname, window.location.search, window.location.hostname);
  }, [locationKey]);

  // Detect standalone Embedded / iFrame Checkout (/checkout or ?embed=1) OR Hosted Payment Page (<slug>.paguei.ao / /pagar/<slug>)
  const urlEmbedParams = useMemo(() => {
    if (typeof window === 'undefined') return null;
    if (initialRoute.view !== 'pay' && initialRoute.view !== 'checkout') return null;
    const sp = new URLSearchParams(window.location.search);
    const paySlug = initialRoute.paySlug;
    const rawAccent = sp.get('accent');
    const accentColor: CheckoutAccentColor =
      rawAccent === 'blue' || rawAccent === 'emerald' || rawAccent === 'purple'
        ? rawAccent
        : 'orange';
    const rawMethods = sp.get('methods');
    const parsedMethods: CheckoutPaymentMethod[] | undefined = rawMethods
      ? rawMethods
          .split(',')
          .map((m) => m.trim())
          .filter((m): m is CheckoutPaymentMethod => m === 'mcx' || m === 'reference')
      : undefined;

    return {
      paySlug: paySlug || null,
      publicCheckoutToken: sp.get('checkout_token') || undefined,
      merchantName: sp.get('merchant') || 'Loja PAGUEI! Angola',
      merchantId: sp.get('merchantId') || 'mrc_paguei_embed',
      merchantIban: sp.get('iban') || undefined,
      merchantBi: sp.get('bi') || undefined,
      merchantExpress: sp.get('express') || undefined,
      productName: sp.get('product') || 'Pagamento Online',
      description: sp.get('desc') || undefined,
      amount: Number(sp.get('amount') || 25000) || 25000,
      allowCustomAmount: sp.get('customAmount') === '1',
      customFeePercent: Math.min(25, Math.max(0, Number(sp.get('customFee') || 0) || 0)),
      feePayer: (sp.get('feePayer') === 'merchant' ? 'merchant' : 'customer') as
        | 'customer'
        | 'merchant',
      theme: (sp.get('theme') === 'light' ? 'light' : 'black') as 'black' | 'light',
      accentColor,
      ctaText: sp.get('cta') || undefined,
      logoUrl: sp.get('logo') || undefined,
      bannerUrl: sp.get('banner') || undefined,
      enabledMethods: parsedMethods && parsedMethods.length > 0 ? parsedMethods : undefined,
      successMessage: sp.get('successMsg') || undefined,
      redirectUrl: sp.get('redirect') || undefined,
    };
  }, [initialRoute]);

  const [hostedPageLink, setHostedPageLink] = useState<GeneratedPaymentLink | null>(null);

  useEffect(() => {
    if (!urlEmbedParams?.paySlug) {
      setHostedPageLink(null);
      return;
    }
    let active = true;
    void pagueiBackend.links.findBySlug(urlEmbedParams.paySlug!)
      .then((found) => {
        if (active && found) setHostedPageLink(found);
      });
    return () => {
      active = false;
    };
  }, [urlEmbedParams]);

  const embedParams = useMemo(() => {
    if (!urlEmbedParams) return null;
    if (hostedPageLink) {
      return {
        merchantName: hostedPageLink.merchantName || urlEmbedParams.merchantName,
        merchantId: hostedPageLink.merchantId || urlEmbedParams.merchantId,
        merchantIban: hostedPageLink.merchantIban || urlEmbedParams.merchantIban,
        merchantBi: hostedPageLink.merchantBi || urlEmbedParams.merchantBi,
        merchantExpress: hostedPageLink.merchantExpress || urlEmbedParams.merchantExpress,
        publicCheckoutToken: urlEmbedParams.publicCheckoutToken,
        productName: hostedPageLink.productName || urlEmbedParams.productName,
        description: hostedPageLink.description || urlEmbedParams.description,
        amount: hostedPageLink.amount ?? urlEmbedParams.amount,
        allowCustomAmount: hostedPageLink.allowCustomAmount ?? urlEmbedParams.allowCustomAmount,
        customFeePercent: hostedPageLink.customFeePercent ?? urlEmbedParams.customFeePercent,
        feePayer: hostedPageLink.feePayer ?? urlEmbedParams.feePayer,
        theme: (hostedPageLink.theme === 'light' ? 'light' : urlEmbedParams.theme) as
          | 'black'
          | 'light',
        accentColor: hostedPageLink.accentColor ?? urlEmbedParams.accentColor,
        ctaText: hostedPageLink.ctaText ?? urlEmbedParams.ctaText,
        logoUrl: hostedPageLink.logoUrl ?? urlEmbedParams.logoUrl,
        bannerUrl: hostedPageLink.bannerUrl ?? urlEmbedParams.bannerUrl,
        enabledMethods: hostedPageLink.enabledMethods ?? urlEmbedParams.enabledMethods,
        successMessage: hostedPageLink.successMessage ?? urlEmbedParams.successMessage,
        redirectUrl: hostedPageLink.redirectUrl ?? urlEmbedParams.redirectUrl,
      };
    }
    return urlEmbedParams;
  }, [urlEmbedParams, hostedPageLink]);

  const [docsOpen, setDocsOpen] = useState<boolean>(() => initialRoute.view === 'docs');
  const [legalPage, setLegalPage] = useState<LegalPageType | null>(() =>
    initialRoute.view === 'privacy' ||
    initialRoute.view === 'terms' ||
    initialRoute.view === 'cookies'
      ? initialRoute.view
      : null,
  );
  const [cookiePrefsOpen, setCookiePrefsOpen] = useState<boolean>(false);
  const [developersOpen, setDevelopersOpen] = useState<boolean>(
    () => initialRoute.view === 'developers',
  );
  const [developersSection, setDevelopersSection] = useState<PublicDocsSection>(
    () => (initialRoute.developersSection as PublicDocsSection) || 'landing',
  );
  const [modalOpen, setModalOpen] = useState<boolean>(
    () =>
      initialRoute.view === 'login' ||
      initialRoute.view === 'signup' ||
      initialRoute.view === 'support',
  );
  const [modalTab, setModalTab] = useState<ModalTab>(() => {
    if (initialRoute.view === 'login') return 'login';
    if (initialRoute.view === 'support') return 'suporte';
    return 'ativar';
  });
  const [modalToken, setModalToken] = useState<string>('');
  const [adminLoginOpen, setAdminLoginOpen] = useState<boolean>(
    () => initialRoute.view === 'admin_login',
  );
  const [requestedMerchantTab, setRequestedMerchantTab] = useState<MerchantRouteTab>(
    () => initialRoute.merchantTab,
  );
  const [requestedAdminTab, setRequestedAdminTab] = useState<AdminRouteTab>(
    () => initialRoute.adminTab,
  );

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('paguei_theme') === 'dark';
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Global Platform State (CMS, Announcements, Settings, Staff, Logs, Page Views)
  const [systemSettings, setSystemSettings] = useState<SystemSettings>(DEFAULT_SYSTEM_SETTINGS);
  const [siteContent, setSiteContent] = useState<SiteContentConfig>(DEFAULT_SITE_CONTENT);
  const [announcements, setAnnouncements] = useState<PlatformAnnouncement[]>(DEFAULT_ANNOUNCEMENTS);
  const [adminStaff, setAdminStaff] = useState<AdminStaffMember[]>(DEFAULT_ADMIN_STAFF);
  const [systemLogs, setSystemLogs] = useState<SystemLogEntry[]>(DEFAULT_SYSTEM_LOGS);
  const [pageViews, setPageViews] = useState<PageViewMetrics>(DEFAULT_PAGE_VIEWS);

  // Merchant Session & Workspace
  const [session, setSession] = useState<AuthSession | null>(null);
  const [merchantProfile, setMerchantProfile] = useState<MerchantProfile | null>(null);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [justRegistered, setJustRegistered] = useState(false);

  const [links, setLinks] = useState<GeneratedPaymentLink[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookEndpoint[]>([]);
  const [deliveryLogs, setDeliveryLogs] = useState<WebhookDeliveryLog[]>([]);

  // Admin Session & Global Datasets
  const [adminSession, setAdminSession] = useState<AuthSession | null>(null);
  const [adminWorkspaceOpen, setAdminWorkspaceOpen] = useState(false);
  const [adminMerchants, setAdminMerchants] = useState<AdminMerchantRecord[]>([]);
  const [adminTransactions, setAdminTransactions] = useState<TransactionRecord[]>([]);
  const [adminTickets, setAdminTickets] = useState<SupportTicket[]>([]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem('paguei_theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  // Detect email verification (?verifyToken=...) or password recovery (?resetToken=...) links from Resend emails
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const verifyToken = sp.get('verifyToken');
    const resetToken = sp.get('resetToken');
    if (verifyToken && verifyToken.trim().length >= 8) {
      setModalToken(verifyToken.trim());
      setModalTab('verify');
      setModalOpen(true);
      sp.delete('verifyToken');
      const cleaned = sp.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${cleaned ? `?${cleaned}` : ''}`);
    } else if (resetToken && resetToken.trim().length >= 8) {
      setModalToken(resetToken.trim());
      setModalTab('reset');
      setModalOpen(true);
      sp.delete('resetToken');
      const cleaned = sp.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${cleaned ? `?${cleaned}` : ''}`);
    }
  }, []);

  const hydrateUserWorkspace = useCallback(async (activeSession: AuthSession) => {
    const userId = activeSession.user.id;
    const [profile, txList, linkList, hookList, hookLogs, ticketList] = await Promise.all([
      pagueiBackend.profile.get(userId, activeSession.user.email),
      pagueiBackend.transactions.list(userId),
      pagueiBackend.links.list(userId),
      pagueiBackend.webhooks.list(userId),
      pagueiBackend.webhooks.listLogs(userId),
      pagueiBackend.support.listTickets(userId),
    ]);

    setMerchantProfile(profile);
    setTransactions(txList);
    setLinks(linkList);
    setWebhooks(hookList);
    setDeliveryLogs(hookLogs);
    setTickets(ticketList);
  }, []);

  const hydrateAdminWorkspace = useCallback(async () => {
    const [
      merchants,
      globalTx,
      allTickets,
      settings,
      content,
      annList,
      staffList,
      logsList,
      views,
    ] = await Promise.all([
      pagueiBackend.admin.listMerchants(),
      pagueiBackend.admin.listGlobalTransactions(),
      pagueiBackend.admin.listAllTickets(),
      pagueiBackend.admin.getSettings(),
      pagueiBackend.cms.getContent(),
      pagueiBackend.announcements.list(),
      pagueiBackend.staff.list(),
      pagueiBackend.logs.list(),
      pagueiBackend.analytics.getViews(),
    ]);
    setAdminMerchants(merchants);
    setAdminTransactions(globalTx);
    setAdminTickets(allTickets);
    setSystemSettings(settings);
    setSiteContent(content);
    setAnnouncements(annList);
    setAdminStaff(staffList);
    setSystemLogs(logsList);
    setPageViews(views);
  }, []);

  // Refresh active dashboards from Neon so changes made in another session appear without reload.
  useEffect(() => {
    if (!adminWorkspaceOpen && !workspaceOpen) return;
    let active = true;
    let refreshing = false;

    const refreshActiveDashboards = async () => {
      if (!active || refreshing || document.visibilityState === 'hidden') return;
      refreshing = true;
      try {
        const tasks: Promise<unknown>[] = [];
        if (adminWorkspaceOpen) tasks.push(hydrateAdminWorkspace());
        if (workspaceOpen && session) {
          tasks.push(hydrateUserWorkspace(session));
          tasks.push(pagueiBackend.admin.getSettings().then(setSystemSettings));
          tasks.push(pagueiBackend.announcements.list().then(setAnnouncements));
        }
        await Promise.all(tasks);
      } catch {
        // Keep the last known dashboard state; the next cycle retries automatically.
      } finally {
        refreshing = false;
      }
    };

    const timer = window.setInterval(() => void refreshActiveDashboards(), 10000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void refreshActiveDashboards();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    void refreshActiveDashboards();

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [adminWorkspaceOpen, workspaceOpen, session, hydrateAdminWorkspace, hydrateUserWorkspace]);

  // Hydrate global state + sessions + record initial page view
  useEffect(() => {
    let mounted = true;
    void Promise.all([
      pagueiBackend.admin.getSettings(),
      pagueiBackend.cms.getContent(),
      pagueiBackend.announcements.list(),
      pagueiBackend.staff.list(),
      pagueiBackend.logs.list(),
      pagueiBackend.analytics.recordView(embedParams ? 'embedCheckout' : 'landing'),
      pagueiBackend.auth.getSession(),
      pagueiBackend.admin.getSession(),
    ])
      .then(
      async ([
        settings,
        content,
        annList,
        staffList,
        logsList,
        views,
        existingMerchant,
        existingAdmin,
      ]) => {
        if (!mounted) return;
        setSystemSettings(settings);
        setSiteContent(content);
        setAnnouncements(annList);
        setAdminStaff(staffList);
        setSystemLogs(logsList);
        setPageViews(views);

        if (existingMerchant) {
          setSession(existingMerchant);
          await hydrateUserWorkspace(existingMerchant);
          if (initialRoute.view === 'merchant') {
            setRequestedMerchantTab(initialRoute.merchantTab);
            setWorkspaceOpen(true);
          }
        } else if (initialRoute.view === 'merchant') {
          setModalTab('login');
          setModalOpen(true);
        }

        if (existingAdmin) {
          setAdminSession(existingAdmin);
          await hydrateAdminWorkspace();
          if (initialRoute.view === 'admin' || initialRoute.view === 'admin_login') {
            setRequestedAdminTab(initialRoute.adminTab);
            setAdminWorkspaceOpen(true);
          }
        } else if (initialRoute.view === 'admin') {
          setAdminLoginOpen(true);
        }
      },
    );
    return () => {
      mounted = false;
    };
  }, [embedParams, hydrateUserWorkspace, hydrateAdminWorkspace]);

  // Keep browser Back/Forward synchronized with every page route
  useEffect(() => {
    const handlePopState = () => {
      const fullKey = `${window.location.pathname}${window.location.search}`;
      setLocationKey(fullKey);
      const parsed = parseAppRoute(window.location.pathname, window.location.search);

      if (parsed.view === 'developers') {
        setWorkspaceOpen(false);
        setAdminWorkspaceOpen(false);
        setModalOpen(false);
        setAdminLoginOpen(false);
        setDocsOpen(false);
        setDevelopersOpen(true);
        setDevelopersSection((parsed.developersSection as PublicDocsSection) || 'landing');
        document.title = 'Developers & Documentação API — PAGUEI!';
      } else if (parsed.view === 'docs') {
        setWorkspaceOpen(false);
        setAdminWorkspaceOpen(false);
        setModalOpen(false);
        setAdminLoginOpen(false);
        setDevelopersOpen(false);
        setDocsOpen(true);
        document.title = 'Documentação — PAGUEI!';
      } else if (parsed.view === 'merchant') {
        setDocsOpen(false);
        setDevelopersOpen(false);
        setAdminWorkspaceOpen(false);
        setRequestedMerchantTab(parsed.merchantTab);
        if (session) {
          setWorkspaceOpen(true);
          setModalOpen(false);
        } else {
          setWorkspaceOpen(false);
          setModalTab('login');
          setModalOpen(true);
        }
      } else if (parsed.view === 'admin') {
        setDocsOpen(false);
        setWorkspaceOpen(false);
        setRequestedAdminTab(parsed.adminTab);
        if (adminSession) {
          setAdminWorkspaceOpen(true);
          setAdminLoginOpen(false);
        } else {
          setAdminWorkspaceOpen(false);
          setAdminLoginOpen(true);
        }
      } else if (parsed.view === 'login' || parsed.view === 'signup' || parsed.view === 'support') {
        setDocsOpen(false);
        setWorkspaceOpen(false);
        setAdminWorkspaceOpen(false);
        setModalTab(parsed.view === 'login' ? 'login' : parsed.view === 'support' ? 'suporte' : 'ativar');
        setModalOpen(true);
      } else if (parsed.view === 'admin_login') {
        setDocsOpen(false);
        setWorkspaceOpen(false);
        setAdminWorkspaceOpen(false);
        setAdminLoginOpen(true);
      } else if (parsed.view === 'privacy' || parsed.view === 'terms' || parsed.view === 'cookies') {
        setDocsOpen(false);
        setDevelopersOpen(false);
        setWorkspaceOpen(false);
        setAdminWorkspaceOpen(false);
        setModalOpen(false);
        setAdminLoginOpen(false);
        setLegalPage(parsed.view);
      } else if (parsed.view === 'landing') {
        setDocsOpen(false);
        setLegalPage(null);
        setWorkspaceOpen(false);
        setAdminWorkspaceOpen(false);
        setModalOpen(false);
        setAdminLoginOpen(false);
        document.title = HOME_TITLE;
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [session, adminSession]);

  // Set page title for standalone payment/checkout/docs views on initial load
  useEffect(() => {
    if (embedParams) {
      document.title = `${embedParams.productName} · Pagar — PAGUEI!`;
    } else if (docsOpen) {
      document.title = 'Documentação — PAGUEI!';
    } else if (!workspaceOpen && !adminWorkspaceOpen) {
      document.title = HOME_TITLE;
    }
  }, [embedParams, docsOpen, workspaceOpen, adminWorkspaceOpen]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (
      title: string,
      description?: string,
      variant: 'success' | 'info' | 'warning' | 'error' = 'success',
      source = 'Sistema',
    ) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts([{ id, title, description, variant, source }]);
    },
    [],
  );

  const toggleTheme = () => {
    setIsDark((prev) => !prev);
  };

  const scrollToSection = (sectionId: string) => {
    if (docsOpen) {
      setDocsOpen(false);
      navigateToPath('/', HOME_TITLE);
      window.setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
      return;
    }
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Keep SEO metadata, canonical URL, and robots directives synchronized with active view
  useEffect(() => {
    const activeSeoView = embedParams
      ? initialRoute.view === 'pay'
        ? 'pay'
        : 'checkout'
      : adminWorkspaceOpen
        ? 'admin'
        : adminLoginOpen
          ? 'admin_login'
          : workspaceOpen
            ? 'merchant'
            : developersOpen
              ? 'developers'
              : legalPage
                ? legalPage
                : docsOpen
                  ? 'docs'
                  : modalOpen
                    ? modalTab === 'login'
                      ? 'login'
                      : modalTab === 'suporte'
                        ? 'support'
                        : 'signup'
                    : 'landing';
    applyRouteSeo(activeSeoView);
  }, [
    embedParams,
    initialRoute.view,
    adminWorkspaceOpen,
    adminLoginOpen,
    workspaceOpen,
    developersOpen,
    legalPage,
    docsOpen,
    modalOpen,
    modalTab,
  ]);

  const handleGoHome = () => {
    setDocsOpen(false);
    setLegalPage(null);
    setDevelopersOpen(false);
    setWorkspaceOpen(false);
    setAdminWorkspaceOpen(false);
    setModalOpen(false);
    setAdminLoginOpen(false);
    setJustRegistered(false);
    navigateToPath('/', HOME_TITLE);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenDocs = () => {
    setWorkspaceOpen(false);
    setAdminWorkspaceOpen(false);
    setModalOpen(false);
    setAdminLoginOpen(false);
    setDevelopersOpen(false);
    setLegalPage(null);
    setDocsOpen(true);
    navigateToPath('/documentacao', 'Documentação — PAGUEI!');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenLegal = (page: LegalPageType) => {
    setWorkspaceOpen(false);
    setAdminWorkspaceOpen(false);
    setModalOpen(false);
    setAdminLoginOpen(false);
    setDevelopersOpen(false);
    setDocsOpen(false);
    setLegalPage(page);
    const path = page === 'privacy' ? '/privacidade' : page === 'terms' ? '/termos' : '/cookies';
    const label =
      page === 'privacy'
        ? 'Política de Privacidade — PAGUEI!'
        : page === 'terms'
          ? 'Termos de Utilização — PAGUEI!'
          : 'Política de Cookies — PAGUEI!';
    navigateToPath(path, label);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenDevelopers = (section: PublicDocsSection = 'landing') => {
    setWorkspaceOpen(false);
    setAdminWorkspaceOpen(false);
    setModalOpen(false);
    setAdminLoginOpen(false);
    setDocsOpen(false);
    setLegalPage(null);
    setDevelopersOpen(true);
    setDevelopersSection(section);
    const targetPath = section === 'landing' ? '/developers' : `/developers/docs/${section}`;
    navigateToPath(targetPath, 'Developers & API — PAGUEI!');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openModal = (tab: ModalTab) => {
    setModalTab(tab);
    setModalOpen(true);
    if (tab === 'login') navigateToPath('/entrar', 'Entrar — PAGUEI!');
    else if (tab === 'suporte') navigateToPath('/suporte', 'Suporte 24h — PAGUEI!');
    else navigateToPath('/criar-conta', 'Criar Conta — PAGUEI!');
  };

  const openMerchantWorkspace = (targetTab?: MerchantRouteTab | unknown) => {
    const resolvedTab: MerchantRouteTab =
      typeof targetTab === 'string' && targetTab in MERCHANT_TAB_TO_PATH
        ? (targetTab as MerchantRouteTab)
        : requestedMerchantTab;
    setDocsOpen(false);
    setModalOpen(false);
    setRequestedMerchantTab(resolvedTab);
    setWorkspaceOpen(true);
    navigateToPath(MERCHANT_TAB_TO_PATH[resolvedTab], MERCHANT_TAB_TITLES[resolvedTab]);
    void pagueiBackend.analytics.recordView('merchantPanel').then(setPageViews);
  };

  const handleOpenAdminAccess = async () => {
    if (adminSession) {
      await hydrateAdminWorkspace();
      setAdminWorkspaceOpen(true);
      navigateToPath(ADMIN_TAB_TO_PATH[requestedAdminTab], ADMIN_TAB_TITLES[requestedAdminTab]);
      void pagueiBackend.analytics.recordView('adminPanel').then(setPageViews);
      return;
    }
    setAdminLoginOpen(true);
    navigateToPath('/admin/entrar', 'Acesso Admin — PAGUEI!');
  };

  const handleAdminAuthSuccess = async (nextAdmin: AuthSession) => {
    setAdminSession(nextAdmin);
    await hydrateAdminWorkspace();
    setAdminLoginOpen(false);
    setWorkspaceOpen(false);
    setAdminWorkspaceOpen(true);
    navigateToPath(ADMIN_TAB_TO_PATH[requestedAdminTab], ADMIN_TAB_TITLES[requestedAdminTab]);
    void pagueiBackend.analytics.recordView('adminPanel').then(setPageViews);
    pushToast(
      'Painel Admin aberto',
      `Sessão autenticada como ${nextAdmin.user.email}.`,
      'success',
    );
  };

  const handleAdminLogout = async () => {
    await pagueiBackend.admin.signOut();
    setAdminSession(null);
    setAdminWorkspaceOpen(false);
    navigateToPath('/', HOME_TITLE);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    pushToast('Sessão Admin terminada', 'Voltou para a página inicial PAGUEI!.', 'info');
  };

  const recordSystemAction = useCallback(
    async (
      title: string,
      summary: string,
      variant: 'success' | 'info' | 'warning' | 'error' = 'success',
      level: SystemLogLevel = 'info',
      source: SystemLogEntry['source'] = 'admin',
    ) => {
      pushToast(title, summary, variant, source.toUpperCase());
      const nextLogs = await pagueiBackend.logs.append(level, source, `${title}: ${summary}`);
      setSystemLogs(nextLogs);
    },
    [pushToast],
  );

  // Admin CRUD & Control Handlers
  const handleCreateMerchant = async (
    payload: Omit<AdminMerchantRecord, 'id' | 'merchantId' | 'totalVolume' | 'txCount' | 'createdAt'>,
  ) => {
    const next = await pagueiBackend.admin.createMerchant(payload);
    setAdminMerchants(next);
    await recordSystemAction('Comerciante criado', `${payload.businessName} (${payload.email})`);
  };

  const handleUpdateMerchant = async (updated: AdminMerchantRecord) => {
    const next = await pagueiBackend.admin.updateMerchant(updated);
    setAdminMerchants(next);
    await recordSystemAction('Comerciante atualizado', `${updated.businessName} (${updated.email})`);
  };

  const handleUpdateMerchantStatus = async (
    id: string,
    status: MerchantAccountStatus,
    banReason?: string,
  ) => {
    const target = adminMerchants.find((m) => m.id === id);
    const next = await pagueiBackend.admin.updateMerchantStatus(id, status, banReason);
    setAdminMerchants(next);
    const label = target ? target.businessName : id;
    const detail = banReason ? `${label} → ${status} (${banReason})` : `${label} → ${status}`;
    await recordSystemAction(
      'Estado alterado',
      detail,
      status === 'Banido' ? 'info' : 'success',
      status === 'Banido' ? 'security' : 'info',
    );
  };

  const handleDeleteMerchant = async (id: string) => {
    const target = adminMerchants.find((m) => m.id === id);
    const next = await pagueiBackend.admin.deleteMerchant(id);
    setAdminMerchants(next);
    await recordSystemAction(
      'Comerciante eliminado',
      target ? `${target.businessName} (${target.email})` : id,
      'info',
      'security',
    );
  };

  const handleRefreshGlobalTransactions = useCallback(async () => {
    const latest = await pagueiBackend.admin.listGlobalTransactions();
    setAdminTransactions(latest);
  }, []);

  const handlePurgeOperationalData = useCallback(
    async (tables: PurgeableTableKey[]) => {
      const res = await pagueiBackend.admin.purgeOperationalData(tables);
      if (!res.ok) {
        pushToast('Limpeza bloqueada', res.error || 'Operação não permitida.', 'error', 'ADMIN');
        return;
      }

      const set = new Set<PurgeableTableKey>(tables);
      if (set.has('merchant_profiles')) setAdminMerchants([]);
      if (set.has('transactions')) {
        setAdminTransactions([]);
        setTransactions([]);
      }
      if (set.has('payment_links')) setLinks([]);
      if (set.has('support_tickets')) {
        setAdminTickets([]);
        setTickets([]);
      }
      if (set.has('platform_announcements')) setAnnouncements([]);
      if (set.has('system_logs')) setSystemLogs([]);
      if (set.has('page_views')) {
        setPageViews((prev) => ({
          ...prev,
          landing: 0,
          merchantPanel: 0,
          adminPanel: 0,
          embedCheckout: 0,
          dailyHistory: prev.dailyHistory.map((d) => ({ ...d, landing: 0, merchant: 0, embed: 0 })),
          lastUpdated: 'Limpo agora',
        }));
      }

      const summary = `${tables.length} categoria(s) limpa(s) (${res.clearedRemote} no Neon PostgreSQL). Dados sensíveis intactos.`;
      pushToast('Dados operacionais limpos', summary, 'success', 'BASE DE DADOS');
      if (!set.has('system_logs')) {
        const nextLogs = await pagueiBackend.logs.append('security', 'admin', `Limpeza segura: ${summary}`);
        setSystemLogs(nextLogs);
      }
    },
    [pushToast],
  );

  const handleUpdateAdminTicketStatus = async (id: string, status: SupportTicket['status']) => {
    const target = adminTickets.find((t) => t.id === id);
    const next = await pagueiBackend.admin.updateTicketStatus(id, status);
    setAdminTickets(next);
    await recordSystemAction('Ticket atualizado', `${target?.subject ?? id} → ${status}`);
  };

  const handleSaveSystemSettings = async (next: SystemSettings) => {
    const saved = await pagueiBackend.admin.saveSettings(next);
    setSystemSettings(saved);
    await recordSystemAction(
      'Definições guardadas',
      `Taxa ${formatFeePercentLabel(saved.feePercent)} · IVA ${saved.gateway.defaultIva}% · Split ${saved.gateway.splitEnabled ? 'ativo' : 'desligado'}`,
    );
  };

  const handleSaveSiteContent = async (next: SiteContentConfig) => {
    const saved = await pagueiBackend.cms.saveContent(next);
    setSiteContent(saved);
    await recordSystemAction('Textos atualizados', `Marca: ${saved.brandName} · Contacto: ${saved.contactEmail}`);
  };

  const handleResetSiteContent = async () => {
    const reset = await pagueiBackend.cms.resetContent();
    setSiteContent(reset);
    await recordSystemAction('Textos repostos', 'Conteúdo padrão restaurado.', 'info');
  };

  const handleSaveAnnouncements = async (items: PlatformAnnouncement[]) => {
    const saved = await pagueiBackend.announcements.saveAll(items);
    setAnnouncements(saved);
  };

  const handleSaveStaff = async (items: AdminStaffMember[]) => {
    const saved = await pagueiBackend.staff.saveAll(items);
    setAdminStaff(saved);
  };

  const handleSaveLogs = async (items: SystemLogEntry[]) => {
    const saved = await pagueiBackend.logs.saveAll(items);
    setSystemLogs(saved);
  };

  const handleAddLog = async (
    level: SystemLogLevel,
    source: SystemLogEntry['source'],
    msg: string,
    detail?: string,
  ) => {
    const next = await pagueiBackend.logs.append(level, source, msg, detail);
    setSystemLogs(next);
  };

  const handleResetViews = async () => {
    const reset = await pagueiBackend.analytics.resetViews();
    setPageViews(reset);
    await recordSystemAction('Visualizações zeradas', 'Contadores reiniciados.', 'info', 'info', 'system');
  };

  // Merchant Auth & Workspace Handlers
  const handleAuthSuccess = async (
    nextSession: AuthSession,
    isNewRegistration: boolean,
  ) => {
    setSession(nextSession);
    await hydrateUserWorkspace(nextSession);
    setJustRegistered(isNewRegistration);
    setModalOpen(false);
    openMerchantWorkspace(isNewRegistration ? 'inicio' : undefined);

    const nextLogs = await pagueiBackend.logs.append(
      'info',
      'auth',
      `${isNewRegistration ? 'Conta criada' : 'Sessão iniciada'}: ${nextSession.user.email}`,
    );
    setSystemLogs(nextLogs);
  };

  const handleUpdateProfile = async (updated: MerchantProfile): Promise<void> => {
    if (!session) {
      throw new Error('A sessão terminou. Inicie sessão novamente antes de guardar os dados.');
    }
    const saved = await pagueiBackend.profile.update(session.user.id, updated);
    setMerchantProfile(saved);
    pushToast('Dados da conta guardados e confirmados na Neon.', undefined, 'success');
    void pagueiBackend.logs
      .append('info', 'system', `Conta actualizada e confirmada: ${saved.businessName}`)
      .then(setSystemLogs)
      .catch(() => {});
  };

  const handleLogout = async () => {
    await pagueiBackend.auth.signOut();
    setSession(null);
    setMerchantProfile(null);
    setWorkspaceOpen(false);
    setJustRegistered(false);
    navigateToPath('/', HOME_TITLE);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddLink = async (link: GeneratedPaymentLink) => {
    if (!session) throw new Error('A sessão terminou. Inicie sessão novamente antes de guardar o link.');
    const next = [link, ...links];
    await pagueiBackend.links.saveAll(session.user.id, next);
    setLinks(next);
    pushToast(`Link "${link.productName}" criado e guardado na Neon.`, undefined, 'success');
  };

  const handleToggleLink = async (id: string) => {
    const target = links.find((l) => l.id === id);
    if (!target || !session) return;
    const nextActive = !target.active;
    const next = links.map((lnk) => lnk.id === id ? { ...lnk, active: nextActive } : lnk);
    try {
      await pagueiBackend.links.saveAll(session.user.id, next);
      setLinks(next);
      pushToast(`Link "${target.productName}" ${nextActive ? 'activado' : 'pausado'} e guardado.`, undefined, 'success');
    } catch (error) {
      pushToast('Alteração não guardada', error instanceof Error ? error.message : 'Não foi possível actualizar o link.', 'error');
    }
  };

  const handleDeleteLink = async (id: string) => {
    const target = links.find((l) => l.id === id);
    if (!target || !session) return;
    const next = links.filter((lnk) => lnk.id !== id);
    try {
      await pagueiBackend.links.saveAll(session.user.id, next);
      setLinks(next);
      pushToast(`Link "${target.productName}" removido e alteração guardada.`, undefined, 'success');
    } catch (error) {
      pushToast('Link não removido', error instanceof Error ? error.message : 'Não foi possível remover o link.', 'error');
    }
  };

  const handleAddWebhook = async (endpoint: WebhookEndpoint) => {
    if (!session) throw new Error('A sessão terminou. Inicie sessão novamente antes de criar o webhook.');
    const next = [endpoint, ...webhooks];
    const saved = await pagueiBackend.webhooks.saveAll(session.user.id, next);
    setWebhooks(saved);
  };

  const handleToggleWebhook = async (id: string) => {
    if (!session) return;
    const next = webhooks.map((ep) => ep.id === id ? { ...ep, active: !ep.active } : ep);
    try {
      const saved = await pagueiBackend.webhooks.saveAll(session.user.id, next);
      setWebhooks(saved);
      pushToast('Estado do webhook actualizado e guardado.', undefined, 'success');
    } catch (error) {
      pushToast('Alteração não guardada', error instanceof Error ? error.message : 'Não foi possível actualizar o webhook.', 'error');
    }
  };

  const handleDeleteWebhook = async (id: string) => {
    if (!session) return;
    const next = webhooks.filter((ep) => ep.id !== id);
    try {
      const saved = await pagueiBackend.webhooks.saveAll(session.user.id, next);
      setWebhooks(saved);
      pushToast('Webhook removido e alteração guardada.', undefined, 'success');
    } catch (error) {
      pushToast('Webhook não removido', error instanceof Error ? error.message : 'Não foi possível remover o webhook.', 'error');
    }
  };

  const handleTestWebhook = async (endpoint: WebhookEndpoint) => {
    if (!session) return;
    try {
      const result = await pagueiBackend.webhooks.test(endpoint.id);
      const [savedEndpoints, savedLogs] = await Promise.all([
        pagueiBackend.webhooks.list(session.user.id),
        pagueiBackend.webhooks.listLogs(session.user.id),
      ]);
      setWebhooks(savedEndpoints);
      setDeliveryLogs(savedLogs);
      const delivered = result.delivery?.status === 'delivered';
      pushToast(
        delivered ? 'Webhook de teste entregue.' : 'Webhook de teste registado com falha.',
        result.delivery?.httpStatus ? `HTTP ${result.delivery.httpStatus}` : result.delivery?.status,
        delivered ? 'success' : 'warning',
      );
    } catch (error) {
      pushToast('Teste de webhook falhou', error instanceof Error ? error.message : 'Não foi possível executar o teste no servidor.', 'error');
    }
  };

  const handleSimulateSale = (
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
  ) => {
    const { feeAmount, netAmount } = calculateFeeBreakdown(
      gross,
      systemSettings.feePercent / 100,
    );
    const ref = `PG-${Math.floor(908500 + Math.random() * 9000)}`;
    const nowDate = new Date();
    const eventDateTime = formatEventDateTime(nowDate);

    const resolvedStatus: PaymentStatus = options?.status ?? 'Pendente';
    const isFailed = resolvedStatus === 'Falhado' || resolvedStatus === 'Erro de Rede';
    const resolvedReason =
      options?.statusReason ||
      (isFailed
        ? 'Falha no processamento do pagamento'
        : 'Aguardando confirmação automática via webhook');

    const newTx: TransactionRecord = {
      id: `live-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      merchantId: merchantProfile?.merchantId,
      merchantName: merchantProfile?.businessName,
      gatewayTransactionId: options?.gatewayTransactionId,
      entity: options?.entity,
      referenceNumber: options?.referenceNumber,
      invoiceUrl: options?.invoiceUrl,
      reference: ref,
      customer: options?.customer ?? 'Cliente Express',
      phone: options?.phone ?? '923 456 789',
      product: options?.product ?? 'Cobrança PAGUEI!',
      channel: options?.channel ?? 'Multicaixa Express',
      grossAmount: gross,
      feeAmount,
      netAmount,
      status: resolvedStatus,
      statusReason: resolvedReason,
      confirmedBy: options?.confirmedBy ?? 'pendente',
      timestampLabel: eventDateTime,
      createdAtIso: nowDate.toISOString(),
      periodBucket: 'hoje',
    };

    setTransactions((prev) => {
      const next = [newTx, ...prev];
      if (session) void pagueiBackend.transactions.saveAll(session.user.id, next);
      return next;
    });
    setAdminTransactions((prev) => [newTx, ...prev]);

    if (!isFailed && options?.linkId) {
      setLinks((prev) => {
        const next = prev.map((l) =>
          l.id === options.linkId ? { ...l, paidCount: l.paidCount + 1 } : l,
        );
        if (session) void pagueiBackend.links.saveAll(session.user.id, next);
        return next;
      });
    }

    pushToast(
      isFailed
        ? 'Não foi possível enviar a cobrança.'
        : options?.channel === 'Referência Bancária'
          ? 'Referência criada com sucesso!'
          : 'Cobrança enviada com sucesso!',
      isFailed ? resolvedReason : undefined,
      isFailed ? 'error' : 'success',
    );
  };

  const handleAddTicket = async (ticket: SupportTicket): Promise<void> => {
    if (!session) throw new Error('A sessão terminou. Inicie sessão novamente antes de enviar o pedido.');
    const enriched: SupportTicket = {
      ...ticket,
      merchantName: merchantProfile?.businessName,
    };
    const saved = await pagueiBackend.support.saveTickets(session.user.id, [enriched]);
    setTickets(saved);
  };

  // Standalone Embedded / iFrame Checkout OR Hosted Payment Page (?pay=<slug>)
  if (embedParams) {
    return (
      <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
      <EmbeddedCheckoutView
        merchantName={embedParams.merchantName}
        merchantId={embedParams.merchantId}
        merchantIban={embedParams.merchantIban}
        merchantBi={embedParams.merchantBi}
        merchantExpress={embedParams.merchantExpress}
        publicCheckoutToken={embedParams.publicCheckoutToken}
        paymentLinkSlug={urlEmbedParams?.paySlug || undefined}
        productName={embedParams.productName}
        description={embedParams.description}
        amount={embedParams.amount}
        allowCustomAmount={embedParams.allowCustomAmount}
        customFeePercent={embedParams.customFeePercent}
        feePayer={embedParams.feePayer}
        theme={embedParams.theme}
        accentColor={embedParams.accentColor}
        ctaText={embedParams.ctaText}
        logoUrl={embedParams.logoUrl}
        bannerUrl={embedParams.bannerUrl}
        enabledMethods={embedParams.enabledMethods}
        successMessage={embedParams.successMessage}
        redirectUrl={embedParams.redirectUrl}
        feePercent={systemSettings.feePercent}
        gateway={systemSettings.gateway}
        onPaymentRecorded={(res, details) => {
          const { feeAmount, netAmount } = calculateFeeBreakdown(
            details.amount,
            systemSettings.feePercent / 100,
          );
          const checkoutNow = new Date();
          const checkoutEventDateTime = res.eventDateTime || formatEventDateTime(checkoutNow);
          void pagueiBackend.admin.addGlobalTransaction({
            id: `emb-${Date.now()}`,
            merchantId: embedParams.merchantId,
            merchantName: embedParams.merchantName,
            gatewayTransactionId: res.transactionId,
            entity: res.entity,
            referenceNumber: res.referenceNumber,
            invoiceUrl: res.invoiceUrl,
            reference: res.externalReference,
            customer: details.customer,
            phone: details.phone,
            product: details.product,
            channel: 'Embed / iFrame',
            grossAmount: details.amount,
            feeAmount,
            netAmount,
            status: res.success ? 'Pendente' : 'Falhado',
            statusReason: res.success
              ? 'Aguardando confirmação automática via webhook'
              : res.rawMessage || 'Pagamento recusado no checkout',
            confirmedBy: 'pendente',
            timestampLabel: checkoutEventDateTime,
            createdAtIso: res.recordedAt || checkoutNow.toISOString(),
            periodBucket: 'hoje',
          });
          void pagueiBackend.logs.append(
            res.success ? 'info' : 'error',
            'gateway',
            `Checkout ${res.externalReference}: ${details.product} (${formatKwanza(details.amount)})`,
            `${checkoutEventDateTime} · Cliente: ${details.customer} · Loja: ${embedParams.merchantName}`,
          );
        }}
      />
      </Suspense>
    );
  }

  const isAuthenticated = Boolean(session && merchantProfile);

  // Admin Dashboard Full-Screen View
  if (adminWorkspaceOpen && adminSession) {
    return (
      <>
        <PlatformAnnouncementsOverlay
          announcements={announcements}
          currentView="admin"
        />
        <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
        <AdminDashboard
          session={adminSession}
          initialTab={requestedAdminTab}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          merchants={adminMerchants}
          transactions={adminTransactions}
          tickets={adminTickets}
          settings={systemSettings}
          siteContent={siteContent}
          announcements={announcements}
          staff={adminStaff}
          logs={systemLogs}
          pageViews={pageViews}
          onCreateMerchant={handleCreateMerchant}
          onUpdateMerchant={(u) => void handleUpdateMerchant(u)}
          onUpdateMerchantStatus={(id, st, reason) => void handleUpdateMerchantStatus(id, st, reason)}
          onDeleteMerchant={(id) => void handleDeleteMerchant(id)}
          onRefreshTransactions={handleRefreshGlobalTransactions}
          onPurgeOperationalData={handlePurgeOperationalData}
          onUpdateTicketStatus={(id, st) => void handleUpdateAdminTicketStatus(id, st)}
          onSaveSettings={(s) => handleSaveSystemSettings(s)}
          onSaveSiteContent={(c) => void handleSaveSiteContent(c)}
          onResetSiteContent={() => void handleResetSiteContent()}
          onSaveAnnouncements={(items) => void handleSaveAnnouncements(items)}
          onSaveStaff={(items) => void handleSaveStaff(items)}
          onSaveLogs={(items) => void handleSaveLogs(items)}
          onAddLog={(lvl, src, msg, det) => void handleAddLog(lvl, src, msg, det)}
          onResetViews={() => void handleResetViews()}
          onNotify={pushToast}
          onBackToSite={handleGoHome}
          onLogout={() => void handleAdminLogout()}
        />
        </Suspense>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Merchant Workspace View
  if (workspaceOpen && session && merchantProfile) {
    return (
      <>
        <PlatformAnnouncementsOverlay
          announcements={announcements}
          currentView="merchant"
        />
        <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
        <MerchantWorkspace
          key={merchantProfile.merchantId}
          profile={merchantProfile}
          initialPage={requestedMerchantTab}
          justRegistered={justRegistered}
          isDark={isDark}
          feePercent={systemSettings.feePercent}
          announcements={announcements}
          gatewayConfig={systemSettings.gateway}
          onToggleTheme={toggleTheme}
          links={links}
          transactions={transactions}
          tickets={tickets}
          webhooks={webhooks}
          deliveryLogs={deliveryLogs}
          onUpdateProfile={handleUpdateProfile}
          onAddLink={handleAddLink}
          onToggleLink={handleToggleLink}
          onDeleteLink={handleDeleteLink}
          onAddWebhook={handleAddWebhook}
          onToggleWebhook={handleToggleWebhook}
          onDeleteWebhook={handleDeleteWebhook}
          onTestWebhook={handleTestWebhook}
          onSimulateSale={handleSimulateSale}
          onAddTicket={handleAddTicket}
          onBackToLanding={handleGoHome}
          onOpenPublicDocs={(sec) =>
            handleOpenDevelopers((sec as PublicDocsSection) || 'quickstart')
          }
          onLogout={() => void handleLogout()}
          onNotify={pushToast}
        />
        </Suspense>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Public Developers Portal (/developers & /developers/docs/*) without requiring login
  if (developersOpen) {
    return (
      <>
        <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
        <PublicDevelopersPortal
          initialSection={developersSection}
          onNavigateSection={(sec) => handleOpenDevelopers(sec)}
          onBackHome={handleGoHome}
          onCreateAccount={() => {
            setDevelopersOpen(false);
            openModal('ativar');
          }}
          onOpenDashboard={() => {
            setDevelopersOpen(false);
            if (isAuthenticated) openMerchantWorkspace('site');
            else openModal('login');
          }}
        />
        </Suspense>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Streamlined Visual-First Public Landing Page (with CMS + Announcements/Popups)
  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#0A0A0C] text-[#0A0A0C] dark:text-zinc-100 transition-colors">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#FF5A1F] focus:text-white focus:font-semibold focus:shadow-lg"
      >
        Saltar para o conteúdo principal
      </a>

      <OfflineIndicator />

      <PlatformAnnouncementsOverlay
        announcements={announcements}
        currentView="landing"
        onCtaAction={() => (isAuthenticated ? openMerchantWorkspace() : openModal('ativar'))}
      />

      <Navbar
        isAuthenticated={isAuthenticated}
        businessName={merchantProfile?.businessName}
        content={siteContent}
        isDocsActive={docsOpen}
        onGoHome={handleGoHome}
        onNavigate={scrollToSection}
        onOpenDocs={handleOpenDocs}
        onOpenDevelopers={() => handleOpenDevelopers('landing')}
        onOpenActivation={() => openModal('ativar')}
        onOpenLogin={() => openModal('login')}
        onOpenWorkspace={openMerchantWorkspace}
      />

      <main id="main-content" className="flex-1">
        {legalPage ? (
          <LegalPages
            page={legalPage}
            contactEmail={siteContent.contactEmail}
            onBackHome={handleGoHome}
            onNavigateLegal={handleOpenLegal}
            onOpenCookiePrefs={() => setCookiePrefsOpen(true)}
          />
        ) : docsOpen ? (
          <Suspense fallback={<div className="min-h-[50vh]" aria-busy="true" />}>
          <DocsPage
            feePercent={systemSettings.feePercent}
            content={siteContent}
            isAuthenticated={isAuthenticated}
            onBackHome={handleGoHome}
            onOpenActivation={() => openModal('ativar')}
            onOpenWorkspace={openMerchantWorkspace}
          />
          </Suspense>
        ) : (
          <>
            <HeroSection
              isDark={isDark}
              feePercent={systemSettings.feePercent}
              content={siteContent}
              onToggleTheme={toggleTheme}
              onOpenActivation={() =>
                isAuthenticated ? openMerchantWorkspace() : openModal('ativar')
              }
              onOpenLogin={() =>
                isAuthenticated ? openMerchantWorkspace() : openModal('login')
              }
              onNavigate={scrollToSection}
            />

            <Suspense fallback={<div className="min-h-[320px]" aria-hidden="true" />}>
            <CorePillars3D
              feePercent={systemSettings.feePercent}
              content={siteContent}
              onOpenActivation={() =>
                isAuthenticated ? openMerchantWorkspace() : openModal('ativar')
              }
            />
            </Suspense>

            <TestimonialsAndPartners content={siteContent} />

            <Cta3DBanner
              feePercent={systemSettings.feePercent}
              content={siteContent}
              onOpenActivation={() =>
                isAuthenticated ? openMerchantWorkspace() : openModal('ativar')
              }
              onOpenSupport={() => openModal('suporte')}
            />
          </>
        )}
      </main>

      <Footer
        isDark={isDark}
        feePercent={systemSettings.feePercent}
        content={siteContent}
        onToggleTheme={toggleTheme}
        onNavigate={scrollToSection}
        onOpenDocs={handleOpenDocs}
        onOpenLogin={() =>
          isAuthenticated ? openMerchantWorkspace() : openModal('login')
        }
        onOpenAdminLogin={() => void handleOpenAdminAccess()}
        onOpenLegal={handleOpenLegal}
        onOpenCookiePrefs={() => setCookiePrefsOpen(true)}
      />

      <ActivationModal
        key={modalTab + String(modalOpen) + modalToken}
        isOpen={modalOpen}
        initialTab={modalTab}
        initialToken={modalToken}
        onClose={() => {
          setModalOpen(false);
          setModalToken('');
          if (!docsOpen && !legalPage && !workspaceOpen && !adminWorkspaceOpen) {
            navigateToPath('/', HOME_TITLE, true);
          }
        }}
        onAuthSuccess={handleAuthSuccess}
        onNotify={pushToast}
      />

      <AdminLoginModal
        isOpen={adminLoginOpen}
        onClose={() => {
          setAdminLoginOpen(false);
          if (!docsOpen && !legalPage && !workspaceOpen && !adminWorkspaceOpen) {
            navigateToPath('/', HOME_TITLE, true);
          }
        }}
        onAdminAuthSuccess={handleAdminAuthSuccess}
      />

      <CookieConsentBanner
        externalOpen={cookiePrefsOpen}
        onCloseExternal={() => setCookiePrefsOpen(false)}
        onOpenCookiePolicy={() => handleOpenLegal('cookies')}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
