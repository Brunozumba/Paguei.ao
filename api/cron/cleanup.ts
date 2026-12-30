import { timingSafeEqual } from 'node:crypto';
import { ensureNeonSchemaReady } from '../../src/server/db/autoMigrate.ts';
import { isNeonConfigured } from '../../src/server/db/client.ts';
import { runDataRetentionCleanup } from '../../src/server/services/dataRetentionService.ts';

interface CronRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
}
interface CronResponse {
  status: (code: number) => CronResponse;
  json: (payload: unknown) => void;
}

function isAuthorized(req: CronRequest): boolean {
  const secret = process.env.CRON_SECRET || '';
  const raw = req.headers.authorization;
  const authorization = Array.isArray(raw) ? String(raw[0] ?? '') : String(raw ?? '');
  if (!secret || !authorization.startsWith('Bearer ')) return false;

  const supplied = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export default async function handler(req: CronRequest, res: CronResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }
  if (!isAuthorized(req)) {
    res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
    return;
  }
  if (!isNeonConfigured()) {
    res.status(503).json({ ok: false, error: 'DATABASE_NOT_CONFIGURED' });
    return;
  }

  try {
    await ensureNeonSchemaReady();
    const result = await runDataRetentionCleanup();
    res.status(200).json({ ok: true, data: result });
  } catch (error) {
    console.error('[PAGUEI] Falha na limpeza de retenção', {
      errorName: error instanceof Error ? error.name : 'unknown',
    });
    res.status(503).json({ ok: false, error: 'RETENTION_CLEANUP_FAILED' });
  }
}
