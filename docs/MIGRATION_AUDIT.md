# Relatório Técnico de Auditoria e Plano de Migração — PAGUEI!

Data da auditoria: 2026-12-16  
Repositório: PAGUEI! Angola (React 19 + Vite 8 + TypeScript + Express dev + Vercel Serverless Functions)

---

## 1. Inventário da Arquitectura Actual

| Área | Estado Actual |
|---|---|
| Frontend | React 19.0.1 + Vite 8.3.0 + Tailwind CSS v4 + Lucide + Motion + Three.js + Recharts + VitePWA |
| Rotas SPA | `src/utils/appRouter.ts` (subdomínios `*.paguei.ao` + paths `/painel/*`, `/admin/*`, `/pagar/<slug>`, `/checkout`, `/documentacao`) |
| Backend Dev | `server.ts` (Express 4.21 + Vite middleware) |
| Backend Produção | Vercel Serverless Functions (`api/db/[action].ts`, `api/payments/[action].ts`, `api/payments/webhook.ts`, `api/v1/charges.ts`, `api/mcp.ts`, `api/admin/stress-test.ts`) |
| Base de Dados Actual | Supabase (`@supabase/supabase-js` no browser + REST `/rest/v1/*` no servidor + `supabase/schema.sql` com 11 tabelas) + fallback `localStorage` |
| Processamento de Pagamentos | MoMenu (`https://api.momenu.online`) integrado directamente em `api/_lib/paymentCore.ts`, `api/_lib/paymentHandlers.ts`, `api/v1/charges.ts` |
| Webhooks | Receptor assinado HMAC-SHA256 em `api/_lib/webhookCore.ts` (`/api/payments/webhook` e `/api/momenu/webhook`) |

---

## 2. Diagnóstico Obrigatório (8 Pontos)

### 2.1 O que já funciona
- Landing page completa com identidade visual PAGUEI! (preto/laranja, 3D, simulador de taxas 4%, depoimentos, anúncios).
- Painel do comerciante (`MerchantWorkspace.tsx`) com resumo financeiro, cobrança imediata, criador de links/checkouts customizáveis, extrato PDF/CSV, perfil com foto e dados bancários (IBAN/BI).
- Checkout público/incorporável (`EmbeddedCheckoutView.tsx`) com suporte a Multicaixa Express e Referência ATM.
- Painel administrativo (`AdminDashboard.tsx`, `AdminControlModules.tsx`, `AdminStressTestModule.tsx`) com gestão de comerciantes, transações, anúncios com media, CMS, equipa, stress test e limpeza segura de dados operacionais.
- Integração real server-side com MoMenu (MCX, Referência ATM, consulta de estado e webhook receptor HMAC-SHA256 com protecção anti-replay).
- MCP endpoint (`api/mcp.ts`) com JSON-RPC 2.0 (`initialize`, `tools/list`, `tools/call`).

### 2.2 O que funciona parcialmente
- **API REST (`/api/v1/charges`)**: apenas um endpoint de cobrança, validando apenas o prefixo `pg_` sem consulta a hashes reais de API Keys na base de dados nem separação sandbox/produção.
- **Autenticação**: mistura Supabase Auth no browser com fallback em `localStorage` (`simpleClientHash`), sem sessões HTTP-only geridas pelo backend próprio, sem verificação de e-mail obrigatória e sem recuperação de palavra-passe no backend.
- **Webhooks para comerciantes**: encaminhamento básico sem fila de retries com backoff exponencial, sem histórico persistido de entregas por evento e sem reenvio manual server-side.
- **MCP**: operacional mas sem validação criptográfica por API Key + scopes de comerciante.

### 2.3 O que está apenas visualmente implementado
- Geração de chaves API no painel actual (`MerchantDeveloperHub.tsx`) gera strings no frontend e guarda-as em texto simples no perfil/localStorage.
- Não existe portal de documentação técnica pública para programadores (`/developers` e `/developers/docs/*`); `/documentacao` era apenas um guia básico para lojistas.
- Não existia servidor OAuth 2.0 (Paguei! Connect com PKCE S256), nem área de aplicações ligadas/consentimentos, nem gestão de reembolsos/liquidações/comissões separadas.

### 2.4 O que depende de Supabase
- `src/services/supabaseClient.ts` (cliente browser direto — viola isolamento backend-only).
- `src/services/pagueiBackend.ts` (acesso direto do browser às tabelas Supabase + fallback `localStorage`).
- `api/_lib/supabaseBootstrap.ts` e `api/_lib/dbHandlers.ts` (probing/bootstrap/inspect/purge via Supabase REST + `POSTGRES_URL`).
- `api/_lib/paymentCore.ts` e `api/_lib/webhookCore.ts` (leitura de `merchant_profiles`/`system_settings` e gravação em `transactions`/`system_logs` via Supabase REST).
- `supabase/schema.sql` (11 tabelas com `auth.users` e políticas RLS Supabase).
- `vite.config.ts` (injecção de `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`).

### 2.5 O que depende de outros backends
- Fornecedor de pagamentos **MoMenu** (`https://api.momenu.online`) via `MOMENU_API_KEY` e `MOMENU_WEBHOOK_SECRET`. Deve ser preservado como primeiro adaptador isolado dentro do novo Payment Engine, exclusivamente no backend.

### 2.6 O que deve ser migrado (sem perda de dados)
As 11 tabelas existentes no Supabase mapeiam para o novo esquema relacional Neon PostgreSQL (38 tabelas):
- `auth.users` + `merchant_profiles` → `users`, `user_profiles`, `merchants`, `merchant_members`, `merchant_settings`
- `transactions` → `payment_intents`, `payments`, `transactions`, `commissions`, `transfers`, `settlements`
- `payment_links` → `payment_links`, `checkouts`
- `webhook_endpoints` → `webhook_endpoints`, `webhook_events`, `webhook_deliveries`
- `admin_staff` → `users` + `merchant_members` / RBAC roles
- `system_settings` → `system_settings`
- `system_logs` → `audit_logs`
- `support_tickets`, `site_content`, `platform_announcements`, `page_views` → preservadas durante transição até validação total da migração.

### 2.7 O que deve ser reconstruído
1. **Esquema Neon PostgreSQL + Drizzle ORM** com 38 tabelas, FKs, índices, isolamento multitenant e migrations SQL versionadas (`drizzle/0001_initial_paguei_core.sql`).
2. **Sistema de Autenticação próprio** (scrypt + salt aleatório, sessões em DB, cookies `HttpOnly; Secure; SameSite`, verificação de e-mail, recuperação de palavra-passe, RBAC).
3. **Provisionamento automático de API por comerciante**: criação automática de workspace + sandbox + `pk_test_...` / `sk_test_...` (hash HMAC-SHA256 com pepper, visualização única) após verificação de e-mail.
4. **API REST `/api/v1/*`** versionada com validação Zod, idempotência, rate limiting e paginação.
5. **Payment Engine** com interface padrão de fornecedor e adaptador MoMenu isolado.
6. **Webhook Engine** próprio com HMAC-SHA256, backoff, replay protection, histórico e reenvio.
7. **Paguei! Connect (OAuth 2.0 + PKCE S256)** completo (`/oauth/authorize`, `/oauth/token`, `/oauth/revoke`, `/oauth/introspect`, `/oauth/userinfo`).
8. **Nova Área de Programador (14 secções)** + **Portal Público `/developers` e `/developers/docs/*`**.

### 2.8 Riscos e Dependências
- **Limite Vercel Hobby (12 Serverless Functions)**: mitigado usando catch-all routers (`api/v1/[...route].ts`, `api/oauth/[action].ts`, `api/health.ts`), mantendo o total em **8 funções**.
- **Segurança na transição Supabase → Neon**: os ficheiros legados Supabase não são removidos até o proprietário configurar `DATABASE_URL` no Neon e validar a migração dos dados de produção.
- **Variáveis de ambiente obrigatórias**: `DATABASE_URL`, `DIRECT_URL`, `SESSION_SECRET`, `API_KEY_PEPPER`, `ENCRYPTION_KEY`, `OAUTH_TOKEN_SECRET`, `WEBHOOK_SIGNING_SECRET`, `MOMENU_API_KEY`, `MOMENU_API_BASE_URL` devem ser configuradas na Vercel (ver `docs/NEON_SETUP.md` e `docs/VERCEL_DEPLOY.md`).
- **Conformidade**: nunca armazenar dados completos de cartões bancários; nunca afirmar split automático quando o fornecedor não confirmar suporte na operação.
