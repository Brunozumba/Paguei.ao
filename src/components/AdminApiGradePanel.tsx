import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldOff,
} from 'lucide-react';
import { APIGRADE_STATUS_LABELS } from './ApiGradeConnectPanel';

interface AdminApiGradeOverview {
  connection: {
    id: string;
    applicationId: string;
    organizationId: string;
    environment: string;
    baseUrlConfigured: boolean;
    protocolConfirmed: boolean;
    status: keyof typeof APIGRADE_STATUS_LABELS;
    credentialPreview: string | null;
    credentialVersion: number;
    lastSyncAt: string | null;
    lastHeartbeatAt: string | null;
    lastLatencyMs: number | null;
    lastErrorCode: string | null;
    lastErrorMessage: string | null;
    missingConfig: string[];
  };
  requiredContract: {
    envVars: Array<{ name: string; required: boolean; description: string }>;
    expectedOutboundEndpoints: Array<{ key: string; method: string; defaultPath: string; envOverride: string }>;
    inboundReceiver: { method: string; path: string; headers: string[]; signatureFormula: string; replayWindowSeconds: number };
  };
  metrics: {
    totalIntegrations: number;
    activeIntegrations: number;
    suspendedIntegrations: number;
    pendingDeliveries: number;
    deadLetterDeliveries: number;
    deliveredCount: number;
  };
  integrations: Array<{
    id: string;
    merchantId: string;
    name: string;
    providerSlug: string;
    environment: string;
    endpointUrl: string;
    status: keyof typeof APIGRADE_STATUS_LABELS;
    events: string[];
    lastErrorMessage: string | null;
  }>;
  deliveries: Array<{
    id: string;
    eventId: string;
    direction: 'outbound' | 'inbound';
    merchantId: string | null;
    eventType: string;
    status: string;
    attempts: number;
    maxAttempts: number;
    lastErrorMessage: string | null;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    actorRole: string;
    level: string;
    message: string;
    createdAt: string;
  }>;
  syncJobs: Array<{
    id: string;
    jobType: string;
    status: string;
    summary: string | null;
    errorMessage: string | null;
    startedAt: string;
  }>;
}

interface AdminApiGradePanelProps {
  onNotify: (title: string, description?: string, variant?: 'success' | 'info') => void;
}

export function AdminApiGradePanel({ onNotify }: AdminApiGradePanelProps) {
  const [data, setData] = useState<AdminApiGradeOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/apigrade/overview', { credentials: 'include' });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message || 'Erro ao carregar visão ApiGrade.');
      }
      setData(json.data as AdminApiGradeOverview);
    } catch (err) {
      onNotify('Erro ApiGrade', err instanceof Error ? err.message : 'Sem resposta.', 'info');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = async (key: string, url: string, method = 'POST', body?: Record<string, unknown>) => {
    setBusyAction(key);
    try {
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message || 'Operação não concluída.');
      }
      const msg =
        json.data?.connection?.lastErrorMessage ||
        json.data?.job?.summary ||
        json.data?.lastErrorMessage ||
        'Operação registada no audit log.';
      onNotify('Ação executada', msg, json.data?.ok === false ? 'info' : 'success');
      await load();
    } catch (err) {
      onNotify('Falha na operação', err instanceof Error ? err.message : 'Erro interno.', 'info');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="p-8 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 flex items-center justify-center gap-2 text-xs text-zinc-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>A carregar painel administrativo ApiGrade...</span>
      </div>
    );
  }
  if (!data) return null;

  const badge = APIGRADE_STATUS_LABELS[data.connection.status] ?? APIGRADE_STATUS_LABELS.unconfigured;
  const filteredIntegrations = data.integrations.filter((i) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      i.name.toLowerCase().includes(q) ||
      i.merchantId.toLowerCase().includes(q) ||
      i.providerSlug.toLowerCase().includes(q) ||
      i.endpointUrl.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      {/* Global Connection Card */}
      <div className="p-5 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link2 className="w-4 h-4 text-[#7DD3FC]" aria-hidden="true" />
              <h2 className="font-display text-base font-extrabold">
                Administração · Integrações · ApiGrade
              </h2>
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${badge.tone}`}>
                {badge.label}
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              App ID: <span className="font-mono text-[#7DD3FC]">{data.connection.applicationId}</span> · Org:{' '}
              <span className="font-mono">{data.connection.organizationId}</span> · Credencial v{data.connection.credentialVersion}{' '}
              {data.connection.credentialPreview ? `(${data.connection.credentialPreview})` : '(não definida)'}
            </p>
            {data.connection.lastErrorMessage && (
              <p className="text-[11px] text-amber-300 flex items-center gap-1.5 pt-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{data.connection.lastErrorMessage}</span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('connect', '/api/v1/admin/apigrade/connect')}
              className="px-3 py-1.5 rounded-xl bg-[#FF5A1F] text-[#0A0A0C] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {busyAction === 'connect' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Registar / Sincronizar</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('health', '/api/v1/admin/apigrade/health-check')}
              className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Testar Ligação</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('rotate', '/api/v1/admin/apigrade/credentials/rotate')}
              className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Rodar Chave</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('revoke', '/api/v1/admin/apigrade/credentials/revoke')}
              className="px-3 py-1.5 rounded-xl bg-red-900/60 hover:bg-red-800 text-red-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldOff className="w-3.5 h-3.5" />
              <span>Revogar</span>
            </button>
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {[
            { label: 'Integrações', val: data.metrics.totalIntegrations },
            { label: 'Ativas', val: data.metrics.activeIntegrations },
            { label: 'Suspensas', val: data.metrics.suspendedIntegrations },
            { label: 'Pendentes', val: data.metrics.pendingDeliveries },
            { label: 'Dead-letter', val: data.metrics.deadLetterDeliveries },
            { label: 'Entregues', val: data.metrics.deliveredCount },
          ].map((kpi) => (
            <div key={kpi.label} className="p-3 rounded-xl bg-[#14161D] border border-zinc-800">
              <div className="text-[10px] text-zinc-400">{kpi.label}</div>
              <div className="text-lg font-mono font-extrabold text-white">{kpi.val}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Missing Config / Official Contract Reference */}
      {data.connection.missingConfig.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-2">
          <div className="font-bold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4" />
            <span>Contrato e variáveis ainda necessários para ativar o ApiGrade em produção</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-[11px]">
            {data.requiredContract.envVars.map((v) => (
              <div key={v.name} className="p-2 rounded-lg bg-white/70 dark:bg-[#14161D] border border-amber-500/20">
                <div className="font-bold text-[#0A0A0C] dark:text-white">{v.name}</div>
                <div className="font-sans text-[10px] text-zinc-600 dark:text-zinc-400">{v.description}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Merchant Integrations Search */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold">Integrações dos utilizadores ({filteredIntegrations.length})</h3>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar loja, ID ou URL..."
              className="min-h-[34px] pl-8 pr-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 text-xs"
            />
          </div>
        </div>
        {filteredIntegrations.length === 0 ? (
          <p className="text-xs text-zinc-500 py-3">Nenhuma integração encontrada.</p>
        ) : (
          <div className="space-y-2">
            {filteredIntegrations.map((i) => {
              const st = APIGRADE_STATUS_LABELS[i.status] ?? APIGRADE_STATUS_LABELS.unconfigured;
              return (
                <div
                  key={i.id}
                  className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold">{i.name}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${st.tone}`}>{st.label}</span>
                      <span className="font-mono text-[10px] text-zinc-500">{i.merchantId}</span>
                    </div>
                    <div className="font-mono text-[10px] text-zinc-500 truncate">{i.endpointUrl}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(
                        `st_${i.id}`,
                        `/api/v1/admin/apigrade/integrations/${encodeURIComponent(i.id)}/status`,
                        'PATCH',
                        { status: i.status === 'suspended' ? 'active' : 'suspended' },
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    {i.status === 'suspended' ? 'Reativar' : 'Suspender'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Deliveries & DLQ Replay */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold">Fila de entregas &amp; falhas ({data.deliveries.length})</h3>
            <button
              type="button"
              onClick={() => void runAction('queue', '/api/v1/admin/apigrade/queue/process')}
              className="px-2.5 py-1 rounded-lg bg-zinc-800 text-white text-[11px] font-bold cursor-pointer"
            >
              Processar pendentes
            </button>
          </div>
          <div className="space-y-2 max-h-[260px] overflow-y-auto paguei-scroll">
            {data.deliveries.length === 0 ? (
              <p className="text-xs text-zinc-500">Sem entregas registadas.</p>
            ) : (
              data.deliveries.map((d) => (
                <div
                  key={d.id}
                  className="p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-bold truncate">
                      {d.direction === 'inbound' ? '←' : '→'} {d.eventType} ({d.status})
                    </div>
                    <div className="text-[10px] text-zinc-500 truncate">
                      tentativa {d.attempts}/{d.maxAttempts} {d.lastErrorMessage ? `· ${d.lastErrorMessage}` : ''}
                    </div>
                  </div>
                  {d.direction === 'outbound' && d.status !== 'delivered' && (
                    <button
                      type="button"
                      onClick={() => void runAction(`rt_${d.id}`, `/api/v1/admin/apigrade/deliveries/${encodeURIComponent(d.id)}/retry`)}
                      className="px-2 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Repetir</span>
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Audit Logs */}
        <div className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-3">
          <h3 className="text-sm font-extrabold">Audit Logs ApiGrade ({data.auditLogs.length})</h3>
          <div className="space-y-2 max-h-[260px] overflow-y-auto paguei-scroll">
            {data.auditLogs.length === 0 ? (
              <p className="text-xs text-zinc-500">Sem registos ainda.</p>
            ) : (
              data.auditLogs.map((l) => (
                <div
                  key={l.id}
                  className="p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[10px] text-[#0284C7] dark:text-[#7DD3FC]">{l.action}</span>
                    <span className="text-[10px] text-zinc-500">{new Date(l.createdAt).toLocaleString('pt-AO')}</span>
                  </div>
                  <div className="text-[11px] text-zinc-600 dark:text-zinc-300 mt-0.5">{l.message}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
