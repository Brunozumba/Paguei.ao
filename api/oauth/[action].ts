import type { ServerRequest, ServerResponse } from '../../src/server/lib/http.ts';
import { handleOAuthRoute } from '../../src/server/router/v1Router.ts';

export default async function handler(req: ServerRequest, res: ServerResponse) {
  const rawAction = req.query?.action;
  const action =
    typeof rawAction === 'string'
      ? rawAction
      : Array.isArray(rawAction) && rawAction[0]
      ? String(rawAction[0])
      : (req.url || '').split('?')[0].split('/').filter(Boolean).pop() || '';

  await handleOAuthRoute(req, res, action);
}
