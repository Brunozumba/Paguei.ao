# Fornecedores de Pagamentos

O Paguei usa um único motor interno e adaptadores independentes. O comerciante não deve configurar credenciais no navegador: todas as chaves ficam no ambiente seguro do servidor.

## IZI Pay — adaptador integrado

O adaptador utiliza a API actual da IZI Pay:

1. Obtém um token OAuth 2.0 com `client_credentials`.
2. Cria pagamentos Multicaixa Express através de `POST /api/payments` com `paymentType=GPO` e `metadata.paymentMethod=onetimepurchase`.
3. Cria referências Multicaixa através de `POST /api/references/ppr` com `referenceType=Dynamic` e uma referência numérica estável.
4. Consulta GPO em `GET /api/payments/{paymentId}` e referências em `GET /api/references/ppr/{reference}`.
5. Processa notificações assinadas para todos os canais ou Access-Key para referências.

**Só o estado `Completed` significa que o dinheiro foi recebido.** `Pending` e `Processing` não são pagamentos concluídos.

### Configuração

Defina no ambiente de execução do servidor:

- `PAYMENT_PROVIDER_CODE=izi_pay`
- `IZIPAY_BASE_URL=https://pay.izipay.ao`
- `IZIPAY_CLIENT_ID`
- `IZIPAY_CLIENT_SECRET`
- `IZIPAY_SCOPE=izi-api`
- `IZIPAY_WEBHOOK_SECRET` — assinatura HMAC para webhook de todos os canais.
- `IZIPAY_WEBHOOK_ACCESS_KEY` — alternativa para webhook exclusivo de referências (PPR).

Para usar o Sandbox real no ambiente de testes, configure também:

- `IZIPAY_SANDBOX_BASE_URL=https://pay-sandbox.izipay.ao`
- `IZIPAY_SANDBOX_CLIENT_ID`
- `IZIPAY_SANDBOX_CLIENT_SECRET`
- `IZIPAY_SANDBOX_SCOPE=izi-api`
- `IZIPAY_SANDBOX_WEBHOOK_SECRET`

As credenciais de Sandbox e Produção são diferentes. Solicite-as à IZI Pay através do endereço `suporte@izipay.ao`. A conta tem de estar activada para os métodos pretendidos; o token deve conter o comerciante e o terminal GPO, e a entidade de referências quando aplicável.

### Webhook IZI Pay

Configure a notificação assinada para todos os canais e indique:

`https://SEU-DOMINIO/api/payments/webhook`

Para todos os canais, a integração valida `X-IZI-Signature` como HMAC-SHA256 em Base64 sobre os bytes exactos do corpo HTTP. Para callbacks exclusivos de referências, valida o cabeçalho `Access-Key`. O endpoint preserva o corpo bruto, verifica a autenticação em tempo constante, usa o campo `Id` da notificação PPR para idempotência e só depois reconcilia o pagamento. As respostas IZI incluem `Success: true`, `Obs` e `Id`.

Se escolher Access-Key para referências, configure `IZIPAY_WEBHOOK_ACCESS_KEY` em vez de usar a modalidade assinada. Para GPO e todos os canais, peça à IZI Pay a modalidade de webhook assinada.

## AppyPay — adaptador integrado

O adaptador AppyPay utiliza a API v2.0 para Multicaixa Express (GPO) e Referência (REF). O fluxo implementado:

1. Obtém um token OAuth 2.0 Client Credentials com `client_id`, `client_secret` e `resource`.
2. Consulta primeiro `GET /v2.0/charges/{merchantTransactionId}` para evitar repetir uma cobrança já criada.
3. Cria a cobrança em `POST /v2.0/charges`, com `GPO_{API_KEY}` ou `REF_{API_KEY}`.
4. Consulta o estado através do mesmo `merchantTransactionId`.
5. Recebe webhooks protegidos por HTTP Basic Authentication e reconcilia o evento na Neon.

A AppyPay exige `merchantTransactionId` alfanumérico e com até 15 caracteres. O adaptador gera um identificador determinístico a partir da referência Paguei para manter a mesma operação em tentativas repetidas.

### Configuração AppyPay

Activar com `PAYMENT_PROVIDER_CODE=appy_pay`. Para Produção:

- `APPYPAY_BASE_URL=https://gwy-api.appypay.co.ao`
- `APPYPAY_TOKEN_URL` — confirmar o endpoint OAuth de Produção com a AppyPay. A documentação pública apresenta dois endereços diferentes nos exemplos; não foi assumido um deles.
- `APPYPAY_RESOURCE_ID`
- `APPYPAY_CLIENT_ID`
- `APPYPAY_CLIENT_SECRET`
- `APPYPAY_GPO_API_KEY`
- `APPYPAY_REF_API_KEY`
- `APPYPAY_WEBHOOK_USERNAME`
- `APPYPAY_WEBHOOK_PASSWORD`

Para Sandbox real, configure as variáveis `APPYPAY_SANDBOX_*` correspondentes. O endpoint de cobranças de Sandbox é `https://gwy-api-tst.appypay.co.ao`; o endpoint OAuth de Sandbox e o Resource ID estão pré-preenchidos em `.env.example`, mas continuam a exigir Client ID, Client Secret e API Keys da sua conta Sandbox.

### Webhook AppyPay

Configure no Portal AppyPay o endereço HTTPS público:

`https://SEU-DOMINIO/api/payments/webhook`

Defina o mesmo utilizador e palavra-passe Basic Authentication no portal e nas variáveis `APPYPAY_WEBHOOK_USERNAME` e `APPYPAY_WEBHOOK_PASSWORD`. O Paguei valida o cabeçalho `Authorization: Basic ...`, deduplica notificações e consulta o estado final antes de actualizar o pagamento.

No Sandbox, a documentação AppyPay indica os números de teste GPO `900000000` (sucesso), `900000001` (saldo insuficiente), `900000002` (timeout) e `900000003` (rejeição). Para Referência, a simulação é feita pelo endpoint `/v2.0/mocks/referenceProcessing`. Estes testes devem ser executados apenas no Sandbox.

A AppyPay documenta códigos distintos para pedido aceite e pagamento concluído. O Paguei não considera um pedido aceite como dinheiro recebido; só reconcilia estados finais confirmados.

## Fornecedor HTTP JSON personalizado

O adaptador `custom_http` serve para fornecedores que aceitem o contrato JSON do Paguei. Não transforma automaticamente qualquer API num fornecedor compatível: APIs com autenticação, payloads, estados ou webhooks próprios precisam de um adaptador específico e de testes Sandbox.

Variáveis:

- `PAYMENT_PROVIDER_CODE=custom_http`
- `PAYMENT_PROVIDER_BASE_URL`
- `PAYMENT_PROVIDER_API_KEY`
- `PAYMENT_PROVIDER_CREATE_PATH`
- `PAYMENT_PROVIDER_STATUS_PATH` — tem de conter `{id}`
- `PAYMENT_PROVIDER_AUTH_HEADER=Authorization`
- `PAYMENT_PROVIDER_AUTH_SCHEME=Bearer`
- `PAYMENT_PROVIDER_WEBHOOK_SECRET`
- `PAYMENT_PROVIDER_TIMEOUT_MS=20000`

O endpoint de criação recebe um JSON com referência, montante em AOA, método, descrição e dados do cliente. A resposta tem de incluir um identificador (`id`, `payment_id` ou `transaction_id`) e um estado. O endpoint de consulta deve devolver o estado do mesmo pagamento.

O webhook personalizado usa HMAC-SHA256 com timestamp, no formato `HMAC(secret, timestamp + "." + rawBody)`, enviado nos cabeçalhos `x-webhook-timestamp` e `x-webhook-signature`.

## Fornecedor alternativo e prevenção de cobranças duplicadas

Pode definir `PAYMENT_PROVIDER_FALLBACK_CODE` com o código do segundo adaptador disponível (`izi_pay`, `appy_pay` ou `custom_http`).

O Paguei só muda para o fornecedor alternativo quando o principal prova que não criou a cobrança: credenciais em falta ou resposta HTTP 401/403. **Não** muda automaticamente após timeout, erro 5xx, rate limit ou resposta ambígua. Nesses casos, a cobrança pode já existir no fornecedor original; o Paguei mantém o estado pendente e exige reconciliação pelo mesmo identificador/idempotency key.

Os dois fornecedores têm de ter credenciais e segredos de webhook próprios. O Paguei escolhe o segredo pelo tipo de assinatura recebido e guarda o código do fornecedor em cada pagamento.

## Limitações actuais do adaptador IZI Pay

- Split bancário automático não é declarado como suportado; as transferências são geridas pelo fluxo de liquidação do Paguei.
- Reembolsos não são iniciados pelo adaptador IZI Pay; a API actual documenta reconciliação de reembolsos, não uma operação genérica de reembolso. O adaptador AppyPay também mantém reembolsos desactivados até o fluxo ser validado de ponta a ponta.
- O modo Sandbox interno continua disponível quando não são fornecidas credenciais Sandbox reais. Esse modo testa o motor Paguei, não a conectividade real com IZI Pay.

## Procedimento de activação seguro

1. Configurar primeiro as credenciais Sandbox reais.
2. Executar os testes automatizados e um pagamento de baixo valor no Sandbox.
3. Confirmar a notificação assinada e a reconciliação na Neon.
4. Só depois solicitar/introduzir as credenciais de Produção e activar o comerciante.
5. Fazer uma transacção real controlada e confirmar o estado `Completed`, o registo na Neon e a liquidação.

Nunca coloque chaves, tokens ou segredos em código, no frontend, em issues ou em commits.
