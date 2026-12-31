import { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  Code2,
  Copy,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  LayoutTemplate,
  Percent,
  Plus,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { computeSplitAmounts, MIN_CHARGE_AMOUNT_AOA } from '../services/paymentGateway';
import { pagueiBackend } from '../services/pagueiBackend';
import type {
  CheckoutAccentColor,
  MerchantApiKey,
  MerchantProfile,
  PaymentGatewayConfig,
} from '../types/paguei';
import { buildCheckoutSubdomainUrl } from '../utils/appRouter';
import { formatEventDateTime, formatKwanza } from '../utils/formatters';
import { EmbeddedCheckoutView } from './EmbeddedCheckoutView';

interface MerchantDeveloperHubProps {
  profile: MerchantProfile;
  feePercent: number;
  gateway?: PaymentGatewayConfig;
  onUpdateProfile: (updated: MerchantProfile) => void;
  onNotify: (title: string, description?: string, variant?: 'success' | 'info') => void;
}

type IntegrationTab = 'iframe' | 'api' | 'mcp';

function isValidDomainInput(value: string): boolean {
  const cleaned = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return /^[a-z0-9.-]+(?::\d{2,5})?$/.test(cleaned) && cleaned.includes('.');
}

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const ACCENT_HEX: Record<CheckoutAccentColor, string> = {
  orange: '#FF5A1F',
  blue: '#0284C7',
  emerald: '#10B981',
  purple: '#8B5CF6',
};

const MCP_ACTIONS = [
  { id: 'create_payment_link', label: 'Criar link de pagamento na hora' },
  { id: 'charge_mcx_express', label: 'Mandar cobrança no Multicaixa Express' },
  { id: 'generate_atm_reference', label: 'Gerar referência ATM para o cliente' },
  { id: 'check_payment_status', label: 'Conferir se o cliente já pagou' },
] as const;

export function MerchantDeveloperHub({
  profile,
  feePercent,
  gateway,
  onUpdateProfile,
  onNotify,
}: MerchantDeveloperHubProps) {
  const [activeTab, setActiveTab] = useState<IntegrationTab>('iframe');

  // API Keys state
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyFee, setNewKeyFee] = useState(String(profile.customFeePercent ?? 0));
  const [newKeyFeePayer, setNewKeyFeePayer] = useState<'customer' | 'merchant'>(
    profile.feePayer ?? 'customer',
  );
  const [revealedKeyIds, setRevealedKeyIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [apiExampleLang, setApiExampleLang] = useState<'js' | 'curl'>('js');

  // Domains state
  const [newDomain, setNewDomain] = useState('');

  // iFrame & Embed configurator state
  const [embedProduct, setEmbedProduct] = useState('Produto da Minha Loja');
  const [embedAmount, setEmbedAmount] = useState('25000');
  const [embedTheme, setEmbedTheme] = useState<'black' | 'light'>('black');
  const [embedAccent, setEmbedAccent] = useState<CheckoutAccentColor>('orange');
  const [embedCta, setEmbedCta] = useState('Pagar Agora');
  const [embedHeight, setEmbedHeight] = useState<'540' | '600' | '660'>('600');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [checkoutToken, setCheckoutToken] = useState('');
  const [checkoutTokenStatus, setCheckoutTokenStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [checkoutTokenError, setCheckoutTokenError] = useState('');

  // MCP configurator state
  const [mcpActions, setMcpActions] = useState<string[]>([
    'create_payment_link',
    'charge_mcx_express',
    'generate_atm_reference',
    'check_payment_status',
  ]);

  const apiKeys: MerchantApiKey[] = useMemo(() => {
    if (profile.apiKeys && profile.apiKeys.length > 0) return profile.apiKeys;
    return [
      {
        id: 'key-primary',
        name: 'Chave Principal da Loja',
        key: profile.apiKeyPreview,
        active: true,
        environment: 'production',
        customFeePercent: profile.customFeePercent ?? 0,
        feePayer: profile.feePayer ?? 'customer',
        requestsCount: 24,
        createdAt: formatEventDateTime(),
      },
    ];
  }, [profile.apiKeys, profile.apiKeyPreview, profile.customFeePercent, profile.feePayer]);

  const authorizedDomains = useMemo(() => {
    if (profile.authorizedDomains && profile.authorizedDomains.length > 0) {
      return profile.authorizedDomains;
    }
    const host = typeof window !== 'undefined' ? window.location.host : 'minhaloja.ao';
    return [host, 'paguei.ao'];
  }, [profile.authorizedDomains]);

  const prodOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://paguei.ao';
  const activePrimaryKeyObj = apiKeys.find((k) => k.active) ?? apiKeys[0];
  const activeApiKey = activePrimaryKeyObj?.key ?? profile.apiKeyPreview;
  const activeCustomFee = activePrimaryKeyObj?.customFeePercent ?? profile.customFeePercent ?? 0;
  const activeFeePayer = activePrimaryKeyObj?.feePayer ?? profile.feePayer ?? 'customer';
  const safeAmount = Math.max(500, Number(embedAmount.replace(/\D/g, '')) || 25000);

  const liveSplit = useMemo(
    () => computeSplitAmounts(safeAmount, feePercent, activeCustomFee, activeFeePayer),
    [safeAmount, feePercent, activeCustomFee, activeFeePayer],
  );

  // The server signs the merchant, product, price and allowed methods. Refresh automatically when configuration changes.
  useEffect(() => {
    let active = true;
    setCheckoutToken('');
    setCheckoutTokenError('');
    if (safeAmount < MIN_CHARGE_AMOUNT_AOA || embedProduct.trim().length < 2) {
      setCheckoutTokenStatus('error');
      setCheckoutTokenError('Indique um produto e um preço mínimo de 2.500 Kz.');
      return () => { active = false; };
    }
    setCheckoutTokenStatus('loading');
    const timer = window.setTimeout(() => {
      void pagueiBackend.links.createPublicCheckoutToken({
        productName: embedProduct.trim(),
        amountAoa: safeAmount,
        allowCustomAmount: false,
        customFeePercent: activeCustomFee,
        feePayer: activeFeePayer,
        enabledMethods: ['mcx', 'reference'],
        ttlDays: 365,
      }).then((result) => {
        if (!active) return;
        setCheckoutToken(result.token);
        setCheckoutTokenStatus('ready');
      }).catch((error) => {
        if (!active) return;
        setCheckoutTokenStatus('error');
        setCheckoutTokenError(error instanceof Error ? error.message : 'Não foi possível criar o checkout seguro.');
      });
    }, 500);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [embedProduct, safeAmount, activeCustomFee, activeFeePayer]);

  const checkoutPageUrl = useMemo(() => {
    if (!checkoutToken) return '';
    const params = new URLSearchParams({
      merchant: profile.businessName,
      checkout_token: checkoutToken,
      product: embedProduct.trim() || 'Pagamento Online',
      amount: String(safeAmount),
      theme: embedTheme,
      accent: embedAccent,
      ...(embedCta.trim() ? { cta: embedCta.trim() } : {}),
      ...(activeCustomFee > 0 ? { customFee: String(activeCustomFee), feePayer: activeFeePayer } : {}),
    });
    return buildCheckoutSubdomainUrl(embedProduct.trim() || profile.businessName, params.toString());
  }, [
    checkoutToken,
    profile.businessName,
    embedProduct,
    safeAmount,
    embedTheme,
    embedAccent,
    embedCta,
    activeCustomFee,
    activeFeePayer,
  ]);

  const iframeHtml = useMemo(() => {
    const safeSrc = escapeHtmlAttr(checkoutPageUrl);
    const safeTitle = escapeHtmlAttr(`Pagamento ${profile.businessName}`);
    return safeSrc ? `<iframe src="${safeSrc}" title="${safeTitle}" width="100%" height="${embedHeight}" style="border:0;border-radius:16px;max-width:460px;overflow:hidden;" allow="payment"></iframe>` : '<!-- O checkout seguro está a ser preparado no Paguei. -->';
  }, [checkoutPageUrl, profile.businessName, embedHeight]);

  const embedButtonHtml = useMemo(() => {
    const safeHref = escapeHtmlAttr(checkoutPageUrl);
    const safeText = escapeHtmlAttr(embedCta.trim() || 'Pagar com PAGUEI!');
    const bg = ACCENT_HEX[embedAccent] ?? '#FF5A1F';
    const textColor = embedAccent === 'blue' || embedAccent === 'purple' ? '#FFFFFF' : '#0A0A0C';
    return safeHref ? `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;justify-content:center;padding:12px 22px;border-radius:12px;background:${bg};color:${textColor};font-family:sans-serif;font-weight:800;font-size:14px;text-decoration:none;">${safeText} (${formatKwanza(liveSplit.chargedAmount)})</a>` : '<!-- O checkout seguro está a ser preparado no Paguei. -->';
  }, [checkoutPageUrl, embedCta, embedAccent, liveSplit.chargedAmount]);

  const jsApiExample = useMemo(
    () => `fetch('${prodOrigin}/api/v1/charges', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-api-key': '${activeApiKey}'
  },
  body: JSON.stringify({
    merchantId: '${profile.merchantId}',
    method: 'mcx',
    amount: ${safeAmount},
    phone: '923456789',
    customerName: 'Cliente da Loja',
    productName: '${embedProduct.trim() || 'Encomenda'}'
  })
})
  .then(r => r.json())
  .then(console.log);`,
    [activeApiKey, profile.merchantId, safeAmount, embedProduct],
  );

  const curlApiExample = useMemo(
    () => `curl -X POST ${prodOrigin}/api/v1/charges \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${activeApiKey}" \\
  -d '{
    "merchantId": "${profile.merchantId}",
    "method": "mcx",
    "amount": ${safeAmount},
    "phone": "923456789",
    "productName": "${embedProduct.trim() || 'Encomenda'}"
  }'`,
    [activeApiKey, profile.merchantId, safeAmount, embedProduct],
  );

  const mcpServerUrl = `${prodOrigin}/api/mcp?merchantId=${encodeURIComponent(profile.merchantId)}`;

  const mcpJsonConfig = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            paguei: {
              url: mcpServerUrl,
              headers: {
                'x-api-key': activeApiKey,
              },
              merchantId: profile.merchantId,
              storeName: profile.businessName,
              allowedTools: mcpActions,
            },
          },
        },
        null,
        2,
      ),
    [mcpServerUrl, activeApiKey, profile.merchantId, profile.businessName, mcpActions],
  );

  const copyText = (text: string, id: string, label: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    onNotify(`${label} copiado!`, undefined, 'info');
    setTimeout(() => setCopiedId(null), 1500);
  };

  const toggleMcpAction = (id: string) => {
    setMcpActions((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev;
        return prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const handleCreateKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (apiKeys.length >= 10) {
      onNotify('Limite atingido', 'Podes ter até 10 chaves ativas na tua conta.', 'info');
      return;
    }
    const cleanName = newKeyName.trim() || `Loja Online #${apiKeys.length + 1}`;
    const parsedFee = Math.max(0, Math.min(25, Number(newKeyFee) || 0));
    const token = `pg_live_ao_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36).slice(-4)}`;
    const nextKey: MerchantApiKey = {
      id: `key-${Date.now()}`,
      name: cleanName,
      key: token,
      active: true,
      environment: 'production',
      customFeePercent: parsedFee,
      feePayer: newKeyFeePayer,
      requestsCount: 0,
      createdAt: formatEventDateTime(),
    };

    const nextList = [nextKey, ...apiKeys];
    onUpdateProfile({
      ...profile,
      customFeePercent: parsedFee,
      feePayer: newKeyFeePayer,
      apiKeys: nextList,
      apiKeyPreview: nextList.find((k) => k.active)?.key ?? token,
      updatedAt: nextKey.createdAt,
    });
    setNewKeyName('');
    setRevealedKeyIds((prev) => [...prev, nextKey.id]);
    onNotify('Chave criada!', `${cleanName} pronta para usar na tua API ou MCP.`, 'success');
  };

  const handleUpdateKeyFee = (
    keyId: string,
    nextFee: number,
    nextPayer?: 'customer' | 'merchant',
  ) => {
    const clamped = Math.max(0, Math.min(25, Number(nextFee) || 0));
    const nextList = apiKeys.map((k) =>
      k.id === keyId
        ? { ...k, customFeePercent: clamped, feePayer: nextPayer ?? k.feePayer }
        : k,
    );
    const primary = nextList.find((k) => k.active) ?? nextList[0];
    onUpdateProfile({
      ...profile,
      customFeePercent: primary?.customFeePercent ?? clamped,
      feePayer: primary?.feePayer ?? profile.feePayer,
      apiKeys: nextList,
      updatedAt: formatEventDateTime(),
    });
  };

  const handleToggleKey = (keyId: string) => {
    const nextList = apiKeys.map((k) => (k.id === keyId ? { ...k, active: !k.active } : k));
    onUpdateProfile({
      ...profile,
      apiKeys: nextList,
      apiKeyPreview: nextList.find((k) => k.active)?.key ?? profile.apiKeyPreview,
      updatedAt: formatEventDateTime(),
    });
  };

  const handleDeleteKey = (keyId: string) => {
    if (apiKeys.length <= 1) {
      onNotify('Precisas de 1 chave', 'Mantém pelo menos uma chave ativa na conta.', 'info');
      return;
    }
    const nextList = apiKeys.filter((k) => k.id !== keyId);
    onUpdateProfile({
      ...profile,
      apiKeys: nextList,
      apiKeyPreview: nextList[0]?.key ?? profile.apiKeyPreview,
      updatedAt: formatEventDateTime(),
    });
    onNotify('Chave apagada', 'Essa chave já não funciona.', 'info');
  };

  const handleAddDomain = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newDomain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!isValidDomainInput(cleaned)) {
      onNotify('Site inválido', 'Escreve o endereço do teu site (ex: minhaloja.ao).', 'info');
      return;
    }
    if (authorizedDomains.includes(cleaned)) {
      setNewDomain('');
      return;
    }
    onUpdateProfile({
      ...profile,
      authorizedDomains: [...authorizedDomains, cleaned],
      updatedAt: formatEventDateTime(),
    });
    setNewDomain('');
    onNotify('Site autorizado!', `${cleaned} já pode abrir o teu checkout.`, 'success');
  };

  const handleRemoveDomain = (domain: string) => {
    if (authorizedDomains.length <= 1) return;
    onUpdateProfile({
      ...profile,
      authorizedDomains: authorizedDomains.filter((d) => d !== domain),
      updatedAt: formatEventDateTime(),
    });
  };

  const tabs: { id: IntegrationTab; label: string; desc: string; icon: typeof Code2 }[] = [
    {
      id: 'iframe',
      label: 'iFrame & Embed',
      desc: 'Colocar no teu site',
      icon: LayoutTemplate,
    },
    {
      id: 'api',
      label: 'API da Loja',
      desc: 'Chaves e código pronto',
      icon: Terminal,
    },
    {
      id: 'mcp',
      label: 'Vender com IA (MCP)',
      desc: 'Claude, ChatGPT e bots',
      icon: Bot,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Clean 3-Tab Switcher — Organized & Never Stacked */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`p-3.5 rounded-2xl border text-left flex items-center gap-3 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#0A0A0C] border-[#FF5A1F] text-white'
                  : 'bg-white dark:bg-[#14161D] border-slate-200 dark:border-slate-800 text-[#0A0A0C] dark:text-white hover:border-[#FF5A1F]/60'
              }`}
            >
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  active
                    ? 'bg-[#FF5A1F] text-[#0A0A0C]'
                    : 'bg-[#F0F9FF] dark:bg-[#0E1015] text-[#FF5A1F]'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold truncate">{tab.label}</div>
                <div
                  className={`text-[11px] truncate ${
                    active ? 'text-zinc-300' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {tab.desc}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          TAB 1: IFRAME & EMBED (COLOCAR NO SITE + SITES AUTORIZADOS)
      ===================================================================== */}
      {activeTab === 'iframe' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Customize Checkout Box */}
          <div className="lg:col-span-6 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-4">
            <div>
              <h2 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
                Monta a Caixa de Pagamento (iFrame &amp; Embed)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Escolhe o produto, o preço e a cor. Depois copia o código e cola no teu site, WordPress, Wix ou loja online.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="emb-cfg-prod" className="block text-xs font-semibold mb-1">
                  Nome do produto
                </label>
                <input
                  id="emb-cfg-prod"
                  type="text"
                  value={embedProduct}
                  onChange={(e) => setEmbedProduct(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
              <div>
                <label htmlFor="emb-cfg-amt" className="block text-xs font-semibold mb-1">
                  Preço (Kz)
                </label>
                <input
                  id="emb-cfg-amt"
                  type="text"
                  inputMode="numeric"
                  value={embedAmount}
                  onChange={(e) => setEmbedAmount(e.target.value.replace(/\D/g, '').slice(0, 9))}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono font-bold bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="emb-cfg-cta" className="block text-xs font-semibold mb-1">
                  Texto do botão
                </label>
                <input
                  id="emb-cfg-cta"
                  type="text"
                  maxLength={32}
                  value={embedCta}
                  onChange={(e) => setEmbedCta(e.target.value)}
                  placeholder="Ex: Comprar Agora"
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>

              <div>
                <label htmlFor="emb-cfg-height" className="block text-xs font-semibold mb-1">
                  Tamanho da caixa (iFrame)
                </label>
                <select
                  id="emb-cfg-height"
                  value={embedHeight}
                  onChange={(e) => setEmbedHeight(e.target.value as '540' | '600' | '660')}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                >
                  <option value="540">Compacto (540px)</option>
                  <option value="600">Normal (600px)</option>
                  <option value="660">Grande (660px)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Fundo do Checkout
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'black', label: 'Escuro' },
                      { id: 'light', label: 'Claro' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setEmbedTheme(t.id)}
                      className={`min-h-[30px] px-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        embedTheme === t.id
                          ? 'bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] border-transparent'
                          : 'bg-white dark:bg-[#14161D] border-slate-200 dark:border-slate-700'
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
                      onClick={() => setEmbedAccent(c.id)}
                      className={`w-7 h-7 rounded-lg flex items-center justify-center border-2 cursor-pointer ${
                        embedAccent === c.id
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

            {/* Live Money Breakdown */}
            <div className="p-3.5 rounded-xl bg-[#0A0A0C] text-white text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-zinc-400">O cliente paga</span>
                <span className="font-mono font-bold">{formatKwanza(liveSplit.chargedAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Taxa do sistema ({feePercent}%)</span>
                <span className="font-mono text-[#FF5A1F]">
                  -{formatKwanza(liveSplit.systemFeeAmount)}
                </span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-zinc-800">
                <span className="font-bold text-[#7DD3FC]">Cai direto no teu banco</span>
                <span className="font-mono text-sm font-extrabold text-[#7DD3FC]">
                  {formatKwanza(liveSplit.merchantNetAmount)}
                </span>
              </div>
            </div>

            {/* Authorized Domains */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0A0A0C] dark:text-white">
                <Globe className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#7DD3FC]" aria-hidden="true" />
                <span>Teus Sites Autorizados</span>
              </div>
              <form onSubmit={handleAddDomain} className="flex gap-2">
                <input
                  type="text"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  placeholder="ex: minhaloja.ao"
                  className="flex-1 min-h-[34px] px-3 py-1 text-xs bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl"
                />
                <button
                  type="submit"
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-[#0A0A0C] dark:bg-[#7DD3FC] text-white dark:text-[#0A0A0C] text-xs font-bold cursor-pointer"
                >
                  Adicionar
                </button>
              </form>
              <div className="flex flex-wrap gap-1.5">
                {authorizedDomains.map((dom) => (
                  <span
                    key={dom}
                    className="px-2.5 py-1 rounded-lg bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 text-[11px] font-medium inline-flex items-center gap-1.5"
                  >
                    <span>{dom}</span>
                    {authorizedDomains.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveDomain(dom)}
                        aria-label={`Remover site ${dom}`}
                        className="text-zinc-400 hover:text-rose-500 cursor-pointer"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Ready-to-Copy Snippets & Preview */}
          <div className="lg:col-span-6 p-5 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold text-[#7DD3FC]">Pronto para colar</div>
                <h3 className="font-display text-base font-extrabold">
                  Copia e cola no teu site
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Testar Checkout</span>
              </button>
            </div>

            <div className={`p-3 rounded-xl border text-[11px] ${checkoutTokenStatus === 'ready' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200'}`}>
              {checkoutTokenStatus === 'loading' ? 'A gerar automaticamente a ligação segura do checkout…' : checkoutTokenStatus === 'ready' ? 'Checkout seguro activo. O comerciante e o preço são validados no servidor.' : checkoutTokenError || 'Não foi possível preparar o checkout seguro.'}
            </div>

            {/* 1. Direct Link */}
            <div className="p-3.5 rounded-xl bg-[#14161D] border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white">1. Link Direto de Pagamento</span>
                <button
                  type="button"
                  disabled={!checkoutPageUrl}
                onClick={() => copyText(checkoutPageUrl, 'page-link', 'Link de pagamento')}
                  className="min-h-[28px] px-2.5 py-1 rounded-lg bg-[#7DD3FC] text-[#0A0A0C] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === 'page-link' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>Copiar Link</span>
                </button>
              </div>
              <div className="font-mono text-[11px] text-zinc-400 truncate">{checkoutPageUrl}</div>
            </div>

            {/* 2. iFrame Code */}
            <div className="p-3.5 rounded-xl bg-[#14161D] border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white">2. Código iFrame (Checkout dentro do site)</span>
                <button
                  type="button"
                  disabled={!checkoutToken}
                onClick={() => copyText(iframeHtml, 'box-iframe', 'Código iFrame')}
                  className="min-h-[28px] px-2.5 py-1 rounded-lg bg-[#FF5A1F] text-[#0A0A0C] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === 'box-iframe' ? <Check className="w-3 h-3" /> : <Code2 className="w-3 h-3" />}
                  <span>Copiar iFrame</span>
                </button>
              </div>
              <pre className="p-2.5 rounded-lg bg-[#0A0A0C] border border-zinc-800 font-mono text-[10px] text-zinc-300 overflow-x-auto paguei-scroll whitespace-pre-wrap break-all">
                {iframeHtml}
              </pre>
            </div>

            {/* 3. Embed HTML Button */}
            <div className="p-3.5 rounded-xl bg-[#14161D] border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white">3. Botão Embed HTML (Abrir ao clicar)</span>
                <button
                  type="button"
                  disabled={!checkoutToken}
                onClick={() => copyText(embedButtonHtml, 'box-btn', 'Botão Embed HTML')}
                  className="min-h-[28px] px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === 'box-btn' ? <Check className="w-3 h-3 text-[#7DD3FC]" /> : <Copy className="w-3 h-3" />}
                  <span>Copiar Botão</span>
                </button>
              </div>
              <pre className="p-2.5 rounded-lg bg-[#0A0A0C] border border-zinc-800 font-mono text-[10px] text-zinc-300 overflow-x-auto paguei-scroll whitespace-pre-wrap break-all">
                {embedButtonHtml}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: API DA LOJA (CHAVES + EXEMPLOS PRONTOS)
      ===================================================================== */}
      {activeTab === 'api' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: API Keys Manager */}
          <div className="lg:col-span-7 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-4">
            <div>
              <h2 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
                Tuas Chaves de API ({apiKeys.length}/10)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Usa estas chaves para ligar a tua loja, app ou sistema próprio ao PAGUEI! e receber direto no teu banco.
              </p>
            </div>

            <form
              onSubmit={handleCreateKey}
              className="p-3.5 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 space-y-2.5"
            >
              <input
                type="text"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="Nome da chave (ex: Meu Site ou App Android)"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white dark:bg-[#14161D] border border-slate-300 dark:border-slate-700 rounded-xl"
              />

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <div className="sm:col-span-4">
                  <label htmlFor="api-custom-fee" className="block text-[11px] font-semibold mb-1">
                    Tua Taxa Extra (%)
                  </label>
                  <div className="relative">
                    <input
                      id="api-custom-fee"
                      type="number"
                      step="0.5"
                      min="0"
                      max="25"
                      value={newKeyFee}
                      onChange={(e) => setNewKeyFee(e.target.value)}
                      className="w-full min-h-[36px] pl-3 pr-7 py-1 text-xs font-mono font-bold bg-white dark:bg-[#14161D] border border-slate-300 dark:border-slate-700 rounded-xl"
                    />
                    <Percent className="w-3.5 h-3.5 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  </div>
                </div>

                <div className="sm:col-span-5">
                  <label htmlFor="api-fee-payer" className="block text-[11px] font-semibold mb-1">
                    Quem paga a taxa extra?
                  </label>
                  <select
                    id="api-fee-payer"
                    value={newKeyFeePayer}
                    onChange={(e) => setNewKeyFeePayer(e.target.value as 'customer' | 'merchant')}
                    className="w-full min-h-[36px] px-2.5 py-1 text-xs font-semibold bg-white dark:bg-[#14161D] border border-slate-300 dark:border-slate-700 rounded-xl"
                  >
                    <option value="customer">Cliente paga por fora</option>
                    <option value="merchant">Já está no preço</option>
                  </select>
                </div>

                <button
                  type="submit"
                  className="sm:col-span-3 min-h-[36px] px-3 py-1.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Criar Chave</span>
                </button>
              </div>
            </form>

            <div className="space-y-2 lg:max-h-[260px] overflow-y-auto paguei-scroll pr-1">
              {apiKeys.map((item) => {
                const revealed = revealedKeyIds.includes(item.id);
                const masked = `${item.key.slice(0, 12)}••••••••••`;
                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <KeyRound className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" aria-hidden="true" />
                          <span className="text-xs font-bold truncate">{item.name}</span>
                          <span className="text-[10px] font-bold text-[#0284C7] dark:text-[#7DD3FC]">
                            Ativa
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                          {revealed ? item.key : masked}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400 mt-0.5">
                          Criada em {item.createdAt}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedKeyIds((prev) =>
                              prev.includes(item.id)
                                ? prev.filter((id) => id !== item.id)
                                : [...prev, item.id],
                            )
                          }
                          aria-label={revealed ? 'Esconder chave' : 'Ver chave'}
                          className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                        >
                          {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText(item.key, item.id, item.name)}
                          className="min-h-[30px] px-2.5 py-1 rounded-lg bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedId === item.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>Copiar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleKey(item.id)}
                          className="min-h-[30px] px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold cursor-pointer"
                        >
                          {item.active ? 'Pausar' : 'Ativar'}
                        </button>
                        {apiKeys.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteKey(item.id)}
                            aria-label={`Apagar ${item.name}`}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400">Taxa extra nesta chave:</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="25"
                          aria-label={`Taxa extra ${item.name}`}
                          value={item.customFeePercent}
                          onChange={(e) => handleUpdateKeyFee(item.id, Number(e.target.value))}
                          className="w-14 min-h-[26px] px-1.5 py-0.5 rounded-lg font-mono font-bold bg-white dark:bg-[#14161D] border border-slate-300 dark:border-slate-700 text-right"
                        />
                        <span className="font-mono font-bold text-[#D9440D] dark:text-[#FF5A1F]">%</span>
                        <select
                          value={item.feePayer}
                          onChange={(e) =>
                            handleUpdateKeyFee(
                              item.id,
                              item.customFeePercent,
                              e.target.value as 'customer' | 'merchant',
                            )
                          }
                          aria-label={`Quem paga taxa ${item.name}`}
                          className="min-h-[26px] px-2 py-0.5 rounded-lg bg-white dark:bg-[#14161D] border border-slate-300 dark:border-slate-700 font-semibold"
                        >
                          <option value="customer">Cliente paga</option>
                          <option value="merchant">No preço</option>
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Ready-to-use API Examples */}
          <div className="lg:col-span-5 p-5 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold text-[#7DD3FC]">API Pronta a Usar</div>
                <h3 className="font-display text-base font-extrabold">Criar cobrança por código</h3>
              </div>
              <div className="inline-flex p-0.5 rounded-lg bg-[#14161D] border border-zinc-800">
                <button
                  type="button"
                  onClick={() => setApiExampleLang('js')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                    apiExampleLang === 'js' ? 'bg-[#FF5A1F] text-[#0A0A0C]' : 'text-zinc-300'
                  }`}
                >
                  JavaScript
                </button>
                <button
                  type="button"
                  onClick={() => setApiExampleLang('curl')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                    apiExampleLang === 'curl' ? 'bg-[#FF5A1F] text-[#0A0A0C]' : 'text-zinc-300'
                  }`}
                >
                  cURL
                </button>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#14161D] border border-zinc-800 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Endereço da API:</span>
                <button
                  type="button"
                  onClick={() => copyText(`${prodOrigin}/api/v1/charges`, 'api-url', 'Endereço da API')}
                  className="text-[11px] font-bold text-[#7DD3FC] inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === 'api-url' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>Copiar</span>
                </button>
              </div>
              <div className="font-mono text-[11px] text-white break-all">
                POST {prodOrigin}/api/v1/charges
              </div>
              <div className="text-[11px] text-zinc-400">
                ID da tua loja: <span className="font-mono text-[#FF5A1F]">{profile.merchantId}</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-300">Exemplo já com a tua chave</span>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      apiExampleLang === 'js' ? jsApiExample : curlApiExample,
                      'api-code',
                      'Exemplo de código API',
                    )
                  }
                  className="min-h-[28px] px-2.5 py-1 rounded-lg bg-[#FF5A1F] text-[#0A0A0C] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === 'api-code' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>Copiar Código</span>
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-[#14161D] border border-zinc-800 font-mono text-[10px] text-zinc-200 overflow-x-auto paguei-scroll leading-relaxed">
                {apiExampleLang === 'js' ? jsApiExample : curlApiExample}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3: VENDER COM IA (MCP — CLAUDE, CHATGPT, CURSOR, AGENTES)
      ===================================================================== */}
      {activeTab === 'mcp' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Friendly MCP Setup & Permissions */}
          <div className="lg:col-span-6 p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#0A0A0C] text-[#FF5A1F] flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
                  Vende automaticamente com IA (MCP)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Liga a tua loja ao Claude, ChatGPT, Cursor ou ao teu assistente de WhatsApp para cobrar clientes sozinho.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0A0A0C] dark:text-white">
                  Link do Servidor MCP da Tua Loja
                </span>
                <button
                  type="button"
                  onClick={() => copyText(mcpServerUrl, 'mcp-url', 'Link MCP')}
                  className="min-h-[28px] px-2.5 py-1 rounded-lg bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === 'mcp-url' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>Copiar Link</span>
                </button>
              </div>
              <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 break-all">
                {mcpServerUrl}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-[#0A0A0C] dark:text-white">
                O que deixas a IA fazer pela tua loja?
              </div>
              <div className="space-y-1.5">
                {MCP_ACTIONS.map((action) => {
                  const checked = mcpActions.includes(action.id);
                  return (
                    <label
                      key={action.id}
                      className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#F0F9FF] dark:bg-[#0E1015] border border-slate-200 dark:border-slate-800 text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMcpAction(action.id)}
                        className="accent-[#FF5A1F] w-4 h-4 cursor-pointer"
                      />
                      <span className="font-semibold text-[#0A0A0C] dark:text-slate-200">
                        {action.label}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-bold">Como ligar em 3 passos simples:</div>
              <p>1. Copia a configuração MCP ao lado.</p>
              <p>2. Cola nas definições de MCP do teu assistente (Claude, Cursor ou ChatGPT).</p>
              <p>3. Pede à IA: &quot;Cria um link de 15 000 Kz para o cliente&quot; — o dinheiro cai direto no teu IBAN.</p>
            </div>
          </div>

          {/* Right: Ready-to-paste MCP JSON */}
          <div className="lg:col-span-6 p-5 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold text-[#7DD3FC]">Configuração Pronta</div>
                <h3 className="font-display text-base font-extrabold">Ficheiro MCP (JSON)</h3>
              </div>
              <button
                type="button"
                onClick={() => copyText(mcpJsonConfig, 'mcp-json', 'Configuração MCP')}
                className="min-h-[34px] px-3.5 py-1.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedId === 'mcp-json' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>Copiar JSON</span>
              </button>
            </div>

            <pre className="p-3.5 rounded-xl bg-[#14161D] border border-zinc-800 font-mono text-[11px] text-zinc-200 overflow-x-auto paguei-scroll leading-relaxed">
              {mcpJsonConfig}
            </pre>

            <div className="text-[11px] text-zinc-400">
              Todas as vendas feitas pela IA vão direto para o teu IBAN cadastrado ({100 - feePercent}% para ti · {feePercent}% taxa total).
            </div>
          </div>
        </div>
      )}

      {/* Live Checkout Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A0A0C]/80 backdrop-blur-sm">
          <div className="relative w-full max-w-lg rounded-2xl overflow-hidden border border-zinc-700 bg-[#0A0A0C]">
            <div className="px-4 py-3 bg-[#14161D] border-b border-zinc-800 flex items-center justify-between gap-2 text-xs text-white">
              <span className="font-bold truncate">Pré-visualizar Checkout · {profile.businessName}</span>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                aria-label="Fechar janela de pagamento"
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="max-h-[82vh] overflow-y-auto paguei-scroll">
              <EmbeddedCheckoutView
                merchantName={profile.businessName}
                merchantId={profile.merchantId}
                publicCheckoutToken={checkoutToken || undefined}
                productName={embedProduct || 'Produto da Minha Loja'}
                amount={safeAmount}
                customFeePercent={activeCustomFee}
                feePayer={activeFeePayer}
                theme={embedTheme}
                accentColor={embedAccent}
                ctaText={embedCta}
                logoUrl={profile.avatarUrl}
                feePercent={feePercent}
                gateway={gateway}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
