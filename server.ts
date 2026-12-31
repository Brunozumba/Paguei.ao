import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleDbBootstrap as dbBootstrapHandler,
  handleDbConfig as dbConfigHandler,
  handleDbHealth as dbHealthHandler,
  handleDbInspect as dbInspectHandler,
  handleDbPurge as dbPurgeHandler,
} from './api/_lib/dbHandlers.ts';
import { getStorageMode } from './src/server/storage/store.ts';
import { ensureNeonSchemaReady } from './src/server/db/autoMigrate.ts';
import {
  handlePaymentHealth as paymentHealthHandler,
  handlePaymentMcx as mcxPaymentHandler,
  handlePaymentReference as referencePaymentHandler,
  handlePaymentStatus as paymentStatusHandler,
} from './api/_lib/paymentHandlers.ts';
import { handleApiGradePaymentWebhook } from './src/server/services/apiGradePaymentWebhook.ts';
import adminStressTestHandler from './api/admin/stress-test.ts';
import mcpHandler from './api/mcp.ts';
import {
  handleHealthCheck,
  handleOAuthRoute,
  handleV1Route,
} from './src/server/router/v1Router.ts';
import { handleApiGradeInboundEvent } from './src/server/services/apiGradeConnectService.ts';
import betterAuthHandler from './api/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);

  // Security headers (production enforces strict CSP; dev keeps Vite preamble working)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    );
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (req.path.startsWith('/api/') || req.path.startsWith('/oauth/')) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('X-Frame-Options', 'DENY');
    } else {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "base-uri 'self'",
          "object-src 'none'",
          "script-src 'self' https://www.googletagmanager.com https://connect.facebook.net",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' data: https://fonts.gstatic.com",
          "img-src 'self' data: blob: https:",
          "connect-src 'self' https:",
          "worker-src 'self' blob:",
          "manifest-src 'self'",
          "form-action 'self'",
        ].join('; '),
      );
    }
    next();
  });

  // ---------------------------------------------------------------------------
  // 0. Better Auth Endpoints (/api/auth/*) — MUST mount BEFORE express.json()
  //    so Better Auth can parse raw request bodies and cookies cleanly.
  // ---------------------------------------------------------------------------
  app.all('/api/auth/*', (req, res) => {
    void betterAuthHandler(req, res);
  });
  app.all('/api/auth', (req, res) => {
    void betterAuthHandler(req, res);
  });

  // ---------------------------------------------------------------------------
  // 1. Signed Webhook Endpoints — MUST use raw Buffer BEFORE express.json()
  //    so exact request bytes are verified against HMAC-SHA256 signatures.
  // ---------------------------------------------------------------------------
  const rawWebhookMiddleware = express.raw({ type: '*/*', limit: '1mb' });

  // Normalized payment callbacks arrive only from ApiGrade after it has
  // authenticated the actual processor webhook and reconciled provider state.
  app.post('/api/payments/apigrade-webhook', rawWebhookMiddleware, (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    void handleApiGradePaymentWebhook(
      { method: req.method, headers: req.headers, rawBody },
      res,
    );
  });

  // Legacy direct processor callbacks are intentionally disabled.
  app.all(['/api/payments/webhook', '/api/momenu/webhook'], (_req, res) => {
    res.status(410).json({
      received: false,
      error: 'PROVIDER_WEBHOOK_MOVED_TO_APIGRADE',
      message: 'Os webhooks dos fornecedores devem ser configurados no APIGrade. O Paguei só recebe callbacks normalizados em /api/payments/apigrade-webhook.',
    });
  });

  // Raw-body HMAC-verified inbound receiver for PAGUEI! Connect (ApiGrade)
  app.post('/api/v1/apigrade/events/inbound', rawWebhookMiddleware, (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const ts = typeof req.headers['x-apigrade-timestamp'] === 'string' ? req.headers['x-apigrade-timestamp'] : undefined;
    const sig = typeof req.headers['x-apigrade-signature'] === 'string' ? req.headers['x-apigrade-signature'] : undefined;
    const eventId = typeof req.headers['x-apigrade-event-id'] === 'string' ? req.headers['x-apigrade-event-id'] : undefined;
    const ip = (req.headers['x-forwarded-for']?.toString().split(',')[0] || req.socket.remoteAddress || '').trim();
    void handleApiGradeInboundEvent({ rawBody, timestamp: ts, signature: sig, eventIdHeader: eventId, ipAddress: ip })
      .then((result) => {
        res.status(200).json({ ok: true, data: result });
      })
      .catch((err) => {
        const status = err && typeof err.status === 'number' ? err.status : 400;
        const code = err && typeof err.code === 'string' ? err.code : 'INBOUND_EVENT_ERROR';
        const message = err instanceof Error ? err.message : 'Evento rejeitado.';
        res.status(status).json({ ok: false, error: { code, message } });
      });
  });

  // ---------------------------------------------------------------------------
  // 2. JSON Payment, Status, Merchant Charges & Health Endpoints
  // ---------------------------------------------------------------------------
  app.use('/api', express.json({ limit: '512kb' }));

  app.get('/api/payments/health', (req, res) => {
    void paymentHealthHandler(req, res);
  });

  app.post('/api/payments/mcx', (req, res) => {
    void mcxPaymentHandler(req, res);
  });

  app.post('/api/momenu/mcx', (req, res) => {
    void mcxPaymentHandler(req, res);
  });

  app.post('/api/payments/reference', (req, res) => {
    void referencePaymentHandler(req, res);
  });

  app.post('/api/momenu/reference', (req, res) => {
    void referencePaymentHandler(req, res);
  });

  app.get('/api/payments/status', (req, res) => {
    void paymentStatusHandler(req, res);
  });

  app.get('/api/payments/status/:transactionId', (req, res) => {
    void paymentStatusHandler(
      {
        method: req.method,
        headers: req.headers,
        query: {
          ...(req.query as Record<string, string | string[] | undefined>),
          transactionId: req.params.transactionId,
        },
        url: req.url,
      },
      res,
    );
  });

  app.get('/api/health', (req, res) => {
    void handleHealthCheck(req, res).catch((err) => {
      console.error('[Health] Error:', err instanceof Error ? err.message : err);
      if (!res.headersSent) {
        res.status(500).json({ ok: false, error: { code: 'HEALTH_ERROR', message: 'Health check failed.' } });
      }
    });
  });

  app.use('/api/v1', (req, res) => {
    const pathname = (req.originalUrl || req.url || '').split('?')[0];
    const segments = pathname
      .replace(/^\/api\/v1\/?/, '')
      .split('/')
      .filter(Boolean);
    void handleV1Route(req, res, segments).catch((err) => {
      console.error('[API v1] Unhandled error:', err instanceof Error ? err.message : err);
      if (!res.headersSent) {
        res.status(500).json({ ok: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'Erro interno.' } });
      }
    });
  });

  app.use('/oauth', express.json({ limit: '128kb' }));
  app.use('/oauth', express.urlencoded({ extended: false }));
  app.all('/oauth/:action', (req, res) => {
    void handleOAuthRoute(req, res, req.params.action);
  });

  app.get('/api/mcp', (req, res) => {
    void mcpHandler(req, res);
  });

  app.post('/api/mcp', (req, res) => {
    void mcpHandler(req, res);
  });

  app.get('/api/db/health', (req, res) => {
    void dbHealthHandler(req, res);
  });

  app.get('/api/db/config', (req, res) => {
    void dbConfigHandler(req, res);
  });

  app.post('/api/db/bootstrap', (req, res) => {
    void dbBootstrapHandler(req, res);
  });

  app.get('/api/db/inspect', (req, res) => {
    void dbInspectHandler(req, res);
  });

  app.post('/api/db/purge', (req, res) => {
    void dbPurgeHandler(req, res);
  });

  app.post('/api/admin/stress-test', (req, res) => {
    void adminStressTestHandler(req, res);
  });

  // ---------------------------------------------------------------------------
  // 3. Frontend Serving (Vite dev middleware in dev, dist/ static in prod)
  // ---------------------------------------------------------------------------
  if (!isProduction) {
    const enableHmr = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    if (!enableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: enableHmr ? { server: httpServer } : false,
        ws: enableHmr ? undefined : false,
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Application build not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PAGUEI! server running on http://0.0.0.0:${PORT} [storage=${getStorageMode()}]`);
    void ensureNeonSchemaReady().catch((err) => {
      console.error('[Neon] Auto-migration warning:', err instanceof Error ? err.message : err);
    });
  });
}

void startServer();
