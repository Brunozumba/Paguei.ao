import { ensureNeonSchemaReady } from '../../src/server/db/autoMigrate.ts';
import { isNeonConfigured } from '../../src/server/db/client.ts';
import { handleApiGradePaymentWebhook } from '../../src/server/services/apiGradePaymentWebhook.ts';
import type { ApiRequest, ApiResponse } from '../_lib/paymentCore.ts';

export const config = {
  api: { bodyParser: false },
};

/** Legacy path retained for compatibility; it now accepts only normalized ApiGrade callbacks. */
export default async function handler(req: ApiRequest & { rawBody?: Buffer }, res: ApiResponse) {
  if (process.env.NODE_ENV === 'production' && !isNeonConfigured()) {
    res.status(503).json({ received: false, error: 'DATABASE_NOT_CONFIGURED' });
    return;
  }
  try {
    await ensureNeonSchemaReady();
  } catch {
    res.status(503).json({ received: false, error: 'DATABASE_NOT_READY', retry: true });
    return;
  }
  await handleApiGradePaymentWebhook(req, res);
}
