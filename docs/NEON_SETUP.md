# Guia de Configuração — Neon PostgreSQL (PAGUEI!)

Este guia explica passo a passo como criar e ligar a base de dados principal **Neon PostgreSQL** do PAGUEI! sem perder dados existentes.

## 1. Criar Projecto no Neon
1. Aceda a [https://console.neon.tech](https://console.neon.tech) e crie uma conta ou inicie sessão.
2. Clique em **New Project** (ex.: `paguei-prod`, região mais próxima da Europa/África — `eu-central-1` ou `eu-west-2`, PostgreSQL 16).
3. Crie branches separados se desejar ambientes isolados:
   - `main` → Production
   - `preview` → Preview
   - `dev` → Development

## 2. Obter `DATABASE_URL` e `DIRECT_URL`
No painel do projecto Neon, em **Connection Details**:
- **Pooled connection** (contém `-pooler.` no host) → copie para **`DATABASE_URL`** (usada pela API em runtime/serverless).
- **Direct connection** (sem `-pooler`) → copie para **`DIRECT_URL`** (usada pelo Drizzle Kit para executar migrations).

Ambas devem terminar com `?sslmode=require`.

## 3. Inserir nas Variáveis de Ambiente
- **Localmente**: copie `.env.example` para `.env` e preencha `DATABASE_URL` e `DIRECT_URL`.
- **Na Vercel**: vá a **Project Settings → Environment Variables** e adicione `DATABASE_URL` e `DIRECT_URL` separadamente em **Development**, **Preview** e **Production**.

## 4. Executar as Migrations Versionadas (Processo Controlado)
Nunca execute migrations dentro de pedidos HTTP. Execute a partir da linha de comandos ou CI/CD:

```bash
# Validar estado do esquema Drizzle
npm run db:generate

# Aplicar migrations SQL versionadas no Neon (usa DIRECT_URL)
npm run db:migrate
```

Ou aplique manualmente o ficheiro `drizzle/0001_initial_paguei_core.sql` no **Neon SQL Editor**.

## 5. Seed Apenas para Desenvolvimento
Nunca execute em produção (`NODE_ENV=production` bloqueia o script automaticamente):

```bash
npm run db:seed
```

## 6. Migração Segura de Dados (Supabase → Neon)
1. Exporte backup SQL completo do Supabase antes de qualquer alteração (`pg_dump` sobre a base Supabase).
2. Execute `npm run db:migrate` no Neon.
3. Importe comerciantes, transações, links e webhooks validando contagens de linhas e integridade referencial.
4. Valide `GET /api/health` → deve responder `"database": "connected"` e `"storageMode": "neon-postgres"`.
5. Só após confirmação total em produção remova as credenciais antigas do Supabase.
