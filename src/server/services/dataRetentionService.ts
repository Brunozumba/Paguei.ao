import { getPgPool } from '../db/client.ts';
import { recordAuditLog } from './auditService.ts';

const BATCH_LIMIT = 5000;

const CLEANUP_STATEMENTS: Array<{ table: string; sql: string }> = [
  {
    table: 'sessions',
    sql: `WITH doomed AS (
      SELECT id FROM sessions
      WHERE expires_at < NOW() - INTERVAL '30 days'
         OR revoked_at < NOW() - INTERVAL '30 days'
      ORDER BY expires_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM sessions s USING doomed d WHERE s.id = d.id`,
  },
  {
    table: 'email_verifications',
    sql: `WITH doomed AS (
      SELECT id FROM email_verifications
      WHERE expires_at < NOW() - INTERVAL '7 days'
         OR verified_at < NOW() - INTERVAL '7 days'
      ORDER BY created_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM email_verifications v USING doomed d WHERE v.id = d.id`,
  },
  {
    table: 'password_resets',
    sql: `WITH doomed AS (
      SELECT id FROM password_resets
      WHERE expires_at < NOW() - INTERVAL '7 days'
         OR used_at < NOW() - INTERVAL '7 days'
      ORDER BY created_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM password_resets p USING doomed d WHERE p.id = d.id`,
  },
  {
    table: 'oauth_authorization_codes',
    sql: `WITH doomed AS (
      SELECT id FROM oauth_authorization_codes
      WHERE expires_at < NOW() - INTERVAL '1 day'
         OR consumed_at < NOW() - INTERVAL '1 day'
      ORDER BY created_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM oauth_authorization_codes c USING doomed d WHERE c.id = d.id`,
  },
  {
    table: 'oauth_access_tokens',
    sql: `WITH doomed AS (
      SELECT id FROM oauth_access_tokens
      WHERE expires_at < NOW() - INTERVAL '90 days'
         OR revoked_at < NOW() - INTERVAL '90 days'
      ORDER BY created_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM oauth_access_tokens t USING doomed d WHERE t.id = d.id`,
  },
  {
    table: 'oauth_refresh_tokens',
    sql: `WITH doomed AS (
      SELECT id FROM oauth_refresh_tokens
      WHERE expires_at < NOW() - INTERVAL '90 days'
         OR revoked_at < NOW() - INTERVAL '90 days'
      ORDER BY created_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM oauth_refresh_tokens t USING doomed d WHERE t.id = d.id`,
  },
  {
    table: 'idempotency_keys',
    sql: `WITH doomed AS (
      SELECT id FROM idempotency_keys
      WHERE expires_at < NOW() - INTERVAL '7 days'
      ORDER BY expires_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM idempotency_keys k USING doomed d WHERE k.id = d.id`,
  },
  {
    table: 'rate_limit_records',
    sql: `WITH doomed AS (
      SELECT id FROM rate_limit_records
      WHERE updated_at < NOW() - INTERVAL '7 days'
      ORDER BY updated_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM rate_limit_records r USING doomed d WHERE r.id = d.id`,
  },
  {
    table: 'notifications',
    sql: `WITH doomed AS (
      SELECT id FROM notifications
      WHERE (read_at IS NOT NULL AND read_at < NOW() - INTERVAL '90 days')
         OR (read_at IS NULL AND created_at < NOW() - INTERVAL '180 days')
      ORDER BY created_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM notifications n USING doomed d WHERE n.id = d.id`,
  },
  {
    table: 'webhook_events',
    sql: `WITH doomed AS (
      SELECT e.id
      FROM webhook_events e
      WHERE e.created_at < NOW() - INTERVAL '180 days'
        AND NOT EXISTS (
          SELECT 1 FROM webhook_deliveries d
          WHERE d.webhook_event_id = e.id AND d.status = 'pending'
        )
      ORDER BY e.created_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM webhook_events e USING doomed d WHERE e.id = d.id`,
  },
  {
    table: 'provider_webhook_receipts',
    sql: `WITH doomed AS (
      SELECT id FROM provider_webhook_receipts
      WHERE status IN ('processed', 'failed', 'processing')
        AND received_at < NOW() - INTERVAL '180 days'
      ORDER BY received_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM provider_webhook_receipts r USING doomed d WHERE r.id = d.id`,
  },
  {
    table: 'system_logs_operational',
    sql: `WITH doomed AS (
      SELECT id FROM system_logs
      WHERE level <> 'security'
        AND created_at < NOW() - INTERVAL '90 days'
      ORDER BY created_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM system_logs l USING doomed d WHERE l.id = d.id`,
  },
  {
    table: 'system_logs_security',
    sql: `WITH doomed AS (
      SELECT id FROM system_logs
      WHERE level = 'security'
        AND created_at < NOW() - INTERVAL '365 days'
      ORDER BY created_at
      LIMIT ${BATCH_LIMIT}
    )
    DELETE FROM system_logs l USING doomed d WHERE l.id = d.id`,
  },
];

export async function runDataRetentionCleanup(): Promise<{
  executedAt: string;
  deletedByTable: Record<string, number>;
  totalDeleted: number;
  batchLimit: number;
  tablesAtBatchLimit: string[];
  preserved: string[];
}> {
  const pool = getPgPool();
  if (!pool) throw new Error('A ligação persistente à base de dados não está configurada.');

  const client = await pool.connect();
  const deletedByTable: Record<string, number> = {};
  try {
    await client.query('BEGIN');
    for (const statement of CLEANUP_STATEMENTS) {
      const result = await client.query(statement.sql);
      deletedByTable[statement.table] = result.rowCount ?? 0;
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  const totalDeleted = Object.values(deletedByTable).reduce((sum, count) => sum + count, 0);
  const tablesAtBatchLimit = Object.entries(deletedByTable)
    .filter(([, count]) => count === BATCH_LIMIT)
    .map(([table]) => table);
  await recordAuditLog({
    actorRole: 'system',
    action: 'system.data_retention_completed',
    resourceType: 'data_retention',
    resourceId: 'daily',
    level: 'info',
    metadata: {
      deletedByTable,
      totalDeleted,
      batchLimit: BATCH_LIMIT,
      tablesAtBatchLimit,
    },
  });

  return {
    executedAt: new Date().toISOString(),
    deletedByTable,
    totalDeleted,
    batchLimit: BATCH_LIMIT,
    tablesAtBatchLimit,
    preserved: [
      'users e perfis',
      'comerciantes e contas bancárias',
      'pagamentos, cobranças e referências',
      'transacções, comissões, transferências e liquidações',
      'reembolsos e registos contabilísticos',
      'audit_logs (histórico de auditoria)',
      'pedidos de suporte e configurações',
    ],
  };
}
