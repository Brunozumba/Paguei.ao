import { useState } from 'react';
import {
  Activity,
  Bell,
  Check,
  Copy,
  Eye,
  EyeOff,
  Plus,
  Send,
  Shield,
  Trash2,
} from 'lucide-react';
import type {
  WebhookDeliveryLog,
  WebhookEndpoint,
  WebhookEventType,
} from '../types/paguei';
import { formatEventDateTime, formatKwanza } from '../utils/formatters';
import { Cta3DButton } from './Cta3DButton';

interface WebhookSettingsManagerProps {
  webhooks: WebhookEndpoint[];
  deliveryLogs: WebhookDeliveryLog[];
  onAddWebhook: (endpoint: WebhookEndpoint) => Promise<void>;
  onToggleWebhook: (id: string) => void;
  onDeleteWebhook: (id: string) => void;
  onTestWebhook: (endpoint: WebhookEndpoint) => void;
  onNotify: (title: string, description?: string, variant?: 'success' | 'info' | 'error') => void;
}

const AVAILABLE_EVENTS: { id: WebhookEventType; label: string }[] = [
  { id: 'transaction.approved', label: 'Pagamento aprovado' },
  { id: 'transaction.settled', label: 'Dinheiro enviado ao banco' },
  { id: 'link.paid', label: 'Link pago' },
];

function friendlyEventName(ev: string): string {
  if (ev === 'transaction.approved' || ev === 'payment.confirmed') return 'Pagamento aprovado';
  if (ev === 'transaction.settled') return 'Enviado ao banco';
  if (ev === 'link.paid') return 'Link pago';
  return 'Venda confirmada';
}

export function WebhookSettingsManager({
  webhooks,
  deliveryLogs,
  onAddWebhook,
  onToggleWebhook,
  onDeleteWebhook,
  onTestWebhook,
  onNotify,
}: WebhookSettingsManagerProps) {
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [environment, setEnvironment] = useState<'test' | 'live'>('live');
  const [selectedEvents, setSelectedEvents] = useState<WebhookEventType[]>([
    'transaction.approved',
    'transaction.settled',
  ]);
  const [formError, setFormError] = useState('');
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const toggleEvent = (event: WebhookEventType) => {
    setSelectedEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event],
    );
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = url.trim();
    const cleanLabel = label.trim() || 'Minha Loja Online';

    let isValidUrl = false;
    try {
      const parsed = new URL(cleanUrl);
      isValidUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      isValidUrl = false;
    }

    if (!isValidUrl) {
      setFormError('Escreva um endereço válido começando por https://');
      return;
    }

    if (selectedEvents.length === 0) {
      setFormError('Escolha pelo menos um tipo de aviso.');
      return;
    }

    setFormError('');
    const newEndpoint: WebhookEndpoint = {
      id: `wh-${Date.now()}`,
      label: cleanLabel,
      url: cleanUrl,
      secret: 'A gerar no servidor',
      environment,
      events: selectedEvents,
      active: true,
      createdAt: formatEventDateTime(),
    };

    try {
      await onAddWebhook(newEndpoint);
      setLabel('');
      setUrl('');
      onNotify(
        'Aviso automático activado e guardado!',
        `A sua loja em ${newEndpoint.label} será avisada assim que receber um pagamento.`,
        'success',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível guardar o webhook.';
      setFormError(message);
      onNotify('Webhook não guardado', message, 'error');
    }
  };

  const handleCopySecret = (id: string, secret: string) => {
    navigator.clipboard?.writeText(secret).catch(() => {});
    setCopiedId(id);
    onNotify('Código de segurança copiado', 'Guarde este código na configuração da sua loja.', 'info');
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Add Automatic Alert */}
      <form
        onSubmit={handleRegister}
        className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-3.5"
      >
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-[#D9440D] dark:text-[#FF5A1F]">
            <Bell className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Avisos Automáticos de Venda</span>
          </div>
          <h3 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white mt-0.5">
            Avisar o seu site quando um cliente pagar
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Sempre que uma venda for confirmada, enviamos a confirmação na hora para o endereço do seu site.
          </p>
        </div>

        <div>
          <label htmlFor="wh-label" className="block text-xs font-semibold mb-1">
            Nome da Loja ou Sistema
          </label>
          <input
            id="wh-label"
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Ex: Loja Online Luanda"
            className="w-full min-h-[38px] px-3 py-2 text-xs bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
          />
        </div>

        <div>
          <label htmlFor="wh-url" className="block text-xs font-semibold mb-1">
            Endereço que vai receber o aviso
          </label>
          <input
            id="wh-url"
            type="url"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              if (formError) setFormError('');
            }}
            placeholder="https://minhaloja.ao/confirmar-pagamento"
            className="w-full min-h-[38px] px-3 py-2 text-xs bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
          />
        </div>

        <div>
          <label htmlFor="wh-environment" className="block text-xs font-semibold mb-1">
            Ambiente de entrega
          </label>
          <select
            id="wh-environment"
            value={environment}
            onChange={(e) => setEnvironment(e.target.value as 'test' | 'live')}
            className="w-full min-h-[38px] px-3 py-2 text-xs bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
          >
            <option value="live">Produção — pagamentos reais</option>
            <option value="test">Teste — pagamentos de demonstração</option>
          </select>
        </div>

        <div>
          <span className="block text-xs font-semibold mb-1.5">Quando avisar?</span>
          <div className="flex flex-wrap gap-1.5">
            {AVAILABLE_EVENTS.map((ev) => {
              const checked = selectedEvents.includes(ev.id);
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => toggleEvent(ev.id)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] border-[#0A0A0C] dark:border-[#FF5A1F]'
                      : 'bg-[#F0F9FF] dark:bg-[#0E1015] text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {ev.label}
                </button>
              );
            })}
          </div>
        </div>

        {formError && (
          <p className="text-xs font-semibold text-[#DC2626] dark:text-rose-400" role="alert">
            {formError}
          </p>
        )}

        <Cta3DButton type="submit" variant="primary" size="md" className="w-full">
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Ativar Aviso Automático</span>
        </Cta3DButton>
      </form>

      {/* Right: Active Alerts + Recent Sent Notices */}
      <div className="lg:col-span-7 space-y-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-3">
          <h4 className="font-display text-sm font-extrabold text-[#0A0A0C] dark:text-white">
            Endereços Ativos ({webhooks.length})
          </h4>

          {webhooks.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              Ainda não adicionou nenhum endereço de aviso automático.
            </p>
          ) : (
            <div className="space-y-2.5 lg:max-h-[210px] overflow-y-auto pr-1">
              {webhooks.map((wh) => {
                const isRevealed = Boolean(revealedSecrets[wh.id]);
                return (
                  <div
                    key={wh.id}
                    className="p-3.5 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-display text-xs font-bold truncate">{wh.label}</span>
                          <span className="text-[11px] font-bold text-[#D9440D] dark:text-[#FF5A1F]">
                            · {wh.active ? 'Ativo' : 'Pausado'}
                          </span>
                          <span className="text-[10px] text-slate-500">
                            · {wh.environment === 'live' ? 'Produção' : 'Teste'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{wh.url}</div>
                        <div className="font-mono text-[10px] text-slate-400 mt-0.5">
                          Criado em {wh.createdAt}
                          {wh.lastDeliveredAt ? ` · Último envio: ${wh.lastDeliveredAt}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onTestWebhook(wh)}
                          className="min-h-[30px] px-2.5 py-1 rounded-lg bg-[#FF5A1F] text-[#0A0A0C] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3 h-3" aria-hidden="true" />
                          <span>Verificar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleWebhook(wh.id)}
                          className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold cursor-pointer"
                        >
                          {wh.active ? 'Pausar' : 'Ativar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteWebhook(wh.id)}
                          aria-label={`Remover ${wh.label}`}
                          className="min-h-[30px] px-2 py-1 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                      <div className="flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
                        <span>Código:</span>
                        <span className="font-mono text-[#0A0A0C] dark:text-slate-200">
                          {isRevealed ? wh.secret : '••••••••••••'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedSecrets((prev) => ({ ...prev, [wh.id]: !prev[wh.id] }))
                          }
                          aria-label={isRevealed ? 'Esconder código' : 'Mostrar código'}
                          className="p-0.5 cursor-pointer"
                        >
                          {isRevealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopySecret(wh.id, wh.secret)}
                          className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedId === wh.id ? <Check className="w-3 h-3 text-[#FF5A1F]" /> : <Copy className="w-3 h-3" />}
                          <span>Copiar</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-[#0A0A0C] dark:text-white">
            <Activity className="w-4 h-4 text-[#FF5A1F]" aria-hidden="true" />
            <span>Últimos Avisos Enviados</span>
          </div>
          <div className="space-y-1.5 max-h-[145px] overflow-y-auto pr-1">
            {deliveryLogs.slice(0, 6).map((log) => (
              <div
                key={log.id}
                className="px-3 py-2 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-bold text-[#D9440D] dark:text-[#FF5A1F]">Entregue</span>{' '}
                  <span className="font-semibold">· {friendlyEventName(log.event)}</span>
                  <div className="text-[11px] text-slate-500 truncate">{log.webhookLabel}</div>
                </div>
                <div className="font-mono text-[11px] text-right shrink-0 tabular-nums">
                  <div>{formatKwanza(log.amount)}</div>
                  <div className="text-slate-400">{log.timestamp}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
