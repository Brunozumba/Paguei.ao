import { useState } from 'react';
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
  CheckCircle2,
  Clock,
  Eye,
  Gauge,
  Globe,
  Loader2,
  Play,
  Server,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type { SystemLogEntry, SystemLogLevel } from '../types/paguei';

type StressMode = 'webhooks' | 'payments' | 'mixed';
type StressTarget = 'current' | 'production';

interface StressSample {
  index: number;
  kind: 'webhook' | 'payment';
  endpoint: string;
  status: number;
  ok: boolean;
  latencyMs: number;
  error?: string;
}

interface StressTestResult {
  ok: boolean;
  mode: StressMode;
  target: StressTarget;
  targetUrl: string;
  concurrency: number;
  totalRequests: number;
  succeeded: number;
  failed: number;
  successRate: number;
  totalDurationMs: number;
  throughputRps: number;
  latency: {
    min: number;
    avg: number;
    p50: number;
    p95: number;
    p99: number;
    max: number;
  };
  statusCounts: Record<string, number>;
  buckets: { range: string; webhooks: number; payments: number }[];
  samples: StressSample[];
  executedAt: string;
}

interface AdminStressTestModuleProps {
  isDark: boolean;
  onAddLog: (
    level: SystemLogLevel,
    source: SystemLogEntry['source'],
    msg: string,
    detail?: string,
  ) => void;
  onNotify: (title: string, desc?: string, variant?: 'success' | 'info') => void;
}

const MODE_OPTIONS: { id: StressMode; label: string; hint: string }[] = [
  { id: 'mixed', label: 'Tudo junto (50 + 50)', hint: '50 avisos + 50 pagamentos' },
  { id: 'webhooks', label: 'Só Avisos (100)', hint: '100 avisos automáticos' },
  { id: 'payments', label: 'Só Pagamentos (100)', hint: '100 testes de cobrança' },
];

function getSpeedVerdict(p95: number, failed: number): {
  label: string;
  tone: string;
} {
  if (failed > 10) {
    return { label: 'Com falhas', tone: 'text-rose-400 bg-rose-500/15 border-rose-500/30' };
  }
  if (p95 <= 180) {
    return { label: 'Muito rápido', tone: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30' };
  }
  if (p95 <= 500) {
    return { label: 'Bom tempo', tone: 'text-[#7DD3FC] bg-[#7DD3FC]/15 border-[#7DD3FC]/30' };
  }
  return { label: 'Um pouco lento', tone: 'text-amber-400 bg-amber-500/15 border-amber-500/30' };
}

export function AdminStressTestModule({
  isDark,
  onAddLog,
  onNotify,
}: AdminStressTestModuleProps) {
  const [mode, setMode] = useState<StressMode>('mixed');
  const [target, setTarget] = useState<StressTarget>('current');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<StressTestResult | null>(null);
  const [history, setHistory] = useState<StressTestResult[]>([]);
  const [samplesModalOpen, setSamplesModalOpen] = useState(false);

  const runStressTest = async () => {
    setRunning(true);
    try {
      const resp = await fetch('/api/admin/stress-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ mode, target, concurrency: 100 }),
      });
      const data = (await resp.json()) as StressTestResult & { error?: string };
      if (!resp.ok || !data.ok) {
        onNotify('Não deu para testar', data.error || `Erro ${resp.status}`, 'info');
        onAddLog('error', 'system', `Teste de 100 pedidos falhou: ${data.error || `HTTP ${resp.status}`}`);
        return;
      }

      setResult(data);
      setHistory((prev) => [data, ...prev].slice(0, 6));

      const modeLabel =
        data.mode === 'webhooks'
          ? 'Avisos (Webhooks)'
          : data.mode === 'payments'
            ? 'Pagamentos'
            : 'Avisos + Pagamentos';
      const summary = `${modeLabel} (100 pedidos): ${data.succeeded}/100 certos · Média ${data.latency.avg}ms · Quase todos até ${data.latency.p95}ms`;
      onNotify(
        data.failed === 0 ? 'Teste de 100 pedidos concluído!' : 'Teste feito com alguns avisos',
        summary,
        data.failed === 0 ? 'success' : 'info',
      );
      onAddLog(
        data.failed === 0 ? 'info' : 'warning',
        data.mode === 'webhooks' ? 'webhook' : 'gateway',
        summary,
        `Site testado: ${data.targetUrl} · ${data.throughputRps} pedidos por segundo`,
      );
    } catch {
      onNotify('Sem ligação ao servidor', 'Não conseguimos falar com o teste agora. Tenta de novo.', 'info');
      onAddLog('error', 'system', 'Erro de rede no teste de velocidade (100 pedidos)');
    } finally {
      setRunning(false);
    }
  };

  const verdict = result ? getSpeedVerdict(result.latency.p95, result.failed) : null;

  return (
    <div className="min-h-full flex flex-col gap-5 pb-4">
      {/* Structured 2-Row Control Panel (Always Aligned, Zero Cramping) */}
      <div className="rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white overflow-hidden shrink-0">
        {/* Row 1: Clear Title + Main CTA */}
        <div className="p-5 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7DD3FC]">
                <Gauge className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Simulação de 100 Pedidos ao Mesmo Tempo · Verificação de Velocidade</span>
              </span>
              {verdict && (
                <span
                  className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${verdict.tone}`}
                >
                  {verdict.label}
                </span>
              )}
            </div>
            <h1 className="font-display text-xl font-extrabold tracking-tight text-white">
              Teste de Stress — Webhooks &amp; Pagamentos
            </h1>
            <p className="text-xs text-zinc-400">
              Envia 100 pedidos juntos para ver se o sistema aguenta bem e quanto tempo demora a responder (sem cobrar dinheiro real).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={running}
              onClick={() => void runStressTest()}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 whitespace-nowrap transition-colors"
            >
              {running ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              )}
              <span>{running ? 'A enviar 100 pedidos...' : 'Testar 100 Pedidos Agora'}</span>
            </button>

            {result && (
              <button
                type="button"
                onClick={() => setSamplesModalOpen(true)}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#14161D] border border-zinc-700 hover:border-[#7DD3FC] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5 text-[#7DD3FC]" aria-hidden="true" />
                <span>Ver Lista</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Clean 2-Column Options Bar */}
        <div className="p-4 sm:px-5 bg-[#0F1117] grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          <div className="lg:col-span-7 space-y-1.5">
            <div className="text-[11px] font-semibold text-zinc-400">
              1. Escolhe o que queres testar:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#0A0A0C] border border-zinc-800">
              {MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={running}
                  onClick={() => setMode(opt.id)}
                  className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors text-center cursor-pointer ${
                    mode === opt.id
                      ? 'bg-[#FF5A1F] text-[#0A0A0C]'
                      : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-1.5">
            <div className="text-[11px] font-semibold text-zinc-400">
              2. Onde fazer o teste:
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0A0A0C] border border-zinc-800">
              <button
                type="button"
                disabled={running}
                onClick={() => setTarget('current')}
                className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  target === 'current'
                    ? 'bg-[#7DD3FC] text-[#0A0A0C]'
                    : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                }`}
              >
                <Server className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Este Servidor</span>
              </button>
              <button
                type="button"
                disabled={running}
                onClick={() => setTarget('production')}
                className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  target === 'production'
                    ? 'bg-[#7DD3FC] text-[#0A0A0C]'
                    : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                }`}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">paguei.ao</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Balanced KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 shrink-0">
        <div className="p-4 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-1">
          <div className="text-xs font-semibold text-zinc-500">Pedidos com Sucesso</div>
          <div className="font-mono tabular-nums text-2xl font-extrabold text-[#16A34A]">
            {result ? `${result.successRate}%` : '—'}
          </div>
          <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
            {result
              ? `${result.succeeded} de ${result.totalRequests} certos · ${result.failed} erros`
              : 'Pronto para 100 pedidos'}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-1">
          <div className="text-xs font-semibold text-zinc-500">Tempo Médio de Resposta</div>
          <div className="font-mono tabular-nums text-2xl font-extrabold text-[#0A0A0C] dark:text-white">
            {result ? `${result.latency.avg} ms` : '—'}
          </div>
          <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
            {result
              ? `Mais rápido: ${result.latency.min} ms · Normal: ${result.latency.p50} ms`
              : 'Quanto menor, mais rápido'}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-1">
          <div className="text-xs font-semibold text-zinc-500">Pedidos Mais Demorados (P95)</div>
          <div className="font-mono tabular-nums text-2xl font-extrabold text-[#D9440D] dark:text-[#FF5A1F]">
            {result ? `${result.latency.p95} ms` : '—'}
          </div>
          <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
            {result
              ? `P99: ${result.latency.p99} ms · Máximo: ${result.latency.max} ms`
              : '95% respondem abaixo disto'}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-1">
          <div className="text-xs font-semibold text-zinc-500">Velocidade por Segundo</div>
          <div className="font-mono tabular-nums text-2xl font-extrabold text-[#0284C7] dark:text-[#7DD3FC]">
            {result ? `${result.throughputRps}/seg` : '—'}
          </div>
          <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
            {result
              ? `Tudo terminou em ${result.totalDurationMs} ms`
              : 'Capacidade em paralelo'}
          </div>
        </div>
      </div>

      {/* Main 2-Column Visual Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Clean Bar Chart */}
        <div className="lg:col-span-7 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 flex flex-col min-h-[310px]">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
            <div className="min-w-0">
              <h2 className="font-display text-sm font-extrabold text-[#0A0A0C] dark:text-white">
                Quanto Tempo Cada Pedido Demorou
              </h2>
              <p className="text-[11px] text-zinc-500 font-mono truncate mt-0.5">
                {result
                  ? `Site testado: ${result.targetUrl}`
                  : 'Clica em "Testar 100 Pedidos Agora" para ver o gráfico real'}
              </p>
            </div>
            <Clock className="w-4 h-4 text-[#FF5A1F] shrink-0 mt-0.5" aria-hidden="true" />
          </div>

          <div className="flex-1 min-h-[225px] pt-4">
            {result ? (
              <ResponsiveContainer width="100%" height={225}>
                <BarChart data={result.buckets} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={isDark ? '#27272A' : '#E2E8F0'}
                  />
                  <XAxis
                    dataKey="range"
                    tick={{ fill: isDark ? '#A1A1AA' : '#52525B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: isDark ? '#A1A1AA' : '#52525B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#0A0A0C' : '#FFFFFF',
                      borderColor: isDark ? '#27272A' : '#E2E8F0',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                  <Bar
                    dataKey="webhooks"
                    name="Avisos (Webhooks)"
                    fill="#FF5A1F"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={32}
                  />
                  <Bar
                    dataKey="payments"
                    name="Pagamentos"
                    fill="#0284C7"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={32}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[225px] flex flex-col items-center justify-center text-center gap-3 text-xs text-zinc-500 px-4">
                <div className="w-12 h-12 rounded-2xl bg-[#FF5A1F]/10 border border-[#FF5A1F]/25 flex items-center justify-center">
                  <Zap className="w-5 h-5 text-[#FF5A1F]" aria-hidden="true" />
                </div>
                <div className="space-y-1 max-w-sm">
                  <p className="font-bold text-[#0A0A0C] dark:text-white text-sm">
                    Ainda não fizeste nenhum teste hoje
                  </p>
                  <p>
                    Dispara 100 pedidos ao mesmo tempo para confirmar que os avisos automáticos e os pagamentos respondem rápido.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => void runStressTest()}
                  className="px-4 py-2 rounded-xl bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-xs font-extrabold cursor-pointer"
                >
                  Fazer Primeiro Teste
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Simple Breakdown, Codes & History */}
        <div className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 flex flex-col gap-4 min-h-[310px] overflow-y-auto paguei-scroll">
          <div className="pb-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-extrabold text-[#0A0A0C] dark:text-white">
              Resumo dos Tempos
            </h3>
            <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
              100% seguro · Sem débito
            </span>
          </div>

          {result ? (
            <>
              <div className="grid grid-cols-3 gap-2.5 font-mono tabular-nums text-xs">
                {[
                  { label: 'Mais rápido', val: `${result.latency.min} ms` },
                  { label: 'Normal (P50)', val: `${result.latency.p50} ms` },
                  { label: 'Média', val: `${result.latency.avg} ms` },
                  { label: '95% abaixo de', val: `${result.latency.p95} ms` },
                  { label: '99% abaixo de', val: `${result.latency.p99} ms` },
                  { label: 'Mais lento', val: `${result.latency.max} ms` },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800"
                  >
                    <div className="font-sans text-[10px] text-zinc-500 truncate">{m.label}</div>
                    <div className="font-bold text-[#0A0A0C] dark:text-white mt-0.5">{m.val}</div>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-zinc-500">
                  Respostas recebidas do servidor
                </div>
                <div className="flex flex-wrap gap-2 font-mono tabular-nums text-xs">
                  {Object.entries(result.statusCounts).map(([code, count]) => (
                    <div
                      key={code}
                      className="px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800"
                    >
                      <span className="font-bold text-[#0284C7] dark:text-[#7DD3FC]">
                        Código {code}
                      </span>
                      <span className="text-zinc-400"> · </span>
                      <span className="font-bold">{count}x</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-[#0A0A0C] dark:text-white">
                <Activity className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
                <span>Como este teste funciona:</span>
              </div>
              <p>
                Enviamos 100 avisos de teste com assinatura segura e testamos as rotas de pagamento sem tirar dinheiro da conta de ninguém.
              </p>
            </div>
          )}

          {/* Recent Runs */}
          {history.length > 0 && (
            <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
              <div className="text-[11px] font-semibold text-zinc-500">
                Testes recentes ({history.length})
              </div>
              <div className="space-y-1.5">
                {history.map((run, idx) => (
                  <button
                    key={`${run.executedAt}-${idx}`}
                    type="button"
                    onClick={() => setResult(run)}
                    className={`w-full p-2.5 rounded-xl border text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      result?.executedAt === run.executedAt
                        ? 'bg-[#F0F9FF] dark:bg-[#0A0A0C] border-[#FF5A1F]'
                        : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate">
                        {run.mode === 'webhooks'
                          ? 'Só Avisos'
                          : run.mode === 'payments'
                            ? 'Só Pagamentos'
                            : 'Tudo junto'}{' '}
                        · {run.target === 'production' ? 'Produção' : 'Servidor Atual'}
                      </div>
                      <div className="font-mono tabular-nums text-[10px] text-zinc-500">
                        {run.succeeded}/{run.totalRequests} certos · P95 {run.latency.p95}ms
                      </div>
                    </div>
                    <span className="font-mono tabular-nums text-[11px] font-bold text-[#16A34A] shrink-0">
                      {run.throughputRps}/seg
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Request Samples Popup Modal */}
      {samplesModalOpen && result && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[82vh] flex flex-col rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-extrabold">
                  Detalhes dos Pedidos ({result.samples.length} mostrados de {result.totalRequests})
                </h3>
                <p className="font-mono text-[11px] text-zinc-500">{result.targetUrl}</p>
              </div>
              <button
                type="button"
                onClick={() => setSamplesModalOpen(false)}
                aria-label="Fechar detalhes"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto paguei-scroll">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[#F8FAFC] dark:bg-[#0F1117]">
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500">
                    <th className="py-2.5 px-4">#</th>
                    <th className="py-2.5 px-4">Tipo</th>
                    <th className="py-2.5 px-4">Rota</th>
                    <th className="py-2.5 px-4">Código</th>
                    <th className="py-2.5 px-4 text-right">Tempo</th>
                    <th className="py-2.5 px-4 text-right">Resultado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800 font-mono tabular-nums">
                  {result.samples.map((s) => (
                    <tr key={s.index}>
                      <td className="py-2 px-4 text-zinc-500">#{s.index}</td>
                      <td className="py-2 px-4 font-sans font-semibold">
                        {s.kind === 'webhook' ? 'Aviso' : 'Pagamento'}
                      </td>
                      <td className="py-2 px-4 text-[11px]">{s.endpoint}</td>
                      <td className="py-2 px-4">{s.status || 'ERRO'}</td>
                      <td className="py-2 px-4 text-right font-bold">{s.latencyMs} ms</td>
                      <td className="py-2 px-4 text-right">
                        {s.ok ? (
                          <span className="inline-flex items-center gap-1 text-[#16A34A] font-sans font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Certo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#DC2626] font-sans font-bold">
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            {s.error || 'Falhou'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
