import type { ServerRequest, ServerResponse } from '../src/server/lib/http.ts';
import { handleHealthCheck } from '../src/server/router/v1Router.ts';

export default async function handler(req: ServerRequest, res: ServerResponse) {
  await handleHealthCheck(req, res);
}
