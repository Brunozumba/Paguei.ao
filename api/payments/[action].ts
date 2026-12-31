import type { ServerRequest as ApiRequest, ServerResponse as ApiResponse } from '../../src/server/lib/http.ts';
import { ensureNeonSchemaReady } from '../../src/server/db/autoMigrate.ts';
import { isNeonConfigured } from '../../src/server/db/client.ts';
import {
  handlePaymentHealth,
  handlePaymentMcx,
  handlePaymentReference,
  handlePaymentStatus,
} from '../_lib/paymentHandlers.ts';

function resolvePaymentAction(req: ApiRequest): string {
  const fromQuery = req.query?.action;
  if (typeof fromQuery === 'string' && fromQuery.trim()) {
    return fromQuery.trim().toLowerCase();
  }
  if (Array.isArray(fromQuery) && typeof fromQuery[0] === 'string' && fromQuery[0].trim()) {
    return fromQuery[0].trim().toLowerCase();
  }
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const parts = parsed.pathname.split('/').filter(Boolean);
      const payIdx = parts.indexOf('payments');
      if (payIdx !== -1 && parts[payIdx + 1]) {
        return parts[payIdx + 1].toLowerCase();
      }
    } catch {
      // ignore malformed url
    }
  }
  return '';
}

/**
 * Consolidated Vercel Serverless Function: /api/payments/[action]
 * Handles: health, mcx, reference, status in 1 function slot.
 * Note: /api/payments/webhook stays in its dedicated static file (bodyParser: false for raw HMAC).
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  const action = resolvePaymentAction(req);
  if (['mcx', 'reference', 'status'].includes(action)) {
    if (process.env.NODE_ENV === 'production' && !isNeonConfigured()) {
      res.status(503).json({ success: false, error: 'DATABASE_NOT_CONFIGURED', message: 'A base de dados de pagamentos não está configurada.' });
      return;
    }
    try {
      await ensureNeonSchemaReady();
    } catch (error) {
      console.error('[PAGUEI] Neon indisponível antes da operação de pagamento', { action, errorName: error instanceof Error ? error.name : 'unknown' });
      res.status(503).json({ success: false, error: 'DATABASE_NOT_READY', message: 'A base de dados ainda não está pronta. Nenhuma cobrança foi enviada ao fornecedor.' });
      return;
    }
  }

  switch (action) {
    case 'health':
      await handlePaymentHealth(req, res);
      return;
    case 'mcx':
      await handlePaymentMcx(req, res);
      return;
    case 'reference':
      await handlePaymentReference(req, res);
      return;
    case 'status':
      await handlePaymentStatus(req, res);
      return;
    default:
      res.status(404).json({ ok: false, error: 'PAYMENT_ENDPOINT_NOT_FOUND' });
  }
}
