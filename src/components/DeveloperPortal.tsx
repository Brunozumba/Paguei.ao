import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  CreditCard,
  ExternalLink,
  FlaskConical,
  KeyRound,
  Layers,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  ScrollText,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Unplug,
  Webhook,
} from 'lucide-react';
import {
  pagueiApi,
  type DeveloperOverviewData,
  type HealthData,
} from '../services/pagueiApiClient';

export interface DeveloperPortalProps {
  merchantName: string;
  merchantEmail: string;
  merchantSlug?: string;
  onOpenPublicDocs?: (section?: string) => void;
  onNotify?: (message: string) => void;
}

type DevSectionId =
  | 'overview'
  | 'api-keys'
  | 'api-rest'
  | 'webhooks'
  | 'checkout'
  | 'payment-links'
  | 'connect'
  | 'oauth'
  | 'mcp'
  | 'integrations'
  | 'sdk'
  | 'logs'
  | 'sandbox'
  | 'security';

const DEV_SECTIONS: Array<{ id: DevSectionId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: '1. Visão geral', icon: Activity },
  { id: 'api-keys', label: '2. API Keys', icon: KeyRound },
  { id: 'api-rest', label: '3. API REST', icon: Terminal },
  { id: 'webhooks', label: '4. Webhooks', icon: Webhook },
  { id: 'checkout', label: '5. Checkout', icon: CreditCard },
  { id: 'payment-links', label: '6. Links de pagamento', icon: Link2 },
  { id: 'connect', label: '7. Paguei! Connect', icon: Sparkles },
  { id: 'oauth', label: '8. OAuth', icon: Unplug },
  { id: 'mcp', label: '9. MCP', icon: Bot },
  { id: 'integrations', label: '10. Integrações', icon: Layers },
  { id: 'sdk', label: '11. SDK e exemplos', icon: Code2 },
  { id: 'logs', label: '12. Logs e eventos', icon: ScrollText },
  { id: 'sandbox', label: '13. Testes e Sandbox', icon: FlaskConical },
  { id: 'security', label: '14. Segurança', icon: ShieldCheck },
];

const METHOD_EXPLANATIONS: Record<
  string,
  {
    title: string;
    whatIs: string;
    purpose: string;
    whenToUse: string;
    howToConfig: string;
    howToTest: string;
    commonErrors: string;
    goLive: string;
  }
> = {
  'api-rest': {
    title: 'API REST PAGUEI! (v1)',
    whatIs: 'Uma interface HTTP JSON direta para criar cobranças, reembolsos e consultar transacções a partir do teu servidor.',
    purpose: 'Automatizar pagamentos em lojas, ERPs, apps móveis e sistemas SaaS sem depender de passos manuais.',
    whenToUse: 'Quando tens backend próprio (Node.js, PHP, Python, Go) e queres controlo total sobre o fluxo de cobrança.',
    howToConfig: 'Gera uma Secret Key em API Keys e envia-a no header Authorization: Bearer sk_test_... junto com Idempotency-Key.',
    howToTest: 'Usa a chave sk_test_... contra POST /api/v1/payments no separador Testes e Sandbox.',
    commonErrors: '401 (chave errada ou revogada), 403 (usar sk_live_ antes da aprovação), 409 (reutilizar Idempotency-Key com dados diferentes).',
    goLive: 'Depois da conta aprovada pelo admin, gera a chave sk_live_..., troca a variável no servidor e valida o webhook de produção.',
  },
  webhooks: {
    title: 'Webhooks PAGUEI!',
    whatIs: 'Notificações HTTP POST enviadas pelo servidor PAGUEI! sempre que um pagamento muda de estado.',
    purpose: 'Confirmar encomendas automaticamente com base na resposta real do servidor, nunca no browser do cliente.',
    whenToUse: 'Em todas as integrações de produção — obrigatório para confirmar Multicaixa Express e Referências ATM.',
    howToConfig: 'Regista um URL HTTPS público, escolhe os eventos e guarda o signing secret (whsec_...) no teu backend.',
    howToTest: 'Clica em "Enviar teste" no teu endpoint ou faz um pagamento Sandbox e consulta o histórico de entregas.',
    commonErrors: 'Usar URL http:// ou localhost (bloqueado por SSRF), devolver timeout (>6s), ou comparar assinatura sobre JSON re-serializado.',
    goLive: 'Cria um endpoint em ambiente live, valida o header X-Paguei-Signature (HMAC-SHA256) e responde 200 rapidamente.',
  },
  checkout: {
    title: 'Checkout PAGUEI! & Embed',
    whatIs: 'Página de pagamento pronta criada via API (POST /api/v1/checkouts) ou incorporada por iframe.',
    purpose: 'Cobrar clientes sem precisar desenhar formulários de pagamento do zero.',
    whenToUse: 'Quando queres rapidez e segurança com Redirect ou iFrame numa landing page ou loja.',
    howToConfig: 'Chama POST /api/v1/checkouts no backend ou gera o código iframe nesta página.',
    howToTest: 'Cria um checkout em ambiente test e abre o link gerado para simular o pagamento.',
    commonErrors: 'Montante abaixo de 2.500 AOA (mínimo obrigatório) ou confiar no URL de retorno sem validar o webhook payment.succeeded.',
    goLive: 'Muda o ambiente para live após aprovação da conta e escuta o webhook checkout.completed.',
  },
  'payment-links': {
    title: 'Links de Pagamento',
    whatIs: 'Links diretos com subdomínio próprio (ex: https://produto.paguei.ao) criados sem código ou via API.',
    purpose: 'Vender pelo WhatsApp, Instagram, e-mail ou fatura em menos de 10 segundos.',
    whenToUse: 'Quando não precisas de site nem integração complexa.',
    howToConfig: 'Define nome do produto, valor em AOA e cria o link abaixo ou via POST /api/v1/payment-links.',
    howToTest: 'Cria um link em Sandbox, copia o endereço e abre numa nova aba.',
    commonErrors: 'Esquecer de preencher o IBAN no perfil antes de ativar produção.',
    goLive: 'Os links criados em produção passam automaticamente a aceitar pagamentos reais assim que a conta for aprovada.',
  },
  oauth: {
    title: 'Paguei! Connect (OAuth 2.0 + PKCE)',
    whatIs: 'Protocolo seguro para outras plataformas e apps ligarem-se à conta PAGUEI! do comerciante sem partilhar senhas.',
    purpose: 'Permitir que marketplaces, ERPs e plataformas de lojas peçam permissões granulares ao comerciante.',
    whenToUse: 'Quando constróis uma app de terceiros ou integras vários comerciantes numa plataforma.',
    howToConfig: 'Regista uma aplicação OAuth com redirect_uri HTTPS exacto (sem wildcards) e usa code_challenge S256 (PKCE).',
    howToTest: 'Usa /oauth/authorize -> /oauth/token -> /oauth/userinfo em ambiente de desenvolvimento.',
    commonErrors: 'redirect_uri diferente do registado, falta de state anti-CSRF, ou reutilização de refresh_token já rodado.',
    goLive: 'Revê os scopes mínimos necessários e mantém a rotação segura de refresh_token no backend.',
  },
  mcp: {
    title: 'MCP (Model Context Protocol)',
    whatIs: 'Endpoint autenticado (/api/mcp) que permite a agentes de IA (Claude, Cursor, assistentes internos) operar ferramentas PAGUEI!.',
    purpose: 'Consultar pagamentos, criar links e ver relatórios por linguagem natural com controlo total de permissões.',
    whenToUse: 'Quando queres ligar o teu assistente de IA ou backoffice inteligente aos dados reais da tua loja.',
    howToConfig: 'Configura o servidor MCP com Authorization: Bearer sk_test_... (chave com permissão mcp:execute).',
    howToTest: 'Chama GET /api/mcp ou envia um pedido JSON-RPC tools/list autenticado.',
    commonErrors: 'Enviar chamada sem API Key ou tentar refund sem permissão explícita payments:refund.',
    goLive: 'Cria uma API Key dedicada apenas para MCP com permissões mínimas (ex: payments:read e payment_links:create).',
  },
};

function ExplanationAccordion({ topicKey }: { topicKey: keyof typeof METHOD_EXPLANATIONS }) {
  const info = METHOD_EXPLANATIONS[topicKey];
  if (!info) return null;
  return (
    <div className="bg-neutral-950/90 border border-neutral-800 rounded-2xl p-5 space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold text-orange-400 uppercase tracking-wider">
        <BookOpen className="w-4 h-4" />
        Guia simples — {info.title}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-neutral-300">
        <div className="p-3 rounded-xl bg-neutral-900/70 border border-neutral-800/80">
          <div className="font-semibold text-white mb-1">O que é</div>
          <p className="text-neutral-400 leading-relaxed">{info.whatIs}</p>
        </div>
        <div className="p-3 rounded-xl bg-neutral-900/70 border border-neutral-800/80">
          <div className="font-semibold text-white mb-1">Para que serve</div>
          <p className="text-neutral-400 leading-relaxed">{info.purpose}</p>
        </div>
        <div className="p-3 rounded-xl bg-neutral-900/70 border border-neutral-800/80">
          <div className="font-semibold text-white mb-1">Quando utilizar</div>
          <p className="text-neutral-400 leading-relaxed">{info.whenToUse}</p>
        </div>
        <div className="p-3 rounded-xl bg-neutral-900/70 border border-neutral-800/80">
          <div className="font-semibold text-white mb-1">Como configurar & testar</div>
          <p className="text-neutral-400 leading-relaxed">{info.howToConfig} {info.howToTest}</p>
        </div>
        <div className="p-3 rounded-xl bg-neutral-900/70 border border-neutral-800/80">
          <div className="font-semibold text-amber-300 mb-1">Erros comuns</div>
          <p className="text-neutral-400 leading-relaxed">{info.commonErrors}</p>
        </div>
        <div className="p-3 rounded-xl bg-neutral-900/70 border border-neutral-800/80">
          <div className="font-semibold text-emerald-400 mb-1">Como passar para produção</div>
          <p className="text-neutral-400 leading-relaxed">{info.goLive}</p>
        </div>
      </div>
    </div>
  );
}

export const DeveloperPortal: React.FC<DeveloperPortalProps> = ({
  merchantName,
  merchantEmail,
  onOpenPublicDocs,
  onNotify,
}) => {
  const [section, setSection] = useState<DevSectionId>('overview');
  const [overview, setOverview] = useState<DeveloperOverviewData | null>(null);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsBackendSession, setNeedsBackendSession] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // One-time revealed secrets (shown ONCE on creation / rotation / provisioning)
  const [oneTimeSecret, setOneTimeSecret] = useState<{ label: string; value: string } | null>(null);

  // Backend Session Provisioning form (if user came from legacy local login)
  const [authMode, setAuthMode] = useState<'provision' | 'login'>('provision');
  const [authEmail, setAuthEmail] = useState(merchantEmail || '');
  const [authPassword, setAuthPassword] = useState('');
  const [authBusiness, setAuthBusiness] = useState(merchantName || 'Minha Loja');
  const [authBusy, setAuthBusy] = useState(false);

  // Create API Key form
  const [newKeyName, setNewKeyName] = useState('Chave Backend');
  const [newKeyEnv, setNewKeyEnv] = useState<'test' | 'live'>('test');
  const [newKeyPerms, setNewKeyPerms] = useState<string[]>([
    'payments:create',
    'payments:read',
    'checkouts:create',
    'payment_links:create',
    'transactions:read',
    'webhooks:manage',
    'mcp:execute',
  ]);

  // Webhook form
  const [whLabel, setWhLabel] = useState('Webhook Principal');
  const [whUrl, setWhUrl] = useState('https://minhaloja.ao/api/paguei-webhook');
  const [whEnv, setWhEnv] = useState<'test' | 'live'>('test');
  const [whEvents, setWhEvents] = useState<string[]>([
    'payment.succeeded',
    'payment.failed',
    'payment.refunded',
  ]);

  // Checkout & Payment Link forms
  const [chkProduct, setChkProduct] = useState('Plano Pro Mensal');
  const [chkAmount, setChkAmount] = useState(15000);
  const [createdCheckoutUrl, setCreatedCheckoutUrl] = useState<string | null>(null);
  const [linkProduct, setLinkProduct] = useState('Consultoria Express');
  const [linkAmount, setLinkAmount] = useState(25000);
  const [paymentLinks, setPaymentLinks] = useState<
    Array<{ id: string; slug: string; url: string; productName: string; amountAoa: number; environment: string }>
  >([]);

  // OAuth Client form
  const [oauthName, setOauthName] = useState('Minha App Parceira');
  const [oauthRedirectUri, setOauthRedirectUri] = useState('https://app.minhaloja.ao/oauth/callback');

  // Sandbox tester state
  const [sbxAmount, setSbxAmount] = useState(12500);
  const [sbxPhone, setSbxPhone] = useState('923456789');
  const [sbxProduct, setSbxProduct] = useState('Teste Sandbox PAGUEI!');
  const [sbxMethod, setSbxMethod] = useState<'mcx_express' | 'bank_reference'>('mcx_express');
  const [sbxResult, setSbxResult] = useState<Record<string, unknown> | null>(null);
  const [sbxLastPaymentId, setSbxLastPaymentId] = useState<string | null>(null);

  // Code language tab
  const [codeLang, setCodeLang] = useState<'js' | 'php' | 'curl'>('js');

  const notify = (msg: string) => {
    onNotify?.(msg);
  };

  const copyText = (id: string, value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedId(id);
    notify('Copiado para a área de transferência.');
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [h, ov] = await Promise.all([
        pagueiApi.getHealth(),
        pagueiApi.getDeveloperOverview(),
      ]);
      setHealth(h);
      setOverview(ov);
      setNeedsBackendSession(false);
      const linksRes = await pagueiApi.listPaymentLinks().catch(() => ({ items: [] }));
      setPaymentLinks(linksRes.items);
    } catch {
      const h = await pagueiApi.getHealth().catch(() => null);
      setHealth(h);
      setNeedsBackendSession(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleBackendProvisionOrLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setErrorMsg(null);
    try {
      if (authMode === 'login') {
        await pagueiApi.login({ email: authEmail, password: authPassword });
        notify('Sessão Developer iniciada.');
        await loadData();
      } else {
        const reg = await pagueiApi.register({
          fullName: merchantName || authBusiness || 'Comerciante PAGUEI!',
          businessName: authBusiness || merchantName || 'Minha Loja',
          email: authEmail,
          password: authPassword,
        });
        if (reg.verificationToken) {
          const prov = await pagueiApi.verifyEmail({
            token: reg.verificationToken,
            businessName: authBusiness || merchantName,
          });
          setOneTimeSecret({
            label: `Secret Key Sandbox criada automaticamente (${prov.developerSetup.apiKey.publicKey})`,
            value: prov.developerSetup.oneTimeSecretKey,
          });
          notify('Conta verificada! Ambiente Sandbox e API Key criados automaticamente.');
          await loadData();
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível ligar ao backend Developer.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await pagueiApi.createApiKey({
        name: newKeyName,
        environment: newKeyEnv,
        permissions: newKeyPerms,
      });
      setOneTimeSecret({
        label: `Nova Secret Key (${res.key.environment.toUpperCase()}) — guarda agora, só aparece esta vez!`,
        value: res.oneTimeSecretKey,
      });
      notify('Nova API Key criada com sucesso.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar chave API.');
    }
  };

  const handleRotateKey = async (keyId: string) => {
    setErrorMsg(null);
    try {
      const res = await pagueiApi.rotateApiKey(keyId);
      setOneTimeSecret({
        label: 'Chave rodada com sucesso — copia a nova Secret Key agora!',
        value: res.oneTimeSecretKey,
      });
      notify('Chave rodada e anterior desativada.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao rodar chave.');
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    setErrorMsg(null);
    try {
      await pagueiApi.revokeApiKey(keyId);
      notify('API Key revogada.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao revogar chave.');
    }
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await pagueiApi.createWebhook({
        label: whLabel,
        url: whUrl,
        environment: whEnv,
        events: whEvents,
      });
      setOneTimeSecret({
        label: 'Webhook Signing Secret (whsec_...) — guarda no servidor para validar HMAC-SHA256',
        value: res.oneTimeSigningSecret,
      });
      notify('Endpoint de webhook registado.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar webhook.');
    }
  };

  const handleTestWebhook = async (id: string) => {
    setErrorMsg(null);
    try {
      const res = await pagueiApi.testWebhook(id);
      notify(`Teste webhook: ${res.delivery.status} (HTTP ${res.delivery.httpStatus ?? 'erro'})`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao testar webhook.');
    }
  };

  const handleCreateCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await pagueiApi.createCheckout({
        productName: chkProduct,
        amountAoa: chkAmount,
        environment: 'test',
      });
      setCreatedCheckoutUrl(res.checkout.checkoutUrl);
      notify('Sessão de checkout criada.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar checkout.');
    }
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await pagueiApi.createPaymentLink({
        productName: linkProduct,
        amountAoa: linkAmount,
        environment: 'test',
      });
      notify(`Link criado: ${res.paymentLink.url}`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar link.');
    }
  };

  const handleCreateOAuthClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await pagueiApi.createOAuthClient({
        name: oauthName,
        redirectUris: [oauthRedirectUri.trim()],
      });
      notify(`App OAuth criada (${res.client.clientId}).`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar aplicação OAuth.');
    }
  };

  const handleRunSandboxPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await pagueiApi.createSandboxPayment({
        amountAoa: sbxAmount,
        customerPhone: sbxPhone,
        productName: sbxProduct,
        methodCode: sbxMethod,
      });
      setSbxResult(res as unknown as Record<string, unknown>);
      setSbxLastPaymentId(res.payment.id);
      notify(`Pagamento Sandbox ${res.payment.status.toUpperCase()} (${res.payment.reference})`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro no pagamento Sandbox.');
    }
  };

  const handleRefundLastSandbox = async () => {
    if (!sbxLastPaymentId) return;
    setErrorMsg(null);
    try {
      const res = await pagueiApi.refundPayment(sbxLastPaymentId, 'Teste de reembolso Sandbox');
      setSbxResult(res as unknown as Record<string, unknown>);
      notify('Reembolso Sandbox processado com sucesso.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao reembolsar.');
    }
  };

  const handleAddIntegration = async (type: string, label: string) => {
    setErrorMsg(null);
    try {
      await pagueiApi.createIntegration({ type, name: label, environment: 'test' });
      notify(`Integração '${label}' adicionada.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao adicionar integração.');
    }
  };

  const activeKey = overview?.apiKeys.find((k) => k.status === 'active') ?? overview?.apiKeys[0];
  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://paguei.ao';

  const codeExamples = {
    js: `// Criar pagamento via API REST PAGUEI! (Node.js / TypeScript)
const resp = await fetch('${originUrl}/api/v1/payments', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer sk_test_sua_chave_secreta',
    'Content-Type': 'application/json',
    'Idempotency-Key': 'pedido_2026_001'
  },
  body: JSON.stringify({
    amountAoa: 15000,
    methodCode: 'mcx_express',
    productName: 'Plano Pro',
    customerPhone: '923456789'
  })
});
const { data } = await resp.json();
console.log(data.payment.id, data.payment.status);`,
    php: `<?php
// Criar pagamento via API REST PAGUEI! (PHP cURL)
$ch = curl_init('${originUrl}/api/v1/payments');
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => [
    'Authorization: Bearer sk_test_sua_chave_secreta',
    'Content-Type: application/json',
    'Idempotency-Key: pedido_2026_001'
  ],
  CURLOPT_POSTFIELDS => json_encode([
    'amountAoa' => 15000,
    'methodCode' => 'mcx_express',
    'productName' => 'Plano Pro',
    'customerPhone' => '923456789'
  ])
]);
$response = json_decode(curl_exec($ch), true);
print_r($response['data']['payment']);`,
    curl: `curl -X POST "${originUrl}/api/v1/payments" \\
  -H "Authorization: Bearer sk_test_sua_chave_secreta" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: pedido_2026_001" \\
  -d '{
    "amountAoa": 15000,
    "methodCode": "mcx_express",
    "productName": "Plano Pro",
    "customerPhone": "923456789"
  }'`,
  };

  const webhookVerifySnippet = `import crypto from 'node:crypto';

export function verifyPagueiWebhook(secret: string, rawBody: string, timestamp: string, signatureHeader: string) {
  const expected = crypto
    .createHmac('sha256', secret)
    .update(\`\${timestamp}.\${rawBody}\`)
    .digest('hex');
  const received = signatureHeader.replace(/^sha256=/, '');
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(received, 'hex'));
}`;

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        paguei: {
          url: `${originUrl}/api/mcp`,
          headers: {
            Authorization: 'Bearer sk_test_sua_chave_secreta',
          },
        },
      },
    },
    null,
    2,
  );

  // If no backend session cookie yet, show quick activation/login card to provision real Sandbox keys
  if (!loading && needsBackendSession) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="bg-neutral-950 border border-neutral-800 rounded-3xl p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-widest text-orange-400">
                DESENVOLVEDOR / API E INTEGRAÇÕES
              </span>
              <h2 className="text-2xl font-bold text-white mt-1">
                Ativar Área de Programador & Sandbox Automático
              </h2>
              <p className="text-sm text-neutral-400 mt-1">
                Liga a tua conta ao backend próprio do PAGUEI! para gerar automaticamente o workspace de
                comerciante, ambiente Sandbox e a tua primeira API Key criptográfica (pk_test_ / sk_test_).
              </p>
            </div>
            {onOpenPublicDocs && (
              <button
                type="button"
                onClick={() => onOpenPublicDocs('quickstart')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs font-semibold text-neutral-200 hover:border-orange-500/50 transition"
              >
                <BookOpen className="w-4 h-4 text-orange-400" />
                Ver Documentação Pública
              </button>
            )}
          </div>

          <div className="flex gap-2 p-1 rounded-xl bg-neutral-900 border border-neutral-800 w-fit">
            <button
              type="button"
              onClick={() => setAuthMode('provision')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition ${
                authMode === 'provision'
                  ? 'bg-orange-500 text-black'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              Criar & Provisionar API Automática
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('login')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition ${
                authMode === 'login'
                  ? 'bg-orange-500 text-black'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              Já tenho sessão Developer
            </button>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleBackendProvisionOrLogin} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {authMode === 'provision' && (
              <div className="sm:col-span-2">
                <label className="block text-xs text-neutral-400 mb-1.5">Nome da loja / projeto</label>
                <input
                  type="text"
                  required
                  value={authBusiness}
                  onChange={(e) => setAuthBusiness(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-sm text-white focus:border-orange-500 outline-none"
                />
              </div>
            )}
            <div>
              <label className="block text-xs text-neutral-400 mb-1.5">E-mail da conta</label>
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="dev@minhaloja.ao"
                className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-sm text-white focus:border-orange-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-400 mb-1.5">Palavra-passe (mín. 8 caracteres)</label>
              <input
                type="password"
                required
                minLength={8}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-sm text-white focus:border-orange-500 outline-none"
              />
            </div>
            <div className="sm:col-span-2 flex items-center justify-between gap-3 pt-2">
              <div className="text-xs text-neutral-500">
                Armazenamento atual do servidor:{' '}
                <span className="text-neutral-300 font-mono">
                  {health?.storageMode === 'neon-postgres'
                    ? 'Neon PostgreSQL'
                    : 'Modo Local Dev (configure DATABASE_URL para Neon)'}
                </span>
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-black font-bold text-sm transition disabled:opacity-50"
              >
                {authBusy
                  ? 'A provisionar...'
                  : authMode === 'provision'
                  ? 'Confirmar e Gerar API Key Sandbox'
                  : 'Entrar na Área Developer'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-neutral-950 border border-neutral-800 rounded-3xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-orange-400">
            <Terminal className="w-4 h-4" />
            DESENVOLVEDOR / API E INTEGRAÇÕES
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white mt-1">
            {overview?.merchant.businessName || merchantName} — Portal Técnico
          </h2>
          <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-semibold">
              Sandbox: Ativo
            </span>
            <span
              className={`px-2.5 py-1 rounded-lg border font-semibold ${
                overview?.merchant.livePaymentsEnabled
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
              }`}
            >
              Produção:{' '}
              {overview?.merchant.livePaymentsEnabled
                ? 'Aprovada (Live)'
                : `Pendente (${overview?.merchant.approvalStatus || 'pending_review'})`}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-neutral-900 text-neutral-400 border border-neutral-800 font-mono">
              BD: {health?.storageMode === 'neon-postgres' ? 'Neon PostgreSQL' : 'Local Dev'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs font-semibold text-neutral-200 hover:border-neutral-600 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          {onOpenPublicDocs && (
            <button
              type="button"
              onClick={() => onOpenPublicDocs('quickstart')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-black text-xs font-bold transition"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Documentação Pública
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* One-time Secret Key Display Banner */}
      {oneTimeSecret && (
        <div className="bg-orange-500/10 border border-orange-500/50 rounded-2xl p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-orange-300">
              <Lock className="w-4 h-4 shrink-0" />
              {oneTimeSecret.label}
            </div>
            <button
              type="button"
              onClick={() => setOneTimeSecret(null)}
              className="text-xs text-neutral-400 hover:text-white"
            >
              Já guardei (fechar)
            </button>
          </div>
          <p className="text-xs text-neutral-300">
            Por segurança, o PAGUEI! guarda apenas o hash criptográfico desta chave secreta. Esta é a
            única vez que o valor completo é exibido.
          </p>
          <div className="flex items-center gap-2 bg-black/80 border border-orange-500/30 rounded-xl p-3">
            <code className="text-xs font-mono text-orange-300 break-all flex-1">
              {oneTimeSecret.value}
            </code>
            <button
              type="button"
              onClick={() => copyText('onetime', oneTimeSecret.value)}
              className="px-3 py-1.5 rounded-lg bg-orange-500 text-black text-xs font-bold shrink-0 inline-flex items-center gap-1.5"
            >
              {copiedId === 'onetime' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copiar agora
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {errorMsg}
        </div>
      )}

      {/* 14-Section Layout: Sidebar + Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <aside className="lg:col-span-3 bg-neutral-950 border border-neutral-800 rounded-2xl p-2.5 space-y-1">
          {DEV_SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-left transition ${
                  active
                    ? 'bg-orange-500 text-black'
                    : 'text-neutral-300 hover:bg-neutral-900 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </aside>

        <div className="lg:col-span-9 space-y-5 min-w-0">
          {/* 1. VISÃO GERAL */}
          {section === 'overview' && overview && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-4">
                  <div className="text-[11px] text-neutral-400">Pedidos API realizados</div>
                  <div className="text-2xl font-bold text-white mt-1">{overview.stats.totalApiRequests}</div>
                </div>
                <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-4">
                  <div className="text-[11px] text-neutral-400">Taxa de sucesso</div>
                  <div className="text-2xl font-bold text-emerald-400 mt-1">{overview.stats.successRate}%</div>
                </div>
                <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-4">
                  <div className="text-[11px] text-neutral-400">API Keys ativas</div>
                  <div className="text-2xl font-bold text-orange-400 mt-1">{overview.stats.activeKeysCount}</div>
                </div>
                <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-4">
                  <div className="text-[11px] text-neutral-400">Erros recentes</div>
                  <div className="text-2xl font-bold text-amber-300 mt-1">{overview.stats.recentErrorsCount}</div>
                </div>
              </div>

              {/* Active Key Summary Card */}
              <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-white">Credencial Principal</h3>
                    <p className="text-xs text-neutral-400">
                      Secret Keys são guardadas apenas em hash seguro e mascaradas após a criação.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSection('api-keys')}
                      className="px-3 py-1.5 rounded-xl bg-orange-500 text-black text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Gerar nova chave
                    </button>
                    {activeKey && activeKey.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeKey(activeKey.id)}
                        className="px-3 py-1.5 rounded-xl bg-red-500/15 text-red-300 border border-red-500/30 text-xs font-semibold"
                      >
                        Revogar
                      </button>
                    )}
                  </div>
                </div>

                {activeKey ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 space-y-1.5">
                      <div className="text-neutral-400">Public Key ({activeKey.environment})</div>
                      <div className="flex items-center gap-2">
                        <code className="font-mono text-white truncate flex-1">{activeKey.publicKey}</code>
                        <button
                          type="button"
                          onClick={() => copyText('pub', activeKey.publicKey)}
                          className="p-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200"
                        >
                          {copiedId === 'pub' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 space-y-1.5">
                      <div className="text-neutral-400">Secret Key (mascarada)</div>
                      <code className="font-mono text-orange-300 block">{activeKey.secretKeyMasked}</code>
                    </div>
                    <div className="text-neutral-400">
                      Criada em: <span className="text-neutral-200">{activeKey.createdAtLabel}</span>
                    </div>
                    <div className="text-neutral-400">
                      Última utilização:{' '}
                      <span className="text-neutral-200">
                        {activeKey.lastUsedAt ? new Date(activeKey.lastUsedAt).toLocaleString('pt-PT') : 'Ainda sem chamadas'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-neutral-400">Nenhuma API Key ativa. Crie uma no separador API Keys.</p>
                )}
              </div>

              {/* Recent Webhook Events & Errors */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-3">
                  <h4 className="text-sm font-bold text-white">Últimos eventos webhook</h4>
                  {overview.recentWebhookEvents.length === 0 ? (
                    <p className="text-xs text-neutral-500">Ainda sem eventos emitidos. Teste um pagamento no Sandbox.</p>
                  ) : (
                    <div className="space-y-2">
                      {overview.recentWebhookEvents.slice(0, 5).map((ev) => (
                        <div key={ev.id} className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between text-xs">
                          <span className="font-mono text-orange-300">{ev.eventType}</span>
                          <span className="text-neutral-500">{new Date(ev.createdAt).toLocaleTimeString('pt-PT')}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-3">
                  <h4 className="text-sm font-bold text-white">Erros recentes</h4>
                  {overview.recentErrors.length === 0 ? (
                    <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      Sem erros recentes registados.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {overview.recentErrors.slice(0, 5).map((er) => (
                        <div key={er.id} className="p-2.5 rounded-xl bg-red-500/5 border border-red-500/20 text-xs">
                          <div className="font-mono text-red-300">{er.reference}</div>
                          <div className="text-neutral-400">{er.reason}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. API KEYS */}
          {section === 'api-keys' && overview && (
            <div className="space-y-5">
              <form onSubmit={handleCreateKey} className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-4">
                <h3 className="text-base font-bold text-white">Criar nova API Key</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-neutral-400 mb-1">Nome da chave</label>
                    <input
                      type="text"
                      required
                      value={newKeyName}
                      onChange={(e) => setNewKeyName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-neutral-400 mb-1">Ambiente</label>
                    <select
                      value={newKeyEnv}
                      onChange={(e) => setNewKeyEnv(e.target.value as 'test' | 'live')}
                      className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                    >
                      <option value="test">Sandbox / Teste (pk_test_ / sk_test_)</option>
                      <option value="live" disabled={!overview.merchant.livePaymentsEnabled}>
                        Produção (pk_live_ / sk_live_){!overview.merchant.livePaymentsEnabled ? ' — Requer aprovação' : ''}
                      </option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-neutral-400 mb-2">Permissões da chave</label>
                  <div className="flex flex-wrap gap-2">
                    {overview.catalogs.apiKeyPermissions.map((perm) => {
                      const checked = newKeyPerms.includes(perm);
                      return (
                        <button
                          key={perm}
                          type="button"
                          onClick={() =>
                            setNewKeyPerms((prev) =>
                              prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm],
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition ${
                            checked
                              ? 'bg-orange-500/20 border-orange-500 text-orange-300'
                              : 'bg-neutral-900 border-neutral-800 text-neutral-400'
                          }`}
                        >
                          {perm}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-black text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Gerar Chave no Backend
                </button>
              </form>

              <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-3">
                <h3 className="text-base font-bold text-white">Chaves existentes ({overview.apiKeys.length})</h3>
                <div className="space-y-3">
                  {overview.apiKeys.map((k) => (
                    <div
                      key={k.id}
                      className="p-4 rounded-2xl bg-neutral-900/70 border border-neutral-800 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-white">{k.name}</span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-neutral-800 text-orange-300">
                            {k.environment}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                              k.status === 'active'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-red-500/15 text-red-400'
                            }`}
                          >
                            {k.status}
                          </span>
                        </div>
                        {k.status === 'active' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleRotateKey(k.id)}
                              className="px-3 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs text-white font-semibold"
                            >
                              Rodar chave
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRevokeKey(k.id)}
                              className="px-3 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-xs text-red-300 font-semibold"
                            >
                              Revogar
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                        <div className="text-neutral-300">Public: {k.publicKey}</div>
                        <div className="text-orange-300">Secret: {k.secretKeyMasked}</div>
                      </div>
                      <div className="flex flex-wrap gap-4 text-[11px] text-neutral-400">
                        <span>Criada: {k.createdAtLabel}</span>
                        <span>Pedidos: {k.requestsCount}</span>
                        <span>Permissões: {k.permissions.length}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 3. API REST */}
          {section === 'api-rest' && (
            <div className="space-y-5">
              <ExplanationAccordion topicKey="api-rest" />
              <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-white">Endpoints REST v1</h3>
                  <div className="flex gap-1.5">
                    {(['js', 'php', 'curl'] as const).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => setCodeLang(l)}
                        className={`px-3 py-1 rounded-lg text-xs font-bold uppercase ${
                          codeLang === l ? 'bg-orange-500 text-black' : 'bg-neutral-900 text-neutral-400'
                        }`}
                      >
                        {l === 'js' ? 'JS / TS' : l.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="relative">
                  <pre className="p-4 rounded-xl bg-black border border-neutral-800 text-xs font-mono text-emerald-300 overflow-x-auto">
                    {codeExamples[codeLang]}
                  </pre>
                  <button
                    type="button"
                    onClick={() => copyText('rest_code', codeExamples[codeLang])}
                    className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-700 text-xs text-white inline-flex items-center gap-1"
                  >
                    {copiedId === 'rest_code' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    Copiar
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono text-neutral-300">
                  <div className="p-2.5 rounded-lg bg-neutral-900">POST /api/v1/payments</div>
                  <div className="p-2.5 rounded-lg bg-neutral-900">GET /api/v1/payments/:id</div>
                  <div className="p-2.5 rounded-lg bg-neutral-900">POST /api/v1/payments/:id/refund</div>
                  <div className="p-2.5 rounded-lg bg-neutral-900">POST /api/v1/checkouts</div>
                  <div className="p-2.5 rounded-lg bg-neutral-900">POST /api/v1/payment-links</div>
                  <div className="p-2.5 rounded-lg bg-neutral-900">GET /api/v1/transactions</div>
                </div>
              </div>
            </div>
          )}

          {/* 4. WEBHOOKS */}
          {section === 'webhooks' && overview && (
            <div className="space-y-5">
              <ExplanationAccordion topicKey="webhooks" />
              <form onSubmit={handleCreateWebhook} className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-4">
                <h3 className="text-base font-bold text-white">Novo Endpoint Webhook</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    value={whLabel}
                    onChange={(e) => setWhLabel(e.target.value)}
                    placeholder="Nome do endpoint"
                    className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                  />
                  <input
                    type="url"
                    required
                    value={whUrl}
                    onChange={(e) => setWhUrl(e.target.value)}
                    placeholder="https://teusite.ao/webhook"
                    className="sm:col-span-2 px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {overview.catalogs.webhookEvents.map((ev) => {
                    const selected = whEvents.includes(ev);
                    return (
                      <button
                        key={ev}
                        type="button"
                        onClick={() =>
                          setWhEvents((prev) =>
                            prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev],
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border ${
                          selected
                            ? 'bg-orange-500/20 border-orange-500 text-orange-300'
                            : 'bg-neutral-900 border-neutral-800 text-neutral-400'
                        }`}
                      >
                        {ev}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-3">
                  <select
                    value={whEnv}
                    onChange={(e) => setWhEnv(e.target.value as 'test' | 'live')}
                    className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                  >
                    <option value="test">Sandbox (test)</option>
                    <option value="live" disabled={!overview.merchant.livePaymentsEnabled}>
                      Produção (live)
                    </option>
                  </select>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-orange-500 text-black text-xs font-bold"
                  >
                    Adicionar Webhook
                  </button>
                </div>
              </form>

              <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-3">
                <h3 className="text-base font-bold text-white">Endpoints configurados ({overview.webhooks.length})</h3>
                {overview.webhooks.map((ep) => (
                  <div key={ep.id} className="p-4 rounded-xl bg-neutral-900 border border-neutral-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-white">{ep.label}</div>
                        <div className="text-xs font-mono text-orange-300">{ep.url}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleTestWebhook(ep.id)}
                          className="px-3 py-1.5 rounded-lg bg-neutral-800 text-xs text-white inline-flex items-center gap-1"
                        >
                          <Send className="w-3.5 h-3.5 text-orange-400" />
                          Enviar teste
                        </button>
                        <button
                          type="button"
                          onClick={() => void pagueiApi.deleteWebhook(ep.id).then(loadData)}
                          className="p-1.5 rounded-lg bg-red-500/15 text-red-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-[11px] font-mono text-neutral-400">
                      Secret: {ep.secretPreview} · Eventos: {ep.events.join(', ')}
                    </div>
                  </div>
                ))}

                <div className="pt-2">
                  <div className="text-xs font-bold text-white mb-2">Verificação HMAC-SHA256 no teu servidor</div>
                  <pre className="p-3.5 rounded-xl bg-black border border-neutral-800 text-[11px] font-mono text-emerald-300 overflow-x-auto">
                    {webhookVerifySnippet}
                  </pre>
                </div>
              </div>
            </div>
          )}

          {/* 5. CHECKOUT */}
          {section === 'checkout' && (
            <div className="space-y-5">
              <ExplanationAccordion topicKey="checkout" />
              <form onSubmit={handleCreateCheckout} className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-4">
                <h3 className="text-base font-bold text-white">Gerar Sessão de Checkout (API + iFrame)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={chkProduct}
                    onChange={(e) => setChkProduct(e.target.value)}
                    placeholder="Produto"
                    className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                  />
                  <input
                    type="number"
                    min={2500}
                    required
                    value={chkAmount}
                    onChange={(e) => setChkAmount(Number(e.target.value))}
                    placeholder="Mínimo 2.500 Kz"
                    className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                  />
                </div>
                <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-black text-xs font-bold">
                  Criar Checkout via API
                </button>
                {createdCheckoutUrl && (
                  <div className="space-y-2 pt-2">
                    <div className="text-xs text-emerald-400 font-semibold">URL do Checkout:</div>
                    <code className="block p-3 rounded-xl bg-black border border-neutral-800 text-xs text-orange-300 break-all">
                      {createdCheckoutUrl}
                    </code>
                    <div className="text-xs text-neutral-400 font-semibold">Código iFrame pronto:</div>
                    <pre className="p-3 rounded-xl bg-black border border-neutral-800 text-xs text-emerald-300 overflow-x-auto">
                      {`<iframe src="${createdCheckoutUrl}" width="100%" height="640" style="border:0;border-radius:16px;" allow="payment"></iframe>`}
                    </pre>
                  </div>
                )}
              </form>
            </div>
          )}

          {/* 6. LINKS DE PAGAMENTO */}
          {section === 'payment-links' && (
            <div className="space-y-5">
              <ExplanationAccordion topicKey="payment-links" />
              <form onSubmit={handleCreateLink} className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-4">
                <h3 className="text-base font-bold text-white">Criar Link de Pagamento via API</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={linkProduct}
                    onChange={(e) => setLinkProduct(e.target.value)}
                    placeholder="Nome do produto ou serviço"
                    className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                  />
                  <input
                    type="number"
                    min={2500}
                    required
                    value={linkAmount}
                    onChange={(e) => setLinkAmount(Number(e.target.value))}
                    placeholder="Mínimo 2.500 Kz"
                    className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                  />
                </div>
                <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-black text-xs font-bold">
                  Gerar Link Subdomínio
                </button>
              </form>
              <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-2.5">
                <h4 className="text-sm font-bold text-white">Links criados ({paymentLinks.length})</h4>
                {paymentLinks.map((pl) => (
                  <div key={pl.id} className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold text-white">{pl.productName} · {pl.amountAoa.toLocaleString('pt-AO')} Kz</div>
                      <div className="font-mono text-orange-300">{pl.url}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(pl.id, pl.url)}
                      className="px-2.5 py-1.5 rounded-lg bg-neutral-800 text-white"
                    >
                      Copiar
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 7. PAGUEI! CONNECT */}
          {section === 'connect' && (
            <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-6 space-y-4">
              <h3 className="text-lg font-bold text-white">Paguei! Connect — Plataforma para Marketplaces e SaaS</h3>
              <p className="text-xs text-neutral-300 leading-relaxed">
                O Paguei! Connect permite que plataformas de e-commerce, aplicativos de entregas, escolas e
                softwares de faturação liguem contas de comerciantes com consentimento explícito via OAuth 2.0 + PKCE.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-4 rounded-xl bg-neutral-900 border border-neutral-800">
                  <div className="font-bold text-orange-400 mb-1">1. Autorização Segura</div>
                  <p className="text-neutral-400">O comerciante aprova apenas os scopes necessários em /oauth/authorize sem nunca partilhar a senha.</p>
                </div>
                <div className="p-4 rounded-xl bg-neutral-900 border border-neutral-800">
                  <div className="font-bold text-orange-400 mb-1">2. Tokens com Rotação</div>
                  <p className="text-neutral-400">Access tokens expiram em 15 minutos e refresh tokens detetam reutilização automaticamente.</p>
                </div>
                <div className="p-4 rounded-xl bg-neutral-900 border border-neutral-800">
                  <div className="font-bold text-orange-400 mb-1">3. Controlo Total</div>
                  <p className="text-neutral-400">O comerciante vê todas as apps ligadas e pode desconectar com um clique em OAuth.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSection('oauth')}
                className="px-4 py-2 rounded-xl bg-orange-500 text-black text-xs font-bold"
              >
                Gerir Aplicações OAuth Connect
              </button>
            </div>
          )}

          {/* 8. OAUTH */}
          {section === 'oauth' && overview && (
            <div className="space-y-5">
              <ExplanationAccordion topicKey="oauth" />
              <form onSubmit={handleCreateOAuthClient} className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-3">
                <h3 className="text-base font-bold text-white">Registar Aplicação OAuth 2.0 (PKCE S256)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={oauthName}
                    onChange={(e) => setOauthName(e.target.value)}
                    placeholder="Nome da aplicação"
                    className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                  />
                  <input
                    type="url"
                    required
                    value={oauthRedirectUri}
                    onChange={(e) => setOauthRedirectUri(e.target.value)}
                    placeholder="https://app.dominio.ao/callback"
                    className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                  />
                </div>
                <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-black text-xs font-bold">
                  Criar Cliente OAuth
                </button>
              </form>

              <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-3">
                <h4 className="text-sm font-bold text-white">Aplicações Registadas ({overview.oauth.clients.length})</h4>
                {overview.oauth.clients.map((cl) => (
                  <div key={cl.id} className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 text-xs space-y-1">
                    <div className="font-bold text-white">{cl.name}</div>
                    <div className="font-mono text-orange-300">client_id: {cl.clientId}</div>
                    <div className="text-neutral-400">redirect_uri: {cl.redirectUris.join(', ')}</div>
                  </div>
                ))}

                <h4 className="text-sm font-bold text-white pt-3">
                  Apps Conectadas com Consentimento ({overview.oauth.connectedApps.length})
                </h4>
                {overview.oauth.connectedApps.length === 0 ? (
                  <p className="text-xs text-neutral-500">Nenhuma aplicação externa conectada à tua conta.</p>
                ) : (
                  overview.oauth.connectedApps.map((app) => (
                    <div
                      key={app.consentId}
                      className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-bold text-white">{app.appName}</div>
                        <div className="text-neutral-400">Permissões: {app.scopes.join(', ')}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void pagueiApi.disconnectOAuthApp(app.oauthClientId).then(loadData)}
                        className="px-3 py-1.5 rounded-lg bg-red-500/15 text-red-300 font-semibold"
                      >
                        Desconectar
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* 9. MCP */}
          {section === 'mcp' && (
            <div className="space-y-5">
              <ExplanationAccordion topicKey="mcp" />
              <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-3">
                <h3 className="text-base font-bold text-white">Configuração MCP (Claude / Cursor / Agentes)</h3>
                <p className="text-xs text-neutral-400">
                  Endpoint autenticado: <code className="text-orange-300">{originUrl}/api/mcp</code> ·
                  Ferramentas: <code>list_payments</code>, <code>create_payment_link</code>,{' '}
                  <code>list_transactions</code>, <code>get_reports</code>, <code>get_settlement_status</code>,{' '}
                  <code>create_sandbox_payment</code>, <code>refund_payment</code>.
                </p>
                <div className="relative">
                  <pre className="p-4 rounded-xl bg-black border border-neutral-800 text-xs font-mono text-emerald-300 overflow-x-auto">
                    {mcpConfigJson}
                  </pre>
                  <button
                    type="button"
                    onClick={() => copyText('mcp_cfg', mcpConfigJson)}
                    className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-700 text-xs text-white"
                  >
                    Copiar JSON
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 10. INTEGRAÇÕES */}
          {section === 'integrations' && overview && (
            <div className="space-y-4">
              <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-4">
                <h3 className="text-base font-bold text-white">Catálogo de Integrações</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {[
                    { type: 'rest_api', name: 'API REST Própria', desc: 'Integração direta server-to-server com idempotência e webhooks.', status: 'Disponível' },
                    { type: 'woocommerce', name: 'WooCommerce (Plugin via REST)', desc: 'Cria checkout via POST /api/v1/checkouts e valida webhook HMAC no WordPress.', status: 'Guia pronto' },
                    { type: 'shopify_external', name: 'Shopify (Checkout Externo)', desc: 'Funciona por redirecionamento externo / payment link. Não é gateway nativo Shopify Payments.', status: 'Checkout externo' },
                    { type: 'embed_iframe', name: 'Embed / iFrame', desc: 'Incorpora o checkout PAGUEI! diretamente no teu site.', status: 'Disponível' },
                    { type: 'payment_links', name: 'Links de Pagamento', desc: 'Subdomínio próprio pronto para WhatsApp e redes sociais.', status: 'Disponível' },
                    { type: 'oauth_app', name: 'Paguei! Connect (OAuth 2.0)', desc: 'Conecta plataformas e apps com PKCE S256.', status: 'Disponível' },
                  ].map((item) => (
                    <div key={item.type} className="p-4 rounded-xl bg-neutral-900 border border-neutral-800 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white">{item.name}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-orange-500/15 text-orange-300 font-semibold">
                            {item.status}
                          </span>
                        </div>
                        <p className="text-neutral-400 mt-1">{item.desc}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleAddIntegration(item.type, item.name)}
                        className="w-fit px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-orange-500 hover:text-black text-white font-semibold transition"
                      >
                        Ativar no workspace
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-2.5">
                <h4 className="text-sm font-bold text-white">Integrações ativas ({overview.integrations.length})</h4>
                {overview.integrations.map((intg) => (
                  <div key={intg.id} className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-white">{intg.name}</span>{' '}
                      <span className="text-neutral-500 font-mono">({intg.type} · {intg.environment})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void pagueiApi.deleteIntegration(intg.id).then(loadData)}
                      className="text-red-400 hover:text-red-300"
                    >
                      Remover
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 11. SDK E EXEMPLOS */}
          {section === 'sdk' && (
            <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-white">Exemplos Oficiais (JS/TS, PHP e cURL)</h3>
                  <p className="text-xs text-neutral-400">
                    SDK npm/composer empacotado está planeado para a próxima fase — hoje utiliza estes clientes diretos sem dependências extras.
                  </p>
                </div>
              </div>
              <div className="space-y-3">
                {(['js', 'php', 'curl'] as const).map((lang) => (
                  <div key={lang} className="space-y-1.5">
                    <div className="text-xs font-bold text-orange-400 uppercase">{lang}</div>
                    <pre className="p-3.5 rounded-xl bg-black border border-neutral-800 text-xs font-mono text-emerald-300 overflow-x-auto">
                      {codeExamples[lang]}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 12. LOGS E EVENTOS */}
          {section === 'logs' && overview && (
            <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-4">
              <h3 className="text-base font-bold text-white">Auditoria & Entregas de Webhook</h3>
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {overview.auditLogs.map((log) => (
                  <div key={log.id} className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono text-orange-300">{log.action}</span>{' '}
                      <span className="text-neutral-400">({log.resourceType})</span>
                    </div>
                    <div className="text-neutral-500">
                      {new Date(log.createdAt).toLocaleString('pt-PT')}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 13. TESTES E SANDBOX */}
          {section === 'sandbox' && (
            <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-4">
              <div>
                <h3 className="text-base font-bold text-white">Simulador Real de Sandbox (POST /api/v1/payments)</h3>
                <p className="text-xs text-neutral-400 mt-1">
                  Usa qualquer telemóvel angolano (ex: <code className="text-emerald-400">923456789</code>) para simular aprovação, ou um número terminado em{' '}
                  <code className="text-red-400">0000</code> (ex: <code>923000000</code>) para simular pagamento recusado.
                </p>
              </div>
              <form onSubmit={handleRunSandboxPayment} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={sbxProduct}
                  onChange={(e) => setSbxProduct(e.target.value)}
                  placeholder="Descrição"
                  className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                />
                <input
                  type="number"
                  min={2500}
                  required
                  value={sbxAmount}
                  onChange={(e) => setSbxAmount(Number(e.target.value))}
                  placeholder="Mínimo 2.500 Kz"
                  className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                />
                <input
                  type="text"
                  required
                  value={sbxPhone}
                  onChange={(e) => setSbxPhone(e.target.value)}
                  placeholder="923456789"
                  className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                />
                <select
                  value={sbxMethod}
                  onChange={(e) => setSbxMethod(e.target.value as 'mcx_express' | 'bank_reference')}
                  className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white"
                >
                  <option value="mcx_express">Multicaixa Express (MCX)</option>
                  <option value="bank_reference">Referência Bancária (ATM)</option>
                </select>
                <div className="sm:col-span-2 flex flex-wrap gap-2">
                  <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-black text-xs font-bold">
                    Executar Pagamento Sandbox
                  </button>
                  {sbxLastPaymentId && (
                    <button
                      type="button"
                      onClick={() => void handleRefundLastSandbox()}
                      className="px-4 py-2 rounded-xl bg-neutral-800 text-white text-xs font-semibold"
                    >
                      Testar Reembolso do Último Pagamento
                    </button>
                  )}
                </div>
              </form>

              {sbxResult && (
                <pre className="p-4 rounded-xl bg-black border border-neutral-800 text-xs font-mono text-emerald-300 overflow-x-auto">
                  {JSON.stringify(sbxResult, null, 2)}
                </pre>
              )}
            </div>
          )}

          {/* 14. SEGURANÇA */}
          {section === 'security' && (
            <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-5 space-y-4">
              <h3 className="text-base font-bold text-white">Práticas e Garantias de Segurança</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-4 rounded-xl bg-neutral-900 border border-neutral-800 space-y-1">
                  <div className="font-bold text-emerald-400">Secret Keys nunca em texto simples</div>
                  <p className="text-neutral-400">Todas as sk_test_ e sk_live_ são guardadas apenas em hash HMAC-SHA256 com pepper do servidor.</p>
                </div>
                <div className="p-4 rounded-xl bg-neutral-900 border border-neutral-800 space-y-1">
                  <div className="font-bold text-emerald-400">Webhooks assinados + Anti-Replay</div>
                  <p className="text-neutral-400">Cabeçalhos X-Paguei-Signature e X-Paguei-Timestamp protegem contra falsificação e replay.</p>
                </div>
                <div className="p-4 rounded-xl bg-neutral-900 border border-neutral-800 space-y-1">
                  <div className="font-bold text-emerald-400">Idempotência obrigatória</div>
                  <p className="text-neutral-400">Envia Idempotency-Key em cada POST /api/v1/payments para evitar cobranças duplicadas.</p>
                </div>
                <div className="p-4 rounded-xl bg-neutral-900 border border-neutral-800 space-y-1">
                  <div className="font-bold text-emerald-400">Isolamento Multitenant & Zero Cartões</div>
                  <p className="text-neutral-400">Cada merchant acede exclusivamente aos seus dados; o PAGUEI! nunca guarda dados sensíveis de cartões.</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
