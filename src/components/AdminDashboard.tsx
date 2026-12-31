import { useEffect, useMemo, useState } from 'react';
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
  Activity,
  ArrowLeft,
  Ban,
  Camera,
  Code2,
  CreditCard,
  Database,
  Edit3,
  Eraser,
  Eye,
  EyeOff,
  FileEdit,
  Gauge,
  Globe,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Plus,
  ReceiptText,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import {
  fetchPaymentSystemHealth,
  type PaymentSystemHealth,
} from '../services/paymentGateway';
import { getPermissionsForRole, pagueiBackend } from '../services/pagueiBackend';
import type {
  AdminMerchantRecord,
  AdminStaffMember,
  AuthSession,
  MerchantAccountStatus,
  PageViewMetrics,
  PlatformBankAccount,
  PlatformAnnouncement,
  PurgeableTableKey,
  SiteContentConfig,
  SupportTicket,
  SystemLogEntry,
  SystemLogLevel,
  SystemSettings,
  TransactionRecord,
} from '../types/paguei';
import {
  getInitials,
  isSafeAvatarSrc,
  processProfilePhotoFile,
} from '../utils/avatarHelper';
import {
  formatAngolanBI,
  formatAngolanIBAN,
  formatAngolanPhone,
  formatEventDateTime,
  formatFeePercentLabel,
  formatKwanza,
} from '../utils/formatters';
import {
  ADMIN_TAB_SUBDOMAINS,
  ADMIN_TAB_TITLES,
  ADMIN_TAB_TO_PATH,
  PRODUCTION_APP_URL,
  navigateToPath,
  parseAppRoute,
  type AdminRouteTab,
} from '../utils/appRouter';
import {
  AdminAnnouncementsModule,
  AdminCmsModule,
  AdminLogsAndSupportModule,
  AdminStaffModule,
} from './AdminControlModules';
import { AdminDatabaseModule } from './AdminDatabaseModule';
import { AdminPlatformCoreModule } from './AdminPlatformCoreModule';
import { AdminStressTestModule } from './AdminStressTestModule';
import { AdminApiGradePanel } from './AdminApiGradePanel';
import { ProfileNotificationsStrip } from './PlatformAnnouncementsOverlay';

interface AdminDashboardProps {
  session: AuthSession;
  initialTab?: AdminRouteTab;
  isDark: boolean;
  onToggleTheme: () => void;
  merchants: AdminMerchantRecord[];
  transactions: TransactionRecord[];
  tickets: SupportTicket[];
  settings: SystemSettings;
  siteContent: SiteContentConfig;
  announcements: PlatformAnnouncement[];
  staff: AdminStaffMember[];
  logs: SystemLogEntry[];
  pageViews: PageViewMetrics;
  onCreateMerchant: (
    payload: Omit<AdminMerchantRecord, 'id' | 'merchantId' | 'totalVolume' | 'txCount' | 'createdAt'>,
  ) => void | Promise<void>;
  onUpdateMerchant: (updated: AdminMerchantRecord) => void;
  onUpdateMerchantStatus: (id: string, status: MerchantAccountStatus, banReason?: string) => void;
  onDeleteMerchant: (id: string) => void;
  onRefreshTransactions?: () => Promise<void> | void;
  onPurgeOperationalData: (tables: PurgeableTableKey[]) => Promise<void>;
  onUpdateTicketStatus: (id: string, status: SupportTicket['status']) => void;
  onSaveSettings: (next: SystemSettings) => void | Promise<void>;
  onSaveSiteContent: (next: SiteContentConfig) => void;
  onResetSiteContent: () => void;
  onSaveAnnouncements: (items: PlatformAnnouncement[]) => void;
  onSaveStaff: (items: AdminStaffMember[]) => void;
  onSaveLogs: (items: SystemLogEntry[]) => void;
  onAddLog: (level: SystemLogLevel, source: SystemLogEntry['source'], msg: string, detail?: string) => void;
  onResetViews: () => void;
  onNotify: (title: string, desc?: string, variant?: 'success' | 'info') => void;
  onBackToSite: () => void;
  onLogout: () => void;
}

const PURGE_CATEGORY_OPTIONS: {
  key: PurgeableTableKey;
  label: string;
  desc: string;
}[] = [
  { key: 'merchant_profiles', label: 'Utilizadores & Lojas', desc: 'Contas e perfis de lojas cadastradas' },
  { key: 'transactions', label: 'Transações', desc: 'Lista de pagamentos e estados' },
  { key: 'payment_links', label: 'Links & Páginas', desc: 'Links e checkouts criados pelas lojas' },
  { key: 'system_logs', label: 'Registos & Logs', desc: 'Histórico de eventos e envios da base de dados' },
  { key: 'support_tickets', label: 'Mensagens de Ajuda', desc: 'Pedidos de ajuda abertos ou fechados' },
  { key: 'platform_announcements', label: 'Anúncios & Popups', desc: 'Avisos, imagens e vídeos temporários' },
  { key: 'page_views', label: 'Visitas', desc: 'Contadores de visitas (volta a zero sem apagar tabela)' },
];

function getDefaultTransactionReason(tx: TransactionRecord): string {
  if (tx.statusReason && tx.statusReason.trim()) return tx.statusReason;
  switch (tx.status) {
    case 'Liquidado':
    case 'Confirmado':
      return 'Confirmado automaticamente via webhook';
    case 'Pendente':
      return 'Aguardando confirmação automática via webhook';
    case 'Erro de Rede':
      return 'Erro de rede na comunicação com o processador';
    case 'Falhado':
      return 'Pagamento recusado ou cancelado no banco';
    case 'Estornado':
      return 'Valor estornado via webhook do processador';
    default:
      return 'Estado sincronizado automaticamente via webhook';
  }
}

export function AdminDashboard({
  session,
  initialTab = 'overview',
  isDark,
  onToggleTheme,
  merchants,
  transactions,
  tickets,
  settings,
  siteContent,
  announcements,
  staff,
  logs,
  pageViews,
  onCreateMerchant,
  onUpdateMerchant,
  onUpdateMerchantStatus,
  onDeleteMerchant,
  onRefreshTransactions,
  onPurgeOperationalData,
  onUpdateTicketStatus,
  onSaveSettings,
  onSaveSiteContent,
  onResetSiteContent,
  onSaveAnnouncements,
  onSaveStaff,
  onSaveLogs,
  onAddLog,
  onResetViews,
  onNotify,
  onBackToSite,
  onLogout,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminRouteTab>(initialTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    navigateToPath(ADMIN_TAB_TO_PATH[activeTab], ADMIN_TAB_TITLES[activeTab]);
  }, [activeTab]);

  useEffect(() => {
    const onPop = () => {
      const parsed = parseAppRoute(window.location.pathname, window.location.search);
      if (parsed.view === 'admin') {
        setActiveTab(parsed.adminTab);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Sync settingsDraft when parent settings change
  const [settingsDraft, setSettingsDraft] = useState<SystemSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingPlatformAccounts, setSavingPlatformAccounts] = useState(false);
  const [newPlatformBankAccount, setNewPlatformBankAccount] = useState({
    label: 'Conta de recebimento PAGUEI!',
    bankName: '',
    accountHolder: '',
    iban: '',
    nif: '',
    expressPhone: '',
  });
  useEffect(() => {
    setSettingsDraft(settings);
  }, [settings]);

  const [newDomainInput, setNewDomainInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [testingGateway, setTestingGateway] = useState(false);
  const [gatewayProbeResult, setGatewayProbeResult] = useState<{
    method: 'mcx' | 'reference';
    success: boolean;
    status?: number;
    message: string;
  } | null>(null);
  const [paymentHealth, setPaymentHealth] = useState<PaymentSystemHealth | null>(null);
  const [checkingPaymentHealth, setCheckingPaymentHealth] = useState(false);

  // User CRUD & Popups
  const [userSearch, setUserSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Todos' | MerchantAccountStatus>('Todos');
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminMerchantRecord | null>(null);
  const [banTarget, setBanTarget] = useState<AdminMerchantRecord | null>(null);
  const [banReasonInput, setBanReasonInput] = useState('Violação dos termos');
  const [passwordModalTarget, setPasswordModalTarget] = useState<
    { kind: 'self' } | { kind: 'merchant'; merchant: AdminMerchantRecord } | null
  >(null);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPasswordInputs, setShowPasswordInputs] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordModalError, setPasswordModalError] = useState<string | null>(null);

  const openPasswordModal = (
    target: { kind: 'self' } | { kind: 'merchant'; merchant: AdminMerchantRecord },
  ) => {
    setPasswordModalTarget(target);
    setCurrentPasswordInput('');
    setNewPasswordInput('');
    setConfirmPasswordInput('');
    setShowPasswordInputs(false);
    setPasswordModalError(null);
  };

  const handleSavePasswordModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalTarget) return;
    setPasswordModalError(null);

    if (newPasswordInput.length < 8) {
      setPasswordModalError('A nova palavra-passe deve ter pelo menos 8 caracteres.');
      return;
    }
    if (newPasswordInput !== confirmPasswordInput) {
      setPasswordModalError('As palavras-passe não coincidem.');
      return;
    }

    setSavingPassword(true);
    try {
      if (passwordModalTarget.kind === 'self') {
        if (!currentPasswordInput) {
          setPasswordModalError('Indique a sua palavra-passe atual.');
          setSavingPassword(false);
          return;
        }
        const res = await pagueiBackend.admin.updateOwnPassword({
          currentPassword: currentPasswordInput,
          newPassword: newPasswordInput,
        });
        onNotify(
          'Minha senha atualizada',
          `Palavra-passe de ${res.email} alterada com segurança.`,
          'success',
        );
        onAddLog(
          'security',
          'admin',
          `Administrador alterou a própria palavra-passe (${res.email})`,
        );
      } else {
        const m = passwordModalTarget.merchant;
        const res = await pagueiBackend.admin.updateUserPassword({
          merchantId: m.id,
          email: m.email,
          fullName: m.businessName,
          newPassword: newPasswordInput,
        });
        onNotify(
          'Senha do usuário atualizada',
          `${m.businessName} (${res.email}) · ${res.revokedSessions} sessão(ões) encerrada(s).`,
          'success',
        );
        onAddLog(
          'security',
          'admin',
          `Senha alterada pelo Admin para ${res.email}`,
          `Sessões anteriores encerradas: ${res.revokedSessions}`,
        );
      }
      setPasswordModalTarget(null);
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setConfirmPasswordInput('');
    } catch (err) {
      setPasswordModalError(
        err instanceof Error ? err.message : 'Não foi possível atualizar a palavra-passe.',
      );
    } finally {
      setSavingPassword(false);
    }
  };

  const [newUserForm, setNewUserForm] = useState({
    businessName: '',
    email: '',
    biNumber: '',
    iban: '',
    expressPhone: '',
    province: 'Luanda',
    status: 'Pendente KYC' as MerchantAccountStatus,
  });

  // Transactions filter (100% read-only, automatic webhook refresh)
  const [txSearch, setTxSearch] = useState('');

  // Global Safe Operational Data Purge Popup (available on ALL Admin pages)
  const [purgeModalOpen, setPurgeModalOpen] = useState(false);
  const [selectedPurgeTables, setSelectedPurgeTables] = useState<PurgeableTableKey[]>(() =>
    PURGE_CATEGORY_OPTIONS.map((o) => o.key),
  );
  const [purgingData, setPurgingData] = useState(false);

  // Silent automatic refresh of transactions when viewing Transações (webhook-driven)
  useEffect(() => {
    if (activeTab !== 'transactions' || !onRefreshTransactions) return;
    void onRefreshTransactions();
    const timer = window.setInterval(() => {
      void onRefreshTransactions();
    }, 12000);
    return () => window.clearInterval(timer);
  }, [activeTab, onRefreshTransactions]);

  const togglePurgeTable = (key: PurgeableTableKey) => {
    setSelectedPurgeTables((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleConfirmPurge = async () => {
    if (selectedPurgeTables.length === 0) return;
    setPurgingData(true);
    try {
      await onPurgeOperationalData(selectedPurgeTables);
      setPurgeModalOpen(false);
    } finally {
      setPurgingData(false);
    }
  };

  const handleEditUserPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editingUser) return;
    try {
      const processed = await processProfilePhotoFile(file);
      setEditingUser({ ...editingUser, avatarUrl: processed });
    } catch (err) {
      onNotify(
        'Foto inválida',
        err instanceof Error ? err.message : 'Formato não suportado.',
        'info',
      );
    }
  };

  // Resolve current staff permissions
  const currentStaff = useMemo(() => {
    const match = staff.find(
      (s) => s.email.toLowerCase() === session.user.email.toLowerCase(),
    );
    return (
      match ?? {
        id: 'super',
        name: 'Super Admin',
        email: session.user.email,
        role: session.user.staffRole ?? 'Super Admin',
        active: true,
        permissions: getPermissionsForRole(session.user.staffRole ?? 'Super Admin'),
        lastActive: formatEventDateTime(),
        createdAt: formatEventDateTime(),
      }
    );
  }, [staff, session]);

  const perms = currentStaff.permissions;

  const kpis = useMemo(() => {
    const totalVolume = transactions.reduce((sum, tx) => sum + tx.grossAmount, 0);
    const totalFees = transactions.reduce((sum, tx) => sum + tx.feeAmount, 0);
    const activeMerchants = merchants.filter((m) => m.status === 'Ativo').length;
    const totalViews =
      pageViews.landing + pageViews.merchantPanel + pageViews.adminPanel + pageViews.embedCheckout;
    const openErrors = logs.filter(
      (l) => !l.resolved && (l.level === 'error' || l.level === 'warning'),
    ).length;
    return { totalVolume, totalFees, activeMerchants, totalViews, openErrors };
  }, [transactions, merchants, pageViews, logs]);

  const filteredMerchants = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return merchants.filter((m) => {
      const matchStatus = statusFilter === 'Todos' || m.status === statusFilter;
      const matchText =
        !q ||
        m.businessName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.merchantId.toLowerCase().includes(q) ||
        m.province.toLowerCase().includes(q);
      return matchStatus && matchText;
    });
  }, [merchants, userSearch, statusFilter]);

  const filteredTx = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    if (!q) return transactions;
    return transactions.filter(
      (tx) =>
        tx.reference.toLowerCase().includes(q) ||
        tx.customer.toLowerCase().includes(q) ||
        (tx.merchantName ?? '').toLowerCase().includes(q) ||
        tx.channel.toLowerCase().includes(q),
    );
  }, [transactions, txSearch]);

  const copyValue = (val: string, id: string, label: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedId(id);
    onNotify('Copiado', label, 'info');
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleSaveGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSettings) return;
    setSavingSettings(true);
    try {
      await onSaveSettings(settingsDraft);
      onNotify('Definições guardadas', 'As configurações foram confirmadas pelo servidor.', 'success');
      onAddLog(
        'info',
        'admin',
        `Parâmetros confirmados: taxa ${settingsDraft.feePercent}%, IVA ${settingsDraft.gateway.defaultIva}%, split ${settingsDraft.gateway.splitEnabled ? 'ativo' : 'desligado'}`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível guardar as definições.';
      onNotify('Erro ao guardar definições', message, 'info');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddAuthorizedDomain = async () => {
    const cleaned = newDomainInput
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');
    if (!cleaned || !cleaned.includes('.')) return;
    if (settingsDraft.gateway.authorizedDomains.includes(cleaned)) {
      setNewDomainInput('');
      return;
    }
    const next: SystemSettings = {
      ...settingsDraft,
      gateway: {
        ...settingsDraft.gateway,
        authorizedDomains: [...settingsDraft.gateway.authorizedDomains, cleaned],
      },
    };
    try {
      await onSaveSettings(next);
      setSettingsDraft(next);
      onAddLog('info', 'admin', `Domínio autorizado confirmado: ${cleaned}`);
      onNotify('Domínio adicionado', cleaned, 'success');
      setNewDomainInput('');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível guardar o domínio.';
      onNotify('Erro ao guardar domínio', message, 'info');
    }
  };

  const handleRemoveAuthorizedDomain = async (domain: string) => {
    const next: SystemSettings = {
      ...settingsDraft,
      gateway: {
        ...settingsDraft.gateway,
        authorizedDomains: settingsDraft.gateway.authorizedDomains.filter((d) => d !== domain),
      },
    };
    try {
      await onSaveSettings(next);
      setSettingsDraft(next);
      onAddLog('info', 'admin', `Domínio autorizado removido: ${domain}`);
      onNotify('Domínio removido', domain, 'info');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível remover o domínio.';
      onNotify('Erro ao actualizar domínio', message, 'info');
    }
  };

  const updatePlatformBankAccount = (
    id: string,
    patch: Partial<PlatformBankAccount>,
  ) => {
    setSettingsDraft((prev) => ({
      ...prev,
      platformBankAccounts: (prev.platformBankAccounts ?? []).map((account) =>
        account.id === id ? { ...account, ...patch } : account,
      ),
    }));
  };

  const setPrimaryPlatformBankAccount = (id: string) => {
    setSettingsDraft((prev) => ({
      ...prev,
      platformBankAccounts: (prev.platformBankAccounts ?? []).map((account) => ({
        ...account,
        isPrimary: account.id === id,
      })),
    }));
  };

  const removePlatformBankAccount = (id: string) => {
    setSettingsDraft((prev) => {
      const remaining = (prev.platformBankAccounts ?? []).filter((account) => account.id !== id);
      if (remaining.length > 0 && !remaining.some((account) => account.isPrimary)) {
        remaining[0] = { ...remaining[0], isPrimary: true };
      }
      return { ...prev, platformBankAccounts: remaining };
    });
  };

  const handleAddPlatformBankAccount = async () => {
    if (savingPlatformAccounts) return;
    const iban = newPlatformBankAccount.iban.replace(/\s/g, '').toUpperCase();
    if (
      !newPlatformBankAccount.label.trim() ||
      !newPlatformBankAccount.bankName.trim() ||
      !newPlatformBankAccount.accountHolder.trim()
    ) {
      onNotify('Dados incompletos', 'Preencha a identificação, o banco e o titular da conta.', 'info');
      return;
    }
    if (!/^AO\d{23}$/.test(iban)) {
      onNotify('IBAN inválido', 'Use um IBAN angolano com AO seguido de 23 algarismos.', 'info');
      return;
    }
    const existing = settingsDraft.platformBankAccounts ?? [];
    const account: PlatformBankAccount = {
      id: `pba-${Date.now()}`,
      label: newPlatformBankAccount.label.trim(),
      bankName: newPlatformBankAccount.bankName.trim(),
      accountHolder: newPlatformBankAccount.accountHolder.trim(),
      iban,
      nif: newPlatformBankAccount.nif.replace(/\D/g, ''),
      expressPhone: newPlatformBankAccount.expressPhone.trim(),
      isPrimary: existing.length === 0 || !existing.some((item) => item.active && item.isPrimary),
      active: true,
      createdAt: formatEventDateTime(),
    };
    const nextAccounts = [...existing, account];
    const nextSettings = { ...settingsDraft, platformBankAccounts: nextAccounts };

    setSavingPlatformAccounts(true);
    try {
      await onSaveSettings(nextSettings);
      setSettingsDraft(nextSettings);
      setNewPlatformBankAccount({
        label: 'Conta de recebimento PAGUEI!',
        bankName: '',
        accountHolder: '',
        iban: '',
        nif: '',
        expressPhone: '',
      });
      onAddLog('info', 'admin', 'Conta bancária da plataforma gravada e confirmada na Neon.');
      onNotify('Conta guardada', 'A conta foi gravada e confirmada na Neon. Já pode actualizar a página com segurança.', 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível gravar a conta bancária.';
      onNotify('Erro ao guardar conta', message, 'info');
    } finally {
      setSavingPlatformAccounts(false);
    }
  };

  const handleSavePlatformBankAccounts = async () => {
    if (savingPlatformAccounts) return;
    const accounts = settingsDraft.platformBankAccounts ?? [];
    if (accounts.length > 0) {
      const activePrimaryCount = accounts.filter((account) => account.active && account.isPrimary).length;
      if (activePrimaryCount !== 1) {
        onNotify('Conta principal em falta', 'Mantenha exactamente uma conta activa como principal.', 'info');
        return;
      }
      const invalidAccount = accounts.find(
        (account) => account.active && !/^AO\d{23}$/.test(account.iban.replace(/\s/g, '').toUpperCase()),
      );
      if (invalidAccount) {
        onNotify('IBAN inválido', `Verifique o IBAN da conta "${invalidAccount.label}".`, 'info');
        return;
      }
    }

    setSavingPlatformAccounts(true);
    try {
      await onSaveSettings({ ...settingsDraft, platformBankAccounts: accounts });
      onNotify('Contas bancárias guardadas', 'As contas da plataforma foram confirmadas pelo servidor e gravadas na Neon.', 'success');
      onAddLog('info', 'admin', `Contas bancárias da plataforma gravadas: ${accounts.length}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível guardar as contas bancárias.';
      onNotify('Erro ao guardar contas', message, 'info');
    } finally {
      setSavingPlatformAccounts(false);
    }
  };

  const refreshPaymentHealth = async (notify = false, probe = true) => {
    setCheckingPaymentHealth(true);
    try {
      const health = await fetchPaymentSystemHealth(probe);
      setPaymentHealth(health);
      if (notify) {
        const msg = health?.message || 'Servidor de pagamentos indisponível.';
        const ok = health?.ready === true;
        onNotify(ok ? 'Sistema pronto' : 'Atenção', msg, ok ? 'success' : 'info');
        onAddLog(ok ? 'info' : 'warning', 'gateway', `Verificação MoMenu: ${msg}`);
      }
    } finally {
      setCheckingPaymentHealth(false);
    }
  };

  // Actualiza automaticamente a ligação à MoMenu e a prontidão da Neon enquanto o painel está aberto.
  useEffect(() => {
    if (activeTab !== 'gateway') return;
    void refreshPaymentHealth(false, true);
    const timer = window.setInterval(() => {
      void refreshPaymentHealth(false, true);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [activeTab]);

  // Esta verificação é só de autenticação/leitura. Nunca inicia uma cobrança nem envia um push MCX.
  const handleTestGateway = async (method: 'mcx' | 'reference') => {
    setTestingGateway(true);
    try {
      const health = await fetchPaymentSystemHealth(true);
      setPaymentHealth(health);
      const authValid = health?.upstreamAuth === 'valid';
      const message = health?.message || 'Não foi possível validar a ligação ao fornecedor.';
      setGatewayProbeResult({
        method,
        success: authValid,
        status: health?.upstreamStatus,
        message: authValid
          ? `A chave MoMenu foi aceite (HTTP ${health?.upstreamStatus ?? '—'}). Nenhuma cobrança foi criada.`
          : `${message} Nenhuma cobrança foi criada.`,
      });
      onAddLog(authValid ? 'info' : 'error', 'gateway',
        `Verificação ${method.toUpperCase()} sem cobrança: ${message}`);
      onNotify(authValid ? 'Ligação validada' : 'Ligação recusada',
        authValid ? 'A MoMenu reconheceu a chave do servidor. Este teste não iniciou pagamentos.' : message,
        authValid ? 'success' : 'info');
    } finally {
      setTestingGateway(false);
    }
  };

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserForm.businessName.trim() || !newUserForm.email.trim()) return;
    try {
      await onCreateMerchant({
        businessName: newUserForm.businessName.trim(),
        email: newUserForm.email.trim().toLowerCase(),
        biNumber: newUserForm.biNumber.trim(),
        iban: newUserForm.iban.trim(),
        expressPhone: newUserForm.expressPhone.trim(),
        province: newUserForm.province,
        status: newUserForm.status,
        authorizedDomains: [],
      });
      setNewUserForm({
        businessName: '',
        email: '',
        biNumber: '',
        iban: '',
        expressPhone: '',
        province: 'Luanda',
        status: 'Pendente KYC',
      });
      setShowCreateUser(false);
      onNotify('Utilizador criado', 'O registo foi confirmado pelo servidor e já está disponível na lista.', 'success');
    } catch (err) {
      onNotify('Não foi possível criar o utilizador', err instanceof Error ? err.message : 'Erro ao gravar o registo.', 'info');
    }
  };

  const handleSaveEditUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    onUpdateMerchant(editingUser);
    setEditingUser(null);
  };

  const confirmBanUser = () => {
    if (!banTarget) return;
    onUpdateMerchantStatus(banTarget.id, 'Banido', banReasonInput.trim() || 'Violação dos termos');
    setBanTarget(null);
  };

  const allNavItems: {
    id: AdminRouteTab;
    label: string;
    icon: typeof LayoutDashboard;
    allowed: boolean;
  }[] = [
    { id: 'overview', label: 'Resumo', icon: LayoutDashboard, allowed: true },
    { id: 'gateway', label: 'Pagamentos', icon: CreditCard, allowed: perms.manageGateway || perms.manageSystem },
    { id: 'stress', label: 'Teste 100 Pedidos', icon: Gauge, allowed: perms.manageGateway || perms.manageSystem },
    { id: 'users', label: `Utilizadores (${merchants.length})`, icon: Users, allowed: perms.manageUsers },
    { id: 'transactions', label: 'Transações', icon: ReceiptText, allowed: perms.manageTransactions },
    { id: 'announcements', label: 'Anúncios', icon: Megaphone, allowed: perms.manageAnnouncements },
    { id: 'cms', label: 'Textos do Site', icon: FileEdit, allowed: perms.manageCms },
    { id: 'staff', label: 'Equipa', icon: UserCog, allowed: perms.manageStaff },
    { id: 'database', label: 'Base de Dados', icon: Database, allowed: perms.manageSystem || perms.manageGateway },
    { id: 'integrations', label: 'Lojas Ligadas', icon: Code2, allowed: perms.manageGateway || perms.manageSystem },
    { id: 'logs', label: 'Registos & Ajuda', icon: ShieldAlert, allowed: perms.viewLogs },
  ];
  const navItems = allNavItems.filter((item) => item.allowed);

  const activeNavMeta = navItems.find((i) => i.id === activeTab) ?? navItems[0];

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col lg:flex-row bg-[#F0F9FF] dark:bg-[#0A0A0C] text-[#0A0A0C] dark:text-zinc-100 transition-colors">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        aria-label="Menu Admin"
        className={`fixed lg:static top-0 left-0 z-50 h-screen w-60 shrink-0 bg-[#0A0A0C] text-white border-r border-zinc-800 flex flex-col justify-between transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          <div className="px-4 py-4 border-b border-zinc-800 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-display text-base font-extrabold tracking-tight whitespace-nowrap">
                PAGUEI<span className="text-[#FF5A1F]">!</span>{' '}
                <span className="text-[11px] font-mono text-[#7DD3FC]">ADMIN</span>
              </div>
              <div className="text-[11px] font-mono text-zinc-400 truncate mt-1">
                {session.user.email}
              </div>
              <div className="text-[11px] font-bold text-[#FF5A1F]">{currentStaff.role}</div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Fechar menu"
              className="lg:hidden p-1.5 rounded-lg border border-zinc-700 text-zinc-300 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto paguei-scroll p-2.5 space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-2.5 cursor-pointer text-left transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#FF5A1F] text-[#0A0A0C]'
                      : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-2.5 border-t border-zinc-800 space-y-1">
          <button
            type="button"
            onClick={() => {
              openPasswordModal({ kind: 'self' });
              setMobileMenuOpen(false);
            }}
            className="w-full min-h-[34px] px-3 py-1.5 rounded-xl bg-[#14161D] border border-zinc-800 hover:border-[#FF5A1F] text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
            <span>Alterar Minha Senha</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full min-h-[34px] px-3 py-1.5 rounded-xl bg-[#14161D] border border-zinc-800 hover:border-[#7DD3FC] text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            {isDark ? (
              <>
                <Sun className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
                <span>Modo Claro</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[#7DD3FC]" aria-hidden="true" />
                <span>Modo Escuro</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onBackToSite}
            className="w-full min-h-[34px] px-3 py-1.5 rounded-xl bg-[#14161D] border border-zinc-800 hover:border-[#7DD3FC] text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#7DD3FC]" aria-hidden="true" />
            <span>Ver Site Público</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[34px] px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-rose-950/60 border border-zinc-800 text-xs font-semibold text-zinc-200 flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
            <span>Terminar Sessão</span>
          </button>
        </div>
      </aside>

      {/* Main Viewport Area */}
      <div className="flex-1 min-w-0 flex flex-col lg:h-screen lg:overflow-hidden">
        {/* Top Breadcrumb Bar */}
        <header className="h-12 shrink-0 bg-white dark:bg-[#111319] border-b border-zinc-200 dark:border-zinc-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu admin"
              className="lg:hidden p-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 cursor-pointer"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-xs truncate">
              <span className="text-zinc-500 font-medium">Admin</span>
              <span className="text-zinc-400">/</span>
              <span className="font-bold text-[#0A0A0C] dark:text-white truncate">
                {activeNavMeta?.label}
              </span>
              <span className="hidden md:inline text-zinc-400">·</span>
              <span className="hidden md:inline font-mono text-[11px] text-[#0284C7] dark:text-[#7DD3FC]">
                {ADMIN_TAB_SUBDOMAINS[activeTab]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-[11px] font-mono text-zinc-500 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSelectedPurgeTables(PURGE_CATEGORY_OPTIONS.map((o) => o.key));
                setPurgeModalOpen(true);
              }}
              className="min-h-[30px] px-2.5 py-1 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-[#DC2626] dark:text-rose-400 font-sans text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="Limpar dados operacionais (nunca elimina dados sensíveis nem a base de dados)"
            >
              <Eraser className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Limpar Dados</span>
            </button>
            <span className="hidden sm:inline">Taxa {formatFeePercentLabel(settings.feePercent)}</span>
            <span className="hidden sm:inline">·</span>
            <a
              href={PRODUCTION_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#0284C7] dark:text-[#7DD3FC] hover:underline truncate"
            >
              {typeof window !== 'undefined' ? window.location.host : 'paguei.ao'}
            </a>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto paguei-scroll max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-4 flex flex-col gap-3">
          <ProfileNotificationsStrip announcements={announcements} target="admin" />

          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="min-h-full flex flex-col gap-4 pb-2">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
                <div className="p-4 rounded-xl bg-[#0A0A0C] border border-zinc-800 text-white">
                  <div className="text-xs text-[#7DD3FC]">Volume Transacionado</div>
                  <div className="font-mono text-xl font-extrabold mt-1 tabular-nums">
                    {formatKwanza(kpis.totalVolume)}
                  </div>
                  <div className="text-[11px] text-[#FF5A1F] font-mono mt-0.5 tabular-nums">
                    Receita ({formatFeePercentLabel(settings.feePercent)}): {formatKwanza(kpis.totalFees)}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800">
                  <div className="text-xs text-zinc-500">Visualizações Totais</div>
                  <div className="font-mono text-xl font-extrabold mt-1 tabular-nums">
                    {kpis.totalViews.toLocaleString('pt-AO')}
                  </div>
                  <div className="text-[11px] text-[#0284C7] dark:text-[#7DD3FC] mt-0.5 tabular-nums">
                    Inicial: {pageViews.landing} · Checkout: {pageViews.embedCheckout}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800">
                  <div className="text-xs text-zinc-500">Comerciantes Ativos</div>
                  <div className="font-mono text-xl font-extrabold mt-1 tabular-nums">
                    {kpis.activeMerchants} / {merchants.length}
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5">
                    Equipa Admin: {staff.filter((s) => s.active).length} ativos
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800">
                  <div className="text-xs text-zinc-500">Alertas Abertos</div>
                  <div className="font-mono text-xl font-extrabold text-[#D9440D] dark:text-[#FF5A1F] mt-1 tabular-nums">
                    {kpis.openErrors}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('logs')}
                    className="text-[11px] font-bold text-[#0284C7] dark:text-[#7DD3FC] hover:underline mt-0.5 cursor-pointer"
                  >
                    Abrir registos →
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-[260px] p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
                  <div>
                    <h1 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
                      Audiência por Secção do Sistema
                    </h1>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-zinc-500 mt-0.5">
                      <span>Inicial: {pageViews.landing}</span>
                      <span>·</span>
                      <span>Painel Loja: {pageViews.merchantPanel}</span>
                      <span>·</span>
                      <span>Checkout: {pageViews.embedCheckout}</span>
                      <span>·</span>
                      <span>Admin: {pageViews.adminPanel}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onResetViews}
                    className="min-h-[34px] px-3 py-1 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Zerar Contadores</span>
                  </button>
                </div>

                <div className="flex-1 min-h-[200px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={pageViews.dailyHistory}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDark ? '#27272A' : '#E2E8F0'} />
                      <XAxis dataKey="day" tick={{ fill: isDark ? '#A1A1AA' : '#52525B', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: isDark ? '#A1A1AA' : '#52525B', fontSize: 11 }} axisLine={false} tickLine={false} width={36} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: isDark ? '#0A0A0C' : '#FFFFFF',
                          borderColor: isDark ? '#27272A' : '#E2E8F0',
                          borderRadius: '10px',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar dataKey="landing" name="Página Inicial" fill="#FF5A1F" radius={[4, 4, 0, 0]} maxBarSize={24} />
                      <Bar dataKey="merchant" name="Painel Usuários" fill="#0284C7" radius={[4, 4, 0, 0]} maxBarSize={24} />
                      <Bar dataKey="embed" name="Checkout" fill={isDark ? '#F4F4F5' : '#0A0A0C'} radius={[4, 4, 0, 0]} maxBarSize={24} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PAYMENTS & AUTHORIZED DOMAINS */}
          {activeTab === 'gateway' && (
            <div className="min-h-full flex flex-col gap-4 pb-2">
              {/* Compact Production Status & Quick Actions Bar */}
              <div className="p-4 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="text-xs font-mono text-[#7DD3FC]">
                    Produção Real (AOA) · Chave{' '}
                    <span className={paymentHealth?.apiKeyConfigured ? 'text-emerald-400 font-bold' : 'text-[#FF5A1F] font-bold'}>
                      {paymentHealth?.apiKeyConfigured ? 'Ativa' : 'Verificar'}
                    </span>{' '}
                    · BD{' '}
                    <span className={paymentHealth?.databaseConfigured ? 'text-emerald-400 font-bold' : 'text-zinc-400'}>
                      {paymentHealth?.databaseConfigured ? 'Neon PostgreSQL' : 'Memory-Dev'}
                    </span>
                  </div>
                  <h1 className="font-display text-lg font-extrabold mt-0.5">
                    Pagamentos &amp; Domínios Autorizados
                  </h1>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={testingGateway}
                    onClick={() => void handleTestGateway('mcx')}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {testingGateway ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                    <span>Validar MCX (sem cobrança)</span>
                  </button>
                  <button
                    type="button"
                    disabled={testingGateway}
                    onClick={() => void handleTestGateway('reference')}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#7DD3FC] text-[#0A0A0C] text-xs font-extrabold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    Validar Referência (sem cobrança)
                  </button>
                  <button
                    type="button"
                    disabled={checkingPaymentHealth}
                    onClick={() => void refreshPaymentHealth(true, true)}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-zinc-700 hover:border-[#7DD3FC] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    {checkingPaymentHealth && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Verificar Estado</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('stress')}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Gauge className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
                    <span>Stress 100 Req</span>
                  </button>
                </div>
              </div>

              {/* Clean 2-Column Fit */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <form
                  onSubmit={handleSaveGateway}
                  className="lg:col-span-7 min-w-0 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-4">
                    <h2 className="font-display text-base font-extrabold">
                      Parâmetros de Taxa &amp; Liquidação Direta
                    </h2>
                    <p className="text-[11px] leading-relaxed text-zinc-500">
                      A chave da API MoMenu e o segredo do webhook são credenciais do servidor, separados do IBAN guardado aqui.
                      São lidos de MOMENU_API_KEY e MOMENU_WEBHOOK_SECRET nas Secrets do Google AI Studio; nunca são obtidos dos dados bancários do comerciante.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label htmlFor="adm-fee" className="block text-xs font-semibold mb-1">
                          Taxa Sistema (%)
                        </label>
                        <input
                          id="adm-fee"
                          type="number"
                          step="0.5"
                          min="0"
                          max="25"
                          value={settingsDraft.feePercent}
                          onChange={(e) =>
                            setSettingsDraft((prev) => ({
                              ...prev,
                              feePercent: Number(e.target.value) || 0,
                            }))
                          }
                          className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono font-bold bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                        />
                      </div>

                      <div>
                        <span className="block text-xs font-semibold mb-1">Modo Ativo</span>
                        <div className="w-full min-h-[38px] px-3 py-1.5 text-xs font-bold bg-[#0A0A0C] text-[#7DD3FC] border border-zinc-700 rounded-xl flex items-center">
                          Produção Real
                        </div>
                      </div>

                      <div>
                        <label htmlFor="adm-iva" className="block text-xs font-semibold mb-1">
                          IVA Padrão (%)
                        </label>
                        <input
                          id="adm-iva"
                          type="number"
                          min="0"
                          max="30"
                          value={settingsDraft.gateway.defaultIva}
                          onChange={(e) =>
                            setSettingsDraft((prev) => ({
                              ...prev,
                              gateway: { ...prev.gateway, defaultIva: Number(e.target.value) || 0 },
                            }))
                          }
                          className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                        />
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 text-xs">
                        <div>
                          <div className="font-bold">Liquidação Automática Instantânea</div>
                          <div className="text-[11px] text-zinc-500">
                            Conta bancária da plataforma gerida automaticamente no processador.
                          </div>
                        </div>
                        <input type="checkbox" checked={true} disabled className="accent-[#FF5A1F] w-4 h-4" />
                      </label>

                      <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 text-xs cursor-pointer">
                        <div>
                          <div className="font-bold">
                            Repasse Direto ao Comerciante ({100 - settingsDraft.feePercent}% Comerciante · {Math.max(0.5, Number((settingsDraft.feePercent - 2).toFixed(2)))}% Plataforma · 2% Gateway)
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            Os ganhos líquidos entram automaticamente na conta bancária (IBAN) cadastrada pelo comerciante; 2% fica na conta da plataforma e 2% no gateway.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={settingsDraft.gateway.splitEnabled}
                          onChange={(e) =>
                            setSettingsDraft((prev) => ({
                              ...prev,
                              gateway: { ...prev.gateway, splitEnabled: e.target.checked },
                            }))
                          }
                          className="accent-[#FF5A1F] w-4 h-4 cursor-pointer"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 text-xs cursor-pointer">
                        <div>
                          <div className="font-bold">Aprovação Automática de Comerciantes</div>
                          <div className="text-[11px] text-zinc-500">
                            Ativação imediata após registo sem aprovação manual.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={settingsDraft.autoApproveMerchants}
                          onChange={(e) =>
                            setSettingsDraft((prev) => ({
                              ...prev,
                              autoApproveMerchants: e.target.checked,
                            }))
                          }
                          className="accent-[#FF5A1F] w-4 h-4 cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="min-h-[40px] px-5 py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] disabled:opacity-60 text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer"
                    >
                      {savingSettings ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Save className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>{savingSettings ? 'A guardar...' : 'Guardar Parâmetros'}</span>
                    </button>
                  </div>
                </form>

                {/* Authorized Domains */}
                <div className="lg:col-span-5 min-w-0 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 flex flex-col gap-3 min-h-[260px]">
                  <div className="shrink-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0284C7] dark:text-[#7DD3FC]">
                      <Globe className="w-4 h-4" aria-hidden="true" />
                      <span>Domínios Autorizados (AI Studio &amp; Produção)</span>
                    </div>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      Domínio principal ativo: <span className="font-mono">paguei.ao</span>
                    </p>
                  </div>

                  <div className="flex gap-2 shrink-0">
                    <input
                      type="text"
                      value={newDomainInput}
                      onChange={(e) => setNewDomainInput(e.target.value)}
                      placeholder="ex: paguei.ao"
                      className="flex-1 min-h-[38px] px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                    />
                    <button
                      type="button"
                      onClick={handleAddAuthorizedDomain}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0A0A0C] dark:bg-[#7DD3FC] text-white dark:text-[#0A0A0C] text-xs font-bold cursor-pointer"
                    >
                      Adicionar
                    </button>
                  </div>

                  <div className="min-h-[140px] max-h-[260px] overflow-y-auto paguei-scroll space-y-2">
                    {settingsDraft.gateway.authorizedDomains.map((dom) => (
                      <div
                        key={dom}
                        className="px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs font-mono"
                      >
                        <span className="truncate">{dom}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveAuthorizedDomain(dom)}
                          aria-label={`Remover ${dom}`}
                          className="text-zinc-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Platform settlement bank accounts */}
              <section className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-4">
                <div>
                  <h2 className="font-display text-base font-extrabold">Contas bancárias da plataforma</h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    Contas próprias do PAGUEI! para recebimento das comissões. São diferentes dos IBANs de cada comerciante.
                    Os dados só ficam gravados depois de confirmar em Guardar Contas.
                  </p>
                </div>

                <div className="space-y-3">
                  {(settingsDraft.platformBankAccounts ?? []).length === 0 ? (
                    <p className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200">
                      Ainda não existe uma conta bancária da plataforma registada. Não serão usados IBANs de exemplo.
                    </p>
                  ) : (
                    (settingsDraft.platformBankAccounts ?? []).map((account) => (
                      <div key={account.id} className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-bold">{account.label}</div>
                          <button
                            type="button"
                            onClick={() => removePlatformBankAccount(account.id)}
                            className="text-xs text-rose-600 hover:text-rose-500 inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Remover
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {([
                            ['label', 'Identificação'],
                            ['bankName', 'Banco'],
                            ['accountHolder', 'Titular'],
                            ['iban', 'IBAN'],
                            ['nif', 'NIF'],
                            ['expressPhone', 'Telefone Multicaixa Express'],
                          ] as const).map(([field, label]) => (
                            <label key={field} className="block text-xs font-semibold">
                              {label}
                              <input
                                type="text"
                                value={account[field] ?? ''}
                                onChange={(e) => updatePlatformBankAccount(account.id, { [field]: e.target.value })}
                                className="mt-1 w-full min-h-[38px] px-3 py-2 text-xs font-mono bg-white dark:bg-[#14161D] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                              />
                            </label>
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-4 text-xs">
                          <label className="inline-flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={account.isPrimary}
                              onChange={() => setPrimaryPlatformBankAccount(account.id)}
                              className="accent-[#FF5A1F]"
                            />
                            Conta principal
                          </label>
                          <label className="inline-flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={account.active}
                              onChange={(e) => updatePlatformBankAccount(account.id, { active: e.target.checked })}
                              className="accent-[#FF5A1F]"
                            />
                            Activa
                          </label>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
                  <h3 className="text-sm font-bold">Adicionar nova conta da plataforma</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {([
                      ['label', 'Identificação', 'Ex.: Conta principal de comissões'],
                      ['bankName', 'Banco', 'Nome do banco'],
                      ['accountHolder', 'Titular da conta', 'Nome exacto do titular'],
                      ['iban', 'IBAN', 'AO + 23 algarismos'],
                      ['nif', 'NIF', 'NIF do titular'],
                      ['expressPhone', 'Telefone Express', 'Número associado (opcional)'],
                    ] as const).map(([field, label, placeholder]) => (
                      <label key={field} className="block text-xs font-semibold">
                        {label}
                        <input
                          type="text"
                          value={newPlatformBankAccount[field]}
                          onChange={(e) => setNewPlatformBankAccount((prev) => ({ ...prev, [field]: e.target.value }))}
                          placeholder={placeholder}
                          className="mt-1 w-full min-h-[38px] px-3 py-2 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => void handleAddPlatformBankAccount()}
                      disabled={savingPlatformAccounts}
                      className="min-h-[38px] px-4 py-2 rounded-xl bg-[#0A0A0C] dark:bg-[#7DD3FC] text-white dark:text-[#0A0A0C] text-xs font-bold"
                    >
                      {savingPlatformAccounts ? 'A guardar...' : 'Adicionar e guardar conta'}
                    </button>
                    <button
                      type="button"
                      disabled={savingPlatformAccounts}
                      onClick={() => void handleSavePlatformBankAccounts()}
                      className="min-h-[38px] px-4 py-2 rounded-xl bg-[#FF5A1F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-2 disabled:opacity-60"
                    >
                      {savingPlatformAccounts && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                      {savingPlatformAccounts ? 'A guardar...' : 'Guardar Contas na Neon'}
                    </button>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: STRESS TEST PANEL (100 CONCURRENT REQUESTS + LATENCY) */}
          {activeTab === 'stress' && (
            <AdminStressTestModule
              isDark={isDark}
              onAddLog={onAddLog}
              onNotify={onNotify}
            />
          )}

          {/* TAB 4: USERS */}
          {activeTab === 'users' && (
            <div className="min-h-full flex flex-col gap-3.5 pb-2">
              <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      type="search"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Pesquisar comerciante, e-mail, ID..."
                      className="w-full min-h-[38px] pl-9 pr-3 py-1.5 text-xs bg-white dark:bg-[#14161D] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                    />
                  </div>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'Todos' | MerchantAccountStatus)}
                    aria-label="Filtrar estado"
                    className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-white dark:bg-[#14161D] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                  >
                    <option value="Todos">Todos ({merchants.length})</option>
                    <option value="Ativo">Ativos</option>
                    <option value="Pendente KYC">Pendente KYC</option>
                    <option value="Suspenso">Suspensos</option>
                    <option value="Banido">Banidos</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setShowCreateUser(true)}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Novo Usuário</span>
                </button>
              </div>

              <div className="flex-1 min-h-[260px] rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 overflow-auto paguei-scroll">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#F8FAFC] dark:bg-[#0F1117] border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Comerciante / E-mail</th>
                      <th className="py-3 px-4 font-semibold">BI / Express</th>
                      <th className="py-3 px-4 font-semibold text-right">Volume</th>
                      <th className="py-3 px-4 font-semibold">Estado</th>
                      <th className="py-3 px-4 font-semibold text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {filteredMerchants.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 px-4 text-center text-xs text-zinc-500">
                          Nenhum usuário registado.
                        </td>
                      </tr>
                    ) : (
                      filteredMerchants.map((m) => (
                        <tr key={m.id} className="hover:bg-zinc-50 dark:hover:bg-[#111319]">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              {isSafeAvatarSrc(m.avatarUrl) ? (
                                <img
                                  src={m.avatarUrl}
                                  alt={`Foto de ${m.businessName}`}
                                  className="w-8 h-8 rounded-full object-cover border border-[#FF5A1F] shrink-0"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-[#0A0A0C] text-[#FF5A1F] font-display text-[11px] font-extrabold flex items-center justify-center shrink-0">
                                  {getInitials(m.businessName)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="font-bold text-[#0A0A0C] dark:text-white truncate">
                                  {m.businessName}
                                </div>
                                <div className="font-mono text-[11px] text-zinc-500 truncate">
                                  {m.email} · {m.merchantId}
                                </div>
                                <div className="font-mono text-[10px] text-zinc-400 truncate">
                                  Registo: {m.createdAt}
                                </div>
                              </div>
                            </div>
                          </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                          <div>{m.biNumber}</div>
                          <div className="text-zinc-400">{m.expressPhone} · {m.province}</div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                          {formatKwanza(m.totalVolume)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <select
                            value={m.status}
                            onChange={(e) => {
                              const nextSt = e.target.value as MerchantAccountStatus;
                              if (nextSt === 'Banido') {
                                setBanTarget(m);
                              } else {
                                onUpdateMerchantStatus(m.id, nextSt);
                              }
                            }}
                            aria-label={`Estado de ${m.businessName}`}
                            className="min-h-[30px] px-2 py-1 rounded-lg text-[11px] font-bold bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700"
                          >
                            <option value="Ativo">Ativo</option>
                            <option value="Pendente KYC">Pendente KYC</option>
                            <option value="Suspenso">Suspenso</option>
                            <option value="Banido">Banido</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openPasswordModal({ kind: 'merchant', merchant: m })}
                              aria-label={`Alterar senha de ${m.businessName}`}
                              title="Alterar palavra-passe"
                              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[#0284C7] dark:text-[#7DD3FC] hover:border-[#FF5A1F] cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingUser(m)}
                              aria-label={`Editar ${m.businessName}`}
                              title="Editar dados"
                              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-[#7DD3FC] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setBanTarget(m)}
                              aria-label={`Banir ${m.businessName}`}
                              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[#D9440D] hover:bg-[#FF5A1F]/10 cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteMerchant(m.id)}
                              aria-label={`Eliminar ${m.businessName}`}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: GLOBAL TRANSACTIONS (100% READ-ONLY AUTOMATIC WEBHOOK — ZERO BUTTONS) */}
          {activeTab === 'transactions' && (
            <div className="min-h-full flex flex-col gap-3.5 pb-2">
              <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div>
                  <h1 className="font-display text-xl font-extrabold">
                    Transações ({filteredTx.length})
                  </h1>
                  <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
                    Confirmação 100% automática via webhook · Sem ações manuais · Estado e diagnóstico em tempo real
                  </p>
                </div>
                <input
                  type="search"
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Filtrar ref, cliente, canal, estado..."
                  className="min-h-[36px] min-w-[230px] px-3 py-1.5 text-xs bg-white dark:bg-[#14161D] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                />
              </div>

              <div className="flex-1 min-h-[280px] rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 overflow-auto paguei-scroll">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#F8FAFC] dark:bg-[#0F1117] border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Ref / ID</th>
                      <th className="py-3 px-4 font-semibold">Comerciante / Cliente</th>
                      <th className="py-3 px-4 font-semibold">Canal / Data</th>
                      <th className="py-3 px-4 font-semibold text-right">Bruto / Líquido</th>
                      <th className="py-3 px-4 font-semibold">Estado Atual</th>
                      <th className="py-3 px-4 font-semibold">Diagnóstico Webhook</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {filteredTx.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 px-4 text-center text-xs text-zinc-500">
                          Nenhuma transação registada.
                        </td>
                      </tr>
                    ) : (
                      filteredTx.map((tx) => {
                        const isConfirmed =
                          tx.status === 'Liquidado' || tx.status === 'Confirmado';
                        const isError =
                          tx.status === 'Falhado' || tx.status === 'Erro de Rede';
                        const statusColor = isConfirmed
                          ? 'bg-emerald-500/15 text-[#16A34A] dark:text-emerald-400'
                          : isError
                            ? 'bg-rose-500/15 text-[#DC2626] dark:text-rose-400'
                            : tx.status === 'Estornado'
                              ? 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300'
                              : 'bg-amber-500/15 text-[#D97706] dark:text-amber-400';

                        return (
                          <tr key={tx.id} className="hover:bg-zinc-50 dark:hover:bg-[#111319]">
                            <td className="py-3 px-4 font-mono whitespace-nowrap">
                              <div className="font-bold text-[#0A0A0C] dark:text-white">
                                {tx.reference}
                              </div>
                              {tx.gatewayTransactionId && (
                                <div className="text-[10px] text-[#0284C7] dark:text-[#7DD3FC]">
                                  {tx.gatewayTransactionId}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-[#0A0A0C] dark:text-white">
                                {tx.merchantName || 'Loja PAGUEI!'}
                              </div>
                              <div className="text-[11px] text-zinc-500">
                                {tx.customer} · {tx.product}
                              </div>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap text-zinc-600 dark:text-zinc-300">
                              <div>{tx.channel}</div>
                              <div className="font-mono text-[10px] text-zinc-400">
                                {tx.timestampLabel}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-bold text-[#0A0A0C] dark:text-white">
                                {formatKwanza(tx.grossAmount)}
                              </div>
                              <div className="text-[10px] text-zinc-500">
                                Taxa {formatKwanza(tx.feeAmount)} · Líq. {formatKwanza(tx.netAmount)}
                              </div>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span
                                className={`inline-block px-2.5 py-1 rounded-md font-mono text-[11px] font-bold ${statusColor}`}
                              >
                                {tx.status}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-[11px] text-zinc-600 dark:text-zinc-300 max-w-[260px]">
                              {getDefaultTransactionReason(tx)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 6: ANNOUNCEMENTS */}
          {activeTab === 'announcements' && (
            <AdminAnnouncementsModule
              announcements={announcements}
              onSaveAll={onSaveAnnouncements}
              onAddLog={onAddLog}
              onNotify={onNotify}
            />
          )}

          {/* TAB 7: CMS */}
          {activeTab === 'cms' && (
            <AdminCmsModule
              content={siteContent}
              onSaveContent={onSaveSiteContent}
              onResetContent={onResetSiteContent}
            />
          )}

          {/* TAB 8: STAFF */}
          {activeTab === 'staff' && (
            <AdminStaffModule
              staff={staff}
              currentAdminEmail={session.user.email}
              onSaveStaff={onSaveStaff}
              onAddLog={onAddLog}
              onNotify={onNotify}
            />
          )}

          {/* TAB 9: DATABASE & CORE API */}
          {activeTab === 'database' && (
            <div className="space-y-6">
              <AdminPlatformCoreModule onNotify={onNotify} />
              <AdminDatabaseModule
                settings={settings}
                merchants={merchants}
                transactions={transactions}
                tickets={tickets}
                siteContent={siteContent}
                announcements={announcements}
                staff={staff}
                logs={logs}
                pageViews={pageViews}
                onSaveSettings={onSaveSettings}
                onAddLog={onAddLog}
                onNotify={onNotify}
              />
            </div>
          )}

          {/* TAB 10: INTEGRATIONS */}
          {activeTab === 'integrations' && (
            <div className="space-y-5 pb-4">
              <AdminApiGradePanel onNotify={onNotify} />
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-6 p-5 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white flex flex-col justify-between gap-4 overflow-y-auto paguei-scroll">
                <div className="space-y-3">
                  <div>
                    <h1 className="font-display text-lg font-extrabold">
                      Serviços de Pagamento &amp; Lojas
                    </h1>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Endereço oficial de produção: <span className="font-mono text-[#7DD3FC]">{PRODUCTION_APP_URL}</span>
                    </p>
                  </div>

                  <div className="space-y-2 font-mono text-xs">
                    {[
                      { label: 'Cobranças de Lojas Online', path: '/api/v1/charges' },
                      { label: 'Multicaixa Express', path: '/api/payments/mcx' },
                      { label: 'Referência Bancária ATM', path: '/api/payments/reference' },
                      { label: 'Estado de Pagamentos', path: '/api/payments/status' },
                      { label: 'Inspeção Base de Dados', path: '/api/db/inspect' },
                    ].map((ep) => (
                      <div
                        key={ep.path}
                        className="p-3 rounded-xl bg-[#14161D] border border-zinc-800 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[10px] text-[#7DD3FC]">{ep.label}</div>
                          <div className="text-[#FF5A1F] truncate">{ep.path}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyValue(`${PRODUCTION_APP_URL}${ep.path}`, ep.path, ep.label)}
                          className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-sans font-bold cursor-pointer shrink-0"
                        >
                          {copiedId === ep.path ? 'Copiado' : 'Copiar'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setActiveTab('database')}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#FF5A1F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Base de Dados</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('stress')}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#14161D] border border-zinc-700 hover:border-[#7DD3FC] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Gauge className="w-3.5 h-3.5 text-[#7DD3FC]" aria-hidden="true" />
                    <span>Teste de Stress</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 flex flex-col gap-4 overflow-y-auto paguei-scroll">
                <div>
                  <h2 className="font-display text-base font-extrabold">
                    Canais de Pagamento Ativos
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Ative ou pause canais para todas as lojas em tempo real.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(
                    [
                      { key: 'express', label: 'Multicaixa Express (MCX)' },
                      { key: 'bankReference', label: 'Referência Bancária ATM' },
                      { key: 'apiRest', label: 'Ligação para Lojas Online' },
                      { key: 'mcpAgent', label: 'Pagamentos Automatizados' },
                      { key: 'embedIframe', label: 'Botão de Pagamento no Site' },
                      { key: 'whatsappLinks', label: 'Links de Pagamento' },
                    ] as const
                  ).map((ch) => (
                    <label
                      key={ch.key}
                      className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs font-bold cursor-pointer"
                    >
                      <span>{ch.label}</span>
                      <input
                        type="checkbox"
                        checked={settingsDraft.channels[ch.key]}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          const next: SystemSettings = {
                            ...settingsDraft,
                            channels: { ...settingsDraft.channels, [ch.key]: enabled },
                          };
                          setSettingsDraft(next);
                          onSaveSettings(next);
                          onAddLog('info', 'admin', `Canal ${ch.label}: ${enabled ? 'ativado' : 'desativado'}`);
                        }}
                        className="accent-[#FF5A1F] w-4 h-4 cursor-pointer"
                      />
                    </label>
                  ))}
                </div>
              </div>
              </div>
            </div>
          )}

          {/* TAB 11: LOGS & SUPPORT */}
          {activeTab === 'logs' && (
            <AdminLogsAndSupportModule
              logs={logs}
              tickets={tickets}
              onSaveLogs={onSaveLogs}
              onAddLog={onAddLog}
              onUpdateTicketStatus={onUpdateTicketStatus}
              onNotify={onNotify}
            />
          )}
        </main>
      </div>

      {/* POPUP: Read-only provider connection check */}
      {gatewayProbeResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-extrabold">
                Verificação MoMenu · {gatewayProbeResult.method.toUpperCase()}
              </h3>
              <button
                type="button"
                onClick={() => setGatewayProbeResult(null)}
                aria-label="Fechar"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className={`font-mono text-xs font-bold ${gatewayProbeResult.success ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
              {gatewayProbeResult.success ? 'API KEY ACEITE' : 'AUTENTICAÇÃO NÃO VALIDADA'}
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-300">{gatewayProbeResult.message}</p>
            {gatewayProbeResult.status !== undefined && (
              <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 font-mono text-[11px]">
                Resposta HTTP: {gatewayProbeResult.status}
              </div>
            )}
            <p className="text-[11px] text-zinc-500">
              Verificação de leitura. Não envia pedido Multicaixa Express, não gera referência e não cobra o cliente.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setGatewayProbeResult(null)}
                className="px-4 py-2 rounded-xl bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-xs font-extrabold cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POPUP: Create User */}
      {showCreateUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={handleCreateUserSubmit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-extrabold">Criar Novo Comerciante</h3>
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                aria-label="Fechar"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-2.5">
              <input
                type="text"
                required
                value={newUserForm.businessName}
                onChange={(e) => setNewUserForm((p) => ({ ...p, businessName: e.target.value }))}
                placeholder="Nome da Loja / Comerciante"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
              <input
                type="email"
                required
                value={newUserForm.email}
                onChange={(e) => setNewUserForm((p) => ({ ...p, email: e.target.value }))}
                placeholder="E-mail"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
              <input
                type="text"
                value={newUserForm.biNumber}
                onChange={(e) => setNewUserForm((p) => ({ ...p, biNumber: formatAngolanBI(e.target.value) }))}
                placeholder="BI (ex: 004512890LA042)"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
              <input
                type="text"
                value={newUserForm.iban}
                onChange={(e) => setNewUserForm((p) => ({ ...p, iban: formatAngolanIBAN(e.target.value) }))}
                placeholder="IBAN (AO06 ...)"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
              <input
                type="tel"
                value={newUserForm.expressPhone}
                onChange={(e) => setNewUserForm((p) => ({ ...p, expressPhone: formatAngolanPhone(e.target.value) }))}
                placeholder="Express (923 000 000)"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-[#0A0A0C] text-xs font-extrabold cursor-pointer"
              >
                Criar Conta
              </button>
            </div>
          </form>
        </div>
      )}

      {/* POPUP: Edit User (with Profile Photo) */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={handleSaveEditUser}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto paguei-scroll rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-extrabold">Editar Comerciante</h3>
              <button type="button" onClick={() => setEditingUser(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {isSafeAvatarSrc(editingUser.avatarUrl) ? (
                  <img
                    src={editingUser.avatarUrl}
                    alt={`Foto de ${editingUser.businessName}`}
                    className="w-11 h-11 rounded-full object-cover border-2 border-[#FF5A1F] shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-[#0A0A0C] text-[#FF5A1F] font-display text-sm font-extrabold flex items-center justify-center shrink-0">
                    {getInitials(editingUser.businessName)}
                  </div>
                )}
                <div className="text-xs font-semibold truncate">Foto de Perfil</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <label className="px-2.5 py-1.5 rounded-lg bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer">
                  <Camera className="w-3 h-3" aria-hidden="true" />
                  <span>{editingUser.avatarUrl ? 'Alterar' : 'Foto'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleEditUserPhotoUpload(e)}
                    className="sr-only"
                  />
                </label>
                {editingUser.avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setEditingUser({ ...editingUser, avatarUrl: undefined })}
                    className="px-2 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] text-rose-500 cursor-pointer"
                  >
                    Remover
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2.5">
              <input
                type="text"
                required
                value={editingUser.businessName}
                onChange={(e) => setEditingUser({ ...editingUser, businessName: e.target.value })}
                placeholder="Nome da Loja"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
              <input
                type="email"
                required
                value={editingUser.email}
                onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                placeholder="E-mail"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
              <input
                type="text"
                value={editingUser.biNumber}
                onChange={(e) => setEditingUser({ ...editingUser, biNumber: formatAngolanBI(e.target.value) })}
                placeholder="BI"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
              <input
                type="text"
                value={editingUser.iban}
                onChange={(e) => setEditingUser({ ...editingUser, iban: formatAngolanIBAN(e.target.value) })}
                placeholder="IBAN"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
              <input
                type="tel"
                value={editingUser.expressPhone}
                onChange={(e) => setEditingUser({ ...editingUser, expressPhone: formatAngolanPhone(e.target.value) })}
                placeholder="Express"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-[#0A0A0C] text-xs font-extrabold cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* POPUP: Ban User */}
      {banTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14161D] border border-rose-500/40 p-5 space-y-3.5">
            <div className="flex items-center gap-2 text-rose-500">
              <Ban className="w-4 h-4" aria-hidden="true" />
              <h3 className="font-display text-base font-extrabold">Banir {banTarget.businessName}</h3>
            </div>
            <input
              type="text"
              value={banReasonInput}
              onChange={(e) => setBanReasonInput(e.target.value)}
              placeholder="Motivo do banimento"
              className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBanTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmBanUser}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer"
              >
                Banir Conta
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POPUP: Safe Operational Data Purge (Available on ALL Admin pages) */}
      {purgeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-rose-500/15 text-[#DC2626] dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Eraser className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-display text-base font-extrabold">
                    Limpar Dados Operacionais
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Limpa registos operacionais no backend Neon PostgreSQL
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPurgeModalOpen(false)}
                aria-label="Fechar"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto paguei-scroll space-y-3.5">
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-2.5 text-xs">
                <ShieldCheck className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-[#0A0A0C] dark:text-zinc-200">
                  <strong>Proteção ativa:</strong> definições do sistema, equipa Admin, chaves/credenciais, webhooks e a estrutura da base de dados <strong>nunca</strong> são eliminados.
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-500">
                  Selecionados: {selectedPurgeTables.length}/{PURGE_CATEGORY_OPTIONS.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedPurgeTables(PURGE_CATEGORY_OPTIONS.map((o) => o.key))
                    }
                    className="text-[11px] font-bold text-[#0284C7] dark:text-[#7DD3FC] hover:underline cursor-pointer"
                  >
                    Selecionar Tudo
                  </button>
                  <span className="text-zinc-400">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedPurgeTables(['system_logs'])}
                    className="text-[11px] font-bold text-zinc-500 hover:underline cursor-pointer"
                  >
                    Apenas Logs
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {PURGE_CATEGORY_OPTIONS.map((opt) => {
                  const checked = selectedPurgeTables.includes(opt.key);
                  return (
                    <label
                      key={opt.key}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-3 cursor-pointer text-xs transition-colors ${
                        checked
                          ? 'bg-[#F0F9FF] dark:bg-[#0A0A0C] border-[#FF5A1F]'
                          : 'border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#0A0A0C] dark:text-white">
                          {opt.label}
                        </div>
                        <div className="text-[11px] text-zinc-500">{opt.desc}</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePurgeTable(opt.key)}
                        className="accent-[#FF5A1F] w-4 h-4 shrink-0 cursor-pointer"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={purgingData}
                onClick={() => setPurgeModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={purgingData || selectedPurgeTables.length === 0}
                onClick={() => void handleConfirmPurge()}
                className="min-h-[36px] px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {purgingData ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{purgingData ? 'A limpar…' : 'Limpar Selecionados'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* POPUP: Update Password (Merchant User or Logged-In Admin) */}
      {passwordModalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={(e) => void handleSavePasswordModal(e)}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#FF5A1F]/15 text-[#FF5A1F] flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-base font-extrabold truncate">
                    {passwordModalTarget.kind === 'self'
                      ? 'Alterar Minha Palavra-passe'
                      : `Alterar Senha · ${passwordModalTarget.merchant.businessName}`}
                  </h3>
                  <p className="font-mono text-[11px] text-zinc-500 truncate">
                    {passwordModalTarget.kind === 'self'
                      ? session.user.email
                      : passwordModalTarget.merchant.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingPassword}
                onClick={() => setPasswordModalTarget(null)}
                aria-label="Fechar"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {passwordModalTarget.kind === 'self' && (
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-zinc-500">
                  Palavra-passe atual
                </label>
                <input
                  type={showPasswordInputs ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={currentPasswordInput}
                  onChange={(e) => setCurrentPasswordInput(e.target.value)}
                  placeholder="Digite a sua senha atual"
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-zinc-500">
                Nova palavra-passe (mín. 8 caracteres)
              </label>
              <div className="relative">
                <input
                  type={showPasswordInputs ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="w-full min-h-[38px] pl-3 pr-9 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswordInputs((v) => !v)}
                  aria-label={showPasswordInputs ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                >
                  {showPasswordInputs ? (
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-zinc-500">
                Confirmar nova palavra-passe
              </label>
              <input
                type={showPasswordInputs ? 'text' : 'password'}
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={confirmPasswordInput}
                onChange={(e) => setConfirmPasswordInput(e.target.value)}
                placeholder="Repita a nova palavra-passe"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
            </div>

            <p className="text-[11px] text-zinc-500">
              {passwordModalTarget.kind === 'self'
                ? 'A nova senha é cifrada no servidor e todas as suas outras sessões ativas serão encerradas.'
                : 'A nova senha é cifrada no servidor e todas as sessões ativas deste utilizador serão encerradas de imediato.'}
            </p>

            {passwordModalError && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-semibold text-rose-600 dark:text-rose-400">
                {passwordModalError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingPassword}
                onClick={() => setPasswordModalTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPassword}
                className="min-h-[36px] px-4 py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {savingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>{savingPassword ? 'A guardar…' : 'Guardar Nova Senha'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
