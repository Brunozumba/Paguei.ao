import {
  getHeader,
  type ServerRequest,
  type ServerResponse,
} from '../src/server/lib/http.ts';
import { authenticateSecretApiKey } from '../src/server/services/apiKeyService.ts';
import { recordAuditLog } from '../src/server/services/auditService.ts';
import { createPaymentLink } from '../src/server/services/commerceService.ts';
import {
  createPayment,
  getMerchantBalanceAndSettlements,
  listPayments,
  listTransactions,
  refundPayment,
} from '../src/server/services/paymentEngine.ts';
import { enforceRateLimit } from '../src/server/services/rateLimitService.ts';

const MCP_TOOLS = [
  {
    name: 'list_payments',
    description: 'Lista os pagamentos do comerciante autenticado no ambiente da API Key.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['created', 'pending', 'succeeded', 'failed', 'cancelled', 'refunded'] },
        limit: { type: 'number', minimum: 1, maximum: 50 },
      },
    },
  },
  {
    name: 'create_payment_link',
    description: 'Cria um link de pagamento PAGUEI! com subdomínio próprio.',
    inputSchema: {
      type: 'object',
      properties: {
        productName: { type: 'string', description: 'Nome do produto ou serviço' },
        amountAoa: { type: 'number', minimum: 2500, description: 'Valor em Kwanzas (AOA · mínimo obrigatório 2.500 AOA)' },
        description: { type: 'string' },
      },
      required: ['productName', 'amountAoa'],
    },
  },
  {
    name: 'list_transactions',
    description: 'Consulta o livro de transacções e comissões do comerciante.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', minimum: 1, maximum: 50 },
      },
    },
  },
  {
    name: 'get_reports',
    description: 'Obtém resumo financeiro: volume, taxas, saldo disponível e pendente.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_settlement_status',
    description: 'Consulta o estado das liquidações e transferências para o IBAN do comerciante.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'create_sandbox_payment',
    description: 'Cria um pagamento via API (MCX Express ou Referência ATM) no ambiente da chave.',
    inputSchema: {
      type: 'object',
      properties: {
        amountAoa: { type: 'number', minimum: 2500, description: 'Valor em Kwanzas (AOA · mínimo obrigatório 2.500 AOA)' },
        customerPhone: { type: 'string' },
        productName: { type: 'string' },
        methodCode: { type: 'string', enum: ['mcx_express', 'bank_reference'] },
      },
      required: ['amountAoa', 'customerPhone'],
    },
  },
  {
    name: 'refund_payment',
    description: 'Reembolsa um pagamento confirmado (requer permissão explícita payments:refund).',
    inputSchema: {
      type: 'object',
      properties: {
        paymentId: { type: 'string' },
        amountAoa: { type: 'number' },
        reason: { type: 'string' },
      },
      required: ['paymentId'],
    },
  },
];

function extractApiKey(req: ServerRequest): string {
  const xKey = getHeader(req, 'x-api-key');
  if (xKey) return xKey;
  const auth = getHeader(req, 'authorization');
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

/**
 * Authenticated MCP (Model Context Protocol) Endpoint — GET / POST /api/mcp
 * Every mutating/query tool call requires a valid Secret API Key (sk_test_... or sk_live_...)
 * with `mcp:execute` permission and records an audit trail.
 */
export default async function handler(req: ServerRequest, res: ServerResponse) {
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'GET') {
    res.status(200).json({
      protocol: 'mcp',
      version: '2025-03-26',
      server: { name: 'paguei-payments-mcp', version: '2.0.0' },
      authentication: 'Bearer sk_test_... / sk_live_... ou header X-API-Key (permissão mcp:execute)',
      tools: MCP_TOOLS,
    });
    return;
  }

  if (method !== 'POST') {
    res.status(405).json({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET ou POST.' } });
    return;
  }

  const rpc = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    id?: unknown;
    method?: string;
    params?: { name?: string; arguments?: Record<string, unknown> };
  };
  const rpcId = rpc.id ?? null;
  const rpcMethod = String(rpc.method || '');

  if (rpcMethod === 'initialize') {
    res.status(200).json({
      jsonrpc: '2.0',
      id: rpcId,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'paguei-payments-mcp', version: '2.0.0' },
      },
    });
    return;
  }

  if (rpcMethod === 'tools/list') {
    res.status(200).json({
      jsonrpc: '2.0',
      id: rpcId,
      result: { tools: MCP_TOOLS },
    });
    return;
  }

  if (rpcMethod !== 'tools/call') {
    res.status(400).json({
      jsonrpc: '2.0',
      id: rpcId,
      error: { code: -32601, message: 'Método MCP não suportado.' },
    });
    return;
  }

  // Authenticate strictly with Secret API Key + mcp:execute permission
  const rawKey = extractApiKey(req);
  if (!rawKey) {
    res.status(401).json({
      jsonrpc: '2.0',
      id: rpcId,
      error: {
        code: -32001,
        message: 'Autenticação obrigatória. Envie Authorization: Bearer sk_test_... ou X-API-Key.',
      },
    });
    return;
  }

  try {
    enforceRateLimit({
      scopeKey: `mcp:${rawKey.slice(0, 18)}`,
      maxRequests: 60,
      windowMs: 60_000,
    });

    const auth = await authenticateSecretApiKey(rawKey, 'mcp:execute');
    const toolName = String(rpc.params?.name || '');
    const args = rpc.params?.arguments ?? {};

    let resultData: unknown;

    if (toolName === 'list_payments') {
      if (!auth.apiKey.permissions.includes('payments:read')) {
        throw new Error("A chave API não tem permissão 'payments:read'.");
      }
      resultData = await listPayments({
        merchantId: auth.merchant.id,
        environment: auth.environment,
        status: typeof args.status === 'string' ? args.status : undefined,
        offset: 0,
        limit: Math.min(50, Math.max(1, Number(args.limit || 20))),
      });
    } else if (toolName === 'create_payment_link') {
      if (!auth.apiKey.permissions.includes('payment_links:create')) {
        throw new Error("A chave API não tem permissão 'payment_links:create'.");
      }
      resultData = await createPaymentLink({
        merchantId: auth.merchant.id,
        environment: auth.environment,
        productName: String(args.productName || 'Produto PAGUEI!'),
        amountAoa: Number(args.amountAoa ?? args.amount ?? 2500),
        description: typeof args.description === 'string' ? args.description : undefined,
      });
    } else if (toolName === 'list_transactions') {
      if (!auth.apiKey.permissions.includes('transactions:read')) {
        throw new Error("A chave API não tem permissão 'transactions:read'.");
      }
      resultData = await listTransactions({
        merchantId: auth.merchant.id,
        environment: auth.environment,
        offset: 0,
        limit: Math.min(50, Math.max(1, Number(args.limit || 20))),
      });
    } else if (toolName === 'get_reports' || toolName === 'get_settlement_status') {
      if (!auth.apiKey.permissions.includes('reports:read')) {
        throw new Error("A chave API não tem permissão 'reports:read'.");
      }
      resultData = await getMerchantBalanceAndSettlements(auth.merchant.id);
    } else if (toolName === 'create_sandbox_payment') {
      if (!auth.apiKey.permissions.includes('payments:create')) {
        throw new Error("A chave API não tem permissão 'payments:create'.");
      }
      resultData = await createPayment({
        merchant: auth.merchant,
        environment: auth.environment,
        amountAoa: Number(args.amountAoa ?? args.amount ?? 2500),
        customerPhone: String(args.customerPhone ?? args.phone ?? ''),
        productName: String(args.productName || 'Cobrança via MCP'),
        methodCode: args.methodCode === 'bank_reference' ? 'bank_reference' : 'mcx_express',
      });
    } else if (toolName === 'refund_payment') {
      if (!auth.apiKey.permissions.includes('payments:refund')) {
        throw new Error("Reembolsos via MCP exigem a permissão explícita 'payments:refund'.");
      }
      resultData = await refundPayment({
        merchantId: auth.merchant.id,
        paymentId: String(args.paymentId || ''),
        amountAoa: typeof args.amountAoa === 'number' ? args.amountAoa : undefined,
        reason: typeof args.reason === 'string' ? args.reason : undefined,
      });
    } else {
      res.status(400).json({
        jsonrpc: '2.0',
        id: rpcId,
        error: { code: -32601, message: `Ferramenta MCP desconhecida: ${toolName}` },
      });
      return;
    }

    await recordAuditLog({
      merchantId: auth.merchant.id,
      action: `mcp.tool.${toolName}`,
      resourceType: 'mcp',
      resourceId: auth.apiKey.id,
      level: 'info',
      metadata: { environment: auth.environment, tool: toolName },
    });

    res.status(200).json({
      jsonrpc: '2.0',
      id: rpcId,
      result: {
        content: [{ type: 'text', text: JSON.stringify(resultData) }],
      },
    });
  } catch (err) {
    res.status(403).json({
      jsonrpc: '2.0',
      id: rpcId,
      error: {
        code: -32002,
        message: err instanceof Error ? err.message : 'Falha na execução MCP.',
      },
    });
  }
}
