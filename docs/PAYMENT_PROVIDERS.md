# Fornecedores de Pagamentos

O Paguei usa um único motor interno e adaptadores independentes. O comerciante não deve configurar credenciais no navegador: todas as chaves ficam no ambiente seguro do servidor.

## IZI Pay — adaptador integrado

O adaptador utiliza a API actual da IZI Pay:

1. Obtém um token OAuth 2.0 com `client_credentials`.
2. Cria pagamentos Multicaixa Express através de `POST /api/payments` com `paymentType=GPO` e `metadata.paymentMethod=onetimepurchase`.
3. Cria referências Multicaixa através de `POST /api/payments` com `paymentType=PPR` e `metadata.referenceType=Dynamic`.
4. Consulta o estado em `GET /api/payments/{paymentId}`.
5. Processa notificações assinadas no endpoint do Paguei.

**Só o estado `Completed` significa que o dinheiro foi recebido.** `Pending` e `Processing` não são pagamentos concluídos.

### Configuração

Defina no ambiente de execução do servidor:

- `PAYMENT_PROVIDER_CODE=izi_pay`
- `IZIPAY_BASE_URL=https://pay.izipay.ao`
- `IZIPAY_CLIENT_ID`
- `IZIPAY_CLIENT_SECRET`
- `IZIPAY_SCOPE=izi-api`
- `IZIPAY_WEBHOOK_SECRET`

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

A integração valida `X-IZI-Signature` como HMAC-SHA256 em Base64 sobre os bytes exactos do corpo HTTP. O endpoint preserva o corpo bruto, verifica a assinatura em tempo constante, regista a entrega de forma idempotente na Neon e só depois reconcilia o pagamento.

A configuração de callbacks que usa apenas `Access-Key` (em vez de assinatura HMAC) não é aceite por este adaptador. Peça à IZI Pay a modalidade de webhook assinada para todos os canais.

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

Pode definir `PAYMENT_PROVIDER_FALLBACK_CODE` com o código do segundo adaptador disponível (`izi_pay` ou `custom_http`).

O Paguei só muda para o fornecedor alternativo quando o principal prova que não criou a cobrança: credenciais em falta ou resposta HTTP 401/403. **Não** muda automaticamente após timeout, erro 5xx, rate limit ou resposta ambígua. Nesses casos, a cobrança pode já existir no fornecedor original; o Paguei mantém o estado pendente e exige reconciliação pelo mesmo identificador/idempotency key.

Os dois fornecedores têm de ter credenciais e segredos de webhook próprios. O Paguei escolhe o segredo pelo tipo de assinatura recebido e guarda o código do fornecedor em cada pagamento.

## Limitações actuais do adaptador IZI Pay

- Split bancário automático não é declarado como suportado; as transferências são geridas pelo fluxo de liquidação do Paguei.
- Reembolsos não são iniciados por este adaptador; a API actual documenta reconciliação de reembolsos, não uma operação genérica de reembolso.
- O modo Sandbox interno continua disponível quando não são fornecidas credenciais Sandbox reais. Esse modo testa o motor Paguei, não a conectividade real com IZI Pay.

## Procedimento de activação seguro

1. Configurar primeiro as credenciais Sandbox reais.
2. Executar os testes automatizados e um pagamento de baixo valor no Sandbox.
3. Confirmar a notificação assinada e a reconciliação na Neon.
4. Só depois solicitar/introduzir as credenciais de Produção e activar o comerciante.
5. Fazer uma transacção real controlada e confirmar o estado `Completed`, o registo na Neon e a liquidação.

Nunca coloque chaves, tokens ou segredos em código, no frontend, em issues ou em commits.
