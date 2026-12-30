import type { ZodSchema } from 'zod';

export interface ServerRequest {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  query?: Record<string, unknown>;
  ip?: string;
}

export interface ServerResponse {
  status: (code: number) => ServerResponse;
  json: (payload: unknown) => void;
  setHeader?: (name: string, value: string | string[]) => void;
  end?: (body?: string) => void;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getHeader(req: ServerRequest, name: string): string {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return String(val[0] ?? '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

export function getClientIp(req: ServerRequest): string {
  const forwarded = getHeader(req, 'x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  const realIp = getHeader(req, 'x-real-ip');
  if (realIp) return realIp;
  return req.ip || '127.0.0.1';
}

export function parseCookies(req: ServerRequest): Record<string, string> {
  const cookieHeader = getHeader(req, 'cookie');
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export const SESSION_COOKIE_NAME = 'paguei_sid';
export const REFRESH_COOKIE_NAME = 'paguei_rt';

export function isSecureRequest(req: ServerRequest): boolean {
  const proto = getHeader(req, 'x-forwarded-proto').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  const host = getHeader(req, 'x-forwarded-host') || getHeader(req, 'host');
  return Boolean(host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1'));
}

export function appendSetCookie(res: ServerResponse, cookieLine: string): void {
  if (!res.setHeader) return;
  const existing = (res as unknown as { getHeader?: (n: string) => unknown }).getHeader?.('Set-Cookie');
  if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing.map(String), cookieLine]);
  } else if (typeof existing === 'string' && existing) {
    res.setHeader('Set-Cookie', [existing, cookieLine]);
  } else {
    res.setHeader('Set-Cookie', [cookieLine]);
  }
}

export function setAuthCookies(
  req: ServerRequest,
  res: ServerResponse,
  sessionToken: string,
  refreshToken: string,
): void {
  const secure = isSecureRequest(req);
  const attrs = secure
    ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/'
    : 'HttpOnly; SameSite=Lax; Path=/';

  appendSetCookie(
    res,
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}; Max-Age=${60 * 60 * 12}; ${attrs}`,
  );
  appendSetCookie(
    res,
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}; Max-Age=${60 * 60 * 24 * 14}; ${attrs}`,
  );
}

export function clearAuthCookies(req: ServerRequest, res: ServerResponse): void {
  const secure = isSecureRequest(req);
  const attrs = secure
    ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/'
    : 'HttpOnly; SameSite=Lax; Path=/';
  appendSetCookie(res, `${SESSION_COOKIE_NAME}=; Max-Age=0; ${attrs}`);
  appendSetCookie(res, `${REFRESH_COOKIE_NAME}=; Max-Age=0; ${attrs}`);
}

export function verifyCsrfForCookieMutation(req: ServerRequest): void {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;

  // API Key / OAuth Bearer requests are immune to browser CSRF
  const auth = getHeader(req, 'authorization');
  const xApiKey = getHeader(req, 'x-api-key');
  if (auth.startsWith('Bearer ') || xApiKey) return;

  // Custom header check (blocks cross-site HTML form CSRF)
  const xrw = getHeader(req, 'x-requested-with');
  if (xrw) return;

  const origin = getHeader(req, 'origin');
  const referer = getHeader(req, 'referer');
  const host = (getHeader(req, 'x-forwarded-host') || getHeader(req, 'host')).split(',')[0].trim().toLowerCase();

  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost === host) return;
    } catch {
      throw new ApiError(403, 'CSRF_ORIGIN_INVALID', 'Origem do pedido inválida.');
    }
    throw new ApiError(403, 'CSRF_ORIGIN_MISMATCH', 'Pedido bloqueado por protecção CSRF.');
  }

  if (referer && host) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      if (refererHost === host) return;
    } catch {
      throw new ApiError(403, 'CSRF_REFERER_INVALID', 'Cabeçalho Referer inválido.');
    }
    throw new ApiError(403, 'CSRF_ORIGIN_MISMATCH', 'Pedido bloqueado por protecção CSRF.');
  }

  throw new ApiError(
    403,
    'CSRF_CHECK_FAILED',
    'Pedido bloqueado por protecção CSRF (cabeçalho de origem ou X-Requested-With em falta).',
  );
}

export function parseBody<T>(schema: ZodSchema<T>, rawBody: unknown): T {
  const result = schema.safeParse(rawBody ?? {});
  if (!result.success) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Os dados enviados são inválidos. Verifique os campos obrigatórios.',
      result.error.issues.map((i) => ({
        field: i.path.join('.'),
        message: i.message,
      })),
    );
  }
  return result.data;
}

export function getQueryMap(req: ServerRequest): Record<string, string> {
  const out: Record<string, string> = {};
  if (req.url && req.url.includes('?')) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      for (const [k, v] of parsed.searchParams.entries()) {
        if (k === '__route') continue;
        out[k] = v;
      }
    } catch {
      // ignore
    }
  }
  if (req.query) {
    for (const [k, v] of Object.entries(req.query)) {
      if (k === '__route') continue;
      if (typeof v === 'string') out[k] = v;
      else if (Array.isArray(v) && typeof v[0] === 'string') out[k] = v[0];
    }
  }
  return out;
}

export function parsePagination(query: Record<string, string>): {
  page: number;
  limit: number;
  offset: number;
} {
  const page = Math.max(1, Number.parseInt(query.page || '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit || '20', 10) || 20));
  return { page, limit, offset: (page - 1) * limit };
}

export function sendOk(res: ServerResponse, data: unknown, status = 200, meta?: Record<string, unknown>): void {
  res.status(status).json({
    ok: true,
    data,
    ...(meta ? { meta } : {}),
  });
}

export function sendError(res: ServerResponse, err: unknown): void {
  if (err instanceof ApiError) {
    res.status(err.status).json({
      ok: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  console.error('[PAGUEI API ERROR]', err instanceof Error ? err.message : err);
  res.status(500).json({
    ok: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Ocorreu um erro interno no servidor. Tente novamente.',
    },
  });
}

export function isSafePublicWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const rawHost = parsed.hostname.toLowerCase().trim();
    const host = rawHost.replace(/^\[|\]$/g, '');
    if (!host) return false;
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::' ||
      host === '::1' ||
      host === '0:0:0:0:0:0:0:1' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(host) ||
      /^0\./.test(host) ||
      // Block IPv6 private (fc00::/7), link-local (fe80::/10), and IPv4-mapped addresses (::ffff:)
      /^f[cd][0-9a-f]{2}:/.test(host) ||
      /^fe[89ab][0-9a-f]:/.test(host) ||
      host.startsWith('::ffff:') ||
      host.startsWith('0:0:0:0:0:ffff:') ||
      // Block decimal/hex/octal obfuscated IPv4 literals (e.g. 2130706433, 0x7f000001)
      /^\d+$/.test(host) ||
      /^0x[0-9a-f]+$/.test(host) ||
      /^0[0-7]+\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isValidRedirectUri(rawUrl: string): boolean {
  try {
    if (rawUrl.includes('*')) return false;
    const parsed = new URL(rawUrl);
    if (parsed.hash) return false;
    if (parsed.protocol === 'https:') return true;
    // Allow loopback only for local developer testing per RFC 8252
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
