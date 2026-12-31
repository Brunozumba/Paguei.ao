import { ensureNeonSchemaReady } from '../../src/server/db/autoMigrate.ts';
import { isNeonConfigured } from '../../src/server/db/client.ts';
import {
  handlePaymentWebhook,
  type RawWebhookRequest,
  type RawWebhookResponse,
} from '../_lib/webhookCore.ts';

/**
 * Express / Node handler: GET / POST /api/payments/webhook (and /api/momenu/webhook)
 * Signed HMAC-SHA256 webhook receiver using raw request bytes.
 */
export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req: RawWebhookRequest, res: RawWebhookResponse) {
  if (process.env.NODE_ENV === 'production' && !isNeonConfigured()) {
    res.status(503).json({ received: false, error: 'DATABASE_NOT_CONFIGURED' });
    return;
  }
  try {
    await ensureNeonSchemaReady();
  } catch (error) {
    console.error('[PAGUEI] Neon indisponível antes do webhook', { errorName: error instanceof Error ? error.name : 'unknown' });
    res.status(503).json({ received: false, error: 'DATABASE_NOT_READY' });
    return;
  }
  await handlePaymentWebhook(req, res, 'PAGUEI! Payment Webhook Receiver');
}
