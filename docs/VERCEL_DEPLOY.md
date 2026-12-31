# Deploy — Paguei! + GitHub + Vercel + Neon

## Configuração mínima

A aplicação foi preparada para exigir apenas **uma variável de ambiente obrigatória** no servidor:

| Variável | Obrigatória | Finalidade |
|---|---:|---|
| `DATABASE_URL` | Sim | Ligação PostgreSQL ao Neon. |
| `DIRECT_URL` | Não | Ligação directa para migrations; se omitida, usa `DATABASE_URL`. |
| `SESSION_SECRET` | Não | Chave mestra persistente opcional. Se omitida, as chaves internas são derivadas de `DATABASE_URL`. |

As chaves internas de API, encriptação, OAuth e assinatura de webhooks Paguei são derivadas no backend. Não é necessário criar manualmente `API_KEY_PEPPER`, `ENCRYPTION_KEY`, `OAUTH_TOKEN_SECRET` ou `WEBHOOK_SIGNING_SECRET`.

**Importante:** `DATABASE_URL`, `DIRECT_URL` e qualquer segredo devem existir apenas nas variáveis de ambiente do servidor. Nunca usar prefixo `VITE_`, gravar no GitHub, incluir no frontend ou expor em logs.

## Neon

1. Ligar o projecto Neon ao projecto de deploy.
2. Configurar `DATABASE_URL` com a connection string Neon. Preferir o host pooled para runtime.
3. Se disponível, configurar `DIRECT_URL` com a connection string directa para operações de migration.
4. As migrations SQL idempotentes estão em `drizzle/`. O arranque do servidor verifica o ledger `_paguei_migrations` e aplica apenas as migrations em falta.
5. O script `npm run db:migrate` também pode ser usado em CI/CD com `DIRECT_URL` ou `DATABASE_URL`.

## Vercel

O projecto deve estar ligado ao repositório GitHub `Brunozumba/Paguei.ao`, com Root Directory na raiz e framework Vite/Node conforme a configuração existente. Adicionar `DATABASE_URL` a Production, Preview e Development. A variável `DIRECT_URL` é opcional.

Depois de alterar variáveis de ambiente, criar um novo deployment para as alterações entrarem em vigor.

## Integrações externas (opcionais)

- **MoMenu:** `MOMENU_API_KEY` e `MOMENU_WEBHOOK_SECRET` são necessários apenas para pagamentos reais e validação dos webhooks do fornecedor. Não podem ser inventados nem derivados da base de dados.
- **Resend:** `RESEND_API_KEY` só é necessária para envio de e-mails através desse fornecedor.
- **ApiGrade:** variáveis `APIGRADE_*` só são necessárias quando a ligação Paguei–ApiGrade for activada e as credenciais oficiais estiverem disponíveis.

A aplicação deve continuar a funcionar com Neon e Sandbox mesmo sem estas integrações externas.

## Verificação após deploy

1. `GET /api/health` — confirmar ligação real à base de dados.
2. `GET /api/db/health` autenticado — confirmar schema e tabelas.
3. Confirmar que `storageMode` é `neon-postgres`, nunca `memory-dev` em produção.
4. Testar registo, sessão, perfil e persistência após refresh.
5. Testar pagamentos apenas em Sandbox. Não efectuar cobranças reais sem autorização explícita.
