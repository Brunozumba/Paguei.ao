# Política de retenção de dados — PAGUEI!

A limpeza automática é executada diariamente às 03:17 UTC (04:17 em Luanda) pela função `/api/cron/cleanup`. A execução exige o segredo de ambiente `CRON_SECRET`; pedidos sem a autorização correcta são recusados.

## Dados temporários sujeitos a retenção

| Categoria | Regra |
|---|---|
| Sessões | Expiradas ou revogadas há mais de 30 dias |
| Verificações de e-mail | Utilizadas ou expiradas há mais de 7 dias |
| Recuperações de palavra-passe | Utilizadas ou expiradas há mais de 7 dias |
| Códigos OAuth de autorização | Consumidos ou expirados há mais de 1 dia |
| Tokens OAuth de acesso/actualização | Expirados ou revogados há mais de 90 dias |
| Chaves de idempotência | Expiradas há mais de 7 dias |
| Limites de pedidos (rate limit) | Sem actualização há mais de 7 dias |
| Notificações | Lidas há mais de 90 dias; não lidas há mais de 180 dias |
| Eventos e entregas de webhooks | Eventos com mais de 180 dias, excepto quando ainda têm entregas pendentes |
| Recibos técnicos de webhooks do fornecedor | Processados/falhados/em processamento há mais de 180 dias |
| Logs operacionais | Mais de 90 dias |
| Logs de segurança | Mais de 365 dias |

Cada execução limita a eliminação a 5.000 registos por tabela. Se atingir o limite, a tabela é novamente processada na execução seguinte.

## Dados preservados

A limpeza automática **não elimina** utilizadores, perfis, comerciantes, contas bancárias, pagamentos, cobranças, referências, transacções, comissões, transferências, liquidações, reembolsos, pedidos de suporte, configurações, nem registos de auditoria (`audit_logs`).

Os dados financeiros e o histórico de auditoria devem ser conservados de acordo com as obrigações legais, contabilísticas e de conformidade aplicáveis. Esta rotina não substitui uma política formal de arquivo ou retenção legal.

## Segurança e falhas

- A rotina só aceita pedidos GET autenticados com `Authorization: Bearer CRON_SECRET`.
- A limpeza decorre numa transacção PostgreSQL; se uma instrução falhar, a transacção é revertida.
- A rotina não regista nem devolve dados pessoais ou segredos.
- Se a Neon estiver indisponível, a função falha sem recorrer a armazenamento em memória.

## Limpeza manual pela administração

A limpeza manual está limitada a logs operacionais não classificados como segurança e aos contadores agregados de visualizações. Anúncios, links, tickets, utilizadores, comerciantes, dados de pagamento, movimentos financeiros e auditoria não podem ser apagados por esta função.
