import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse as NodeServerResponse } from 'node:http';
import { getEnvConfig } from '../config/env.ts';
import { betterAuthSchema } from '../db/betterAuthSchema.ts';
import { getPgPool, isNeonConfigured } from '../db/client.ts';
import type { ServerRequest } from '../lib/http.ts';

function buildTrustedOrigins(baseUrl: string, authorizedDomains: string[]): string[] {
  const origins = new Set<string>([
    baseUrl,
    'https://paguei.ao',
    'https://*.paguei.ao',
    'https://pagueiao.vercel.app',
    'https://*.vercel.app',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  for (const domain of authorizedDomains) {
    const clean = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
    if (!clean) continue;
    if (clean.startsWith('localhost') || clean.startsWith('127.0.0.1')) {
      origins.add(`http://${clean}`);
    } else {
      origins.add(`https://${clean}`);
    }
  }
  return Array.from(origins);
}

type BetterAuthInstance = ReturnType<typeof createBetterAuthInstance>;

let cachedAuth: BetterAuthInstance | null = null;
let cachedNodeHandler: ((req: IncomingMessage, res: NodeServerResponse) => Promise<void>) | null = null;

function createBetterAuthInstance() {
  const pgPool = getPgPool();
  if (!pgPool) {
    throw new Error('Neon PostgreSQL não está configurado para Better Auth.');
  }
  const env = getEnvConfig();
  const baseURL = (env.betterAuthUrl || env.appUrl || 'https://pagueiao.vercel.app').replace(/\/+$/, '');
  const secret = env.betterAuthSecret || env.sessionSecret;
  const isHttps = baseURL.startsWith('https://');
  const db = drizzle(pgPool, { schema: betterAuthSchema });

  return betterAuth({
    appName: 'PAGUEI! Angola',
    baseURL,
    basePath: '/api/auth',
    secret,
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: betterAuthSchema,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      requireEmailVerification: process.env.BETTER_AUTH_REQUIRE_EMAIL_VERIFICATION === 'true',
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh session expiry daily
      cookieCache: {
        enabled: true,
        maxAge: 60 * 5, // 5 min signed cookie cache
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
    },
    trustedOrigins: buildTrustedOrigins(baseURL, env.authorizedDomains),
    advanced: {
      useSecureCookies: isHttps || env.isProd,
      defaultCookieAttributes: {
        httpOnly: true,
        secure: isHttps || env.isProd,
        sameSite: isHttps || env.isProd ? 'none' : 'lax',
        path: '/',
      },
      cookiePrefix: 'paguei-ba',
    },
  });
}

/**
 * Returns true when Better Auth can run against Neon PostgreSQL.
 * Safe to call in unconfigured dev/test environments without throwing.
 */
export function isBetterAuthConfigured(): boolean {
  return isNeonConfigured();
}

export function getBetterAuth(): BetterAuthInstance | null {
  if (!isNeonConfigured()) return null;
  if (!cachedAuth) {
    cachedAuth = createBetterAuthInstance();
  }
  return cachedAuth;
}

export function getBetterAuthNodeHandler():
  | ((req: IncomingMessage, res: NodeServerResponse) => Promise<void>)
  | null {
  const auth = getBetterAuth();
  if (!auth) return null;
  if (!cachedNodeHandler) {
    cachedNodeHandler = toNodeHandler(auth);
  }
  return cachedNodeHandler;
}

export interface BetterAuthSessionUser {
  sessionId: string;
  userId: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

/**
 * Safely resolves an active Better Auth session from request cookies/headers.
 * Returns null if Better Auth is unconfigured or the request has no valid session.
 */
export async function resolveBetterAuthSession(
  req: ServerRequest,
): Promise<BetterAuthSessionUser | null> {
  const auth = getBetterAuth();
  if (!auth) return null;
  try {
    const headers = fromNodeHeaders(req.headers as IncomingHttpHeaders);
    const result = await auth.api.getSession({ headers });
    if (!result?.user?.email || !result?.session?.id) return null;
    return {
      sessionId: result.session.id,
      userId: result.user.id,
      email: result.user.email.trim().toLowerCase(),
      name: result.user.name || '',
      emailVerified: Boolean(result.user.emailVerified),
    };
  } catch {
    return null;
  }
}
