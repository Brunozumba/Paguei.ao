import {
  sendError,
  type ServerRequest,
  type ServerResponse,
} from '../src/server/lib/http.ts';
import { handleV1Route } from '../src/server/router/v1Router.ts';

function extractV1Segments(req: ServerRequest): string[] {
  const segments: string[] = [];

  const pushEncoded = (raw: string) => {
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      // keep raw string if malformed percent-encoding
    }
    for (const part of decoded.split('/')) {
      const trimmed = part.trim();
      if (trimmed) segments.push(trimmed);
    }
  };

  const queryRoute = req.query?.__route ?? req.query?.route;
  if (Array.isArray(queryRoute)) {
    for (const item of queryRoute) pushEncoded(String(item));
  } else if (typeof queryRoute === 'string' && queryRoute.trim()) {
    pushEncoded(queryRoute);
  } else if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const fromSearch = parsed.searchParams.getAll('__route');
      if (fromSearch.length > 0) {
        for (const item of fromSearch) pushEncoded(item);
      } else {
        const stripped = parsed.pathname.replace(/^\/api\/v1\/?/, '');
        if (stripped) pushEncoded(stripped);
      }
    } catch {
      const pathname = req.url.split('?')[0];
      pushEncoded(pathname.replace(/^\/api\/v1\/?/, ''));
    }
  }

  return segments;
}

/**
 * Vercel Serverless Function entrypoint for all /api/v1/* routes.
 * Routed via vercel.json rewrite: /api/v1/:path* -> /api/v1?__route=:path*
 * (Uses a standard static filename so Vercel Vite/Node runtime never fails
 * with FUNCTION_INVOCATION_FAILED on Next.js catch-all [...route] filenames.)
 */
export default async function handler(req: ServerRequest, res: ServerResponse) {
  try {
    if (typeof req.body === 'string' && req.body.trim()) {
      try {
        req.body = JSON.parse(req.body);
      } catch {
        // leave body as string so Zod validation returns a clean 400
      }
    }

    const segments = extractV1Segments(req);
    await handleV1Route(req, res, segments);
  } catch (err) {
    sendError(res, err);
  }
}
