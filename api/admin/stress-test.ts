import crypto from 'node:crypto';
import {
  appendServerSystemLog,
  getWebhookSecret,
  type ApiRequest,
  type ApiResponse,
} from '../_lib/paymentCore.ts'; import { requireAdminAuth } from '../_lib/dbHandlers.ts';

export const PRODUCTION_BASE_URL = (process.env.APP_URL || 'https://paguei.ao').replace(/\/+$/, '');

type StressMode = 'webhooks' | 'payments' | 'mixed';
type StressTarget = 'current' | 'production';

interface SingleRequestSample {
  index: number;
  kind: 'webhook' | 'payment';
  endpoint: string;
  status: number;
  ok: boolean;
  latencyMs: number;
  error?: string;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

function resolveBaseOrigin(req: ApiRequest, target: StressTarget): string {
  if (target === 'production') {
    return PRODUCTION_BASE_URL;
  }
  const rawHost = Array.isArray(req.headers['x-forwarded-host'])
    ? req.headers['x-forwarded-host'][0]
    : req.headers['x-forwarded-host'] || req.headers.host;
  const host = String(rawHost || `127.0.0.1:${process.env.PORT || 3000}`)
    .split(',')[0]
    .trim();

  // In local Express dev, prefer loopback HTTP to avoid TLS hairpinning issues
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
    return `http://${host}`;
  }
  const rawProto = Array.isArray(req.headers['x-forwarded-proto'])
    ? req.headers['x-forwarded-proto'][0]
    : req.headers['x-forwarded-proto'];
  const proto = rawProto ? String(rawProto).split(',')[0].trim() : 'https';
  return host ? `${proto}://${host}` : PRODUCTION_BASE_URL;
}

async function runWebhookRequest(
  baseOrigin: string,
  index: number,
  webhookSecret: string,
): Promise<SingleRequestSample> {
  const endpoint = '/api/payments/webhook';
  const start = performance.now();
  try {
    const bodyObj = {
      event: 'webhook.test',
      timestamp: Date.now(),
      data: {
        id: `STRESS-WH-${index}`,
        externalReference: `STRESS-WH-${index}`,
        amount: 1000,
        status: 'test',
      },
    };
    const rawBody = JSON.stringify(bodyObj);
    const ts = String(Date.now());
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-webhook-timestamp': ts,
    };

    if (webhookSecret) {
      const sig = crypto
        .createHmac('sha256', webhookSecret)
        .update(`${ts}.${rawBody}`)
        .digest('hex');
      headers['x-webhook-signature'] = sig;
    }

    const res = await fetch(`${baseOrigin}${endpoint}`, {
      method: webhookSecret ? 'POST' : 'GET',
      headers,
      body: webhookSecret ? rawBody : undefined,
      signal: AbortSignal.timeout(15000),
    });

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    // 200 = HMAC accepted; 401 on external production host with different secret still proves live endpoint responded
    const ok = res.status === 200 || (baseOrigin === PRODUCTION_BASE_URL && res.status === 401);
    return {
      index,
      kind: 'webhook',
      endpoint,
      status: res.status,
      ok,
      latencyMs,
      error: ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      index,
      kind: 'webhook',
      endpoint,
      status: 0,
      ok: false,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      error: err instanceof Error ? err.message.slice(0, 80) : 'Falha de rede',
    };
  }
}

async function runPaymentRequest(baseOrigin: string, index: number): Promise<SingleRequestSample> {
  const start = performance.now();
  // Rotate safely across live payment routes without charging any real customer
  const slot = index % 4;

  let endpoint = '/api/payments/health';
  let method: 'GET' | 'POST' = 'GET';
  let body: string | undefined;
  let expectedStatuses = [200];

  if (slot === 1) {
    // Safe validation check on MCX production route (amount below 100 Kz -> instant 400 validation, zero real charge)
    endpoint = '/api/payments/mcx';
    method = 'POST';
    body = JSON.stringify({ amount: 50, phoneNumber: '923456789', productName: `Stress MCX #${index}` });
    expectedStatuses = [400];
  } else if (slot === 2) {
    // Safe validation check on Reference production route (amount below 100 Kz -> instant 400 validation, zero real charge)
    endpoint = '/api/payments/reference';
    method = 'POST';
    body = JSON.stringify({ amount: 50, phoneNumber: '923456789', productName: `Stress REF #${index}` });
    expectedStatuses = [400];
  } else if (slot === 3) {
    endpoint = `/api/payments/status?transactionId=STRESS-CHECK-${index}`;
    method = 'GET';
    expectedStatuses = [200];
  }

  try {
    const res = await fetch(`${baseOrigin}${endpoint}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: baseOrigin,
      },
      body,
      signal: AbortSignal.timeout(15000),
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const ok = expectedStatuses.includes(res.status);
    return {
      index,
      kind: 'payment',
      endpoint: endpoint.split('?')[0],
      status: res.status,
      ok,
      latencyMs,
      error: ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      index,
      kind: 'payment',
      endpoint: endpoint.split('?')[0],
      status: 0,
      ok: false,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      error: err instanceof Error ? err.message.slice(0, 80) : 'Falha de rede',
    };
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) { const admin = await requireAdminAuth(req); if (!admin) { res.status(403).json({ ok: false, error: 'FORBIDDEN', message: 'Apenas administradores autenticados podem executar testes de stress.' }); return; }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const body = req.body ?? {};
  const mode: StressMode =
    body.mode === 'webhooks' || body.mode === 'payments' || body.mode === 'mixed'
      ? body.mode
      : 'mixed';
  const target: StressTarget = body.target === 'production' ? 'production' : 'current';
  const requestedCount = Number(body.concurrency ?? 100);
  const concurrency = Math.max(10, Math.min(100, Number.isFinite(requestedCount) ? Math.round(requestedCount) : 100));

  const baseOrigin = resolveBaseOrigin(req, target);
  const webhookSecret = getWebhookSecret();

  const startedAt = performance.now();
  const tasks: Promise<SingleRequestSample>[] = [];

  for (let i = 1; i <= concurrency; i++) {
    if (mode === 'webhooks') {
      tasks.push(runWebhookRequest(baseOrigin, i, webhookSecret));
    } else if (mode === 'payments') {
      tasks.push(runPaymentRequest(baseOrigin, i));
    } else {
      tasks.push(
        i % 2 === 1
          ? runWebhookRequest(baseOrigin, i, webhookSecret)
          : runPaymentRequest(baseOrigin, i),
      );
    }
  }

  const results = await Promise.all(tasks);
  const totalDurationMs = Math.max(1, Math.round(performance.now() - startedAt));

  const latencies = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const succeeded = results.filter((r) => r.ok).length;
  const failed = results.length - succeeded;
  const avg = Math.round(latencies.reduce((s, v) => s + v, 0) / Math.max(1, latencies.length));
  const min = latencies[0] ?? 0;
  const max = latencies[latencies.length - 1] ?? 0;
  const p50 = percentile(latencies, 50);
  const p95 = percentile(latencies, 95);
  const p99 = percentile(latencies, 99);
  const throughputRps = Number(((results.length / totalDurationMs) * 1000).toFixed(1));
  const successRate = Number(((succeeded / Math.max(1, results.length)) * 100).toFixed(1));

  const statusCounts: Record<string, number> = {};
  for (const r of results) {
    const key = r.status === 0 ? 'ERR' : String(r.status);
    statusCounts[key] = (statusCounts[key] || 0) + 1;
  }

  // Latency distribution buckets for bar chart
  const bucketDefs = [
    { label: '0–25ms', min: 0, max: 25 },
    { label: '26–50ms', min: 26, max: 50 },
    { label: '51–100ms', min: 51, max: 100 },
    { label: '101–250ms', min: 101, max: 250 },
    { label: '251–500ms', min: 251, max: 500 },
    { label: '>500ms', min: 501, max: Number.POSITIVE_INFINITY },
  ];

  const buckets = bucketDefs.map((b) => ({
    range: b.label,
    webhooks: results.filter((r) => r.kind === 'webhook' && r.latencyMs >= b.min && r.latencyMs <= b.max).length,
    payments: results.filter((r) => r.kind === 'payment' && r.latencyMs >= b.min && r.latencyMs <= b.max).length,
  }));

  // Keep concise sample list (slowest + failed + first few)
  const failedSamples = results.filter((r) => !r.ok).slice(0, 10);
  const slowestSamples = [...results].sort((a, b) => b.latencyMs - a.latencyMs).slice(0, 10);
  const sampleMap = new Map<number, SingleRequestSample>();
  for (const s of [...failedSamples, ...slowestSamples, ...results.slice(0, 10)]) {
    sampleMap.set(s.index, s);
  }
  const samples = Array.from(sampleMap.values()).slice(0, 20);

  const modeLabel =
    mode === 'webhooks' ? 'Webhooks' : mode === 'payments' ? 'Pagamentos' : 'Webhooks + Pagamentos';
  await appendServerSystemLog(
    failed > 0 ? 'warning' : 'info',
    mode === 'webhooks' ? 'webhook' : 'gateway',
    `Teste stress ${modeLabel} (${concurrency} req): ${succeeded}/${concurrency} OK · P95 ${p95}ms`,
    `Alvo: ${baseOrigin} · Média ${avg}ms · ${throughputRps} req/s`,
  );

  res.status(200).json({
    ok: true,
    mode,
    target,
    targetUrl: baseOrigin,
    concurrency,
    totalRequests: results.length,
    succeeded,
    failed,
    successRate,
    totalDurationMs,
    throughputRps,
    latency: { min, avg, p50, p95, p99, max },
    statusCounts,
    buckets,
    samples,
    executedAt: new Date().toISOString(),
  });
}
