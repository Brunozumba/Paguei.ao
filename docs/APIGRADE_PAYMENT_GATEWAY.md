# Integração de pagamentos Paguei ↔ APIGrade

## Arquitectura

```text
Cliente / Checkout público
          |
          v
Paguei (sessão, API key, comerciante, preços, Neon e livro-razão)
          |
          | HMAC servidor-servidor + Idempotency-Key
          v
APIGrade (orquestração, operações duráveis, fallback seguro, callbacks)
          |
          +---- MoMenu (adaptador do fornecedor)
          |
          +---- AppyPay (adaptador do fornecedor)
          |
          +---- futuros fornecedores com adaptador próprio
```

O frontend Paguei nunca chama MoMenu, AppyPay ou outro processador. Também não recebe API keys dos processadores, IBAN ou NIF bancário do comerciante como parâmetros de autenticação. O Paguei resolve o comerciante e os dados de liquidação na sua própria Neon; o APIGrade recebe apenas a referência e os dados mínimos necessários para encaminhar a operação.

## Variáveis obrigatórias no servidor Paguei

Configurar no runtime do projecto Paguei (Google AI Studio):

| Variável | Finalidade |
| --- | --- |
| `APIGRADE_BASE_URL` | URL HTTPS público do servidor APIGrade, sem adivinhar domínio. |
| `APIGRADE_SERVER_SECRET` | Segredo HMAC partilhado; tem de ser exactamente igual a `APIGRADE_PAGUEI_SERVER_SECRET` no runtime APIGrade. |
| `APIGRADE_APP_ID` | Identidade da aplicação. Valor padrão: `paguei-ao-core`. |
| `APIGRADE_ORG_ID` | Identidade da organização. Valor padrão: `paguei-ao`. |
| `APIGRADE_WEBHOOK_SECRET` | Segredo HMAC para callbacks APIGrade → Paguei (mínimo 32 caracteres). |
| `APP_URL` | URL HTTPS público do Paguei para receber callbacks; se omitido, usa `https://paguei.ai.studio`. |

Não colocar estas variáveis em `VITE_*`, HTML, JavaScript público, checkout ou API responses.

## Variáveis obrigatórias no servidor APIGrade

Configurar no runtime onde o servidor APIGrade está efectivamente hospedado:

| Variável | Finalidade |
| --- | --- |
| `DATABASE_URL` | Neon PostgreSQL para operações e webhooks duráveis. |
| `APIGRADE_ENCRYPTION_KEY` | Chave de encriptação obrigatória em produção (mínimo 32 caracteres). |
| `APIGRADE_PAGUEI_SERVER_SECRET` | Mesmo valor que `APIGRADE_SERVER_SECRET` no Paguei. |
| `APIGRADE_PAGUEI_APP_ID` | Mesmo ID configurado no Paguei, padrão `paguei-ao-core`. |
| `APIGRADE_PAGUEI_ORG_ID` | Mesmo ID configurado no Paguei, padrão `paguei-ao`. |
| `PAYMENT_PROVIDER_CODE` | Adaptador principal, inicialmente `momenu`. |
| `PAYMENT_PROVIDER_FALLBACK_CODE` | Opcional; deixar vazio até o segundo fornecedor estar validado em Sandbox. |
| Credenciais do fornecedor | Apenas no APIGrade, separadas por Sandbox e Produção. |

A primeira chamada HMAC válida cria a integração interna `paguei-core` na categoria `payments`, associada ao Super Admin activo no APIGrade. O APIGrade tem de ter pelo menos um Super Admin activo e o PostgreSQL acessível.

## Endpoints

Paguei → APIGrade:
- `GET /api/v1/payments/health?environment=production|test` — verificação sem cobrança.
- `POST /api/v1/payments/charges` — operação de cobrança normalizada.
- `GET /api/v1/payments/charges/:paymentId` — consulta e reconciliação.
- `GET /api/v1/payments/by-idempotency/:idempotencyKey` — recuperação de um POST cuja resposta se perdeu.

APIGrade → Paguei:
- `POST /api/payments/apigrade-webhook` — callback HMAC normalizado.

O Paguei autentica chamadas comerciais através da sessão, API key ou OAuth Paguei. Os endpoints de checkout público aceitam apenas um token assinado pelo servidor ou um slug de link de pagamento activo.

## Protecção contra cobranças duplicadas

1. O checkout gera uma Idempotency-Key estável por tentativa.
2. A mesma chave e os mesmos dados devolvem a operação existente no APIGrade.
3. A mesma chave com dados diferentes devolve conflito.
4. Se a resposta HTTP se perder, o Paguei consulta o APIGrade pela mesma Idempotency-Key.
5. Se o fornecedor tiver resultado ambíguo (timeout ou erro 5xx), o APIGrade mantém a operação como desconhecida/pendente e não envia a cobrança para um segundo fornecedor.
6. O fallback só é permitido perante rejeição de autenticação/configuração inequívoca antes de criar a operação.

## Checkout público e iFrame

O Developer Hub pede ao servidor Paguei um token público assinado. O token contém comerciante, produto, preço, métodos permitidos, ambiente e validade. O browser não escolhe nem pode alterar a identidade do comerciante ou o preço fixo.

Para links de pagamento, o servidor resolve o slug na Neon. Em ambos os casos:
- o montante é validado no servidor;
- o método tem de estar activo no token/link;
- o comerciante tem de estar activo e autorizado no ambiente solicitado;
- a tentativa exige Idempotency-Key;
- o estado pode ser consultado publicamente usando o mesmo token ou slug, mas apenas para pagamentos desse comerciante.

## Estado de produção

Os testes automatizados usam chamadas HTTP simuladas e PostgreSQL de integração. Não executam cobranças reais. Antes de activar Produção, a URL pública do APIGrade, os segredos servidor-servidor e as credenciais do fornecedor têm de estar configurados no runtime real. O endpoint de health confirma a ligação sem enviar pedido MCX nem criar referência.
