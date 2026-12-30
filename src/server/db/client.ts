import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import { resolveDatabaseUrl, resolveDirectDatabaseUrl } from '../config/env.ts';
import * as schema from './schema.ts';

let pool: Pool | null = null;
let dbInstance: NodePgDatabase<typeof schema> | null = null;

export function getDatabaseUrl(): string {
  return resolveDatabaseUrl();
}

export function getDirectDatabaseUrl(): string {
  return resolveDirectDatabaseUrl();
}

export function isNeonConfigured(): boolean {
  const url = getDatabaseUrl();
  return /^postgres(ql)?:\/\//i.test(url);
}

export function getDatabaseHostLabel(): string {
  const url = getDatabaseUrl();
  if (!url) return 'memory-dev (sem DATABASE_URL)';
  try {
    return new URL(url).host;
  } catch {
    return 'neon.tech';
  }
}

/** Build a PostgreSQL pool config with certificate verification enabled for remote DBs. */
export function createPgPoolConfig(
  connectionString: string,
  overrides: Partial<PoolConfig> = {},
): PoolConfig {
  const url = new URL(connectionString);
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(hostname);

  // node-postgres may replace its `ssl` object if SSL parameters are present
  // in the connection string. Strip them so remote links cannot weaken TLS.
  const sslQueryKeys = new Set(['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'sslpassword']);
  for (const key of [...url.searchParams.keys()]) {
    if (sslQueryKeys.has(key.toLowerCase())) url.searchParams.delete(key);
  }

  return {
    connectionString: url.toString(),
    ...overrides,
    ...(isLocal ? {} : { ssl: { rejectUnauthorized: true } }),
  };
}

export function getPgPool(): Pool | null {
  if (!isNeonConfigured()) return null;
  if (!pool) {
    pool = new Pool(createPgPoolConfig(getDatabaseUrl(), {
      max: 10,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 8_000,
    }));
  }
  return pool;
}

export function getDb(): NodePgDatabase<typeof schema> | null {
  const pgPool = getPgPool();
  if (!pgPool) return null;
  if (!dbInstance) {
    dbInstance = drizzle(pgPool, { schema });
  }
  return dbInstance;
}

export async function checkDatabaseHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  latencyMs?: number;
}> {
  const pgPool = getPgPool();
  if (!pgPool) {
    return { configured: false, connected: false };
  }
  const started = performance.now();
  try {
    await pgPool.query('SELECT 1');
    return {
      configured: true,
      connected: true,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
    };
  } catch {
    return {
      configured: true,
      connected: false,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
    };
  }
}

export async function closeDbPool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
    dbInstance = null;
  }
}
