import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { pagueiApi, type AdminOverviewData, type HealthData } from '../services/pagueiApiClient';

interface AdminPlatformCoreModuleProps {
  onNotify?: (title: string, desc?: string, variant?: 'success' | 'info') => void;
}

export const AdminPlatformCoreModule: React.FC<AdminPlatformCoreModuleProps> = ({ onNotify }) => {
  const [health, setHealth] = useState<HealthData | null>(null);
  const [snapshot, setSnapshot] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsAdminCoreAuth, setNeedsAdminCoreAuth] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const h = await pagueiApi.getHealth();
      setHealth(h);
      const data = await pagueiApi.getAdminOverview();
      setSnapshot(data);
      setNeedsAdminCoreAuth(false);
    } catch {
      setNeedsAdminCoreAuth(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCoreAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await pagueiApi.login({ email, password });
      await loadAll();
      onNotify?.('Sessão Core Admin ligada', 'Controlo de Neon, API Keys e aprovações ativo.', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Credenciais de administrador inválidas.');
    }
  };

  const handleApproval = async (
    merchantId: string,
    approvalStatus: 'approved' | 'suspended' | 'pending_review',
    livePaymentsEnabled: boolean,
  ) => {
    setErrorMsg(null);
    try {
      await pagueiApi.adminUpdateMerchantApproval(merchantId, {
        approvalStatus,
        livePaymentsEnabled,
      });
      onNotify?.(
        'Estado de produção atualizado',
        livePaymentsEnabled ? 'Pagamentos reais (sk_live_) autorizados.' : 'Produção desativada.',
        'success',
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao atualizar aprovação.');
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    setErrorMsg(null);
    try {
      await pagueiApi.adminRevokeApiKey(keyId);
      onNotify?.('API Key revogada pelo Admin', 'A chave foi bloqueada imediatamente.', 'info');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao revogar chave.');
    }
  };

  return (
    <div className="space-y-5 mt-6">
      <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-widest text-orange-400 flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5" />
            PAGUEI! Core API · Neon PostgreSQL & Credenciais
          </div>
          <h3 className="text-lg font-bold text-white mt-0.5">
            Gestão de Comerciantes Live, API Keys e Auditoria Core
          </h3>
          <div className="flex flex-wrap gap-2 mt-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 font-mono text-zinc-300">
              Storage: {health?.storageMode === 'neon-postgres' ? 'Neon PostgreSQL' : 'Local Dev (DATABASE_URL pendente)'}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 font-mono text-zinc-300">
              DB Status: {health?.database.status || 'a verificar'}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-semibold text-white inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar Core
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          {errorMsg}
        </div>
      )}

      {needsAdminCoreAuth ? (
        <form onSubmit={handleCoreAdminLogin} className="bg-zinc-950 border border-zinc-800 rounded-2xl p-5 space-y-3">
          <h4 className="text-sm font-bold text-white">Autenticar Sessão Core Admin (/api/v1/admin/*)</h4>
          <p className="text-xs text-zinc-400">
            Inicie sessão com uma conta com papel <code className="text-orange-300">super_admin</code> ou{' '}
            <code className="text-orange-300">admin</code> (defina <code>PAGUEI_ADMIN_BOOTSTRAP_EMAIL</code> no .env) para aprovar comerciantes em produção e revogar API Keys.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@paguei.ao"
              className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white"
            />
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Palavra-passe"
              className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-black text-xs font-bold"
            >
              Ligar ao Core Admin
            </button>
          </div>
        </form>
      ) : snapshot ? (
        <div className="space-y-5">
          {/* Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800">
              <div className="text-zinc-400 flex items-center gap-1"><Users className="w-3.5 h-3.5" /> Utilizadores Core</div>
              <div className="text-2xl font-bold text-white mt-1">{snapshot.users.length}</div>
            </div>
            <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800">
              <div className="text-zinc-400 flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" /> Comerciantes</div>
              <div className="text-2xl font-bold text-white mt-1">{snapshot.merchants.length}</div>
            </div>
            <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800">
              <div className="text-zinc-400 flex items-center gap-1"><KeyRound className="w-3.5 h-3.5" /> API Keys</div>
              <div className="text-2xl font-bold text-orange-400 mt-1">{snapshot.apiKeys.length}</div>
            </div>
            <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800">
              <div className="text-zinc-400 flex items-center gap-1"><ShieldAlert className="w-3.5 h-3.5" /> Pagamentos Core</div>
              <div className="text-2xl font-bold text-emerald-400 mt-1">{snapshot.payments.length}</div>
            </div>
          </div>

          {/* Merchant Approval & Live Payments Toggle */}
          <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-5 space-y-3">
            <h4 className="text-sm font-bold text-white">Aprovação de Comerciantes para Produção (sk_live_)</h4>
            {snapshot.merchants.length === 0 ? (
              <p className="text-xs text-zinc-500">Sem comerciantes registados no Core API ainda.</p>
            ) : (
              <div className="space-y-2">
                {snapshot.merchants.map((m) => (
                  <div
                    key={m.id}
                    className="p-3.5 rounded-xl bg-zinc-900 border border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-white">{m.businessName}</div>
                      <div className="text-zinc-400">{m.contactEmail} · slug: {m.slug}</div>
                      <div className="text-[11px] mt-1">
                        Estado: <span className="text-orange-300 font-semibold">{m.approvalStatus}</span> ·
                        Produção:{' '}
                        <span className={m.livePaymentsEnabled ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                          {m.livePaymentsEnabled ? 'Autorizada' : 'Bloqueada (só Sandbox)'}
                        </span>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleApproval(m.id, 'approved', true)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-semibold inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Aprovar Live
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleApproval(m.id, 'suspended', false)}
                        className="px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/30 text-red-300 font-semibold"
                      >
                        Suspender
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Masked API Keys with Admin Revoke */}
          <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-5 space-y-3">
            <h4 className="text-sm font-bold text-white">API Keys Emitidas (Secret sempre mascarada)</h4>
            {snapshot.apiKeys.length === 0 ? (
              <p className="text-xs text-zinc-500">Nenhuma API Key criada no Core API.</p>
            ) : (
              <div className="space-y-2">
                {snapshot.apiKeys.map((k) => (
                  <div
                    key={k.id}
                    className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-bold text-white">
                        {k.name} <span className="font-mono text-orange-300">[{k.environment}]</span>
                      </div>
                      <div className="font-mono text-zinc-400">
                        {k.publicKey} · {k.secretKeyMasked} · Pedidos: {k.requestsCount}
                      </div>
                    </div>
                    {k.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() => void handleRevokeKey(k.id)}
                        className="px-3 py-1 rounded-lg bg-red-500/15 text-red-300 font-semibold"
                      >
                        Revogar Chave
                      </button>
                    ) : (
                      <span className="text-[11px] uppercase font-bold text-zinc-500">{k.status}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};
