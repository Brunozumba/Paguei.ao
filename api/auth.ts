import type { IncomingMessage, ServerResponse } from 'node:http';
import { getBetterAuthNodeHandler } from '../src/server/auth/betterAuth.ts';
import { ensureNeonSchemaReady } from '../src/server/db/autoMigrate.ts';

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

  try {
    await ensureNeonSchemaReady();
  } catch (err) {
    console.error('[Better Auth] Neon auto-migration error:', err instanceof Error ? err.message : err);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        ok: false,
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Base de dados temporariamente indisponível.',
        },
      }),
    );
    return;
  }

  const nodeHandler = getBetterAuthNodeHandler();
  if (!nodeHandler) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        ok: false,
        error: {
          code: 'BETTER_AUTH_NOT_CONFIGURED',
          message: 'Defina DATABASE_URL (Neon PostgreSQL) para ativar o Better Auth.',
        },
      }),
    );
    return;
  }

  try {
    await nodeHandler(req, res);
  } catch (err) {
    console.error('[Better Auth] Request error:', err instanceof Error ? err.message : err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          error: {
            code: 'AUTH_INTERNAL_ERROR',
            message: 'Erro ao processar pedido de autenticação.',
          },
        }),
      );
    }
  }
}
