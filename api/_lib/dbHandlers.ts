import type { ApiRequest, ApiResponse } from './paymentCore.ts';
import { isOriginAllowed } from './paymentCore.ts';
import {
  checkDatabaseHealth,
  getDatabaseHostLabel,
  isNeonConfigured,
} from '../../src/server/db/client.ts';
import {
  ensureNeonSchemaReady,
  runNeonAutoMigrations,
} from '../../src/server/db/autoMigrate.ts';
import { getStorageMode } from '../../src/server/storage/store.ts';
import {
  inspectPlatformDatabase,
  purgeOperationalTables,
} from '../../src/server/services/platformDataService.ts';
import { parseCookies, SESSION_COOKIE_NAME } from '../../src/server/lib/http.ts';
import { authenticateSessionToken, isAdminRole } from '../../src/server/services/authService.ts';

export async function requireAdminAuth(req: ApiRequest): Promise<{ userId: string } | null> {
  try {
    const authHeader = Array.isArray(req.headers.authorization)
      ? req.headers.authorization[0]
      : req.headers.authorization;
    const bearer =
      typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
    const cookies = parseCookies(
      req as unknown as import('../../src/server/lib/http.ts').ServerRequest,
    );
    const token = bearer || cookies[SESSION_COOKIE_NAME];
    if (!token) return null;
    const session = await authenticateSessionToken(token);
    if (!session || !isAdminRole(session.user.role)) return null;
    return { userId: session.user.id };
  } catch {
    return null;
  }
}

const PURGEABLE_TABLES = [
  'merchant_profiles',
  'transactions',
  'payment_links',
  'support_tickets',
  'platform_announcements',
  'system_logs',
  'page_views',
] as const;

const PURGEABLE_SET = new Set<string>(PURGEABLE_TABLES);

const PROTECTED_TABLES = new Set<string>([
  'users',
  'api_keys',
  'system_settings',
  'admin_staff',
  'webhook_endpoints',
  'site_content',
  'merchants',
]);

function getQueryParam(req: ApiRequest, name: string): string {
  const fromQuery = req.query?.[name];
  if (typeof fromQuery === 'string') return fromQuery.trim();
  if (Array.isArray(fromQuery) && typeof fromQuery[0] === 'string') return fromQuery[0].trim();

  if (req.url && req.url.includes('?')) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      return (parsed.searchParams.get(name) || '').trim();
    } catch {
      return '';
    }
  }
  return '';
}

function getNeonHost(): string {
  return getDatabaseHostLabel();
}

async function runNeonMigrations() {
  return runNeonAutoMigrations(true);
}

// -----------------------------------------------------------------------------
// 1. POST /api/db/bootstrap
// -----------------------------------------------------------------------------
export async function handleDbBootstrap(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const originHeader = Array.isArray(req.headers.origin)
    ? req.headers.origin[0]
    : req.headers.origin;
  const requestHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (!isOriginAllowed(originHeader, requestHost)) {
    res.status(403).json({ ok: false, error: 'Origem não autorizada.' });
    return;
  }

  const admin = await requireAdminAuth(req);
  if (!admin) {
    res.status(403).json({
      ok: false,
      error: 'FORBIDDEN',
      message: 'Apenas administradores autenticados podem executar o bootstrap da base de dados.',
    });
    return;
  }

  const result = await runNeonMigrations();
  res.status(result.ok ? 200 : 500).json(result);
}

// -----------------------------------------------------------------------------
// 2. GET /api/db/config
// -----------------------------------------------------------------------------
export async function handleDbConfig(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ configured: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const admin = await requireAdminAuth(req); if (!admin) { res.status(403).json({ configured: false, error: 'FORBIDDEN', message: 'Apenas administradores autenticados podem consultar a configuração da base de dados.' }); return; } const neonConfigured = isNeonConfigured();
  res.status(200).json({
    configured: neonConfigured,
    engine: 'neon-postgresql',
    storageMode: getStorageMode(),
    host: getNeonHost(),
  });
}

// -----------------------------------------------------------------------------
// 3. GET /api/db/health
// -----------------------------------------------------------------------------
export async function handleDbHealth(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  await ensureNeonSchemaReady();
  const [dbHealth, inspect] = await Promise.all([
    checkDatabaseHealth(),
    inspectPlatformDatabase(undefined, 1),
  ]);

  const storageMode = getStorageMode();
  const host = getNeonHost();
  const hasPostgresUrl = isNeonConfigured(); const admin = await requireAdminAuth(req); const isHealthy = dbHealth.connected && inspect.schemaReady; if (!admin) { res.status(200).json({ ok: isHealthy, status: isHealthy ? 'healthy' : 'degraded' }); return; }

  const message = hasPostgresUrl
    ? dbHealth.connected && inspect.schemaReady
      ? `Neon PostgreSQL ativo em ${host} (${inspect.tablesReady}/${inspect.tablesTotal} tabelas prontas).`
      : `Neon PostgreSQL configurado em ${host} (${inspect.tablesReady}/${inspect.tablesTotal} tabelas prontas). Clique em "Ativar Tabelas" para aplicar migrations.`
    : `Backend PAGUEI! operacional em modo memory-dev (${inspect.tablesReady}/${inspect.tablesTotal} coleções ativas). Defina DATABASE_URL para persistência Neon PostgreSQL.`;

  res.status(200).json({
    ok: dbHealth.connected && inspect.schemaReady,
    connected: dbHealth.connected,
    schemaReady: inspect.schemaReady,
    storageMode,
    host,
    hasPostgresUrl,
    latencyMs: dbHealth.latencyMs,
    tablesReady: inspect.tablesReady,
    tablesTotal: inspect.tablesTotal,
    missingTables: inspect.tables.filter((t) => !t.exists).map((t) => t.table),
    message,
  });
}

// -----------------------------------------------------------------------------
// 4. GET /api/db/inspect
// -----------------------------------------------------------------------------
export async function handleDbInspect(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Método não permitido. Use GET.' });
    return;
  }

  const admin = await requireAdminAuth(req);
  if (!admin) {
    res.status(403).json({
      ok: false,
      error: 'FORBIDDEN',
      message: 'Apenas administradores autenticados podem inspecionar a base de dados.',
    });
    return;
  }

  await ensureNeonSchemaReady();
  const requestedTable = getQueryParam(req, 'table');
  const rawLimit = Number.parseInt(getQueryParam(req, 'limit') || '8', 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 15) : 8;

  const inspect = await inspectPlatformDatabase(requestedTable || undefined, limit);
  res.status(200).json(inspect);
}

// -----------------------------------------------------------------------------
// 5. POST /api/db/purge
// -----------------------------------------------------------------------------
export async function handleDbPurge(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Método não permitido. Use POST.' });
    return;
  }

  const originHeader = Array.isArray(req.headers.origin)
    ? req.headers.origin[0]
    : req.headers.origin;
  const requestHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (!isOriginAllowed(originHeader, requestHost)) {
    res.status(403).json({
      ok: false,
      error: 'Origem não autorizada para limpeza de dados.',
    });
    return;
  }

  const admin = await requireAdminAuth(req);
  if (!admin) {
    res.status(403).json({
      ok: false,
      error: 'FORBIDDEN',
      message: 'Apenas administradores autenticados podem executar limpeza de dados operacionais.',
    });
    return;
  }

  const body = (req.body ?? {}) as {
    confirm?: unknown;
    tables?: unknown;
  };

  if (body.confirm !== 'LIMPAR_DADOS') {
    res.status(400).json({
      ok: false,
      error: 'Confirmação obrigatória em falta (confirm: "LIMPAR_DADOS").',
    });
    return;
  }

  const requestedRaw = Array.isArray(body.tables)
    ? body.tables.filter((t): t is string => typeof t === 'string')
    : [...PURGEABLE_TABLES];

  if (requestedRaw.length === 0) {
    res.status(400).json({
      ok: false,
      error: 'Selecione pelo menos uma categoria operacional para limpar.',
    });
    return;
  }

  const blockedTables = requestedRaw.filter((t) => !PURGEABLE_SET.has(t));
  if (blockedTables.length > 0) {
    const containsProtected = blockedTables.some((t) => PROTECTED_TABLES.has(t));
    res.status(403).json({
      ok: false,
      error: containsProtected
        ? `Bloqueado: tabelas sensíveis protegidas não podem ser eliminadas (${blockedTables.join(', ')}).`
        : `Tabela não permitida para limpeza (${blockedTables.join(', ')}).`,
      protectedTables: [...PROTECTED_TABLES],
      allowedTables: [...PURGEABLE_TABLES],
    });
    return;
  }

  const uniqueTables = [...new Set(requestedRaw)];
  const purged = await purgeOperationalTables(uniqueTables, admin.userId);

  res.status(200).json({
    ok: true,
    remoteConfigured: isNeonConfigured(),
    storageMode: getStorageMode(),
    clearedRemote: purged.clearedRemote,
    totalRequested: uniqueTables.length,
    results: purged.results,
    protectedTables: [...PROTECTED_TABLES],
    executedAt: new Date().toISOString(),
  });
}
