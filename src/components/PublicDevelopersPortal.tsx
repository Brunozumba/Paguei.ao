import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  Code2,
  Copy,
  CreditCard,
  FlaskConical,
  KeyRound,
  Layers,
  Link2,
  Lock,
  Menu,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Unplug,
  Webhook,
  X,
  AlertTriangle,
} from 'lucide-react';

export type PublicDocsSection =
  | 'landing'
  | 'quickstart'
  | 'authentication'
  | 'api'
  | 'payments'
  | 'checkout'
  | 'payment-links'
  | 'webhooks'
  | 'oauth'
  | 'connect'
  | 'mcp'
  | 'integrations'
  | 'errors'
  | 'security'
  | 'testing';

interface DocArticle {
  id: Exclude<PublicDocsSection, 'landing'>;
  category: 'Começar' | 'Pagamentos' | 'Plataforma & Apps' | 'Operação & Segurança';
  title: string;
  subtitle: string;
  summary: string;
  steps: Array<{ heading: string; text: string }>;
  endpoint?: string;
  examples?: {
    js: string;
    php: string;
    curl: string;
  };
  sampleResponse?: string;
  notes?: string[];
}

const DOC_ARTICLES: DocArticle[] = [
  {
    id: 'quickstart',
    category: 'Começar',
    title: 'Início Rápido (Quickstart)',
    subtitle: 'Integra o PAGUEI! em menos de 5 minutos com ambiente Sandbox automático.',
    summary:
      'Assim que crias conta e confirmas o e-mail, o backend do PAGUEI! provisiona automaticamente o teu workspace, ativa o ambiente Sandbox e gera a tua primeira chave pk_test_ / sk_test_.',
    steps: [
      {
        heading: '1. Cria a tua conta e confirma o e-mail',
        text: 'A confirmação de e-mail cria automaticamente o workspace, a aplicação Sandbox e devolve a Secret Key uma única vez para copiares com segurança.',
      },
      {
        heading: '2. Configura a variável de ambiente no teu servidor',
        text: 'Guarda a chave secreta em PAGUEI_SECRET_KEY no servidor. Nunca incluas sk_test_ ou sk_live_ em código frontend ou apps móveis.',
      },
      {
        heading: '3. Faz o primeiro pagamento de teste',
        text: 'Envia um POST para /api/v1/payments com Idempotency-Key e o telemóvel 923456789 para simular aprovação imediata em Sandbox.',
      },
      {
        heading: '4. Escuta Webhooks e passa para Produção',
        text: 'Configura um endpoint HTTPS em /api/v1/webhooks para confirmar encomendas pelo servidor e ativa chaves sk_live_ assim que a conta for aprovada.',
      },
    ],
    endpoint: 'POST /api/v1/payments',
    examples: {
      js: `const res = await fetch('https://paguei.ao/api/v1/payments', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer ' + process.env.PAGUEI_SECRET_KEY,
    'Content-Type': 'application/json',
    'Idempotency-Key': 'order_98765'
  },
  body: JSON.stringify({
    amountAoa: 15000,
    methodCode: 'mcx_express',
    productName: 'Assinatura Mensal',
    customerPhone: '923456789'
  })
});
const payload = await res.json();`,
      php: `<?php
$ch = curl_init('https://paguei.ao/api/v1/payments');
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => [
    'Authorization: Bearer ' . getenv('PAGUEI_SECRET_KEY'),
    'Content-Type: application/json',
    'Idempotency-Key: order_98765'
  ],
  CURLOPT_POSTFIELDS => json_encode([
    'amountAoa' => 15000,
    'methodCode' => 'mcx_express',
    'productName' => 'Assinatura Mensal',
    'customerPhone' => '923456789'
  ])
]);
$payload = json_decode(curl_exec($ch), true);`,
      curl: `curl -X POST "https://paguei.ao/api/v1/payments" \\
  -H "Authorization: Bearer sk_test_sua_chave" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: order_98765" \\
  -d '{"amountAoa":15000,"methodCode":"mcx_express","productName":"Assinatura Mensal","customerPhone":"923456789"}'`,
    },
    sampleResponse: `{
  "ok": true,
  "data": {
    "payment": {
      "id": "pay_abc123",
      "environment": "test",
      "reference": "PG-481920",
      "amountAoa": 15000,
      "feeAoa": 600,
      "netAoa": 14400,
      "currency": "AOA",
      "status": "succeeded"
    },
    "replayedFromIdempotency": false
  }
}`,
  },
  {
    id: 'authentication',
    category: 'Começar',
    title: 'Autenticação e API Keys',
    subtitle: 'Separação rigorosa entre Sandbox (test) e Produção (live).',
    summary:
      'O PAGUEI! suporta três métodos de autenticação: Secret API Keys (sk_test_ / sk_live_), tokens OAuth 2.0 Bearer (pgat_...) e sessões seguras HTTP-only para o painel.',
    steps: [
      {
        heading: 'Prefixos das credenciais',
        text: 'pk_test_ e sk_test_ funcionam apenas em Sandbox. pk_live_ e sk_live_ ficam disponíveis apenas após aprovação da conta pelo compliance.',
      },
      {
        heading: 'Armazenamento apenas em hash',
        text: 'As Secret Keys são mostradas apenas uma vez na criação ou rotação. O servidor guarda exclusivamente um hash HMAC-SHA256 com pepper.',
      },
      {
        heading: 'Permissões granulares e rotação',
        text: 'Podes limitar cada chave a permissões específicas (ex: payments:read, payment_links:create), rodar ou revogar instantaneamente.',
      },
    ],
    endpoint: 'GET /api/v1/developer/keys',
    examples: {
      js: `// Autenticação server-to-server recomendada
const headers = {
  Authorization: \`Bearer \${process.env.PAGUEI_SECRET_KEY}\`,
  'Content-Type': 'application/json',
};`,
      php: `<?php
$headers = [
  'Authorization: Bearer ' . getenv('PAGUEI_SECRET_KEY'),
  'Content-Type: application/json',
];`,
      curl: `curl -X GET "https://paguei.ao/api/v1/payments?limit=10" \\
  -H "Authorization: Bearer sk_test_sua_chave"`,
    },
  },
  {
    id: 'api',
    category: 'Começar',
    title: 'Referência da API REST v1',
    subtitle: 'Endpoints versionados, paginação consistente e respostas uniformes.',
    summary:
      'Todos os endpoints públicos seguem o formato { ok: true, data, meta? } em sucesso e { ok: false, error: { code, message, details? } } em erro.',
    steps: [
      {
        heading: 'Autenticação e Conta',
        text: 'POST /api/v1/auth/register, /verify-email, /login, /logout, /refresh, /forgot-password, /reset-password e GET/PATCH /api/v1/users/me.',
      },
      {
        heading: 'Pagamentos e Transacções',
        text: 'POST /api/v1/payments, GET /api/v1/payments, GET /api/v1/payments/:id, POST /api/v1/payments/:id/cancel, POST /api/v1/payments/:id/refund, GET /api/v1/transactions, GET /api/v1/settlements.',
      },
      {
        heading: 'Checkout, Links, Webhooks e Integrações',
        text: 'POST/GET /api/v1/checkouts, POST/GET /api/v1/payment-links, CRUD /api/v1/webhooks + /:id/test + /events, CRUD /api/v1/integrations.',
      },
    ],
    endpoint: 'GET /api/health',
    sampleResponse: `{
  "ok": true,
  "data": {
    "service": "PAGUEI! Core API",
    "version": "1.0.0",
    "status": "ok",
    "storageMode": "neon-postgres"
  }
}`,
  },
  {
    id: 'payments',
    category: 'Pagamentos',
    title: 'Pagamentos, Cancelamentos e Reembolsos',
    subtitle: 'Fluxo completo para Multicaixa Express e Referência Bancária ATM em AOA.',
    summary:
      'Envia o pagamento a partir do teu backend com Idempotency-Key. Comissões, transferências e livro de transacções são registados em entidades separadas.',
    steps: [
      {
        heading: 'Criar Pagamento (MCX Express ou Referência ATM)',
        text: 'Usa methodCode: "mcx_express" para push instantâneo no telemóvel ou "bank_reference" para gerar Entidade + Referência ATM.',
      },
      {
        heading: 'Idempotência contra cobranças duplicadas',
        text: 'Se reenviares o mesmo pedido com a mesma Idempotency-Key, devolvemos o mesmo resultado sem cobrar duas vezes. Parâmetros diferentes devolvem 409.',
      },
      {
        heading: 'Cancelamento e Reembolso',
        text: 'Pagamentos pendentes podem ser cancelados em POST /api/v1/payments/:id/cancel. Pagamentos confirmados aceitam reembolso total ou parcial em /refund.',
      },
    ],
    endpoint: 'POST /api/v1/payments/:id/refund',
    examples: {
      js: `const refund = await fetch('https://paguei.ao/api/v1/payments/pay_123/refund', {
  method: 'POST',
  headers: {
    Authorization: 'Bearer ' + process.env.PAGUEI_SECRET_KEY,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ amountAoa: 5000, reason: 'Devolução parcial' })
}).then(r => r.json());`,
      php: `<?php
$ch = curl_init('https://paguei.ao/api/v1/payments/pay_123/refund');
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => [
    'Authorization: Bearer ' . getenv('PAGUEI_SECRET_KEY'),
    'Content-Type: application/json'
  ],
  CURLOPT_POSTFIELDS => json_encode(['amountAoa' => 5000, 'reason' => 'Devolução parcial'])
]);
$refund = json_decode(curl_exec($ch), true);`,
      curl: `curl -X POST "https://paguei.ao/api/v1/payments/pay_123/refund" \\
  -H "Authorization: Bearer sk_test_sua_chave" \\
  -H "Content-Type: application/json" \\
  -d '{"amountAoa":5000,"reason":"Devolução parcial"}'`,
    },
  },
  {
    id: 'checkout',
    category: 'Pagamentos',
    title: 'Checkout & Embed iFrame',
    subtitle: 'Página hospedada pronta ou incorporada diretamente no teu site.',
    summary:
      'Cria sessões de checkout via POST /api/v1/checkouts e redireciona o cliente ou incorpora via <iframe>.',
    steps: [
      {
        heading: '1. Cria a sessão de checkout no servidor',
        text: 'Define productName, amountAoa, successUrl e cancelUrl. O servidor devolve o checkoutUrl pronto.',
      },
      {
        heading: '2. Redireciona ou embute por iFrame',
        text: 'Podes abrir o URL em nova página ou renderizar <iframe src="..." allow="payment" /> no teu layout.',
      },
      {
        heading: '3. Confirma sempre pelo webhook',
        text: 'Nunca libertes um produto apenas porque o cliente chegou à successUrl; confirma pelo evento payment.succeeded ou checkout.completed.',
      },
    ],
    endpoint: 'POST /api/v1/checkouts',
    examples: {
      js: `const res = await fetch('https://paguei.ao/api/v1/checkouts', {
  method: 'POST',
  headers: {
    Authorization: 'Bearer ' + process.env.PAGUEI_SECRET_KEY,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    productName: 'Curso Online Angola',
    amountAoa: 25000,
    successUrl: 'https://teusite.ao/obrigado',
    cancelUrl: 'https://teusite.ao/cancelado'
  })
});`,
      php: `<?php
// POST /api/v1/checkouts com Authorization: Bearer sk_test_...
$payload = [
  'productName' => 'Curso Online Angola',
  'amountAoa' => 25000,
  'successUrl' => 'https://teusite.ao/obrigado',
];`,
      curl: `curl -X POST "https://paguei.ao/api/v1/checkouts" \\
  -H "Authorization: Bearer sk_test_sua_chave" \\
  -H "Content-Type: application/json" \\
  -d '{"productName":"Curso Online Angola","amountAoa":25000}'`,
    },
  },
  {
    id: 'payment-links',
    category: 'Pagamentos',
    title: 'Links de Pagamento',
    subtitle: 'Links rápidos com subdomínio próprio (ex: https://produto.paguei.ao).',
    summary:
      'Gera links reutilizáveis para redes sociais, WhatsApp e faturas diretamente no painel ou pela API.',
    steps: [
      {
        heading: 'Criar link via API',
        text: 'Envia POST /api/v1/payment-links com productName e amountAoa. O backend cria um slug único e devolve o URL subdomínio.',
      },
      {
        heading: 'Listar e consultar links',
        text: 'Usa GET /api/v1/payment-links e GET /api/v1/payment-links/:id para acompanhar links ativos do comerciante.',
      },
    ],
    endpoint: 'POST /api/v1/payment-links',
    examples: {
      js: `const link = await fetch('https://paguei.ao/api/v1/payment-links', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + process.env.PAGUEI_SECRET_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ productName: 'Mentoria VIP', amountAoa: 45000 })
}).then(r => r.json());`,
      php: `<?php
// POST https://paguei.ao/api/v1/payment-links
$data = ['productName' => 'Mentoria VIP', 'amountAoa' => 45000];`,
      curl: `curl -X POST "https://paguei.ao/api/v1/payment-links" \\
  -H "Authorization: Bearer sk_test_sua_chave" \\
  -H "Content-Type: application/json" \\
  -d '{"productName":"Mentoria VIP","amountAoa":45000}'`,
    },
  },
  {
    id: 'webhooks',
    category: 'Pagamentos',
    title: 'Webhooks e Verificação HMAC-SHA256',
    subtitle: 'Confirmação assíncrona fiável com assinatura criptográfica e proteção anti-replay.',
    summary:
      'Cada evento entregue inclui X-Paguei-Event, X-Paguei-Event-Id, X-Paguei-Timestamp e X-Paguei-Signature (HMAC-SHA256 sobre timestamp + "." + rawBody).',
    steps: [
      {
        heading: 'Eventos suportados',
        text: 'payment.created, payment.pending, payment.succeeded, payment.failed, payment.cancelled, payment.refunded, checkout.completed, transfer.created, transfer.completed, settlement.completed.',
      },
      {
        heading: 'Validação rigorosa da assinatura',
        text: 'Lê o corpo bruto (raw Buffer) antes de fazer JSON.parse, valida se o timestamp tem menos de 5 minutos e compara o HMAC com timingSafeEqual.',
      },
      {
        heading: 'Retries com backoff e SSRF Guard',
        text: 'Endpoints têm de usar HTTPS público. Falhas são registadas em webhook_deliveries com agendamento de retry exponencial.',
      },
    ],
    endpoint: 'POST /api/v1/webhooks',
    examples: {
      js: `import crypto from 'node:crypto';

export function isValidPagueiSignature(secret, rawBody, timestamp, sigHeader) {
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(\`\${timestamp}.\${rawBody}\`).digest('hex');
  const provided = sigHeader.replace(/^sha256=/, '');
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(provided, 'hex'));
}`,
      php: `<?php
function isValidPagueiSignature(string $secret, string $rawBody, string $timestamp, string $sigHeader): bool {
  if (abs(time() - (int)$timestamp) > 300) return false;
  $expected = hash_hmac('sha256', $timestamp . '.' . $rawBody, $secret);
  $provided = preg_replace('/^sha256=/', '', $sigHeader);
  return hash_equals($expected, $provided);
}`,
      curl: `curl -X POST "https://paguei.ao/api/v1/webhooks" \\
  -H "Authorization: Bearer sk_test_sua_chave" \\
  -H "Content-Type: application/json" \\
  -d '{"label":"Loja","url":"https://teusite.ao/webhook","events":["payment.succeeded","payment.failed"]}'`,
    },
  },
  {
    id: 'oauth',
    category: 'Plataforma & Apps',
    title: 'OAuth 2.0 + PKCE (S256)',
    subtitle: 'Autorização moderna com Authorization Code + PKCE obrigatório.',
    summary:
      'O PAGUEI! implementa /oauth/authorize, /oauth/token, /oauth/revoke, /oauth/introspect e /oauth/userinfo com rotação de refresh token e deteção de reutilização.',
    steps: [
      {
        heading: '1. Gera code_verifier e code_challenge (S256)',
        text: 'Envia o comerciante para /oauth/authorize com client_id, redirect_uri exacto registado, scope, state anti-CSRF e code_challenge_method=S256.',
      },
      {
        heading: '2. Troca o code por tokens em /oauth/token',
        text: 'Envia grant_type=authorization_code com o code_verifier original. Recebes um access_token (15 min) e um refresh_token.',
      },
      {
        heading: '3. Rotação segura e revogação',
        text: 'Cada refresh emite um novo par e invalida o anterior. Se um refresh_token antigo for reutilizado, toda a família de tokens é revogada automaticamente.',
      },
    ],
    endpoint: 'POST /oauth/token',
    examples: {
      js: `const tokenRes = await fetch('https://paguei.ao/oauth/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    grant_type: 'authorization_code',
    client_id: 'pg_client_xxx',
    code: 'pgac_xxx',
    redirect_uri: 'https://app.parceiro.ao/callback',
    code_verifier: verifier
  })
}).then(r => r.json());`,
      php: `<?php
// POST https://paguei.ao/oauth/token com grant_type=authorization_code e code_verifier PKCE`,
      curl: `curl -X POST "https://paguei.ao/oauth/token" \\
  -H "Content-Type: application/json" \\
  -d '{"grant_type":"authorization_code","client_id":"pg_client_xxx","code":"pgac_xxx","redirect_uri":"https://app.parceiro.ao/callback","code_verifier":"..."}'`,
    },
  },
  {
    id: 'connect',
    category: 'Plataforma & Apps',
    title: 'Paguei! Connect',
    subtitle: 'Liga contas de comerciantes à tua plataforma SaaS ou marketplace.',
    summary:
      'Permite criar cobranças, ler relatórios e gerir links em nome de comerciantes que autorizaram a tua aplicação com scopes mínimos.',
    steps: [
      {
        heading: 'Scopes granulares',
        text: 'payments:create, payments:read, payments:refund, transactions:read, payment_links:create, webhooks:manage, settlements:read, merchant:read, reports:read.',
      },
      {
        heading: 'Transparência para o comerciante',
        text: 'Na secção OAuth do painel, cada comerciante vê todas as apps ligadas, permissões concedidas e pode desconectar com um clique.',
      },
    ],
    endpoint: 'GET /oauth/userinfo',
  },
  {
    id: 'mcp',
    category: 'Plataforma & Apps',
    title: 'MCP (Model Context Protocol)',
    subtitle: 'Integra agentes de IA com ferramentas autenticadas do PAGUEI!.',
    summary:
      'O endpoint /api/mcp expõe ferramentas JSON-RPC protegidas por Secret API Key (permissão mcp:execute) e registadas em audit_logs.',
    steps: [
      {
        heading: 'Ferramentas disponíveis',
        text: 'list_payments, create_payment_link, list_transactions, get_reports, get_settlement_status, create_sandbox_payment e refund_payment (exige permissão explícita payments:refund).',
      },
      {
        heading: 'Controlo de privilégios',
        text: 'Cria uma API Key dedicada apenas para o agente de IA com o menor conjunto de permissões possível.',
      },
    ],
    endpoint: 'POST /api/mcp',
    examples: {
      js: `const rpc = await fetch('https://paguei.ao/api/mcp', {
  method: 'POST',
  headers: {
    Authorization: 'Bearer ' + process.env.PAGUEI_SECRET_KEY,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'get_reports', arguments: {} }
  })
}).then(r => r.json());`,
      php: `<?php
// JSON-RPC 2.0 POST https://paguei.ao/api/mcp com Authorization: Bearer sk_test_...`,
      curl: `curl -X POST "https://paguei.ao/api/mcp" \\
  -H "Authorization: Bearer sk_test_sua_chave" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
    },
  },
  {
    id: 'integrations',
    category: 'Plataforma & Apps',
    title: 'Integrações de E-commerce & Web',
    subtitle: 'WooCommerce, Shopify (checkout externo), Embed/iFrame e Links.',
    summary:
      'Escolhe o método certo para o teu negócio sem promessas enganosas sobre plataformas fechadas.',
    steps: [
      {
        heading: 'WooCommerce / WordPress',
        text: 'Usa POST /api/v1/checkouts para redirecionar para o pagamento e recebe a confirmação via webhook HMAC para atualizar o pedido para Processing/Completed.',
      },
      {
        heading: 'Shopify (Checkout Externo)',
        text: 'Nota importante: o Shopify reserva gateways nativos a parceiros certificados Shopify Payments. No PAGUEI!, a integração Shopify funciona como checkout externo ou Payment Link, com clareza total.',
      },
      {
        heading: 'HTML / React / Next.js / PHP',
        text: 'Usa a API REST v1, botão de pagamento ou iFrame incorporado.',
      },
    ],
  },
  {
    id: 'errors',
    category: 'Operação & Segurança',
    title: 'Códigos de Erro',
    subtitle: 'Estrutura consistente para tratar falhas de forma previsível.',
    summary: 'Todas as falhas devolvem HTTP adequado e { ok: false, error: { code, message } }.',
    steps: [
      { heading: '400 VALIDATION_ERROR / INVALID_AMOUNT / INVALID_PHONE', text: 'Rever campos obrigatórios, montante mínimo obrigatório (2.500 AOA) ou telemóvel angolano (9 dígitos).' },
      { heading: '401 UNAUTHORIZED / INVALID_API_KEY / SESSION_EXPIRED', text: 'Chave secreta ausente, inválida, revogada ou sessão expirada.' },
      { heading: '403 LIVE_ENVIRONMENT_NOT_APPROVED / INSUFFICIENT_API_KEY_PERMISSION', text: 'Tentativa de usar sk_live_ antes da aprovação da conta ou falta de permissão na chave.' },
      { heading: '409 IDEMPOTENCY_CONFLICT / EMAIL_ALREADY_REGISTERED', text: 'Idempotency-Key reutilizada com corpo diferente ou recurso duplicado.' },
      { heading: '429 RATE_LIMIT_EXCEEDED', text: 'Limite de pedidos excedido. Respeita o tempo indicado em details.retryAfterSec.' },
    ],
    sampleResponse: `{
  "ok": false,
  "error": {
    "code": "LIVE_ENVIRONMENT_NOT_APPROVED",
    "message": "A chave de produção só fica disponível depois da aprovação da conta para pagamentos reais."
  }
}`,
  },
  {
    id: 'security',
    category: 'Operação & Segurança',
    title: 'Segurança e Boas Práticas',
    subtitle: 'Arquitetura defensiva concebida para aplicações financeiras.',
    summary:
      'Credenciais protegidas por hash, sessões HTTP-only, proteção CSRF, defesa contra SSRF em webhooks e isolamento multitenant estrito.',
    steps: [
      { heading: 'Nunca exponhas Secret Keys no cliente', text: 'Usa sk_test_ e sk_live_ apenas em variáveis de ambiente do servidor.' },
      { heading: 'Valida sempre assinaturas de Webhook', text: 'Verifica X-Paguei-Signature (HMAC-SHA256) e janela de 5 minutos no X-Paguei-Timestamp.' },
      { heading: 'Usa Idempotency-Key em todas as criações', text: 'Previne cobranças duplicadas em retries de rede móveis.' },
      { heading: 'Zero armazenamento de dados de cartão', text: 'O PAGUEI! nunca guarda PAN, CVV ou senhas bancárias.' },
    ],
  },
  {
    id: 'testing',
    category: 'Operação & Segurança',
    title: 'Testes e Ambiente Sandbox',
    subtitle: 'Valida todo o ciclo de pagamento antes de ativar produção.',
    summary:
      'O ambiente Sandbox (sk_test_) não movimenta dinheiro real e permite testar aprovações, recusas, referências ATM, cancelamentos, reembolsos e webhooks.',
    steps: [
      { heading: 'Simular pagamento aprovado (MCX Express)', text: 'Envia qualquer telemóvel angolano válido (ex: 923456789) com methodCode: "mcx_express". Status imediato: succeeded.' },
      { heading: 'Simular pagamento recusado', text: 'Envia um número terminado em 0000 (ex: 923000000). Status imediato: failed com motivo descritivo.' },
      { heading: 'Simular Referência ATM pendente', text: 'Envia methodCode: "bank_reference". Devolve Entidade + Referência ATM e status pending, permitindo testar POST /cancel.' },
      { heading: 'Passar para Produção', text: 'Depois do admin aprovar a conta, cria uma sk_live_, atualiza o .env do teu servidor e regista o webhook de produção.' },
    ],
  },
];

export interface PublicDevelopersPortalProps {
  initialSection: PublicDocsSection;
  onNavigateSection: (section: PublicDocsSection) => void;
  onBackHome: () => void;
  onCreateAccount: () => void;
  onOpenDashboard: () => void;
}

export const PublicDevelopersPortal: React.FC<PublicDevelopersPortalProps> = ({
  initialSection,
  onNavigateSection,
  onBackHome,
  onCreateAccount,
  onOpenDashboard,
}) => {
  const [search, setSearch] = useState('');
  const [codeLang, setCodeLang] = useState<'js' | 'php' | 'curl'>('js');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const filteredArticles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return DOC_ARTICLES;
    return DOC_ARTICLES.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.subtitle.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q),
    );
  }, [search]);

  const activeArticle = useMemo(
    () => DOC_ARTICLES.find((a) => a.id === initialSection) ?? DOC_ARTICLES[0],
    [initialSection],
  );

  const copyCode = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  const categories = ['Começar', 'Pagamentos', 'Plataforma & Apps', 'Operação & Segurança'] as const;

  return (
    <div className="min-h-screen bg-[#0A0A0C] text-white flex flex-col">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 bg-[#0A0A0C]/90 backdrop-blur-xl border-b border-neutral-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackHome}
              className="font-display text-xl font-extrabold tracking-tight text-white hover:opacity-85 transition cursor-pointer"
            >
              PAGUEI<span className="text-[#FF5A1F]">!</span>
            </button>
            <span className="text-neutral-700">/</span>
            <button
              type="button"
              onClick={() => onNavigateSection('landing')}
              className="text-xs sm:text-sm font-bold text-orange-400 tracking-wide uppercase"
            >
              Developers
            </button>
          </div>

          <nav className="hidden md:flex items-center gap-5 text-xs font-semibold text-neutral-300">
            <button
              type="button"
              onClick={() => onNavigateSection('quickstart')}
              className="hover:text-orange-400 transition"
            >
              Quickstart
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('api')}
              className="hover:text-orange-400 transition"
            >
              API REST
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('webhooks')}
              className="hover:text-orange-400 transition"
            >
              Webhooks
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('oauth')}
              className="hover:text-orange-400 transition"
            >
              OAuth & Connect
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('mcp')}
              className="hover:text-orange-400 transition"
            >
              MCP
            </button>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenDashboard}
              className="hidden sm:inline-flex px-3.5 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs font-semibold text-neutral-200 hover:border-neutral-600 transition"
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={onCreateAccount}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-black text-xs font-bold transition inline-flex items-center gap-1.5"
            >
              Criar Conta Grátis
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            {initialSection !== 'landing' && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="lg:hidden p-2 rounded-xl bg-neutral-900 border border-neutral-800 text-neutral-200"
                aria-label="Abrir índice da documentação"
              >
                {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* LANDING PAGE FOR DEVELOPERS (/developers) */}
      {initialSection === 'landing' ? (
        <main className="flex-1">
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-12">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-7 space-y-6">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-500/10 border border-orange-500/30 text-xs font-semibold text-orange-400">
                  <Sparkles className="w-3.5 h-3.5" />
                  API Própria · Sandbox Automático · OAuth 2.0 + PKCE · MCP
                </div>
                <h1 className="text-4xl sm:text-5xl font-black tracking-tight leading-tight">
                  Infraestrutura de pagamentos para{' '}
                  <span className="text-orange-500">programadores em Angola</span>
                </h1>
                <p className="text-base sm:text-lg text-neutral-400 leading-relaxed max-w-2xl">
                  Aceita Multicaixa Express, Referências ATM, Checkouts, Links com subdomínio e
                  Webhooks assinados em minutos. Ao criares conta e confirmares o e-mail, o teu
                  ambiente Sandbox e as tuas API Keys ficam prontos automaticamente.
                </p>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={onCreateAccount}
                    className="px-6 py-3.5 rounded-2xl bg-orange-500 hover:bg-orange-400 text-black font-bold text-sm inline-flex items-center gap-2 transition"
                  >
                    Criar Conta e Gerar API Key
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateSection('quickstart')}
                    className="px-6 py-3.5 rounded-2xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-white font-bold text-sm inline-flex items-center gap-2 transition"
                  >
                    <BookOpen className="w-4 h-4 text-orange-400" />
                    Ler Documentação Técnica
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 bg-neutral-950 border border-neutral-800 rounded-3xl p-5 space-y-3 shadow-2xl">
                <div className="flex items-center justify-between text-xs text-neutral-400">
                  <span className="font-mono text-orange-400">POST /api/v1/payments</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-semibold">
                    201 Created
                  </span>
                </div>
                <pre className="p-4 rounded-2xl bg-black border border-neutral-800 text-xs font-mono text-emerald-300 overflow-x-auto">
{`curl -X POST "https://paguei.ao/api/v1/payments" \\
  -H "Authorization: Bearer sk_test_..." \\
  -H "Idempotency-Key: pedido_001" \\
  -d '{
    "amountAoa": 15000,
    "methodCode": "mcx_express",
    "productName": "Plano Pro",
    "customerPhone": "923456789"
  }'`}
                </pre>
                <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                  <div className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-800">
                    <div className="font-bold text-white">HMAC-SHA256</div>
                    <div className="text-neutral-500">Webhooks</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-800">
                    <div className="font-bold text-white">PKCE S256</div>
                    <div className="text-neutral-500">OAuth Connect</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-800">
                    <div className="font-bold text-white">JSON-RPC</div>
                    <div className="text-neutral-500">MCP Ready</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Category Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { id: 'quickstart' as const, icon: Terminal, title: 'Quickstart & API REST', desc: 'Cria pagamentos, cancelamentos, reembolsos e consulta transacções.' },
                { id: 'webhooks' as const, icon: Webhook, title: 'Webhooks Assinados', desc: 'Recebe confirmações fiáveis com HMAC-SHA256 e proteção anti-replay.' },
                { id: 'oauth' as const, icon: Unplug, title: 'Paguei! Connect (OAuth)', desc: 'Liga lojas e marketplaces com autorização PKCE S256 e scopes granulares.' },
                { id: 'mcp' as const, icon: Bot, title: 'MCP para Agentes de IA', desc: 'Liga Claude, Cursor e assistentes internos às ferramentas da tua loja.' },
                { id: 'checkout' as const, icon: CreditCard, title: 'Checkout & iFrame', desc: 'Página pronta em segundos ou incorporada diretamente no teu site.' },
                { id: 'payment-links' as const, icon: Link2, title: 'Links de Pagamento', desc: 'Cria links rápidos com subdomínio próprio sem precisar de site.' },
                { id: 'testing' as const, icon: FlaskConical, title: 'Ambiente Sandbox', desc: 'Testa aprovação, recusa, ATM e reembolsos sem movimentar dinheiro real.' },
                { id: 'security' as const, icon: ShieldCheck, title: 'Segurança Financeira', desc: 'Secret Keys em hash, idempotência, rate limit e isolamento multitenant.' },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => onNavigateSection(card.id)}
                    className="text-left p-5 rounded-2xl bg-neutral-950 border border-neutral-800 hover:border-orange-500/50 transition group space-y-2.5"
                  >
                    <div className="w-10 h-10 rounded-xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center text-orange-400 group-hover:bg-orange-500 group-hover:text-black transition">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-bold text-white">{card.title}</h3>
                    <p className="text-xs text-neutral-400 leading-relaxed">{card.desc}</p>
                  </button>
                );
              })}
            </div>
          </section>
        </main>
      ) : (
        /* PUBLIC TECHNICAL DOCS (/developers/docs/*) */
        <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Sidebar */}
          <aside
            className={`${
              mobileMenuOpen ? 'block' : 'hidden'
            } lg:block lg:col-span-3 space-y-5 lg:sticky lg:top-24 lg:self-start`}
          >
            <div className="relative">
              <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Pesquisar documentação..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white focus:border-orange-500 outline-none"
              />
            </div>

            <div className="space-y-5">
              {categories.map((cat) => {
                const items = filteredArticles.filter((a) => a.category === cat);
                if (items.length === 0) return null;
                return (
                  <div key={cat} className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 px-2">
                      {cat}
                    </div>
                    {items.map((item) => {
                      const active = activeArticle.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onNavigateSection(item.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold transition ${
                            active
                              ? 'bg-orange-500 text-black'
                              : 'text-neutral-300 hover:bg-neutral-900 hover:text-white'
                          }`}
                        >
                          {item.title}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </aside>

          {/* Article Content */}
          <article className="lg:col-span-9 space-y-6 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onNavigateSection('landing')}
                className="inline-flex items-center gap-1.5 text-xs text-neutral-400 hover:text-orange-400 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Voltar à página Developers
              </button>
              <span className="text-[11px] font-mono text-neutral-500">
                /developers/docs/{activeArticle.id}
              </span>
            </div>

            <div className="bg-neutral-950 border border-neutral-800 rounded-3xl p-6 sm:p-8 space-y-6">
              <div className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-widest text-orange-400">
                  {activeArticle.category}
                </span>
                <h1 className="text-2xl sm:text-3xl font-black text-white">{activeArticle.title}</h1>
                <p className="text-sm text-neutral-300">{activeArticle.subtitle}</p>
                <p className="text-xs text-neutral-400 leading-relaxed pt-1">{activeArticle.summary}</p>
              </div>

              {activeArticle.endpoint && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-black border border-neutral-800 text-xs font-mono">
                  <span className="px-2 py-0.5 rounded bg-orange-500/20 text-orange-300 font-bold">
                    ENDPOINT
                  </span>
                  <span className="text-emerald-300">{activeArticle.endpoint}</span>
                </div>
              )}

              <div className="space-y-3">
                {activeArticle.steps.map((step, i) => (
                  <div
                    key={i}
                    className="p-4 rounded-2xl bg-neutral-900/70 border border-neutral-800/80 space-y-1"
                  >
                    <h2 className="text-sm font-bold text-white">{step.heading}</h2>
                    <p className="text-xs text-neutral-400 leading-relaxed">{step.text}</p>
                  </div>
                ))}
              </div>

              {activeArticle.examples && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white uppercase tracking-wider">
                      Exemplo de Pedido
                    </span>
                    <div className="flex gap-1.5">
                      {(['js', 'php', 'curl'] as const).map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => setCodeLang(lang)}
                          className={`px-3 py-1 rounded-lg text-xs font-bold uppercase ${
                            codeLang === lang
                              ? 'bg-orange-500 text-black'
                              : 'bg-neutral-900 text-neutral-400 hover:text-white'
                          }`}
                        >
                          {lang === 'js' ? 'JS / TS' : lang.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="relative">
                    <pre className="p-4 rounded-2xl bg-black border border-neutral-800 text-xs font-mono text-emerald-300 overflow-x-auto">
                      {activeArticle.examples[codeLang]}
                    </pre>
                    <button
                      type="button"
                      onClick={() => copyCode('doc_req', activeArticle.examples![codeLang])}
                      className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-700 text-xs text-white inline-flex items-center gap-1"
                    >
                      {copiedId === 'doc_req' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      Copiar
                    </button>
                  </div>
                </div>
              )}

              {activeArticle.sampleResponse && (
                <div className="space-y-2">
                  <span className="text-xs font-bold text-white uppercase tracking-wider">
                    Exemplo de Resposta JSON
                  </span>
                  <pre className="p-4 rounded-2xl bg-black border border-neutral-800 text-xs font-mono text-orange-300 overflow-x-auto">
                    {activeArticle.sampleResponse}
                  </pre>
                </div>
              )}

              {/* Bottom CTA */}
              <div className="pt-4 border-t border-neutral-800 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs text-neutral-400">
                  <Lock className="w-4 h-4 text-orange-400" />
                  Pronto para testar? Cria conta e recebe a tua chave Sandbox automaticamente.
                </div>
                <button
                  type="button"
                  onClick={onCreateAccount}
                  className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-black text-xs font-bold inline-flex items-center gap-1.5"
                >
                  Começar Agora
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Reference icons keep unused warnings clear & add quick nav footer */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <button
                type="button"
                onClick={() => onNavigateSection('authentication')}
                className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 hover:border-orange-500/40 flex items-center gap-2 text-neutral-300"
              >
                <KeyRound className="w-4 h-4 text-orange-400" />
                API Keys
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('integrations')}
                className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 hover:border-orange-500/40 flex items-center gap-2 text-neutral-300"
              >
                <Layers className="w-4 h-4 text-orange-400" />
                Integrações
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('errors')}
                className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 hover:border-orange-500/40 flex items-center gap-2 text-neutral-300"
              >
                <AlertTriangle className="w-4 h-4 text-orange-400" />
                Erros
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('api')}
                className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 hover:border-orange-500/40 flex items-center gap-2 text-neutral-300"
              >
                <Code2 className="w-4 h-4 text-orange-400" />
                API REST
              </button>
            </div>
          </article>
        </div>
      )}
    </div>
  );
};
