import type { ApiRequest, ApiResponse } from '../_lib/paymentCore.ts';
import {
  handleDbBootstrap,
  handleDbConfig,
  handleDbHealth,
  handleDbInspect,
  handleDbPurge,
} from '../_lib/dbHandlers.ts';

function resolveDbAction(req: ApiRequest): string {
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
      const dbIdx = parts.indexOf('db');
      if (dbIdx !== -1 && parts[dbIdx + 1]) {
        return parts[dbIdx + 1].toLowerCase();
      }
    } catch {
      // ignore malformed url
    }
  }
  return '';
}

/**
 * Consolidated Vercel Serverless Function: /api/db/[action]
 * Handles: bootstrap, config, health, inspect, purge in 1 function slot.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  switch (resolveDbAction(req)) {
    case 'bootstrap':
      await handleDbBootstrap(req, res);
      return;
    case 'config':
      await handleDbConfig(req, res);
      return;
    case 'health':
      await handleDbHealth(req, res);
      return;
    case 'inspect':
      await handleDbInspect(req, res);
      return;
    case 'purge':
      await handleDbPurge(req, res);
      return;
    default:
      res.status(404).json({ ok: false, error: 'DB_ENDPOINT_NOT_FOUND' });
  }
}
