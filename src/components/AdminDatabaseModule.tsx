import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  DATABASE_TABLE_CATALOG,
  getCachedAdminSession,
  pagueiBackend,
  type DatabaseTableMeta,
} from '../services/pagueiBackend';
import type {
  AdminMerchantRecord,
  AdminStaffMember,
  DatabaseSyncEvent,
  DatabaseSyncEventStatus,
  DatabaseSyncPolicy,
  DatabaseTableKey,
  PageViewMetrics,
  PlatformAnnouncement,
  SiteContentConfig,
  SupportTicket,
  SystemLogEntry,
  SystemLogLevel,
  SystemSettings,
  TransactionRecord,
} from '../types/paguei';

interface TableInspectSummary {
  table: DatabaseTableKey;
  exists: boolean;
  accessible: boolean;
  rowCount: number;
  httpStatus: number;
}

interface DatabaseInspectResponse {
  ok: boolean;
  configured: boolean;
  connected: boolean;
  schemaReady: boolean;
  host?: string;
  projectRef?: string;
  hasPostgresUrl?: boolean;
  hasServiceRole?: boolean;
  sqlEditorUrl?: string;
  tablesReady: number;
  tablesTotal: number;
  totalRows: number;
  tables: TableInspectSummary[];
  preview?: {
    table: string;
    exists: boolean;
    rowCount: number;
    rows: Record<string, unknown>[];
    note?: string;
  } | null;
  checkedAt?: string;
  message?: string;
}

interface AdminDatabaseModuleProps {
  settings: SystemSettings;
  merchants: AdminMerchantRecord[];
  transactions: TransactionRecord[];
  tickets: SupportTicket[];
  siteContent: SiteContentConfig;
  announcements: PlatformAnnouncement[];
  staff: AdminStaffMember[];
  logs: SystemLogEntry[];
  pageViews: PageViewMetrics;
  onSaveSettings: (next: SystemSettings) => void;
  onAddLog: (
    level: SystemLogLevel,
    source: SystemLogEntry['source'],
    msg: string,
    detail?: string,
  ) => void;
  onNotify: (title: string, desc?: string, variant?: 'success' | 'info') => void;
}

function maskSensitiveText(value: string, masked: boolean): string {
  if (!masked) return value;
  const clean = value.trim();
  if (clean.length <= 6) return '••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function formatPreviewCell(val: unknown): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'boolean') return val ? 'Sim' : 'Não';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'string') return val.length > 48 ? `${val.slice(0, 48)}…` : val;
  if (Array.isArray(val)) return `${val.length} item(ns)`;
  return 'Objeto';
}

export function AdminDatabaseModule({
  settings,
  merchants,
  transactions,
  tickets,
  siteContent,
  announcements,
  staff,
  logs,
  pageViews,
  onSaveSettings,
  onAddLog,
  onNotify,
}: AdminDatabaseModuleProps) {
  const [policy, setPolicy] = useState<DatabaseSyncPolicy>(
    () => settings.databaseSync ?? pagueiBackend.database.getPolicy(),
  );
  const [events, setEvents] = useState<DatabaseSyncEvent[]>(() =>
    pagueiBackend.database.listEvents(),
  );
  const [viewMode, setViewMode] = useState<'tables' | 'events'>('tables');
  const [categoryFilter, setCategoryFilter] = useState<
    'Todas' | DatabaseTableMeta['category']
  >('Todas');
  const [eventFilter, setEventFilter] = useState<'todos' | DatabaseSyncEventStatus>('todos');
  const [selectedTable, setSelectedTable] = useState<DatabaseTableKey>('transactions');
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [inspectData, setInspectData] = useState<DatabaseInspectResponse | null>(null);
  const [loadingInspect, setLoadingInspect] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [syncingTable, setSyncingTable] = useState<DatabaseTableKey | 'all' | null>(null);

  useEffect(() => {
    if (settings.databaseSync) {
      setPolicy(settings.databaseSync);
    }
  }, [settings.databaseSync]);

  useEffect(() => {
    const refreshEvents = () => {
      setEvents(pagueiBackend.database.listEvents());
    };
    window.addEventListener('paguei:db-sync-event', refreshEvents);
    return () => window.removeEventListener('paguei:db-sync-event', refreshEvents);
  }, []);

  const fetchInspect = useCallback(
    async (tableToInspect: DatabaseTableKey, notifyOnComplete = false) => {
      setLoadingInspect(true);
      try {
        const adminToken = getCachedAdminSession()?.accessToken;
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
        const resp = await fetch(
          `/api/db/inspect?table=${encodeURIComponent(tableToInspect)}&limit=8`,
          { method: 'GET', credentials: 'include', headers },
        );
        const contentType = resp.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          throw new Error('Resposta inválida do servidor.');
        }
        const data = (await resp.json()) as DatabaseInspectResponse;
        setInspectData(data);
        if (notifyOnComplete) {
          onNotify(
            'Base de dados verificada',
            `${data.tablesReady}/${data.tablesTotal} tabelas · ${data.totalRows} registos.`,
            data.schemaReady ? 'success' : 'info',
          );
        }
      } catch (err) {
        if (notifyOnComplete) {
          onNotify(
            'Erro na consulta BD',
            err instanceof Error ? err.message : 'Servidor indisponível.',
            'info',
          );
        }
      } finally {
        setLoadingInspect(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    void fetchInspect(selectedTable, false);
  }, [selectedTable, fetchInspect]);

  const persistPolicy = (nextPolicy: DatabaseSyncPolicy, logTitle: string) => {
    const saved = pagueiBackend.database.savePolicy(nextPolicy);
    setPolicy(saved);
    onSaveSettings({
      ...settings,
      databaseSync: saved,
    });
    onAddLog('info', 'admin', logTitle);
  };

  const handleToggleMaster = () => {
    const nextEnabled = !policy.enabled;
    const summary = nextEnabled ? 'Envio global BD ativado' : 'Envio global BD pausado';
    persistPolicy({ ...policy, enabled: nextEnabled }, summary);
    onNotify(summary, nextEnabled ? 'Sincronização ativa.' : 'Envios pausados.', nextEnabled ? 'success' : 'info');
  };

  const handleToggleTable = (table: DatabaseTableKey, label: string) => {
    const nextVal = !policy.tables[table];
    const summary = `BD ${table}: ${nextVal ? 'envio ativado' : 'envio bloqueado'}`;
    persistPolicy(
      { ...policy, tables: { ...policy.tables, [table]: nextVal } },
      summary,
    );
    onNotify(nextVal ? `Envio ativado: ${label}` : `Envio bloqueado: ${label}`, table, nextVal ? 'success' : 'info');
  };

  const handleApplyPreset = (mode: 'all' | 'essential' | 'none') => {
    const nextTables = { ...policy.tables };
    for (const item of DATABASE_TABLE_CATALOG) {
      if (mode === 'all') nextTables[item.key] = true;
      else if (mode === 'essential') nextTables[item.key] = item.essential;
      else nextTables[item.key] = false;
    }
    const labelMap = {
      all: 'BD: todas as 11 tabelas ativadas',
      essential: 'BD: apenas tabelas essenciais ativadas',
      none: 'BD: todos os envios pausados',
    };
    persistPolicy({ ...policy, enabled: mode !== 'none', tables: nextTables }, labelMap[mode]);
    onNotify('Regra BD aplicada', labelMap[mode], mode === 'none' ? 'info' : 'success');
  };

  const handleBootstrapTables = async () => {
    setBootstrapping(true);
    try {
      const adminToken = getCachedAdminSession()?.accessToken;
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
      const resp = await fetch('/api/db/bootstrap', {
        method: 'POST',
        credentials: 'include',
        headers,
      });
      const data = (await resp.json()) as { ok?: boolean; message?: string };
      const msg = data.message || (data.ok ? 'Tabelas ativadas.' : 'Requer ação no Neon PostgreSQL.');
      onNotify(data.ok ? 'Tabelas ativadas' : 'Ação pendente', msg, data.ok ? 'success' : 'info');
      onAddLog('info', 'system', `Bootstrap BD: ${msg}`);
      await fetchInspect(selectedTable, false);
    } catch {
      onNotify('Erro bootstrap BD', 'Falha em /api/db/bootstrap.', 'info');
    } finally {
      setBootstrapping(false);
    }
  };

  const buildSnapshot = () => ({
    settings,
    merchants,
    transactions,
    tickets,
    siteContent,
    announcements,
    staff,
    logs,
    pageViews,
  });

  const handleSyncSingleTable = async (table: DatabaseTableKey, label: string) => {
    setSyncingTable(table);
    try {
      const ev = await pagueiBackend.database.syncTableNow(table, buildSnapshot());
      setEvents(pagueiBackend.database.listEvents());
      const msg =
        ev.status === 'enviado'
          ? `Sincronizado ${table}: ${ev.recordCount} registo(s)`
          : `Tabela ${table}: ${ev.status} (${ev.detail || 'bloqueada'})`;
      onNotify(
        ev.status === 'enviado' ? `Enviado: ${label}` : `Não enviado: ${label}`,
        msg,
        ev.status === 'enviado' ? 'success' : 'info',
      );
      onAddLog(ev.status === 'erro' ? 'error' : 'info', 'system', msg);
      await fetchInspect(selectedTable, false);
    } finally {
      setSyncingTable(null);
    }
  };

  const handleSyncAllEnabled = async () => {
    setSyncingTable('all');
    let sentCount = 0;
    let blockedCount = 0;
    let errorCount = 0;
    const snapshot = buildSnapshot();

    try {
      for (const item of DATABASE_TABLE_CATALOG) {
        if (!policy.enabled || !policy.tables[item.key]) {
          blockedCount += 1;
          continue;
        }
        const ev = await pagueiBackend.database.syncTableNow(item.key, snapshot);
        if (ev.status === 'enviado') sentCount += 1;
        else if (ev.status === 'bloqueado') blockedCount += 1;
        else errorCount += 1;
      }
      setEvents(pagueiBackend.database.listEvents());
      await fetchInspect(selectedTable, false);
      const summary = `Sync BD: ${sentCount} enviada(s) · ${blockedCount} bloq. · ${errorCount} erro(s)`;
      onNotify('Sincronização concluída', summary, sentCount > 0 && errorCount === 0 ? 'success' : 'info');
      onAddLog(errorCount > 0 ? 'warning' : 'info', 'system', summary);
    } finally {
      setSyncingTable(null);
    }
  };

  const localCounts = useMemo<Record<DatabaseTableKey, number>>(
    () => ({
      transactions: transactions.length,
      merchant_profiles: merchants.length,
      payment_links: pagueiBackend.database.getLocalLinksCount(),
      webhook_endpoints: 1,
      support_tickets: tickets.length,
      system_settings: 1,
      site_content: 1,
      platform_announcements: announcements.length,
      admin_staff: staff.length,
      system_logs: logs.length,
      page_views: 1,
    }),
    [transactions.length, merchants.length, tickets.length, announcements.length, staff.length, logs.length],
  );

  const remoteTableMap = useMemo(() => {
    const map = new Map<DatabaseTableKey, TableInspectSummary>();
    for (const item of inspectData?.tables ?? []) {
      map.set(item.table, item);
    }
    return map;
  }, [inspectData]);

  const authorizedCount = useMemo(() => {
    if (!policy.enabled) return 0;
    return DATABASE_TABLE_CATALOG.filter((item) => policy.tables[item.key]).length;
  }, [policy]);

  const filteredTables = useMemo(() => {
    if (categoryFilter === 'Todas') return DATABASE_TABLE_CATALOG;
    return DATABASE_TABLE_CATALOG.filter((t) => t.category === categoryFilter);
  }, [categoryFilter]);

  const filteredEvents = useMemo(() => {
    if (eventFilter === 'todos') return events;
    return events.filter((e) => e.status === eventFilter);
  }, [events, eventFilter]);

  const eventStats = useMemo(() => {
    let sent = 0;
    let blocked = 0;
    let errors = 0;
    for (const ev of events) {
      if (ev.status === 'enviado') sent += 1;
      else if (ev.status === 'bloqueado') blocked += 1;
      else if (ev.status === 'erro') errors += 1;
    }
    return { sent, blocked, errors };
  }, [events]);

  const selectedMeta =
    DATABASE_TABLE_CATALOG.find((t) => t.key === selectedTable) ?? DATABASE_TABLE_CATALOG[0];

  const localPreviewRows = useMemo<Record<string, unknown>[]>(() => {
    const masked = policy.maskSensitivePreviews;
    switch (selectedTable) {
      case 'transactions':
        return transactions.slice(0, 8).map((t) => ({
          referencia: t.reference,
          cliente: t.customer,
          canal: t.channel,
          valor_kz: t.grossAmount,
          estado: t.status,
        }));
      case 'merchant_profiles':
        return merchants.slice(0, 8).map((m) => ({
          loja: m.businessName,
          email: m.email,
          bi: maskSensitiveText(m.biNumber, masked),
          iban: maskSensitiveText(m.iban, masked),
          estado: m.status,
        }));
      case 'system_settings':
        return [
          {
            taxa_global: `${settings.feePercent}%`,
            minimo_kz: settings.minPayoutAoa,
            liquidacao: settings.settlementWindow,
            manutencao: settings.maintenanceMode,
          },
        ];
      case 'support_tickets':
        return tickets.slice(0, 8).map((t) => ({
          loja: t.merchantName || 'Comerciante',
          assunto: t.subject,
          estado: t.status,
          data: t.createdAt,
        }));
      case 'site_content':
        return [
          {
            marca: siteContent.brandName,
            email: siteContent.contactEmail,
            telefone: siteContent.contactPhone,
            morada: siteContent.contactAddress,
          },
        ];
      case 'platform_announcements':
        return announcements.slice(0, 8).map((a) => ({
          titulo: a.title,
          tipo: a.type,
          publico: a.target,
          ativo: a.active,
        }));
      case 'admin_staff':
        return staff.slice(0, 8).map((s) => ({
          nome: s.name,
          email: s.email,
          cargo: s.role,
          ativo: s.active,
        }));
      case 'system_logs':
        return logs.slice(0, 8).map((l) => ({
          nivel: l.level,
          origem: l.source,
          mensagem: l.message,
          hora: l.timestamp,
        }));
      case 'page_views':
        return [
          {
            pagina_inicial: pageViews.landing,
            painel_loja: pageViews.merchantPanel,
            painel_admin: pageViews.adminPanel,
            checkout: pageViews.embedCheckout,
          },
        ];
      case 'payment_links':
        return [
          {
            registos_locais: localCounts.payment_links,
            estado: policy.tables.payment_links ? 'Envio ativo' : 'Bloqueado',
          },
        ];
      case 'webhook_endpoints':
        return [
          {
            destinos: localCounts.webhook_endpoints,
            segredo: '•••••••• (protegido)',
            estado: policy.tables.webhook_endpoints ? 'Envio ativo' : 'Bloqueado',
          },
        ];
    }
  }, [
    selectedTable,
    policy.maskSensitivePreviews,
    policy.tables.payment_links,
    policy.tables.webhook_endpoints,
    transactions,
    merchants,
    settings,
    tickets,
    siteContent,
    announcements,
    staff,
    logs,
    pageViews,
    localCounts.payment_links,
    localCounts.webhook_endpoints,
  ]);

  const remotePreview =
    inspectData?.preview && inspectData.preview.table === selectedTable
      ? inspectData.preview
      : null;

  const activePreviewRows =
    remotePreview && remotePreview.exists && remotePreview.rows.length > 0
      ? remotePreview.rows
      : localPreviewRows;
  const isShowingRemoteRows = Boolean(
    remotePreview && remotePreview.exists && remotePreview.rows.length > 0,
  );
  const previewColumns =
    activePreviewRows.length > 0 ? Object.keys(activePreviewRows[0]).slice(0, 5) : [];

  const safeSqlUrl =
    inspectData?.sqlEditorUrl && inspectData.sqlEditorUrl.startsWith('https://')
      ? inspectData.sqlEditorUrl
      : '';

  return (
    <div className="min-h-full flex flex-col gap-3.5 pb-2">
      {/* Compact Header Bar */}
      <div className="p-4 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-mono text-[#7DD3FC]">
            <Database className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{inspectData?.host || 'Neon PostgreSQL'}</span>
          </div>
          <h1 className="font-display text-lg font-extrabold mt-0.5">
            Base de Dados · Controlo de Envios
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleMaster}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              policy.enabled ? 'bg-[#16A34A] text-white' : 'bg-[#DC2626] text-white'
            }`}
          >
            {policy.enabled ? (
              <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{policy.enabled ? 'Envio: ATIVO' : 'Envio: PAUSADO'}</span>
          </button>

          <button
            type="button"
            disabled={syncingTable !== null}
            onClick={() => void handleSyncAllEnabled()}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {syncingTable === 'all' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Sincronizar Ativas</span>
          </button>

          <button
            type="button"
            disabled={loadingInspect}
            onClick={() => void fetchInspect(selectedTable, true)}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#14161D] border border-zinc-700 hover:border-[#7DD3FC] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingInspect ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Atualizar</span>
          </button>
        </div>
      </div>

      {/* Missing Tables Notice (only when needed) */}
      {inspectData && !inspectData.schemaReady && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-[#14161D] border border-amber-300 dark:border-amber-700/50 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" aria-hidden="true" />
            <span className="font-semibold">
              {inspectData.tablesReady}/{inspectData.tablesTotal} tabelas ativas no Neon PostgreSQL.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={bootstrapping}
              onClick={() => void handleBootstrapTables()}
              className="px-3 py-1 rounded-lg bg-[#0A0A0C] dark:bg-[#7DD3FC] text-white dark:text-[#0A0A0C] font-bold cursor-pointer"
            >
              {bootstrapping ? 'A ativar…' : 'Ativar Tabelas'}
            </button>
            {safeSqlUrl && (
              <a
                href={safeSqlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 font-bold inline-flex items-center gap-1"
              >
                <span>SQL Editor</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Compact 4-KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="p-3 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800">
          <div className="text-[11px] text-zinc-500">Ligação</div>
          <div className="font-display text-sm font-extrabold mt-0.5 text-[#16A34A]">
            {inspectData?.configured && inspectData?.schemaReady
              ? 'Neon PostgreSQL'
              : inspectData?.connected
              ? 'Backend Ativo'
              : 'Local'}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800">
          <div className="text-[11px] text-zinc-500">Tabelas Prontas</div>
          <div className="font-mono tabular-nums text-lg font-extrabold mt-0.5">
            {inspectData ? `${inspectData.tablesReady}/${inspectData.tablesTotal}` : '—/11'}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800">
          <div className="text-[11px] text-zinc-500">Fluxos Autorizados</div>
          <div className="font-mono tabular-nums text-lg font-extrabold text-[#D9440D] dark:text-[#FF5A1F] mt-0.5">
            {authorizedCount}/{DATABASE_TABLE_CATALOG.length}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800">
          <div className="text-[11px] text-zinc-500">Registos Remotos / Sessão</div>
          <div className="font-mono tabular-nums text-lg font-extrabold mt-0.5">
            {inspectData?.totalRows ?? 0} <span className="text-xs text-[#16A34A]">· {eventStats.sent} env.</span>
          </div>
        </div>
      </div>

      {/* Sub-navigation bar: Tables vs Events (ZERO vertical stacking) */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setViewMode('tables')}
            className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
              viewMode === 'tables'
                ? 'bg-[#0A0A0C] text-white dark:bg-[#FF5A1F] dark:text-[#0A0A0C]'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            Tabelas &amp; Regras ({DATABASE_TABLE_CATALOG.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('events')}
            className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
              viewMode === 'events'
                ? 'bg-[#0A0A0C] text-white dark:bg-[#FF5A1F] dark:text-[#0A0A0C]'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            Monitor de Envios ({events.length})
          </button>
        </div>

        {viewMode === 'tables' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {(['Todas', 'Pagamentos', 'Comerciantes', 'Plataforma', 'Monitorização'] as const).map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-[#0A0A0C] text-white dark:bg-[#7DD3FC] dark:text-[#0A0A0C]'
                      : 'bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {cat}
                </button>
              ),
            )}
            <button
              type="button"
              onClick={() => handleApplyPreset('all')}
              className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-bold cursor-pointer"
            >
              Ativar Todos
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset('essential')}
              className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-bold cursor-pointer"
            >
              Essenciais
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset('none')}
              className="px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-900 text-[#DC2626] text-[11px] font-bold cursor-pointer"
            >
              Pausar Todos
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            {(['todos', 'enviado', 'bloqueado', 'erro'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setEventFilter(st)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  eventFilter === st
                    ? 'bg-[#0A0A0C] text-white dark:bg-[#FF5A1F] dark:text-[#0A0A0C]'
                    : 'bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 text-zinc-500'
                }`}
              >
                {st}
              </button>
            ))}
            {events.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  pagueiBackend.database.clearEvents();
                  setEvents([]);
                  onNotify('Monitor limpo', 'Histórico de envios zerado.', 'info');
                }}
                className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                <span>Limpar</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Scrollable Viewport Card */}
      {viewMode === 'tables' ? (
        <div className="flex-1 min-h-[280px] rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 overflow-y-auto paguei-scroll divide-y divide-zinc-200 dark:divide-zinc-800">
          {filteredTables.map((item) => {
            const remote = remoteTableMap.get(item.key);
            const tableAllowed = policy.enabled && policy.tables[item.key];
            const isSyncingThis = syncingTable === item.key || syncingTable === 'all';
            return (
              <div
                key={item.key}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-[#111319]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-display font-extrabold text-[#0A0A0C] dark:text-white">
                      {item.label}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500">{item.key}</span>
                    <span className="text-[11px] text-zinc-400">· {item.category}</span>
                  </div>
                  <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                    {item.fieldsSent}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right font-mono tabular-nums text-[11px] min-w-[82px]">
                    <div className={remote?.exists ? 'font-bold text-[#16A34A]' : 'text-zinc-400'}>
                      {remote?.exists ? `DB: ${remote.rowCount}` : 'DB: —'}
                    </div>
                    <div className="text-zinc-500">Local: {localCounts[item.key]}</div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={tableAllowed}
                    aria-label={`Alternar envio de ${item.label}`}
                    disabled={!policy.enabled}
                    onClick={() => handleToggleTable(item.key, item.label)}
                    className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
                      tableAllowed ? 'bg-[#16A34A]' : 'bg-zinc-300 dark:bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        tableAllowed ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTable(item.key);
                      setPreviewModalOpen(true);
                    }}
                    className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-[#7DD3FC] text-[11px] font-bold cursor-pointer"
                  >
                    Ver
                  </button>

                  <button
                    type="button"
                    disabled={syncingTable !== null}
                    onClick={() => void handleSyncSingleTable(item.key, item.label)}
                    className="px-2.5 py-1 rounded-lg bg-[#FF5A1F]/15 hover:bg-[#FF5A1F]/25 text-[#D9440D] dark:text-[#FF5A1F] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {isSyncingThis ? (
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>Enviar</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex-1 min-h-[280px] rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 overflow-y-auto paguei-scroll divide-y divide-zinc-200 dark:divide-zinc-800">
          {filteredEvents.length === 0 ? (
            <div className="h-full flex items-center justify-center p-8 text-xs text-zinc-500">
              Sem eventos de envio registados nesta sessão.
            </div>
          ) : (
            filteredEvents.map((ev) => (
              <div key={ev.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {ev.status === 'enviado' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" aria-hidden="true" />
                    ) : ev.status === 'bloqueado' ? (
                      <PauseCircle className="w-3.5 h-3.5 text-[#D97706] shrink-0" aria-hidden="true" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-[#DC2626] shrink-0" aria-hidden="true" />
                    )}
                    <span className="font-mono text-[11px] text-zinc-500">{ev.table}</span>
                    <span className="font-semibold truncate">{ev.summary}</span>
                  </div>
                  {ev.detail && <div className="text-[11px] text-zinc-500 mt-0.5">{ev.detail}</div>}
                </div>
                <span className="font-mono tabular-nums text-[11px] text-zinc-400 shrink-0">
                  {ev.timestamp}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Table Inspector Popup Modal */}
      {previewModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-3xl max-h-[82vh] flex flex-col rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#0284C7] dark:text-[#7DD3FC]">
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{selectedMeta.key}</span>
                  <span>·</span>
                  <span>{isShowingRemoteRows ? 'Dados no Neon PostgreSQL' : 'Pré-visualização local'}</span>
                </div>
                <h2 className="font-display text-base font-extrabold">{selectedMeta.label}</h2>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    persistPolicy(
                      { ...policy, maskSensitivePreviews: !policy.maskSensitivePreviews },
                      `Máscara BI/IBAN ${!policy.maskSensitivePreviews ? 'ativada' : 'desativada'}`,
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {policy.maskSensitivePreviews ? (
                    <EyeOff className="w-3.5 h-3.5 text-[#16A34A]" aria-hidden="true" />
                  ) : (
                    <Eye className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                  )}
                  <span>{policy.maskSensitivePreviews ? 'BI/IBAN Protegidos' : 'Mostrar BI/IBAN'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewModalOpen(false)}
                  aria-label="Fechar pré-visualização"
                  className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {remotePreview?.note && (
              <div className="px-5 py-2 bg-[#F8FAFC] dark:bg-[#0F1117] border-b border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500 flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0284C7] shrink-0" aria-hidden="true" />
                <span>{remotePreview.note}</span>
              </div>
            )}

            <div className="flex-1 overflow-auto paguei-scroll">
              {activePreviewRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-500">Sem registos disponíveis.</div>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#F8FAFC] dark:bg-[#0F1117] border-b border-zinc-200 dark:border-zinc-800 font-mono text-[11px] text-zinc-500">
                    <tr>
                      {previewColumns.map((col) => (
                        <th key={col} className="px-4 py-2.5 font-semibold whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {activePreviewRows.map((row, idx) => (
                      <tr key={idx}>
                        {previewColumns.map((col) => (
                          <td
                            key={col}
                            className="px-4 py-2.5 font-mono tabular-nums text-[11px] text-zinc-700 dark:text-zinc-300 whitespace-nowrap"
                          >
                            {formatPreviewCell(row[col])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
