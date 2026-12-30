import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { createPgPoolConfig } from './client.ts';

async function runControlledMigrations() {
  const connectionString = (process.env.DATABASE_URL_UNPOOLED || process.env.DIRECT_URL || process.env.DATABASE_URL || '').trim();
  if (!connectionString) {
    console.error('[db:migrate] DIRECT_URL ou DATABASE_URL não configurado. Configure no .env ou Neon Console.');
    process.exit(1);
  }

  const migrationsDir = path.resolve(process.cwd(), 'drizzle');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const pool = new Pool(createPgPoolConfig(connectionString));

  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS _paguei_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    for (const file of files) {
      const exists = await client.query('SELECT 1 FROM _paguei_migrations WHERE name = $1', [file]);
      if (exists.rowCount && exists.rowCount > 0) {
        console.log(`[db:migrate] Já aplicada: ${file}`);
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO _paguei_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`[db:migrate] Aplicada com sucesso: ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    client.release();
    await pool.end();
  }
}

void runControlledMigrations().catch((err) => {
  console.error('[db:migrate] Falha na migração:', err instanceof Error ? err.message : err);
  process.exit(1);
});
