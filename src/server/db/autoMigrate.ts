import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { createPgPoolConfig, getDirectDatabaseUrl, getPgPool, isNeonConfigured } from './client.ts';

const MIGRATION_LOCK_KEY = 7248341; // Advisory lock ID unique to PAGUEI!

let cachedMigrationPromise: Promise<AutoMigrateResult> | null = null;
let cachedSchemaReadyPromise: Promise<void> | null = null;

export interface AutoMigrateResult {
  ok: boolean;
  executed: boolean;
  appliedFiles: string[];
  skippedFiles: string[];
  message: string;
}

function locateDrizzleDir(): string | null {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'drizzle'),
    path.resolve(currentDir, '../../../drizzle'),
    path.resolve(currentDir, '../../drizzle'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
      return dir;
    }
  }
  return null;
}

/**
 * Runs idempotent Drizzle SQL migrations + essential platform catalog seed
 * (payment_methods, payment_providers, system_settings) under a PostgreSQL
 * advisory lock. Safe for concurrent Vercel Serverless cold starts.
 */
export async function runNeonAutoMigrations(force = false): Promise<AutoMigrateResult> {
  if (!isNeonConfigured()) {
    return {
      ok: true,
      executed: false,
      appliedFiles: [],
      skippedFiles: [],
      message:
        'Modo memory-dev ativo. Defina DATABASE_URL (ou conecte Neon na Vercel) para ativar automaticamente as 44 tabelas PostgreSQL.',
    };
  }

  if (!force && cachedMigrationPromise) {
    return cachedMigrationPromise;
  }

  const execute = async (): Promise<AutoMigrateResult> => {
    const drizzleDir = locateDrizzleDir();
    if (!drizzleDir) {
      return {
        ok: false,
        executed: false,
        appliedFiles: [],
        skippedFiles: [],
        message: 'Diretório drizzle/ não encontrado no pacote do servidor.',
      };
    }

    const sqlFiles = fs
      .readdirSync(drizzleDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    if (sqlFiles.length === 0) {
      return {
        ok: false,
        executed: false,
        appliedFiles: [],
        skippedFiles: [],
        message: 'Nenhum ficheiro SQL de migração encontrado em drizzle/.',
      };
    }

    const connectionString = getDirectDatabaseUrl();
    const pool = new Pool(createPgPoolConfig(connectionString, {
      max: 1,
      connectionTimeoutMillis: 12_000,
    }));

    const appliedFiles: string[] = [];
    const skippedFiles: string[] = [];

    let client: import('pg').PoolClient | null = null;
    try {
      client = await pool.connect();
      await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);

      await client.query(`
        CREATE TABLE IF NOT EXISTS _paguei_migrations (
          name TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      for (const file of sqlFiles) {
        const already = await client.query(
          'SELECT 1 FROM _paguei_migrations WHERE name = $1 LIMIT 1',
          [file],
        );
        if (already.rowCount && already.rowCount > 0) {
          skippedFiles.push(file);
          continue;
        }

        const sqlContent = fs.readFileSync(path.join(drizzleDir, file), 'utf8');
        await client.query('BEGIN');
        try {
          await client.query(sqlContent);
          await client.query(
            'INSERT INTO _paguei_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING',
            [file],
          );
          await client.query('COMMIT');
          appliedFiles.push(file);
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        }
      }

      // Ensure essential payment catalog & settings rows exist (idempotent)
      await client.query(`
        INSERT INTO system_settings (id, fee_percent, min_payout_aoa, auto_approve_merchants, maintenance_mode, config)
        VALUES ('global', 4.00, 5000, FALSE, FALSE, '{"currency":"AOA","country":"AO"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO payment_methods (id, code, name, country, currency, active)
        VALUES
          ('pm_mcx', 'mcx_express', 'Multicaixa Express', 'AO', 'AOA', TRUE),
          ('pm_ref', 'bank_reference', 'Referência Bancária ATM', 'AO', 'AOA', TRUE),
          ('pm_lnk', 'payment_link', 'Link de Pagamento', 'AO', 'AOA', TRUE)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO payment_providers (id, code, display_name, supports_split, supports_refunds, active)
        VALUES
          ('prov_momenu', 'momenu', 'Fornecedor Principal AO', TRUE, FALSE, TRUE),
          ('prov_sandbox', 'sandbox_internal', 'PAGUEI! Sandbox', TRUE, TRUE, TRUE)
        ON CONFLICT (id) DO NOTHING;
      `);

      return {
        ok: true,
        executed: appliedFiles.length > 0,
        appliedFiles,
        skippedFiles,
        message:
          appliedFiles.length > 0
            ? `Neon PostgreSQL pronto: ${appliedFiles.length} migração(ões) aplicada(s) automaticamente.`
            : `Neon PostgreSQL pronto: todas as ${sqlFiles.length} migrações já estavam aplicadas.`,
      };
    } catch (err) {
      cachedMigrationPromise = null;
      return {
        ok: false,
        executed: false,
        appliedFiles,
        skippedFiles,
        message:
          err instanceof Error
            ? `Falha ao inicializar Neon PostgreSQL: ${err.message}`
            : 'Falha ao inicializar Neon PostgreSQL.',
      };
    } finally {
      if (client) {
        await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {});
        client.release();
      }
      await pool.end().catch(() => {});
    }
  };

  cachedMigrationPromise = execute();
  return cachedMigrationPromise;
}

/**
 * Checks the migration ledger through the pooled application connection first.
 * This avoids making every new serverless instance wait on the direct-connection
 * advisory lock when production is already migrated.
 */
async function hasAllNeonMigrationsApplied(): Promise<boolean> {
  const drizzleDir = locateDrizzleDir();
  const pool = getPgPool();
  if (!drizzleDir || !pool) return false;

  const sqlFiles = fs.readdirSync(drizzleDir).filter((file) => file.endsWith('.sql')).sort();
  if (sqlFiles.length === 0) return false;

  try {
    const result = await pool.query(
      'SELECT name FROM _paguei_migrations WHERE name = ANY($1::text[])',
      [sqlFiles],
    );
    const applied = new Set(result.rows.map((row: { name: string }) => String(row.name)));
    return sqlFiles.every((file) => applied.has(file));
  } catch {
    return false;
  }
}

/**
 * Lightweight cold-start guard. Fully migrated deployments use one fast pooled
 * lookup; migrations run only when the ledger is missing or behind.
 */
export async function ensureNeonSchemaReady(): Promise<void> {
  if (!isNeonConfigured()) return;
  if (!cachedSchemaReadyPromise) {
    cachedSchemaReadyPromise = (async () => {
      if (await hasAllNeonMigrationsApplied()) return;
      const result = await runNeonAutoMigrations(false);
      if (!result.ok) throw new Error(result.message);
    })().catch((error) => {
      cachedSchemaReadyPromise = null;
      throw error;
    });
  }
  await cachedSchemaReadyPromise;
}
