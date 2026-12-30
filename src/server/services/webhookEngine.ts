import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import * as schema from '../db/schema.ts';
import {
  decryptSecretAtRest,
  encryptSecretAtRest,
  generateId,
  generateSecureToken,
  signOutboundWebhook,
} from '../lib/crypto.ts';
import { ApiError, isSafePublicWebhookUrl } from '../lib/http.ts';
import {
  getMemoryStore,
  type WebhookDeliveryRecord,
  type WebhookEndpointRecord,
  type WebhookEventRecord,
} from '../storage/store.ts';
import { recordAuditLog } from './auditService.ts';

export const WEBHOOK_EVENT_CATALOG = [
  'payment.created',
  'payment.pending',
  'payment.succeeded',
  'payment.failed',
  'payment.cancelled',
  'payment.refunded',
  'checkout.completed',
  'transfer.created',
  'transfer.completed',
  'settlement.completed',
] as const;

export type PagueiWebhookEventType = (typeof WEBHOOK_EVENT_CATALOG)[number];

const RETRY_BACKOFF_SECONDS = [30, 120, 600, 1800, 7200];

export interface PublicWebhookEndpoint {
  id: string;
  merchantId: string;
  environment: string;
  label: string;
  url: string;
  secretPreview: string;
  events: string[];
  active: boolean;
  lastDeliveredAt: string | null;
  createdAt: string;
}

function toPublicEndpoint(ep: WebhookEndpointRecord): PublicWebhookEndpoint {
  return {
    id: ep.id,
    merchantId: ep.merchantId,
    environment: ep.environment,
    label: ep.label,
    url: ep.url,
    secretPreview: ep.secretPreview,
    events: ep.events,
    active: ep.active,
    lastDeliveredAt: ep.lastDeliveredAt ? ep.lastDeliveredAt.toISOString() : null,
    createdAt: ep.createdAt.toISOString(),
  };
}

export async function listWebhookEndpoints(merchantId: string): Promise<PublicWebhookEndpoint[]> {
  const db = getDb();
  if (db) {
    const rows = await db
      .select()
      .from(schema.webhookEndpoints)
      .where(eq(schema.webhookEndpoints.merchantId, merchantId))
      .orderBy(desc(schema.webhookEndpoints.createdAt));
    return rows.map(toPublicEndpoint);
  }
  return Array.from(getMemoryStore().webhookEndpoints.values())
    .filter((w) => w.merchantId === merchantId)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map(toPublicEndpoint);
}

export async function createWebhookEndpoint(params: {
  merchantId: string;
  actorUserId?: string;
  environment: 'test' | 'live';
  label: string;
  url: string;
  events: string[];
  ipAddress?: string;
}): Promise<{ endpoint: PublicWebhookEndpoint; oneTimeSigningSecret: string }> {
  if (!isSafePublicWebhookUrl(params.url)) {
    throw new ApiError(
      400,
      'INVALID_WEBHOOK_URL',
      'O URL do webhook deve usar HTTPS público e não pode apontar para endereços locais ou privados.',
    );
  }

  const validEvents = params.events.filter((e) =>
    (WEBHOOK_EVENT_CATALOG as readonly string[]).includes(e),
  );
  const events = validEvents.length > 0 ? validEvents : ['payment.succeeded', 'payment.failed'];

  const rawSecret = `whsec_${generateSecureToken(24)}`;
  const encrypted = encryptSecretAtRest(rawSecret);
  const preview = `${rawSecret.slice(0, 12)}••••••••${rawSecret.slice(-4)}`;
  const now = new Date();

  const rec: WebhookEndpointRecord = {
    id: generateId('whep'),
    merchantId: params.merchantId,
    environment: params.environment,
    label: params.label.trim().slice(0, 80) || 'Endpoint Webhook',
    url: params.url.trim(),
    signingSecretEncrypted: encrypted,
    secretPreview: preview,
    events,
    active: true,
    lastDeliveredAt: null,
    createdAt: now,
    updatedAt: now,
  };

  const db = getDb();
  if (db) {
    await db.insert(schema.webhookEndpoints).values(rec);
  } else {
    getMemoryStore().webhookEndpoints.set(rec.id, rec);
  }

  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'webhook.endpoint_created',
    resourceType: 'webhook_endpoint',
    resourceId: rec.id,
    level: 'security',
    ipAddress: params.ipAddress,
    metadata: { url: rec.url, events },
  });

  return { endpoint: toPublicEndpoint(rec), oneTimeSigningSecret: rawSecret };
}

export async function updateWebhookEndpoint(params: {
  merchantId: string;
  endpointId: string;
  actorUserId?: string;
  patch: { label?: string; url?: string; events?: string[]; active?: boolean };
}): Promise<PublicWebhookEndpoint> {
  if (params.patch.url && !isSafePublicWebhookUrl(params.patch.url)) {
    throw new ApiError(400, 'INVALID_WEBHOOK_URL', 'URL de webhook inválido (use HTTPS público).');
  }

  const db = getDb();
  let existing: WebhookEndpointRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.webhookEndpoints)
      .where(
        and(
          eq(schema.webhookEndpoints.id, params.endpointId),
          eq(schema.webhookEndpoints.merchantId, params.merchantId),
        ),
      )
      .limit(1);
    existing = rows[0];
  } else {
    const cur = getMemoryStore().webhookEndpoints.get(params.endpointId);
    if (cur && cur.merchantId === params.merchantId) existing = cur;
  }

  if (!existing) {
    throw new ApiError(404, 'WEBHOOK_ENDPOINT_NOT_FOUND', 'Endpoint de webhook não encontrado.');
  }

  const next: WebhookEndpointRecord = {
    ...existing,
    label: params.patch.label?.trim().slice(0, 80) ?? existing.label,
    url: params.patch.url?.trim() ?? existing.url,
    events: params.patch.events
      ? params.patch.events.filter((e) => (WEBHOOK_EVENT_CATALOG as readonly string[]).includes(e))
      : existing.events,
    active: typeof params.patch.active === 'boolean' ? params.patch.active : existing.active,
    updatedAt: new Date(),
  };

  if (db) {
    await db
      .update(schema.webhookEndpoints)
      .set({
        label: next.label,
        url: next.url,
        events: next.events,
        active: next.active,
        updatedAt: next.updatedAt,
      })
      .where(eq(schema.webhookEndpoints.id, next.id));
  } else {
    getMemoryStore().webhookEndpoints.set(next.id, next);
  }

  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'webhook.endpoint_updated',
    resourceType: 'webhook_endpoint',
    resourceId: next.id,
    level: 'info',
  });

  return toPublicEndpoint(next);
}

export async function deleteWebhookEndpoint(params: {
  merchantId: string;
  endpointId: string;
  actorUserId?: string;
}): Promise<void> {
  const db = getDb();
  if (db) {
    const deleted = await db
      .delete(schema.webhookEndpoints)
      .where(
        and(
          eq(schema.webhookEndpoints.id, params.endpointId),
          eq(schema.webhookEndpoints.merchantId, params.merchantId),
        ),
      )
      .returning();
    if (deleted.length === 0) {
      throw new ApiError(404, 'WEBHOOK_ENDPOINT_NOT_FOUND', 'Endpoint de webhook não encontrado.');
    }
  } else {
    const cur = getMemoryStore().webhookEndpoints.get(params.endpointId);
    if (!cur || cur.merchantId !== params.merchantId) {
      throw new ApiError(404, 'WEBHOOK_ENDPOINT_NOT_FOUND', 'Endpoint de webhook não encontrado.');
    }
    getMemoryStore().webhookEndpoints.delete(params.endpointId);
  }

  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'webhook.endpoint_deleted',
    resourceType: 'webhook_endpoint',
    resourceId: params.endpointId,
    level: 'security',
  });
}

async function deliverToSingleEndpoint(params: {
  endpoint: WebhookEndpointRecord;
  event: WebhookEventRecord;
  attemptNumber: number;
  dryRun?: boolean;
}): Promise<WebhookDeliveryRecord> {
  const secret = decryptSecretAtRest(params.endpoint.signingSecretEncrypted);
  const timestampSec = String(Math.floor(Date.now() / 1000));
  const bodyObj = {
    id: params.event.id,
    event: params.event.eventType,
    environment: params.event.environment,
    created_at: params.event.createdAt.toISOString(),
    data: params.event.payload,
  };
  const rawBody = JSON.stringify(bodyObj);
  const signature = signOutboundWebhook(secret, timestampSec, rawBody);

  let status: 'delivered' | 'failed' = 'failed';
  let httpStatus: number | null = null;
  let responseSnippet = '';

  if (params.dryRun) {
    status = 'delivered';
    httpStatus = 200;
    responseSnippet = 'Signed payload prepared (dry-run)';
  } else if (!isSafePublicWebhookUrl(params.endpoint.url)) {
    status = 'failed';
    responseSnippet = 'Blocked by SSRF guard';
  } else {
    try {
      const resp = await fetch(params.endpoint.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Paguei-Webhooks/1.0',
          'X-Paguei-Event-Id': params.event.id,
          'X-Paguei-Event': params.event.eventType,
          'X-Paguei-Timestamp': timestampSec,
          'X-Paguei-Signature': `sha256=${signature}`,
        },
        body: rawBody,
        signal: AbortSignal.timeout(6000),
      });
      httpStatus = resp.status;
      const text = await resp.text().catch(() => '');
      responseSnippet = text.slice(0, 240);
      status = resp.ok ? 'delivered' : 'failed';
    } catch (err) {
      status = 'failed';
      responseSnippet = err instanceof Error ? err.message.slice(0, 200) : 'Network timeout';
    }
  }

  const now = new Date();
  const nextBackoff = RETRY_BACKOFF_SECONDS[Math.min(params.attemptNumber - 1, RETRY_BACKOFF_SECONDS.length - 1)];
  const delivery: WebhookDeliveryRecord = {
    id: generateId('whdel'),
    merchantId: params.event.merchantId,
    webhookEndpointId: params.endpoint.id,
    webhookEventId: params.event.id,
    attemptNumber: params.attemptNumber,
    status,
    httpStatus,
    responseSnippet,
    nextRetryAt: status === 'failed' ? new Date(now.getTime() + nextBackoff * 1000) : null,
    deliveredAt: status === 'delivered' ? now : null,
    createdAt: now,
  };

  const db = getDb();
  if (db) {
    await db.insert(schema.webhookDeliveries).values(delivery);
    if (status === 'delivered') {
      await db
        .update(schema.webhookEndpoints)
        .set({ lastDeliveredAt: now })
        .where(eq(schema.webhookEndpoints.id, params.endpoint.id));
    }
  } else {
    getMemoryStore().webhookDeliveries.set(delivery.id, delivery);
    if (status === 'delivered') {
      const cur = getMemoryStore().webhookEndpoints.get(params.endpoint.id);
      if (cur) getMemoryStore().webhookEndpoints.set(cur.id, { ...cur, lastDeliveredAt: now });
    }
  }

  return delivery;
}

export async function emitMerchantWebhookEvent(params: {
  merchantId: string;
  environment: 'test' | 'live';
  eventType: PagueiWebhookEventType;
  resourceId: string;
  payload: Record<string, unknown>;
  deliverNow?: boolean;
}): Promise<{ event: WebhookEventRecord; deliveries: WebhookDeliveryRecord[] }> {
  const event: WebhookEventRecord = {
    id: generateId('evt'),
    merchantId: params.merchantId,
    environment: params.environment,
    eventType: params.eventType,
    resourceId: params.resourceId,
    payload: params.payload,
    createdAt: new Date(),
  };

  const db = getDb();
  let endpoints: WebhookEndpointRecord[];
  if (db) {
    await db.insert(schema.webhookEvents).values(event);
    endpoints = await db
      .select()
      .from(schema.webhookEndpoints)
      .where(
        and(
          eq(schema.webhookEndpoints.merchantId, params.merchantId),
          eq(schema.webhookEndpoints.active, true),
        ),
      );
  } else {
    getMemoryStore().webhookEvents.set(event.id, event);
    endpoints = Array.from(getMemoryStore().webhookEndpoints.values()).filter(
      (ep) => ep.merchantId === params.merchantId && ep.active,
    );
  }

  const subscribed = endpoints.filter(
    (ep) =>
      ep.environment === params.environment &&
      (ep.events.length === 0 || ep.events.includes(params.eventType)),
  );

  const deliveries: WebhookDeliveryRecord[] = [];
  if (params.deliverNow !== false) {
    for (const ep of subscribed) {
      const del = await deliverToSingleEndpoint({
        endpoint: ep,
        event,
        attemptNumber: 1,
        dryRun: process.env.NODE_ENV === 'test',
      });
      deliveries.push(del);
    }
  }

  return { event, deliveries };
}

export async function testWebhookEndpoint(params: {
  merchantId: string;
  endpointId: string;
  actorUserId?: string;
}) {
  const db = getDb();
  let endpoint: WebhookEndpointRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.webhookEndpoints)
      .where(
        and(
          eq(schema.webhookEndpoints.id, params.endpointId),
          eq(schema.webhookEndpoints.merchantId, params.merchantId),
        ),
      )
      .limit(1);
    endpoint = rows[0];
  } else {
    const cur = getMemoryStore().webhookEndpoints.get(params.endpointId);
    if (cur && cur.merchantId === params.merchantId) endpoint = cur;
  }

  if (!endpoint) {
    throw new ApiError(404, 'WEBHOOK_ENDPOINT_NOT_FOUND', 'Endpoint de webhook não encontrado.');
  }

  const testEvent: WebhookEventRecord = {
    id: generateId('evt'),
    merchantId: params.merchantId,
    environment: endpoint.environment,
    eventType: 'payment.succeeded',
    resourceId: 'pay_webhook_test',
    payload: {
      test: true,
      reference: 'PG-WEBHOOK-TEST',
      amount_aoa: 5000,
      currency: 'AOA',
      status: 'succeeded',
    },
    createdAt: new Date(),
  };

  if (db) {
    await db.insert(schema.webhookEvents).values(testEvent);
  } else {
    getMemoryStore().webhookEvents.set(testEvent.id, testEvent);
  }

  const delivery = await deliverToSingleEndpoint({
    endpoint,
    event: testEvent,
    attemptNumber: 1,
  });

  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'webhook.test_sent',
    resourceType: 'webhook_endpoint',
    resourceId: endpoint.id,
    level: 'info',
    metadata: { deliveryStatus: delivery.status, httpStatus: delivery.httpStatus },
  });

  return { event: testEvent, delivery };
}

export async function listWebhookEventsAndDeliveries(merchantId: string, limit = 50) {
  const db = getDb();
  if (db) {
    const events = await db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.merchantId, merchantId))
      .orderBy(desc(schema.webhookEvents.createdAt))
      .limit(limit);
    const deliveries = await db
      .select()
      .from(schema.webhookDeliveries)
      .where(eq(schema.webhookDeliveries.merchantId, merchantId))
      .orderBy(desc(schema.webhookDeliveries.createdAt))
      .limit(limit * 2);
    return { events, deliveries };
  }

  const events = Array.from(getMemoryStore().webhookEvents.values())
    .filter((e) => e.merchantId === merchantId)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, limit);
  const deliveries = Array.from(getMemoryStore().webhookDeliveries.values())
    .filter((d) => d.merchantId === merchantId)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, limit * 2);
  return { events, deliveries };
}
