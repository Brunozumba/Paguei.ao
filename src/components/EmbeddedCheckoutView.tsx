import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import {
  checkPaymentStatus,
  computeSplitAmounts,
  createBankReferencePayment,
  generateIdempotencyKey,
  initiateExpressPayment,
  MIN_CHARGE_AMOUNT_AOA,
  type GatewayPaymentResult,
} from '../services/paymentGateway';
import type {
  CheckoutAccentColor,
  CheckoutPaymentMethod,
  PaymentGatewayConfig,
} from '../types/paguei';
import { isSafeAvatarSrc, isSafeBannerSrc } from '../utils/avatarHelper';
import {
  formatAngolanPhone,
  formatEventDateTime,
  formatKwanza,
  isValidAngolanPhone,
} from '../utils/formatters';

interface EmbeddedCheckoutViewProps {
  merchantName: string;
  merchantId: string;
  merchantIban?: string;
  merchantBi?: string;
  merchantExpress?: string;
  publicCheckoutToken?: string;
  paymentLinkSlug?: string;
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
  feePercent?: number;
  gateway?: PaymentGatewayConfig;
  onPaymentRecorded?: (
    result: GatewayPaymentResult,
    payload: {
      customer: string;
      phone: string;
      product: string;
      amount: number;
      method: 'mcx' | 'reference';
    },
  ) => void;
}

const ACCENT_STYLES: Record<
  CheckoutAccentColor,
  {
    primaryBtn: string;
    activeTab: string;
    textAccent: string;
    badgeBg: string;
  }
> = {
  orange: {
    primaryBtn: 'bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C]',
    activeTab: 'bg-[#FF5A1F] text-[#0A0A0C] border-[#FF5A1F]',
    textAccent: 'text-[#FF5A1F]',
    badgeBg: 'bg-[#FF5A1F] text-[#0A0A0C]',
  },
  blue: {
    primaryBtn: 'bg-[#0284C7] hover:bg-[#0369A1] text-white',
    activeTab: 'bg-[#7DD3FC] text-[#0A0A0C] border-[#7DD3FC]',
    textAccent: 'text-[#7DD3FC]',
    badgeBg: 'bg-[#7DD3FC] text-[#0A0A0C]',
  },
  emerald: {
    primaryBtn: 'bg-emerald-500 hover:bg-emerald-600 text-[#0A0A0C]',
    activeTab: 'bg-emerald-500 text-[#0A0A0C] border-emerald-500',
    textAccent: 'text-emerald-400',
    badgeBg: 'bg-emerald-500 text-[#0A0A0C]',
  },
  purple: {
    primaryBtn: 'bg-violet-500 hover:bg-violet-600 text-white',
    activeTab: 'bg-violet-500 text-white border-violet-500',
    textAccent: 'text-violet-400',
    badgeBg: 'bg-violet-500 text-white',
  },
};

function isSafeHttpsUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function EmbeddedCheckoutView({
  merchantName,
  merchantId,
  merchantIban,
  merchantBi,
  merchantExpress,
  publicCheckoutToken,
  paymentLinkSlug,
  productName,
  description,
  amount,
  allowCustomAmount = false,
  customFeePercent = 0,
  feePayer = 'customer',
  theme = 'black',
  accentColor = 'orange',
  ctaText,
  logoUrl,
  bannerUrl,
  enabledMethods,
  successMessage,
  redirectUrl,
  feePercent = 4,
  gateway,
  onPaymentRecorded,
}: EmbeddedCheckoutViewProps) {
  const activeMethods = useMemo<CheckoutPaymentMethod[]>(() => {
    const valid = (enabledMethods ?? []).filter(
      (m): m is CheckoutPaymentMethod => m === 'mcx' || m === 'reference',
    );
    return valid.length > 0 ? valid : ['mcx', 'reference'];
  }, [enabledMethods]);

  const [method, setMethod] = useState<CheckoutPaymentMethod>(activeMethods[0]);

  useEffect(() => {
    if (!activeMethods.includes(method)) {
      setMethod(activeMethods[0]);
    }
  }, [activeMethods, method]);

  const [editableAmount, setEditableAmount] = useState(
    String(Math.max(MIN_CHARGE_AMOUNT_AOA, Math.round(amount || 10000))),
  );
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<GatewayPaymentResult | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const paymentAttempt = useRef<{ fingerprint: string; idempotencyKey: string } | null>(null);

  const isDarkCard = theme === 'black';
  const palette = ACCENT_STYLES[accentColor] ?? ACCENT_STYLES.orange;
  const safeLogo = isSafeAvatarSrc(logoUrl) ? logoUrl : undefined;
  const safeBanner = isSafeBannerSrc(bannerUrl) ? bannerUrl : undefined;
  const safeRedirect = isSafeHttpsUrl(redirectUrl) ? redirectUrl!.trim() : undefined;

  const rawBaseAmount = Math.round(
    allowCustomAmount ? Number(editableAmount.replace(/\D/g, '')) || 0 : amount || 0,
  );
  const isBelowMinimum = rawBaseAmount < MIN_CHARGE_AMOUNT_AOA;
  const baseAmount = Math.max(0, rawBaseAmount);

  const split = useMemo(
    () => computeSplitAmounts(baseAmount, feePercent, customFeePercent, feePayer),
    [baseAmount, feePercent, customFeePercent, feePayer],
  );

  const copyValue = (val: string, key: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 1500);
  };

  const handleVerifyPaymentStatus = async () => {
    if (!result) return;
    setCheckingStatus(true);
    setStatusFeedback('');
    try {
      const check = await checkPaymentStatus(result.transactionId, result.externalReference, publicCheckoutToken, paymentLinkSlug);
      if (check.status === 'paid') {
        setResult((prev) =>
          prev
            ? {
                ...prev,
                status: 'confirmed',
                invoiceUrl: check.invoiceUrl || prev.invoiceUrl,
                rawMessage: successMessage?.trim() || 'Tudo certo! Pagamento recebido com sucesso.',
              }
            : prev,
        );
        setStatusFeedback('Tudo pronto! Pagamento confirmado.');
      } else if (check.status === 'failed') {
        setResult((prev) =>
          prev
            ? {
                ...prev,
                status: 'failed',
                rawMessage: 'Este pagamento foi cancelado ou expirou. Podes tentar de novo.',
              }
            : prev,
        );
      } else {
        setStatusFeedback('Ainda à espera da confirmação do banco. Tenta de novo já a seguir.');
      }
    } finally {
      setCheckingStatus(false);
    }
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBelowMinimum) {
      setError('O valor mínimo obrigatório para cobrança é 2.500 Kz.');
      return;
    }
    if (!isValidAngolanPhone(phone)) {
      setError('Coloca um número angolano com 9 dígitos (ex: 923 456 789).');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const paymentMethod: 'mcx' | 'reference' = method === 'reference' ? 'reference' : 'mcx';
      const requestFingerprint = JSON.stringify({ amount: baseAmount, method: paymentMethod, phone, customerName, productName, publicCheckoutToken, paymentLinkSlug });
      if (!paymentAttempt.current || paymentAttempt.current.fingerprint !== requestFingerprint) {
        paymentAttempt.current = { fingerprint: requestFingerprint, idempotencyKey: generateIdempotencyKey('checkout') };
      }
      const request = {
        amount: baseAmount,
        idempotencyKey: paymentAttempt.current.idempotencyKey,
        phoneNumber: phone,
        productName: productName || 'Pagamento Online',
        customerName: customerName.trim() || 'Cliente',
        merchantId,
        merchantName,
        merchantIban,
        merchantBiOrNif: merchantBi,
        publicCheckoutToken,
        paymentLinkSlug,
        feePercent,
        merchantCustomFeePercent: customFeePercent,
        feePayer,
        splitEnabled: gateway?.splitEnabled ?? true,
        defaultIva: gateway?.defaultIva ?? 0,
      };

      const res =
        paymentMethod === 'mcx'
          ? await initiateExpressPayment(request, gateway)
          : await createBankReferencePayment(request, gateway);

      if (!res.success) {
        setError(res.rawMessage);
        return;
      }

      const stampedRes: GatewayPaymentResult = {
        ...res,
        eventDateTime: res.eventDateTime || formatEventDateTime(),
        recordedAt: res.recordedAt || new Date().toISOString(),
      };
      setResult(stampedRes);
      onPaymentRecorded?.(stampedRes, {
        customer: customerName.trim() || 'Cliente',
        phone: formatAngolanPhone(phone),
        product: productName || 'Pagamento Online',
        amount: stampedRes.chargedAmount,
        method: paymentMethod,
      });

      if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
        window.parent.postMessage(
          {
            type: 'paguei.payment.completed',
            transactionId: stampedRes.transactionId,
            externalReference: stampedRes.externalReference,
            method: stampedRes.method,
            status: stampedRes.status,
            amount: stampedRes.chargedAmount,
            entity: stampedRes.entity,
            referenceNumber: stampedRes.referenceNumber,
            eventDateTime: stampedRes.eventDateTime,
            timestamp: stampedRes.recordedAt,
          },
          '*',
        );
      }
    } catch {
      setError('Não deu para terminar agora. Confere os dados e tenta de novo.');
    } finally {
      setLoading(false);
    }
  };

  const payButtonLabel = useMemo(() => {
    const cleanCustom = ctaText?.trim();
    if (cleanCustom) {
      return `${cleanCustom} · ${formatKwanza(split.chargedAmount)}`;
    }
    if (method === 'reference') {
      return `Gerar Referência ATM (${formatKwanza(split.chargedAmount)})`;
    }
    return `Pagar ${formatKwanza(split.chargedAmount)} agora`;
  }, [ctaText, method, split.chargedAmount]);

  const methodGridClass = activeMethods.length === 1 ? 'grid-cols-1' : 'grid-cols-2';

  return (
    <div
      className={`min-h-screen flex items-center justify-center p-4 ${
        isDarkCard ? 'bg-[#0A0A0C] text-white' : 'bg-[#F0F9FF] text-[#0A0A0C]'
      }`}
    >
      <div
        className={`w-full max-w-md rounded-2xl border overflow-hidden shadow-xl ${
          isDarkCard
            ? 'bg-[#14161D] border-zinc-800 text-white'
            : 'bg-white border-[#BAE6FD] text-[#0A0A0C]'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#0A0A0C] text-white border-b border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {safeLogo && (
              <img
                src={safeLogo}
                alt={`Logótipo de ${merchantName}`}
                className="w-10 h-10 rounded-xl object-cover border border-zinc-700 shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="font-display text-base font-extrabold tracking-tight leading-none">
                PAGUEI<span className={palette.textAccent}>!</span>
              </div>
              <div className="text-xs font-bold text-zinc-200 truncate mt-1">{merchantName}</div>
              {merchantExpress && (
                <div className="font-mono text-[10px] text-[#7DD3FC] mt-0.5">
                  Express: {merchantExpress}
                </div>
              )}
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[11px] text-[#7DD3FC]">Total a pagar</div>
            <div className="font-mono text-xl font-extrabold text-white tabular-nums">
              {formatKwanza(split.chargedAmount)}
            </div>
            {customFeePercent > 0 && feePayer === 'customer' && (
              <div className={`font-mono text-[10px] ${palette.textAccent}`}>
                Inclui taxa da loja ({customFeePercent}%)
              </div>
            )}
          </div>
        </div>

        {/* Optional Custom Banner Image */}
        {safeBanner && (
          <div className="w-full aspect-[2/1] max-h-48 overflow-hidden bg-[#0A0A0C] border-b border-zinc-800">
            <img
              src={safeBanner}
              alt={productName}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        <div className="p-5 sm:p-6">
          <div
            className={`mb-4 px-3.5 py-3 rounded-xl border text-xs space-y-1 ${
              isDarkCard
                ? 'bg-[#0A0A0C] border-zinc-800 text-zinc-200'
                : 'bg-[#F0F9FF] border-[#BAE6FD] text-zinc-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-bold">{productName}</span>
              <span className={`font-mono text-[11px] font-bold shrink-0 ${palette.textAccent}`}>
                Kz
              </span>
            </div>
            {description && (
              <p className="text-[11px] text-zinc-400 leading-relaxed">{description}</p>
            )}
            <div className="text-[11px] text-zinc-400">
              Valor mínimo obrigatório de cobrança: <span className="font-mono font-semibold">2.500 Kz</span>
            </div>
          </div>

          {!result ? (
            <form onSubmit={handlePay} className="space-y-4">
              {allowCustomAmount && (
                <div>
                  <label htmlFor="emb-custom-amt" className="block text-xs font-semibold mb-1">
                    Quanto vais pagar? (Kz · Mínimo 2.500 Kz)
                  </label>
                  <input
                    id="emb-custom-amt"
                    type="text"
                    inputMode="numeric"
                    value={editableAmount}
                    onChange={(e) => {
                      setEditableAmount(e.target.value.replace(/\D/g, '').slice(0, 9));
                      if (error) setError('');
                    }}
                    className={`w-full min-h-[42px] px-3 py-2 text-sm font-mono font-bold rounded-xl border focus:outline-none focus:border-[#FF5A1F] ${
                      isBelowMinimum
                        ? 'border-rose-500 text-rose-400 bg-[#0A0A0C]'
                        : isDarkCard
                        ? 'bg-[#0A0A0C] border-zinc-700 text-white'
                        : 'bg-[#F0F9FF] border-zinc-300 text-[#0A0A0C]'
                    }`}
                  />
                  <p
                    className={`mt-1 text-[11px] ${
                      isBelowMinimum ? 'text-rose-400 font-semibold' : 'text-zinc-400'
                    }`}
                  >
                    {isBelowMinimum
                      ? 'O valor mínimo obrigatório para pagamento é 2.500 Kz.'
                      : 'Valor mínimo obrigatório: 2.500 Kz.'}
                  </p>
                </div>
              )}

              {!allowCustomAmount && isBelowMinimum && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs font-semibold text-rose-400 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Esta cobrança está abaixo do valor mínimo obrigatório de 2.500 Kz e não pode ser processada.
                  </span>
                </div>
              )}

              {/* Method Switcher */}
              {activeMethods.length > 1 && (
                <div className={`grid ${methodGridClass} gap-2`}>
                  {activeMethods.includes('mcx') && (
                    <button
                      type="button"
                      onClick={() => {
                        setMethod('mcx');
                        setError('');
                      }}
                      className={`min-h-[44px] px-2 py-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        method === 'mcx'
                          ? palette.activeTab
                          : isDarkCard
                          ? 'bg-[#0A0A0C] border-zinc-800 text-zinc-300 hover:border-[#7DD3FC]'
                          : 'bg-[#F0F9FF] border-zinc-200 text-zinc-700 hover:border-[#FF5A1F]'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Express</span>
                    </button>
                  )}

                  {activeMethods.includes('reference') && (
                    <button
                      type="button"
                      onClick={() => {
                        setMethod('reference');
                        setError('');
                      }}
                      className={`min-h-[44px] px-2 py-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        method === 'reference'
                          ? 'bg-[#7DD3FC] text-[#0A0A0C] border-[#7DD3FC]'
                          : isDarkCard
                          ? 'bg-[#0A0A0C] border-zinc-800 text-zinc-300 hover:border-[#7DD3FC]'
                          : 'bg-[#F0F9FF] border-zinc-200 text-zinc-700 hover:border-[#7DD3FC]'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Ref. ATM</span>
                    </button>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="emb-name" className="block text-xs font-semibold mb-1">
                  O teu nome
                </label>
                <input
                  id="emb-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Ex: Ana Paula"
                  className={`w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border focus:outline-none focus:border-[#FF5A1F] ${
                    isDarkCard
                      ? 'bg-[#0A0A0C] border-zinc-700 text-white'
                      : 'bg-[#F0F9FF] border-zinc-300 text-[#0A0A0C]'
                  }`}
                />
              </div>

              <div>
                <label htmlFor="emb-phone" className="block text-xs font-semibold mb-1">
                  {method === 'reference'
                    ? 'Teu telemóvel (Angola)'
                    : 'Teu número Multicaixa Express'}
                </label>
                <input
                  id="emb-phone"
                  type="tel"
                  maxLength={11}
                  required
                  value={phone}
                  onChange={(e) => {
                    setPhone(formatAngolanPhone(e.target.value));
                    if (error) setError('');
                  }}
                  placeholder="923 456 789"
                  className={`w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded-xl border focus:outline-none focus:border-[#FF5A1F] ${
                    isDarkCard
                      ? 'bg-[#0A0A0C] border-zinc-700 text-white'
                      : 'bg-[#F0F9FF] border-zinc-300 text-[#0A0A0C]'
                  }`}
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs font-semibold text-rose-400 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || isBelowMinimum}
                className={`w-full min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${palette.primaryBtn}`}
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>A enviar pedido...</span>
                  </>
                ) : (
                  <span>{payButtonLabel}</span>
                )}
              </button>

              <div className="pt-1 flex items-center justify-center gap-1.5 text-[11px] text-zinc-400">
                <Lock className="w-3.5 h-3.5 text-[#7DD3FC]" aria-hidden="true" />
                <span>Pagamento seguro PAGUEI! · Angola</span>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${palette.badgeBg}`}
                >
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-display text-base font-extrabold">
                    {result.status === 'confirmed'
                      ? 'Tudo pronto! Pagamento recebido'
                      : result.method === 'mcx'
                      ? 'Pedido enviado pro teu Express!'
                      : 'Referência ATM pronta!'}
                  </h2>
                  <p className="text-xs text-zinc-400">
                    {result.status === 'confirmed' && successMessage?.trim()
                      ? successMessage.trim()
                      : result.rawMessage}
                  </p>
                </div>
              </div>

              {result.method === 'reference' && result.referenceNumber && (
                <div className="p-4 rounded-xl bg-[#0A0A0C] border border-[#7DD3FC]/40 text-white space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400">Entidade</span>
                    <span className="font-mono font-bold text-[#7DD3FC]">{result.entity}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">Referência</span>
                    <button
                      type="button"
                      onClick={() => copyValue(result.referenceNumber!, 'ref')}
                      className="font-mono font-extrabold text-sm text-[#FF5A1F] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>{result.referenceNumber}</span>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  {copiedField === 'ref' && (
                    <div className="text-[11px] text-[#7DD3FC] text-right">Referência copiada!</div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400">Valor</span>
                    <span className="font-mono font-bold">{formatKwanza(result.chargedAmount)}</span>
                  </div>
                  {result.dueDate && (
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Validade</span>
                      <span className="font-mono">{result.dueDate}</span>
                    </div>
                  )}
                </div>
              )}

              <div
                className={`p-3.5 rounded-xl border text-xs space-y-1.5 font-mono ${
                  isDarkCard
                    ? 'bg-[#0A0A0C] border-zinc-800 text-zinc-300'
                    : 'bg-[#F0F9FF] border-[#BAE6FD] text-zinc-700'
                }`}
              >
                <div className="flex justify-between">
                  <span className="text-zinc-400">Comprovativo:</span>
                  <span>{result.transactionId}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Pedido:</span>
                  <span>{result.externalReference}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Data e Hora:</span>
                  <span>{result.eventDateTime || formatEventDateTime()}</span>
                </div>
              </div>

              {(result.status === 'pending' || result.status === 'open') && (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={checkingStatus}
                    onClick={() => void handleVerifyPaymentStatus()}
                    className={`w-full min-h-[42px] px-4 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ${palette.primaryBtn}`}
                  >
                    {checkingStatus ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{checkingStatus ? 'A conferir...' : 'Já paguei · Conferir agora'}</span>
                  </button>
                  {statusFeedback && (
                    <p className="text-[11px] text-center text-[#7DD3FC]">{statusFeedback}</p>
                  )}
                </div>
              )}

              {safeRedirect && (
                <a
                  href={safeRedirect}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`w-full min-h-[42px] px-4 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 ${palette.primaryBtn}`}
                >
                  <span>Continuar para a Loja</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )}

              {result.invoiceUrl && result.invoiceUrl.startsWith('https://') && (
                <a
                  href={result.invoiceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#7DD3FC] text-[#0A0A0C] text-xs font-extrabold flex items-center justify-center gap-1.5"
                >
                  <span>Abrir Recibo Oficial</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )}

              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setStatusFeedback('');
                }}
                className="w-full min-h-[40px] px-4 py-2 rounded-xl border border-zinc-700 text-xs font-semibold cursor-pointer hover:border-[#FF5A1F]"
              >
                Fazer outro pagamento
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
