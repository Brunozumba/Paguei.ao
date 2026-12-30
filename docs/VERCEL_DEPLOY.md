# Guia de Deploy — Vercel + GitHub (PAGUEI!)

## 1. Estrutura de Funções Serverless (Dentro do Limite Vercel)
O backend próprio do PAGUEI! está consolidado em **8 Serverless Functions** (compatível com o plano Hobby de até 12 funções):

- `api/health.ts` → `GET /api/health`
- `api/v1.ts` (via rewrite `/api/v1/:path* → /api/v1?__route=:path*`) → Toda a API REST `/api/v1/*` (auth, users, developer/keys, payments, checkouts, payment-links, transactions, webhooks, webhook-events, integrations, admin, charges)
- `api/oauth/[action].ts` → Paguei! Connect OAuth 2.0 + PKCE (`/oauth/authorize`, `/oauth/token`, `/oauth/revoke`, `/oauth/introspect`, `/oauth/userinfo`)
- `api/payments/webhook.ts` → Receptor assinado HMAC-SHA256 com raw body (`/api/payments/webhook` e `/api/momenu/webhook`)
- `api/payments/[action].ts` → Rotas de checkout directo (`/api/payments/mcx`, `/api/payments/reference`, `/api/payments/status`, `/api/payments/health`)
- `api/mcp.ts` → Camada MCP autenticada por comerciante (`/api/mcp`)
- `api/db/[action].ts` → Ponte de transição/inspecção
- `api/admin/stress-test.ts` → Teste de stress de webhooks e pagamentos

## 2. Variáveis de Ambiente na Vercel
Configure separadamente em **Development**, **Preview** e **Production** (Project Settings → Environment Variables):

| Variável | Onde Obter | Obrigatória |
|---|---|---|
| `DATABASE_URL` | Neon Console → Pooled connection string | Sim (Produção) |
| `DIRECT_URL` | Neon Console → Direct connection string | Sim (Migrations) |
| `APP_URL` | URL público da app (ex.: `https://paguei.ao` ou `https://pagueiao.vercel.app`) | Sim |
| `API_BASE_URL` | URL base da API (ex.: `https://paguei.ao/api/v1`) | Sim |
| `SESSION_SECRET` | `openssl rand -hex 32` | Sim |
| `API_KEY_PEPPER` | `openssl rand -hex 32` | Sim |
| `ENCRYPTION_KEY` | `openssl rand -hex 32` (32 bytes / 64 hex chars para AES-256-GCM) | Sim |
| `OAUTH_TOKEN_SECRET` | `openssl rand -hex 32` | Sim |
| `WEBHOOK_SIGNING_SECRET` | `openssl rand -hex 32` | Sim |
| `MOMENU_API_KEY` | Painel MoMenu → API Keys (Produção) | Sim (Pagamentos reais) |
| `MOMENU_API_BASE_URL` | `https://api.momenu.online` | Sim |
| `MOMENU_WEBHOOK_SECRET` | Painel MoMenu → Webhooks | Sim (Webhooks reais) |

## 3. Verificação Pós-Deploy
1. `GET https://<seu-dominio>/api/health` → verificar `ok: true` e `database: "connected"`.
2. Abrir `/developers` e `/developers/docs/quickstart` sem login para confirmar documentação pública.
3. Criar conta nova → confirmar e-mail → verificar criação automática de `pk_test_...` e `sk_test_...`.
4. Testar criação de pagamento em Sandbox (`sk_test_...`) e confirmar resposta HTTP `201`.
