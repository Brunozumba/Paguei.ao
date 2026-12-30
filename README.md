# PAGUEI! — Plataforma Própria de Pagamentos Online (Angola)

Plataforma própria de pagamentos online com **backend próprio**, **Neon PostgreSQL + Drizzle ORM**, **provisionamento automático de API Keys**, **Portal de Programadores (14 secções)**, **Documentação Pública (`/developers`)**, **Webhooks HMAC-SHA256**, **Paguei! Connect (OAuth 2.0 + PKCE S256)** e **MCP autenticado (`/api/mcp`)**.

---

## Arquitectura

- **Frontend**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (preservando identidade visual PAGUEI!).
- **Backend**: API própria modular em `src/server/*`, exposta via Express (`server.ts` em desenvolvimento/Node) e **8 Vercel Serverless Functions** em `/api/*` (compatível com plano Vercel Hobby).
- **Base de Dados**: **Neon PostgreSQL** com **Drizzle ORM** (`src/server/db/schema.ts`, 38 tabelas relacionais multitenant + migrations versionadas em `drizzle/`).
- **Autenticação**: Sistema próprio (`scrypt`, sessões HTTP-only com rotação, proteção CSRF, verificação de e-mail, recuperação de palavra-passe e RBAC).
- **Provisionamento Automático da API**: Ao confirmar o e-mail (`POST /api/v1/auth/verify-email`), o backend cria automaticamente o utilizador, perfil, workspace do comerciante, ambiente Sandbox, aplicação e a primeira API Key criptográfica (`pk_test_...` / `sk_test_...`, guardada apenas em hash HMAC-SHA256 com pepper e exibida uma única vez).
- **Payment Engine**: Interface `PaymentProviderAdapter` com `SandboxProviderAdapter` e `MoMenuProviderAdapter` isolado exclusivamente no servidor.

---

## Scripts Principais

```bash
# Desenvolvimento local (Express + Vite em http://localhost:3000)
npm run dev

# Build de produção
npm run build

# Verificação de tipos TypeScript
npm run lint

# Aplicar migrations SQL versionadas no Neon PostgreSQL
npm run db:migrate

# Popular catálogos base (apenas fora de produção)
npm run db:seed

# Executar suite de testes automatizados (API, Auth, Sandbox/Live, Multitenant, Idempotência, Webhooks, OAuth PKCE)
npm test
```

---

## Variáveis de Ambiente

Copie `.env.example` para `.env` (nunca faça commit de segredos) e configure:

1. **Neon PostgreSQL**: `DATABASE_URL` (pooled) e `DIRECT_URL` (direct) — veja guia em [`docs/NEON_SETUP.md`](docs/NEON_SETUP.md).
2. **Segurança da Plataforma**: `SESSION_SECRET`, `API_KEY_PEPPER`, `WEBHOOK_ENCRYPTION_KEY`, `OAUTH_TOKEN_PEPPER`, `PAGUEI_ADMIN_BOOTSTRAP_EMAIL`.
3. **Fornecedor de Pagamentos (Produção, apenas servidor)**: `MOMENU_API_KEY`, `MOMENU_WEBHOOK_SECRET`, `PAYMENT_WEBHOOK_SECRET`.
4. **Deploy na Vercel**: veja guia completo em [`docs/VERCEL_DEPLOY.md`](docs/VERCEL_DEPLOY.md).
5. **Auditoria e Plano de Migração Supabase → Neon**: [`docs/MIGRATION_AUDIT.md`](docs/MIGRATION_AUDIT.md).

---

## Endpoints Públicos e API v1

- `GET /api/health` — Estado real da API, base de dados Neon (`configured` / `unconfigured`) e modo de armazenamento.
- `POST /api/v1/auth/*` — `register`, `verify-email`, `login`, `logout`, `refresh`, `forgot-password`, `reset-password`.
- `GET/PATCH /api/v1/users/me`
- `GET/POST /api/v1/developer/keys`, `POST /api/v1/developer/keys/:id/rotate`, `POST /api/v1/developer/keys/:id/revoke`
- `POST/GET /api/v1/payments`, `GET /api/v1/payments/:id`, `POST /api/v1/payments/:id/cancel`, `POST /api/v1/payments/:id/refund`
- `POST/GET /api/v1/checkouts`, `POST/GET /api/v1/payment-links`, `GET /api/v1/transactions`, `GET /api/v1/settlements`
- `GET/POST/PATCH/DELETE /api/v1/webhooks`, `POST /api/v1/webhooks/:id/test`, `GET /api/v1/webhooks/events`
- `GET/POST/DELETE /api/v1/integrations`
- `GET/POST /oauth/authorize`, `POST /oauth/token`, `POST /oauth/revoke`, `POST /oauth/introspect`, `GET /oauth/userinfo`
- `GET/POST /api/mcp` — Model Context Protocol autenticado via API Key (`mcp:execute`).
- `GET/PATCH/POST /api/v1/admin/*` — Operações administrativas protegidas por RBAC.

## Rotas Públicas no Frontend

- `/developers` — Landing page pública para programadores.
- `/developers/docs/*` — Documentação técnica pública completa (`quickstart`, `authentication`, `api`, `payments`, `checkout`, `payment-links`, `webhooks`, `oauth`, `connect`, `mcp`, `integrations`, `errors`, `security`, `testing`).
