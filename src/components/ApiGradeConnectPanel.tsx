import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Link2,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';

type ConnectionStatus =
  | 'unconfigured'
  | 'awaiting_connection'
  | 'validating'
  | 'connected'
  | 'active'
  | 'warning'
  | 'auth_error'
  | 'unavailable'
  | 'suspended'
  | 'needs_intervention';

interface ApiGradeEventCatalogItem {
  eventType: string;
  category: string;
  label: string;
  description: string;
  implemented: boolean;
  unavailableReason?: string;
}

interface ApiGradeIntegrationItem {
  id: string;
  name: string;
  description: string | null;
  providerSlug: string;
  environment: 'test' | 'live';
  endpointUrl: string;
  hasExternalCredential: boolean;
  externalCredentialPreview: string | null;
  status: ConnectionStatus;
  events: string[];
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestLatencyMs: number | null;
  lastErrorMessage: string | null;
  createdAt: string;
}

interface ApiGradeEventDelivery {
  id: string;
  eventId: string;
  direction: 'outbound' | 'inbound';
  eventType: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastHttpStatus: number | null;
  lastLatencyMs: number | null;
  lastErrorMessage: string | null;
  createdAt: string;
}

interface ApiGradeStatusPayload {
  connection: {
    applicationId: string;
    organizationId: string;
    status: ConnectionStatus;
    baseUrlConfigured: boolean;
    protocolConfirmed: boolean;
    missingConfig: string[];
    lastSyncAt: string | null;
    lastHeartbeatAt: string | null;
    lastLatencyMs: number | null;
    lastErrorMessage: string | null;
  };
  eventCatalog: ApiGradeEventCatalogItem[];
  integrations: ApiGradeIntegrationItem[];
  events: ApiGradeEventDelivery[];
  settings: {
    autoRetryEnabled: boolean;
    maxRetries: number;
    retentionDays: number;
  };
}

export const APIGRADE_STATUS_LABELS: Record<
  ConnectionStatus,
  { label: string; tone: string }
> = {
  unconfigured: { label: 'Não configurado', tone: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300' },
  awaiting_connection: { label: 'A aguardar ligação', tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  validating: { label: 'A validar', tone: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  connected: { label: 'Ligado', tone: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  active: { label: 'Ativo', tone: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  warning: { label: 'Com avisos', tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  auth_error: { label: 'Erro de autenticação', tone: 'bg-red-500/15 text-red-700 dark:text-red-300' },
  unavailable: { label: 'API indisponível', tone: 'bg-red-500/15 text-red-700 dark:text-red-300' },
  suspended: { label: 'Integração suspensa', tone: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300' },
  needs_intervention: { label: 'A necessitar de intervenção', tone: 'bg-orange-500/15 text-orange-700 dark:text-orange-300' },
};

interface ApiGradeConnectPanelProps {
  onNotify: (title: string, description?: string, variant?: 'success' | 'info' | 'error') => void;
}

export function ApiGradeConnectPanel({ onNotify }: ApiGradeConnectPanelProps) {
  const [data, setData] = useState<ApiGradeStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Create form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [providerSlug, setProviderSlug] = useState('custom');
  const [environment, setEnvironment] = useState<'live' | 'test'>('live');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [externalCredential, setExternalCredential] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<string[]>([
    'payment.succeeded',
    'payment.failed',
  ]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/v1/apigrade/status', { credentials: 'include' });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message || 'Não foi possível carregar ApiGrade Connect.');
      }
      setData(json.data as ApiGradeStatusPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar estado.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleEvent = (eventType: string) => {
    setSelectedEvents((prev) =>
      prev.includes(eventType) ? prev.filter((e) => e !== eventType) : [...prev, eventType],
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !endpointUrl.trim() || selectedEvents.length === 0) {
      onNotify('Campos obrigatórios', 'Preencha nome, URL HTTPS e pelo menos um evento.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/apigrade/integrations', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          providerSlug: providerSlug.trim() || 'custom',
          environment,
          endpointUrl: endpointUrl.trim(),
          events: selectedEvents,
          externalCredential: externalCredential.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message || 'Falha ao criar integração.');
      }
      onNotify('Integração registada', `"${name.trim()}" guardada no PAGUEI! Connect.`, 'success');
      setName('');
      setDescription('');
      setProviderSlug('custom');
      setEndpointUrl('');
      setExternalCredential('');
      setShowForm(false);
      await load();
    } catch (err) {
      onNotify('Erro ao adicionar', err instanceof Error ? err.message : 'Verifique os dados.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    try {
      const res = await fetch(`/api/v1/apigrade/integrations/${encodeURIComponent(id)}/test`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message || 'Falha ao testar integração.');
      }
      onNotify(
        json.data.ok ? 'Ligação confirmada' : 'ApiGrade pendente/indisponível',
        json.data.ok
          ? `Resposta recebida em ${json.data.latencyMs}ms.`
          : json.data.errorMessage || 'Aguardar configuração central do ApiGrade.',
        json.data.ok ? 'success' : 'info',
      );
      await load();
    } catch (err) {
      onNotify('Erro no teste', err instanceof Error ? err.message : 'Erro de rede.', 'error');
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleActive = async (item: ApiGradeIntegrationItem) => {
    const active = item.status === 'suspended';
    const res = await fetch(`/api/v1/apigrade/integrations/${encodeURIComponent(item.id)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ active }),
    });
    const json = await res.json();
    if (res.ok && json.ok) {
      onNotify(active ? 'Integração reativada' : 'Integração desativada', item.name, 'info');
      await load();
    }
  };

  const handleDelete = async (item: ApiGradeIntegrationItem) => {
    const res = await fetch(`/api/v1/apigrade/integrations/${encodeURIComponent(item.id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    const json = await res.json();
    if (res.ok && json.ok) {
      onNotify('Integração removida', 'Registo histórico mantido conforme política de retenção.', 'info');
      await load();
    }
  };

  if (loading && !data) {
    return (
      <div className="p-8 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>A carregar PAGUEI! Connect (ApiGrade)...</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
        <span>{error || 'Estado indisponível.'}</span>
        <button type="button" onClick={() => void load()} className="px-3 py-1.5 rounded-lg bg-red-500/10 font-bold cursor-pointer">
          Tentar novamente
        </button>
      </div>
    );
  }

  const connBadge = APIGRADE_STATUS_LABELS[data.connection.status] ?? APIGRADE_STATUS_LABELS.unconfigured;
  const implementedEvents = data.eventCatalog.filter((e) => e.implemented);

  return (
    <div className="space-y-4">
      {/* Header & Global Connection State */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link2 className="w-4 h-4 text-[#FF5A1F]" aria-hidden="true" />
            <h2 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
              ApiGrade Connect
            </h2>
            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${connBadge.tone}`}>
              {connBadge.label}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ligue qualquer loja, ERP ou sistema externo através do hub central ApiGrade. Os seus pagamentos nunca param se o ApiGrade estiver offline.
          </p>
          {data.connection.missingConfig.length > 0 && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5 pt-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Configuração central pendente pelo administrador: ligação ainda não ativa no servidor.</span>
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void load()}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="min-h-[38px] px-4 rounded-xl bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Adicionar integração</span>
          </button>
        </div>
      </div>

      {/* Add Integration Form */}
      {showForm && (
        <form
          onSubmit={handleCreate}
          className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-[#0A0A0C] dark:text-white">
              Nova integração (sistema externo personalizado)
            </h3>
            <span className="text-[11px] font-mono text-slate-500">HTTPS obrigatório</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-semibold">
              <span>Nome da integração</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Meu ERP, Loja WooCommerce, CRM..."
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-slate-300 dark:border-slate-700 text-xs"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              <span>Endpoint autorizado (HTTPS)</span>
              <input
                type="url"
                required
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder="https://meusistema.ao/webhooks/paguei"
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-slate-300 dark:border-slate-700 text-xs font-mono"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              <span>Identificador / sistema (opcional)</span>
              <input
                type="text"
                value={providerSlug}
                onChange={(e) => setProviderSlug(e.target.value)}
                placeholder="custom, erp, woocommerce, shopify..."
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-slate-300 dark:border-slate-700 text-xs font-mono"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              <span>Ambiente</span>
              <select
                value={environment}
                onChange={(e) => setEnvironment(e.target.value === 'test' ? 'test' : 'live')}
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-slate-300 dark:border-slate-700 text-xs"
              >
                <option value="live">Produção</option>
                <option value="test">Testes</option>
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold md:col-span-2">
              <span>Credencial do sistema externo (opcional — encriptada no servidor)</span>
              <input
                type="password"
                value={externalCredential}
                onChange={(e) => setExternalCredential(e.target.value)}
                placeholder="Token ou segredo (nunca exibido após guardar)"
                autoComplete="new-password"
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-slate-300 dark:border-slate-700 text-xs font-mono"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold md:col-span-2">
              <span>Descrição (opcional)</span>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Breve nota sobre a finalidade desta integração"
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-slate-300 dark:border-slate-700 text-xs"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-[#0A0A0C] dark:text-white">
              Selecionar eventos nativos do PAGUEI!
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {implementedEvents.map((ev) => {
                const checked = selectedEvents.includes(ev.eventType);
                return (
                  <label
                    key={ev.eventType}
                    className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#FF5A1F] bg-[#FF5A1F]/10'
                        : 'border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0A0A0C]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleEvent(ev.eventType)}
                      className="mt-0.5 accent-[#FF5A1F]"
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-[#0A0A0C] dark:text-white">{ev.label}</div>
                      <div className="font-mono text-[10px] text-slate-500 truncate">{ev.eventType}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[38px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[38px] px-5 rounded-xl bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              <span>Validar e Guardar</span>
            </button>
          </div>
        </form>
      )}

      {/* Active Integrations */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-[#0A0A0C] dark:text-white">
            Integrações configuradas ({data.integrations.length})
          </h3>
          <span className="text-[11px] text-slate-500">Retenção local: {data.settings.retentionDays} dias</span>
        </div>

        {data.integrations.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            Ainda não tem integrações ApiGrade Connect. Clique em &ldquo;Adicionar integração&rdquo; para começar.
          </p>
        ) : (
          <div className="space-y-2.5">
            {data.integrations.map((item) => {
              const badge = APIGRADE_STATUS_LABELS[item.status] ?? APIGRADE_STATUS_LABELS.unconfigured;
              return (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold text-[#0A0A0C] dark:text-white">{item.name}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${badge.tone}`}>{badge.label}</span>
                      <span className="text-[10px] font-mono text-slate-500 uppercase">{item.environment}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 truncate">{item.endpointUrl}</div>
                    <div className="text-[10px] text-slate-500">
                      {item.events.length} eventos ·{' '}
                      {item.hasExternalCredential ? `Credencial: ${item.externalCredentialPreview}` : 'Sem credencial externa'}
                      {item.lastErrorMessage ? ` · ${item.lastErrorMessage}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTest(item.id)}
                      disabled={testingId === item.id}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {testingId === item.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Activity className="w-3 h-3" />}
                      <span>Testar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(item)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {item.status === 'suspended' ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                      <span>{item.status === 'suspended' ? 'Ativar' : 'Pausar'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item)}
                      className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 cursor-pointer"
                      aria-label={`Remover ${item.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Recent Outbound / Inbound Events */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-3">
        <h3 className="text-sm font-extrabold text-[#0A0A0C] dark:text-white">
          Histórico de eventos ({data.events.length})
        </h3>
        {data.events.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            Nenhum evento enviado ou recebido até ao momento. Os eventos financeiros reais aparecem aqui automaticamente.
          </p>
        ) : (
          <div className="space-y-2 max-h-[280px] overflow-y-auto paguei-scroll">
            {data.events.map((ev) => (
              <div
                key={ev.id}
                className="p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex items-center gap-2">
                  {ev.status === 'delivered' || ev.status === 'received' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : ev.status === 'dead_letter' || ev.status === 'rejected' ? (
                    <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-mono font-bold truncate">
                      {ev.direction === 'inbound' ? '←' : '→'} {ev.eventType}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {ev.status} · tentativa {ev.attempts}/{ev.maxAttempts}
                      {ev.lastErrorMessage ? ` · ${ev.lastErrorMessage}` : ''}
                    </div>
                  </div>
                </div>
                <span className="text-[10px] font-mono text-slate-500 shrink-0">
                  {new Date(ev.createdAt).toLocaleString('pt-AO')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
