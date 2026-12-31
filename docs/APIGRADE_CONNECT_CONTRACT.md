# PAGUEI! Connect — Contrato de Integração com ApiGrade

Este documento define o contrato servidor-servidor necessário para ligar o **PAGUEI!** (Google AI Studio + Neon PostgreSQL) ao serviço central **ApiGrade** em produção real, sem simular ligações nem inventar credenciais.

## Estado Atual

O PAGUEI! já inclui:
- Adaptador isolado servidor-servidor (`src/server/services/apiGradeAdapter.ts`)
- Serviço completo com fila durável, retries com backoff exponencial, dead-letter queue e idempotência (`src/server/services/apiGradeConnectService.ts`)
- 7 tabelas idempotentes em Neon PostgreSQL (`drizzle/zzzz_apigrade_connect.sql`)
- Painel do utilizador (**Integrações → ApiGrade Connect**)
- Painel administrativo (**Administração → Lojas Ligadas / Integrações → ApiGrade**)
- Emissão não bloqueante de eventos reais de pagamentos (uma indisponibilidade do ApiGrade nunca impede pagamentos)

**Enquanto o contrato oficial do ApiGrade e as credenciais não forem confirmados nos Secrets do Google AI Studio, o sistema apresenta honestamente o estado `Não configurado` / `A aguardar ligação`.**

## Variáveis de Ambiente Necessárias (Backend / Secrets)

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `APIGRADE_BASE_URL` | Sim | URL HTTPS pública do servidor ApiGrade (sem barra final) |
| `APIGRADE_APP_ID` | Sim | Application ID permanente atribuído ao PAGUEI! |
| `APIGRADE_SERVER_SECRET` | Sim | Segredo HMAC-SHA256 servidor-servidor (saída) |
| `APIGRADE_WEBHOOK_SECRET` | Sim | Segredo HMAC-SHA256 para validar eventos recebidos |
| `APIGRADE_ORG_ID` | Não | ID da organização (padrão: `paguei-ao`) |
| `APIGRADE_PROTOCOL_CONFIRMED` | Sim | Definir `true` após confirmar os endpoints oficiais |

### Overrides opcionais de paths
- `APIGRADE_PATH_REGISTER` (padrão: `/connect/v1/apps/register`)
- `APIGRADE_PATH_HEALTH` (padrão: `/connect/v1/health`)
- `APIGRADE_PATH_CATALOG` (padrão: `/connect/v1/apps/{appId}/events`)
- `APIGRADE_PATH_DISPATCH` (padrão: `/connect/v1/events`)
- `APIGRADE_PATH_REVOKE` (padrão: `/connect/v1/apps/{appId}/revoke`)

## Segurança & Assinatura

- **Headers enviados pelo PAGUEI!:** `x-apigrade-app-id`, `x-apigrade-org-id`, `x-apigrade-timestamp`, `x-apigrade-signature`, `Idempotency-Key`
- **Fórmula HMAC-SHA256:** `sha256=` + hex(`HMAC-SHA256(secret, `${timestamp}.${rawBody}`)`)
- **Janela anti-replay:** 300 segundos (5 minutos)
- **Endpoint recetor no PAGUEI!:** `POST /api/v1/apigrade/events/inbound` (usa raw bytes antes de `express.json()`)

## Eventos Nativos Ativamente Emitidos

- `payment.created`, `payment.pending`, `payment.succeeded`, `payment.failed`, `payment.cancelled`, `payment.refunded`
- `checkout.completed`, `customer.created`, `customer.updated`
- `payout.created`, `payout.completed`, `payout.failed`

Eventos reservados (não emitidos por ainda não existirem esses módulos no PAGUEI!):
- `order.created`, `order.updated`, `subscription.created`, `subscription.updated`, `subscription.cancelled`
