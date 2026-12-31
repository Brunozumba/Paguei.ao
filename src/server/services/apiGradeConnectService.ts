import { and, desc, eq, isNull, lte, or } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import * as schema from '../db/schema.ts';
import { encryptSecretAtRest, generateId } from '../lib/crypto.ts';
import { ApiError, isSafePublicWebhookUrl } from '../lib/http.ts';
import {
  APIGRADE_EVENT_CATALOG,
  APIGRADE_REQUIRED_CONTRACT,
  callApiGradeServer,
  getApiGradeRuntimeConfig,
  verifyApiGradeInboundSignature,
  type ApiGradeConnectionStatus,
} from './apiGradeAdapter.ts';

// ============================================================================
// PAGUEI! Connect — Native ApiGrade Service Layer
//
// - Persists in Neon PostgreSQL when DATABASE_URL is configured
// - Falls back to isolated in-memory store for preview/tests without Neon
// - Never exposes raw credentials or server secrets to the frontend
// - Never fakes a connected/active state without real ApiGrade confirmation
// - Outbound event queue is non-blocking: ApiGrade outages never stop payments
// ============================================================================

const SENSITIVE_KEY_PATTERN =
  /^(api[_-]?key|secret|token|password|passcode|authorization|cookie|credential|private[_-]?key|cvv|cvc|pin|card[_-]?number|iban|bank[_-]?account)$/i;

const BACKOFF_SECONDS = [30, 120, 600, 1800, 7200];

export function sanitizeApiGradePayload(input: Record<string, unknown>, depth = 0): Record<string, unknown> {
  if (depth > 5) return {};
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) continue;
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      clean[key] = typeof value === 'string' ? value.slice(0, 1000) : value;
    } else if (Array.isArray(value)) {
      clean[key] = value.slice(0, 50).map((item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? sanitizeApiGradePayload(item as Record<string, unknown>, depth + 1)
          : item,
      );
    } else if (value && typeof value === 'object') {
      clean[key] = sanitizeApiGradePayload(value as Record<string, unknown>, depth + 1);
    }
  }
  return clean;
}

export interface ApiGradeConnectionRecord {
  id: string;
  applicationId: string;
  organizationId: string;
  environment: string;
  baseUrl: string | null;
  protocolConfirmed: boolean;
  status: ApiGradeConnectionStatus;
  credentialPreview: string | null;
  credentialVersion: number;
  credentialExpiresAt: Date | null;
  credentialRevokedAt: Date | null;
  permissions: string[];
  capabilities: string[];
  publishedEvents: string[];
  lastSyncAt: Date | null;
  lastHeartbeatAt: Date | null;
  lastLatencyMs: number | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  remoteConnectionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AppIntegrationRecord {
  id: string;
  merchantId: string;
  applicationId: string;
  connectionId: string | null;
  name: string;
  description: string | null;
  providerSlug: string;
  environment: 'test' | 'live';
  endpointUrl: string;
  externalCredentialEncrypted: string | null;
  externalCredentialPreview: string | null;
  remoteIntegrationId: string | null;
  status: ApiGradeConnectionStatus;
  lastTestedAt: Date | null;
  lastTestOk: boolean | null;
  lastTestLatencyMs: number | null;
  lastErrorMessage: string | null;
  deletedAt: Date | null;
  retentionUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IntegrationSettingsRecord {
  id: string;
  merchantId: string | null;
  scope: 'global' | 'merchant';
  autoRetryEnabled: boolean;
  maxRetries: number;
  backoffBaseSeconds: number;
  retentionDays: number;
  authorizedEndpoints: string[];
  updatedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IntegrationEventSubRecord {
  id: string;
  integrationId: string;
  merchantId: string;
  eventType: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IntegrationDeliveryRecord {
  id: string;
  eventId: string;
  idempotencyKey: string;
  correlationId: string;
  direction: 'outbound' | 'inbound';
  merchantId: string | null;
  integrationId: string | null;
  applicationId: string;
  eventType: string;
  eventVersion: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'delivering' | 'delivered' | 'retrying' | 'dead_letter' | 'received' | 'rejected' | 'duplicate';
  attempts: number;
  maxAttempts: number;
  nextRetryAt: Date | null;
  lastHttpStatus: number | null;
  lastLatencyMs: number | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  deliveredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IntegrationAuditLogRecord {
  id: string;
  merchantId: string | null;
  integrationId: string | null;
  connectionId: string | null;
  actorUserId: string | null;
  actorRole: string;
  action: string;
  level: 'info' | 'warning' | 'error' | 'security';
  message: string;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: Date;
}

export interface IntegrationSyncJobRecord {
  id: string;
  connectionId: string | null;
  jobType: string;
  idempotencyKey: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  triggeredByUserId: string | null;
  summary: string | null;
  errorMessage: string | null;
  latencyMs: number | null;
  startedAt: Date;
  finishedAt: Date | null;
}

// Isolated in-memory fallback (used only when DATABASE_URL is absent)
const memory = {
  connections: new Map<string, ApiGradeConnectionRecord>(),
  integrations: new Map<string, AppIntegrationRecord>(),
  settings: new Map<string, IntegrationSettingsRecord>(),
  subscriptions: new Map<string, IntegrationEventSubRecord>(),
  deliveries: new Map<string, IntegrationDeliveryRecord>(),
  auditLogs: [] as IntegrationAuditLogRecord[],
  syncJobs: new Map<string, IntegrationSyncJobRecord>(),
};

export function __resetApiGradeMemoryStoreForTests(): void {
  memory.connections.clear();
  memory.integrations.clear();
  memory.settings.clear();
  memory.subscriptions.clear();
  memory.deliveries.clear();
  memory.auditLogs.length = 0;
  memory.syncJobs.clear();
}

const IMPLEMENTED_EVENTS = APIGRADE_EVENT_CATALOG.filter((e) => e.implemented).map((e) => e.eventType);
const DEFAULT_CAPABILITIES = [
  'payments.mcx_express',
  'payments.bank_reference',
  'payments.status_check',
  'payments.webhooks_hmac',
  'checkouts.hosted',
  'api.rest_v1',
  'mcp.server',
  'oauth2.pkce',
];
const DEFAULT_PERMISSIONS = [
  'events:publish',
  'events:receive',
  'apps:register',
  'health:read',
];

function formatPublicConnection(c: ApiGradeConnectionRecord) {
  const cfg = getApiGradeRuntimeConfig();
  return {
    id: c.id,
    applicationId: c.applicationId,
    organizationId: c.organizationId,
    environment: c.environment,
    baseUrlConfigured: Boolean(cfg.baseUrl),
    protocolConfirmed: cfg.protocolConfirmed,
    status: c.status,
    credentialPreview: c.credentialPreview,
    credentialVersion: c.credentialVersion,
    credentialExpiresAt: c.credentialExpiresAt?.toISOString() ?? null,
    credentialRevokedAt: c.credentialRevokedAt?.toISOString() ?? null,
    permissions: c.permissions,
    capabilities: c.capabilities,
    publishedEvents: c.publishedEvents,
    lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
    lastHeartbeatAt: c.lastHeartbeatAt?.toISOString() ?? null,
    lastLatencyMs: c.lastLatencyMs,
    lastErrorCode: c.lastErrorCode,
    lastErrorMessage: c.lastErrorMessage,
    remoteConnectionId: c.remoteConnectionId,
    missingConfig: cfg.missing,
    updatedAt: c.updatedAt.toISOString(),
  };
}

function formatPublicIntegration(rec: AppIntegrationRecord, events: string[]) {
  return {
    id: rec.id,
    merchantId: rec.merchantId,
    applicationId: rec.applicationId,
    connectionId: rec.connectionId,
    name: rec.name,
    description: rec.description,
    providerSlug: rec.providerSlug,
    environment: rec.environment,
    endpointUrl: rec.endpointUrl,
    hasExternalCredential: Boolean(rec.externalCredentialEncrypted),
    externalCredentialPreview: rec.externalCredentialPreview,
    remoteIntegrationId: rec.remoteIntegrationId,
    status: rec.status,
    events,
    lastTestedAt: rec.lastTestedAt?.toISOString() ?? null,
    lastTestOk: rec.lastTestOk,
    lastTestLatencyMs: rec.lastTestLatencyMs,
    lastErrorMessage: rec.lastErrorMessage,
    retentionUntil: rec.retentionUntil?.toISOString() ?? null,
    createdAt: rec.createdAt.toISOString(),
    updatedAt: rec.updatedAt.toISOString(),
  };
}

function formatPublicDelivery(d: IntegrationDeliveryRecord) {
  return {
    id: d.id,
    eventId: d.eventId,
    idempotencyKey: d.idempotencyKey,
    correlationId: d.correlationId,
    direction: d.direction,
    merchantId: d.merchantId,
    integrationId: d.integrationId,
    applicationId: d.applicationId,
    eventType: d.eventType,
    eventVersion: d.eventVersion,
    payload: d.payload,
    status: d.status,
    attempts: d.attempts,
    maxAttempts: d.maxAttempts,
    nextRetryAt: d.nextRetryAt?.toISOString() ?? null,
    lastHttpStatus: d.lastHttpStatus,
    lastLatencyMs: d.lastLatencyMs,
    lastErrorCode: d.lastErrorCode,
    lastErrorMessage: d.lastErrorMessage,
    deliveredAt: d.deliveredAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

export async function recordIntegrationAuditLog(params: {
  merchantId?: string | null;
  integrationId?: string | null;
  connectionId?: string | null;
  actorUserId?: string | null;
  actorRole?: string;
  action: string;
  level?: 'info' | 'warning' | 'error' | 'security';
  message: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}): Promise<IntegrationAuditLogRecord> {
  const rec: IntegrationAuditLogRecord = {
    id: generateId('ag_aud'),
    merchantId: params.merchantId ?? null,
    integrationId: params.integrationId ?? null,
    connectionId: params.connectionId ?? null,
    actorUserId: params.actorUserId ?? null,
    actorRole: params.actorRole ?? 'system',
    action: params.action,
    level: params.level ?? 'info',
    message: params.message.slice(0, 500),
    metadata: sanitizeApiGradePayload(params.metadata ?? {}),
    ipAddress: params.ipAddress ?? null,
    createdAt: new Date(),
  };
  const db = getDb();
  if (db) {
    await db.insert(schema.integrationAuditLogs).values(rec);
  } else {
    memory.auditLogs.unshift(rec);
    if (memory.auditLogs.length > 500) memory.auditLogs.length = 500;
  }
  return rec;
}

export async function getOrCreateGlobalConnection(
  environment: 'production' | 'test' = 'production',
): Promise<ApiGradeConnectionRecord> {
  const cfg = getApiGradeRuntimeConfig();
  const db = getDb();

  let existing: ApiGradeConnectionRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.apigradeConnections)
      .where(
        and(
          eq(schema.apigradeConnections.applicationId, cfg.applicationId),
          eq(schema.apigradeConnections.environment, environment),
        ),
      )
      .limit(1);
    existing = rows[0] as ApiGradeConnectionRecord | undefined;
  } else {
    for (const c of memory.connections.values()) {
      if (c.applicationId === cfg.applicationId && c.environment === environment) {
        existing = c;
        break;
      }
    }
  }

  const now = new Date();
  if (existing) {
    // Keep config-derived flags accurate without overwriting revoked/suspended states
    const shouldRefreshStatus =
      existing.status !== 'suspended' &&
      existing.credentialRevokedAt === null &&
      existing.status !== 'connected' &&
      existing.status !== 'active';
    const nextStatus: ApiGradeConnectionStatus = shouldRefreshStatus
      ? !cfg.configured
        ? 'unconfigured'
        : !cfg.protocolConfirmed
        ? 'awaiting_connection'
        : existing.status
      : existing.status;
    if (
      nextStatus !== existing.status ||
      existing.credentialPreview !== cfg.serverSecretPreview ||
      existing.protocolConfirmed !== cfg.protocolConfirmed
    ) {
      const updated: ApiGradeConnectionRecord = {
        ...existing,
        baseUrl: cfg.baseUrl || null,
        protocolConfirmed: cfg.protocolConfirmed,
        credentialPreview: cfg.serverSecretPreview,
        status: nextStatus,
        updatedAt: now,
      };
      if (db) {
        await db
          .update(schema.apigradeConnections)
          .set({
            baseUrl: updated.baseUrl,
            protocolConfirmed: updated.protocolConfirmed,
            credentialPreview: updated.credentialPreview,
            status: updated.status,
            updatedAt: now,
          })
          .where(eq(schema.apigradeConnections.id, existing.id));
      } else {
        memory.connections.set(existing.id, updated);
      }
      return updated;
    }
    return existing;
  }

  const initialStatus: ApiGradeConnectionStatus = !cfg.configured
    ? 'unconfigured'
    : !cfg.protocolConfirmed
    ? 'awaiting_connection'
    : 'awaiting_connection';

  const created: ApiGradeConnectionRecord = {
    id: generateId('ag_conn'),
    applicationId: cfg.applicationId,
    organizationId: cfg.organizationId,
    environment,
    baseUrl: cfg.baseUrl || null,
    protocolConfirmed: cfg.protocolConfirmed,
    status: initialStatus,
    credentialPreview: cfg.serverSecretPreview,
    credentialVersion: 1,
    credentialExpiresAt: null,
    credentialRevokedAt: null,
    permissions: [...DEFAULT_PERMISSIONS],
    capabilities: [...DEFAULT_CAPABILITIES],
    publishedEvents: [...IMPLEMENTED_EVENTS],
    lastSyncAt: null,
    lastHeartbeatAt: null,
    lastLatencyMs: null,
    lastErrorCode: cfg.configured ? (cfg.protocolConfirmed ? null : 'APIGRADE_PROTOCOL_UNCONFIRMED') : 'APIGRADE_NOT_CONFIGURED',
    lastErrorMessage: cfg.missing.length > 0 ? `Configuração pendente: ${cfg.missing.join(', ')}.` : null,
    remoteConnectionId: null,
    createdAt: now,
    updatedAt: now,
  };

  if (db) {
    await db
      .insert(schema.apigradeConnections)
      .values(created)
      .onConflictDoNothing();
    const rows = await db
      .select()
      .from(schema.apigradeConnections)
      .where(
        and(
          eq(schema.apigradeConnections.applicationId, cfg.applicationId),
          eq(schema.apigradeConnections.environment, environment),
        ),
      )
      .limit(1);
    return (rows[0] as ApiGradeConnectionRecord | undefined) ?? created;
  }
  memory.connections.set(created.id, created);
  return created;
}

/**
 * Idempotent registration & sync with ApiGrade.
 * Never creates duplicate connections or sync jobs; never fakes a "connected" status.
 */
export async function registerOrSyncApiGradeConnection(params: {
  actorUserId?: string;
  actorRole?: string;
  ipAddress?: string;
  idempotencyKey?: string;
  fetchImpl?: typeof fetch;
}) {
  const conn = await getOrCreateGlobalConnection('production');
  const cfg = getApiGradeRuntimeConfig();
  const idemKey =
    params.idempotencyKey?.trim() ||
    `ag_sync_${conn.applicationId}_${Math.floor(Date.now() / 60_000)}`;

  const db = getDb();
  // Return existing job cleanly if duplicate idempotency key already completed/failed
  if (db) {
    const existingJobs = await db
      .select()
      .from(schema.integrationSyncJobs)
      .where(eq(schema.integrationSyncJobs.idempotencyKey, idemKey))
      .limit(1);
    if (existingJobs[0]) {
      return {
        connection: formatPublicConnection(conn),
        job: existingJobs[0],
        replayed: true,
      };
    }
  } else {
    for (const j of memory.syncJobs.values()) {
      if (j.idempotencyKey === idemKey) {
        return {
          connection: formatPublicConnection(conn),
          job: j,
          replayed: true,
        };
      }
    }
  }

  const job: IntegrationSyncJobRecord = {
    id: generateId('ag_job'),
    connectionId: conn.id,
    jobType: 'register_and_sync',
    idempotencyKey: idemKey,
    status: 'running',
    triggeredByUserId: params.actorUserId ?? null,
    summary: null,
    errorMessage: null,
    latencyMs: null,
    startedAt: new Date(),
    finishedAt: null,
  };

  if (db) {
    await db.insert(schema.integrationSyncJobs).values(job);
  } else {
    memory.syncJobs.set(job.id, job);
  }

  const result = await callApiGradeServer({
    endpoint: 'register',
    method: 'POST',
    idempotencyKey: idemKey,
    fetchImpl: params.fetchImpl,
    body: {
      applicationId: conn.applicationId,
      organizationId: conn.organizationId,
      name: 'PAGUEI! Angola',
      environments: ['production', 'test'],
      capabilities: DEFAULT_CAPABILITIES,
      supportedEvents: IMPLEMENTED_EVENTS,
      inboundReceiverPath: '/api/v1/apigrade/events/inbound',
      credentialVersion: conn.credentialVersion,
    },
  });

  const now = new Date();
  const nextStatus: ApiGradeConnectionStatus = result.ok
    ? 'active'
    : conn.credentialRevokedAt
    ? 'suspended'
    : result.status;

  const updatedConn: ApiGradeConnectionRecord = {
    ...conn,
    status: nextStatus,
    lastSyncAt: result.ok ? now : conn.lastSyncAt,
    lastHeartbeatAt: result.ok ? now : conn.lastHeartbeatAt,
    lastLatencyMs: result.latencyMs ?? conn.lastLatencyMs,
    lastErrorCode: result.ok ? null : result.errorCode ?? null,
    lastErrorMessage: result.ok ? null : result.errorMessage ?? null,
    remoteConnectionId: result.remoteId ?? conn.remoteConnectionId,
    updatedAt: now,
  };

  const finishedJob: IntegrationSyncJobRecord = {
    ...job,
    status: result.ok ? 'completed' : 'failed',
    summary: result.ok
      ? `Aplicação ${conn.applicationId} registada e sincronizada com o ApiGrade.`
      : null,
    errorMessage: result.ok ? null : result.errorMessage ?? 'Falha na ligação ao ApiGrade.',
    latencyMs: result.latencyMs ?? null,
    finishedAt: now,
  };

  if (db) {
    await db
      .update(schema.apigradeConnections)
      .set({
        status: updatedConn.status,
        lastSyncAt: updatedConn.lastSyncAt,
        lastHeartbeatAt: updatedConn.lastHeartbeatAt,
        lastLatencyMs: updatedConn.lastLatencyMs,
        lastErrorCode: updatedConn.lastErrorCode,
        lastErrorMessage: updatedConn.lastErrorMessage,
        remoteConnectionId: updatedConn.remoteConnectionId,
        updatedAt: now,
      })
      .where(eq(schema.apigradeConnections.id, conn.id));
    await db
      .update(schema.integrationSyncJobs)
      .set({
        status: finishedJob.status,
        summary: finishedJob.summary,
        errorMessage: finishedJob.errorMessage,
        latencyMs: finishedJob.latencyMs,
        finishedAt: now,
      })
      .where(eq(schema.integrationSyncJobs.id, job.id));
  } else {
    memory.connections.set(conn.id, updatedConn);
    memory.syncJobs.set(job.id, finishedJob);
  }

  await recordIntegrationAuditLog({
    connectionId: conn.id,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole ?? 'admin',
    action: result.ok ? 'connection.registered' : 'connection.register_failed',
    level: result.ok ? 'info' : 'warning',
    message: result.ok
      ? `Ligação ApiGrade confirmada (${conn.applicationId}).`
      : result.errorMessage || `Ligação ApiGrade pendente: ${cfg.missing.join(', ')}`,
    metadata: {
      httpStatus: result.httpStatus,
      latencyMs: result.latencyMs,
      errorCode: result.errorCode,
    },
    ipAddress: params.ipAddress,
  });

  return {
    connection: formatPublicConnection(updatedConn),
    job: finishedJob,
    replayed: false,
  };
}

export async function runApiGradeHealthCheck(params: {
  actorUserId?: string;
  actorRole?: string;
  ipAddress?: string;
  fetchImpl?: typeof fetch;
}) {
  const conn = await getOrCreateGlobalConnection('production');
  const result = await callApiGradeServer({
    endpoint: 'health',
    method: 'GET',
    fetchImpl: params.fetchImpl,
  });
  const now = new Date();
  const updated: ApiGradeConnectionRecord = {
    ...conn,
    status: conn.status === 'suspended' ? 'suspended' : result.ok ? 'connected' : result.status,
    lastHeartbeatAt: result.ok ? now : conn.lastHeartbeatAt,
    lastLatencyMs: result.latencyMs ?? conn.lastLatencyMs,
    lastErrorCode: result.ok ? null : result.errorCode ?? null,
    lastErrorMessage: result.ok ? null : result.errorMessage ?? null,
    updatedAt: now,
  };
  const db = getDb();
  if (db) {
    await db
      .update(schema.apigradeConnections)
      .set({
        status: updated.status,
        lastHeartbeatAt: updated.lastHeartbeatAt,
        lastLatencyMs: updated.lastLatencyMs,
        lastErrorCode: updated.lastErrorCode,
        lastErrorMessage: updated.lastErrorMessage,
        updatedAt: now,
      })
      .where(eq(schema.apigradeConnections.id, conn.id));
  } else {
    memory.connections.set(conn.id, updated);
  }
  await recordIntegrationAuditLog({
    connectionId: conn.id,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole ?? 'admin',
    action: 'connection.health_check',
    level: result.ok ? 'info' : 'warning',
    message: result.ok
      ? `ApiGrade disponível (${result.latencyMs}ms).`
      : result.errorMessage || 'ApiGrade indisponível.',
    metadata: { latencyMs: result.latencyMs, httpStatus: result.httpStatus },
    ipAddress: params.ipAddress,
  });
  return { connection: formatPublicConnection(updated), ok: result.ok };
}

export async function rotateApiGradeCredentialState(params: {
  actorUserId?: string;
  ipAddress?: string;
}) {
  const conn = await getOrCreateGlobalConnection('production');
  const now = new Date();
  const updated: ApiGradeConnectionRecord = {
    ...conn,
    credentialVersion: conn.credentialVersion + 1,
    credentialRevokedAt: null,
    status: 'needs_intervention',
    lastErrorCode: 'CREDENTIAL_ROTATION_PENDING',
    lastErrorMessage:
      'Rotação registada. Atualize APIGRADE_SERVER_SECRET e APIGRADE_WEBHOOK_SECRET nos Secrets do servidor e execute nova validação.',
    updatedAt: now,
  };
  const db = getDb();
  if (db) {
    await db
      .update(schema.apigradeConnections)
      .set({
        credentialVersion: updated.credentialVersion,
        credentialRevokedAt: null,
        status: updated.status,
        lastErrorCode: updated.lastErrorCode,
        lastErrorMessage: updated.lastErrorMessage,
        updatedAt: now,
      })
      .where(eq(schema.apigradeConnections.id, conn.id));
  } else {
    memory.connections.set(conn.id, updated);
  }
  await recordIntegrationAuditLog({
    connectionId: conn.id,
    actorUserId: params.actorUserId,
    actorRole: 'admin',
    action: 'connection.credential_rotated',
    level: 'security',
    message: `Rotação de credencial solicitada (versão ${updated.credentialVersion}).`,
    ipAddress: params.ipAddress,
  });
  return formatPublicConnection(updated);
}

export async function revokeApiGradeCredentialState(params: {
  actorUserId?: string;
  ipAddress?: string;
  fetchImpl?: typeof fetch;
}) {
  const conn = await getOrCreateGlobalConnection('production');
  const cfg = getApiGradeRuntimeConfig();
  if (cfg.configured && cfg.protocolConfirmed) {
    await callApiGradeServer({
      endpoint: 'revoke',
      method: 'POST',
      fetchImpl: params.fetchImpl,
      body: { applicationId: conn.applicationId, reason: 'revoked_by_admin' },
    }).catch(() => {});
  }
  const now = new Date();
  const updated: ApiGradeConnectionRecord = {
    ...conn,
    status: 'suspended',
    credentialRevokedAt: now,
    lastErrorCode: 'CREDENTIAL_REVOKED',
    lastErrorMessage: 'Credencial revogada pelo administrador. Novos envios estão suspensos.',
    updatedAt: now,
  };
  const db = getDb();
  if (db) {
    await db
      .update(schema.apigradeConnections)
      .set({
        status: updated.status,
        credentialRevokedAt: now,
        lastErrorCode: updated.lastErrorCode,
        lastErrorMessage: updated.lastErrorMessage,
        updatedAt: now,
      })
      .where(eq(schema.apigradeConnections.id, conn.id));
  } else {
    memory.connections.set(conn.id, updated);
  }
  await recordIntegrationAuditLog({
    connectionId: conn.id,
    actorUserId: params.actorUserId,
    actorRole: 'admin',
    action: 'connection.credential_revoked',
    level: 'security',
    message: 'Ligação ApiGrade suspensa e credencial revogada pelo administrador.',
    ipAddress: params.ipAddress,
  });
  return formatPublicConnection(updated);
}

// ============================================================================
// Settings (global or per-merchant)
// ============================================================================

export async function getIntegrationSettings(merchantId?: string | null): Promise<IntegrationSettingsRecord> {
  const scope = merchantId ? 'merchant' : 'global';
  const db = getDb();
  if (db) {
    const rows = await db
      .select()
      .from(schema.integrationSettings)
      .where(
        merchantId
          ? and(
              eq(schema.integrationSettings.scope, 'merchant'),
              eq(schema.integrationSettings.merchantId, merchantId),
            )
          : and(
              eq(schema.integrationSettings.scope, 'global'),
              isNull(schema.integrationSettings.merchantId),
            ),
      )
      .limit(1);
    if (rows[0]) return rows[0] as IntegrationSettingsRecord;
  } else {
    const key = `${scope}:${merchantId ?? 'global'}`;
    const existing = memory.settings.get(key);
    if (existing) return existing;
  }

  const now = new Date();
  return {
    id: generateId('ag_set'),
    merchantId: merchantId ?? null,
    scope,
    autoRetryEnabled: true,
    maxRetries: 5,
    backoffBaseSeconds: 30,
    retentionDays: 90,
    authorizedEndpoints: [],
    updatedByUserId: null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateIntegrationSettings(params: {
  merchantId?: string | null;
  actorUserId?: string;
  patch: Partial<{
    autoRetryEnabled: boolean;
    maxRetries: number;
    backoffBaseSeconds: number;
    retentionDays: number;
    authorizedEndpoints: string[];
  }>;
}): Promise<IntegrationSettingsRecord> {
  const current = await getIntegrationSettings(params.merchantId);
  const cleanEndpoints = (params.patch.authorizedEndpoints ?? current.authorizedEndpoints)
    .map((u) => u.trim())
    .filter((u) => u && isSafePublicWebhookUrl(u));

  const next: IntegrationSettingsRecord = {
    ...current,
    autoRetryEnabled: params.patch.autoRetryEnabled ?? current.autoRetryEnabled,
    maxRetries: Math.min(10, Math.max(1, params.patch.maxRetries ?? current.maxRetries)),
    backoffBaseSeconds: Math.min(600, Math.max(5, params.patch.backoffBaseSeconds ?? current.backoffBaseSeconds)),
    retentionDays: Math.min(365, Math.max(7, params.patch.retentionDays ?? current.retentionDays)),
    authorizedEndpoints: Array.from(new Set(cleanEndpoints)).slice(0, 20),
    updatedByUserId: params.actorUserId ?? null,
    updatedAt: new Date(),
  };

  const db = getDb();
  if (db) {
    await db
      .insert(schema.integrationSettings)
      .values(next)
      .onConflictDoUpdate({
        target: schema.integrationSettings.id,
        set: {
          autoRetryEnabled: next.autoRetryEnabled,
          maxRetries: next.maxRetries,
          backoffBaseSeconds: next.backoffBaseSeconds,
          retentionDays: next.retentionDays,
          authorizedEndpoints: next.authorizedEndpoints,
          updatedByUserId: next.updatedByUserId,
          updatedAt: next.updatedAt,
        },
      });
  } else {
    memory.settings.set(`${next.scope}:${next.merchantId ?? 'global'}`, next);
  }
  return next;
}

// ============================================================================
// Merchant Integrations CRUD (multi-tenant isolated)
// ============================================================================

async function getSubscriptionsForIntegration(integrationId: string): Promise<string[]> {
  const db = getDb();
  if (db) {
    const rows = await db
      .select()
      .from(schema.integrationEventSubscriptions)
      .where(
        and(
          eq(schema.integrationEventSubscriptions.integrationId, integrationId),
          eq(schema.integrationEventSubscriptions.enabled, true),
        ),
      );
    return rows.map((r) => r.eventType);
  }
  return Array.from(memory.subscriptions.values())
    .filter((s) => s.integrationId === integrationId && s.enabled)
    .map((s) => s.eventType);
}

async function replaceSubscriptions(integrationId: string, merchantId: string, events: string[]) {
  const allowed = new Set(IMPLEMENTED_EVENTS);
  const unique = Array.from(new Set(events.filter((e) => allowed.has(e))));
  const now = new Date();
  const db = getDb();
  if (db) {
    await db
      .delete(schema.integrationEventSubscriptions)
      .where(
        and(
          eq(schema.integrationEventSubscriptions.integrationId, integrationId),
          eq(schema.integrationEventSubscriptions.merchantId, merchantId),
        ),
      );
    if (unique.length > 0) {
      await db.insert(schema.integrationEventSubscriptions).values(
        unique.map((eventType) => ({
          id: generateId('ag_sub'),
          integrationId,
          merchantId,
          eventType,
          enabled: true,
          createdAt: now,
          updatedAt: now,
        })),
      );
    }
  } else {
    for (const [k, v] of memory.subscriptions.entries()) {
      if (v.integrationId === integrationId && v.merchantId === merchantId) {
        memory.subscriptions.delete(k);
      }
    }
    for (const eventType of unique) {
      const id = generateId('ag_sub');
      memory.subscriptions.set(id, {
        id,
        integrationId,
        merchantId,
        eventType,
        enabled: true,
        createdAt: now,
        updatedAt: now,
      });
    }
  }
  return unique;
}

export async function listMerchantApiGradeIntegrations(merchantId: string) {
  const db = getDb();
  let rows: AppIntegrationRecord[];
  if (db) {
    rows = (await db
      .select()
      .from(schema.appIntegrations)
      .where(and(eq(schema.appIntegrations.merchantId, merchantId), isNull(schema.appIntegrations.deletedAt)))
      .orderBy(desc(schema.appIntegrations.createdAt))) as AppIntegrationRecord[];
  } else {
    rows = Array.from(memory.integrations.values())
      .filter((r) => r.merchantId === merchantId && !r.deletedAt)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }
  const enriched = await Promise.all(
    rows.map(async (r) => formatPublicIntegration(r, await getSubscriptionsForIntegration(r.id))),
  );
  return enriched;
}

export async function createMerchantApiGradeIntegration(params: {
  merchantId: string;
  actorUserId?: string;
  name: string;
  description?: string;
  providerSlug?: string;
  environment?: 'test' | 'live';
  endpointUrl: string;
  events: string[];
  externalCredential?: string;
  ipAddress?: string;
}) {
  if (!isSafePublicWebhookUrl(params.endpointUrl)) {
    throw new ApiError(
      400,
      'INVALID_INTEGRATION_ENDPOINT',
      'O endpoint autorizado deve usar HTTPS público e não pode apontar para IPs locais ou privados.',
    );
  }
  const conn = await getOrCreateGlobalConnection('production');
  const now = new Date();
  const cleanCred = params.externalCredential?.trim() || '';
  const encCred = cleanCred ? encryptSecretAtRest(cleanCred) : null;
  const preview = cleanCred
    ? `${cleanCred.slice(0, 4)}••••••••${cleanCred.slice(-4)}`
    : null;

  const initialStatus: ApiGradeConnectionStatus =
    conn.status === 'active' || conn.status === 'connected'
      ? 'active'
      : conn.status === 'unconfigured'
      ? 'unconfigured'
      : 'awaiting_connection';

  const rec: AppIntegrationRecord = {
    id: generateId('ag_int'),
    merchantId: params.merchantId,
    applicationId: conn.applicationId,
    connectionId: conn.id,
    name: params.name.trim().slice(0, 100),
    description: params.description?.trim().slice(0, 300) ?? null,
    providerSlug: (params.providerSlug?.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'custom').slice(0, 48),
    environment: params.environment === 'test' ? 'test' : 'live',
    endpointUrl: params.endpointUrl.trim(),
    externalCredentialEncrypted: encCred,
    externalCredentialPreview: preview,
    remoteIntegrationId: null,
    status: initialStatus,
    lastTestedAt: null,
    lastTestOk: null,
    lastTestLatencyMs: null,
    lastErrorMessage: null,
    deletedAt: null,
    retentionUntil: null,
    createdAt: now,
    updatedAt: now,
  };

  const db = getDb();
  if (db) {
    await db.insert(schema.appIntegrations).values(rec);
  } else {
    memory.integrations.set(rec.id, rec);
  }

  const savedEvents = await replaceSubscriptions(rec.id, params.merchantId, params.events);
  await recordIntegrationAuditLog({
    merchantId: params.merchantId,
    integrationId: rec.id,
    connectionId: conn.id,
    actorUserId: params.actorUserId,
    actorRole: 'merchant',
    action: 'integration.created',
    level: 'info',
    message: `Integração "${rec.name}" criada (${savedEvents.length} eventos selecionados).`,
    metadata: { providerSlug: rec.providerSlug, environment: rec.environment, eventsCount: savedEvents.length },
    ipAddress: params.ipAddress,
  });

  return formatPublicIntegration(rec, savedEvents);
}

export async function updateMerchantApiGradeIntegration(params: {
  merchantId: string;
  integrationId: string;
  actorUserId?: string;
  patch: {
    name?: string;
    description?: string;
    endpointUrl?: string;
    events?: string[];
    active?: boolean;
    externalCredential?: string;
  };
  ipAddress?: string;
}) {
  const db = getDb();
  let existing: AppIntegrationRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.appIntegrations)
      .where(
        and(
          eq(schema.appIntegrations.id, params.integrationId),
          eq(schema.appIntegrations.merchantId, params.merchantId),
          isNull(schema.appIntegrations.deletedAt),
        ),
      )
      .limit(1);
    existing = rows[0] as AppIntegrationRecord | undefined;
  } else {
    const cur = memory.integrations.get(params.integrationId);
    if (cur && cur.merchantId === params.merchantId && !cur.deletedAt) existing = cur;
  }

  if (!existing) {
    throw new ApiError(404, 'INTEGRATION_NOT_FOUND', 'Integração ApiGrade não encontrada.');
  }
  if (params.patch.endpointUrl && !isSafePublicWebhookUrl(params.patch.endpointUrl)) {
    throw new ApiError(400, 'INVALID_INTEGRATION_ENDPOINT', 'O endpoint deve usar HTTPS público.');
  }

  const conn = await getOrCreateGlobalConnection('production');
  const nextStatus: ApiGradeConnectionStatus =
    typeof params.patch.active === 'boolean'
      ? params.patch.active
        ? conn.status === 'active' || conn.status === 'connected'
          ? 'active'
          : 'awaiting_connection'
        : 'suspended'
      : existing.status;

  const cleanCred = params.patch.externalCredential?.trim();
  const updated: AppIntegrationRecord = {
    ...existing,
    name: params.patch.name?.trim().slice(0, 100) ?? existing.name,
    description: params.patch.description?.trim().slice(0, 300) ?? existing.description,
    endpointUrl: params.patch.endpointUrl?.trim() ?? existing.endpointUrl,
    externalCredentialEncrypted: cleanCred
      ? encryptSecretAtRest(cleanCred)
      : existing.externalCredentialEncrypted,
    externalCredentialPreview: cleanCred
      ? `${cleanCred.slice(0, 4)}••••••••${cleanCred.slice(-4)}`
      : existing.externalCredentialPreview,
    status: nextStatus,
    updatedAt: new Date(),
  };

  if (db) {
    await db
      .update(schema.appIntegrations)
      .set({
        name: updated.name,
        description: updated.description,
        endpointUrl: updated.endpointUrl,
        externalCredentialEncrypted: updated.externalCredentialEncrypted,
        externalCredentialPreview: updated.externalCredentialPreview,
        status: updated.status,
        updatedAt: updated.updatedAt,
      })
      .where(eq(schema.appIntegrations.id, existing.id));
  } else {
    memory.integrations.set(existing.id, updated);
  }

  const events = params.patch.events
    ? await replaceSubscriptions(existing.id, params.merchantId, params.patch.events)
    : await getSubscriptionsForIntegration(existing.id);

  await recordIntegrationAuditLog({
    merchantId: params.merchantId,
    integrationId: existing.id,
    actorUserId: params.actorUserId,
    actorRole: 'merchant',
    action: 'integration.updated',
    level: 'info',
    message: `Integração "${updated.name}" atualizada.`,
    ipAddress: params.ipAddress,
  });

  return formatPublicIntegration(updated, events);
}

export async function deleteMerchantApiGradeIntegration(params: {
  merchantId: string;
  integrationId: string;
  actorUserId?: string;
  ipAddress?: string;
}) {
  const settings = await getIntegrationSettings(params.merchantId);
  const now = new Date();
  const retentionUntil = new Date(now.getTime() + settings.retentionDays * 24 * 60 * 60 * 1000);
  const db = getDb();
  let existing: AppIntegrationRecord | undefined;

  if (db) {
    const rows = await db
      .select()
      .from(schema.appIntegrations)
      .where(
        and(
          eq(schema.appIntegrations.id, params.integrationId),
          eq(schema.appIntegrations.merchantId, params.merchantId),
          isNull(schema.appIntegrations.deletedAt),
        ),
      )
      .limit(1);
    existing = rows[0] as AppIntegrationRecord | undefined;
    if (!existing) throw new ApiError(404, 'INTEGRATION_NOT_FOUND', 'Integração não encontrada.');
    await db
      .update(schema.appIntegrations)
      .set({ status: 'suspended', deletedAt: now, retentionUntil, updatedAt: now })
      .where(eq(schema.appIntegrations.id, existing.id));
  } else {
    const cur = memory.integrations.get(params.integrationId);
    if (!cur || cur.merchantId !== params.merchantId || cur.deletedAt) {
      throw new ApiError(404, 'INTEGRATION_NOT_FOUND', 'Integração não encontrada.');
    }
    existing = cur;
    memory.integrations.set(existing.id, {
      ...existing,
      status: 'suspended',
      deletedAt: now,
      retentionUntil,
      updatedAt: now,
    });
  }

  await recordIntegrationAuditLog({
    merchantId: params.merchantId,
    integrationId: existing.id,
    actorUserId: params.actorUserId,
    actorRole: 'merchant',
    action: 'integration.soft_deleted',
    level: 'warning',
    message: `Integração "${existing.name}" desativada e marcada para retenção até ${retentionUntil.toISOString().slice(0, 10)}.`,
    ipAddress: params.ipAddress,
  });

  return { deleted: true, retentionUntil: retentionUntil.toISOString() };
}

export async function testMerchantApiGradeIntegration(params: {
  merchantId: string;
  integrationId: string;
  actorUserId?: string;
  ipAddress?: string;
  fetchImpl?: typeof fetch;
}) {
  const db = getDb();
  let existing: AppIntegrationRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.appIntegrations)
      .where(
        and(
          eq(schema.appIntegrations.id, params.integrationId),
          eq(schema.appIntegrations.merchantId, params.merchantId),
          isNull(schema.appIntegrations.deletedAt),
        ),
      )
      .limit(1);
    existing = rows[0] as AppIntegrationRecord | undefined;
  } else {
    const cur = memory.integrations.get(params.integrationId);
    if (cur && cur.merchantId === params.merchantId && !cur.deletedAt) existing = cur;
  }
  if (!existing) {
    throw new ApiError(404, 'INTEGRATION_NOT_FOUND', 'Integração não encontrada.');
  }

  const res = await callApiGradeServer({
    endpoint: 'health',
    method: 'GET',
    fetchImpl: params.fetchImpl,
  });
  const now = new Date();
  const updated: AppIntegrationRecord = {
    ...existing,
    lastTestedAt: now,
    lastTestOk: res.ok,
    lastTestLatencyMs: res.latencyMs ?? null,
    lastErrorMessage: res.ok ? null : res.errorMessage ?? 'Teste falhou.',
    status: res.ok ? 'active' : existing.status === 'suspended' ? 'suspended' : res.status,
    updatedAt: now,
  };

  if (db) {
    await db
      .update(schema.appIntegrations)
      .set({
        lastTestedAt: updated.lastTestedAt,
        lastTestOk: updated.lastTestOk,
        lastTestLatencyMs: updated.lastTestLatencyMs,
        lastErrorMessage: updated.lastErrorMessage,
        status: updated.status,
        updatedAt: now,
      })
      .where(eq(schema.appIntegrations.id, existing.id));
  } else {
    memory.integrations.set(existing.id, updated);
  }

  await recordIntegrationAuditLog({
    merchantId: params.merchantId,
    integrationId: existing.id,
    actorUserId: params.actorUserId,
    actorRole: 'merchant',
    action: 'integration.tested',
    level: res.ok ? 'info' : 'warning',
    message: res.ok
      ? `Teste concluído via ApiGrade (${res.latencyMs}ms).`
      : res.errorMessage || 'Teste não confirmado.',
    ipAddress: params.ipAddress,
  });

  return {
    ok: res.ok,
    status: updated.status,
    latencyMs: res.latencyMs ?? null,
    errorCode: res.errorCode ?? null,
    errorMessage: res.errorMessage ?? null,
    integration: formatPublicIntegration(updated, await getSubscriptionsForIntegration(existing.id)),
  };
}

// ============================================================================
// Durable Outbound Event Queue & Non-Blocking Delivery
// ============================================================================

export async function queueApiGradeEvent(params: {
  merchantId: string;
  eventType: string;
  resourceId: string;
  payload: Record<string, unknown>;
  correlationId?: string;
  idempotencyKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ queued: number; delivered: number }> {
  // Never emit events not supported by real PAGUEI! modules
  if (!IMPLEMENTED_EVENTS.includes(params.eventType)) {
    return { queued: 0, delivered: 0 };
  }

  const conn = await getOrCreateGlobalConnection('production');
  const integrations = await listMerchantApiGradeIntegrations(params.merchantId);
  const matching = integrations.filter(
    (intg) => intg.status !== 'suspended' && intg.events.includes(params.eventType),
  );
  if (matching.length === 0) return { queued: 0, delivered: 0 };

  const sanitized = sanitizeApiGradePayload(params.payload);
  const correlationId = params.correlationId || generateId('corr');
  const now = new Date();
  const db = getDb();
  let queued = 0;
  let delivered = 0;

  for (const intg of matching) {
    const eventId = `evt_${params.eventType.replace(/\./g, '_')}_${params.resourceId}`;
    const idempotencyKey =
      params.idempotencyKey || `${eventId}:${intg.id}`;

    // Idempotent duplicate check
    let exists = false;
    if (db) {
      const found = await db
        .select({ id: schema.integrationDeliveryStatus.id })
        .from(schema.integrationDeliveryStatus)
        .where(
          and(
            eq(schema.integrationDeliveryStatus.eventId, eventId),
            eq(schema.integrationDeliveryStatus.direction, 'outbound'),
            eq(schema.integrationDeliveryStatus.integrationId, intg.id),
          ),
        )
        .limit(1);
      exists = found.length > 0;
    } else {
      for (const d of memory.deliveries.values()) {
        if (d.eventId === eventId && d.direction === 'outbound' && d.integrationId === intg.id) {
          exists = true;
          break;
        }
      }
    }
    if (exists) continue;

    const delivery: IntegrationDeliveryRecord = {
      id: generateId('ag_dlv'),
      eventId,
      idempotencyKey,
      correlationId,
      direction: 'outbound',
      merchantId: params.merchantId,
      integrationId: intg.id,
      applicationId: conn.applicationId,
      eventType: params.eventType,
      eventVersion: '1.0',
      payload: sanitized,
      status: 'pending',
      attempts: 0,
      maxAttempts: 5,
      nextRetryAt: now,
      lastHttpStatus: null,
      lastLatencyMs: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      deliveredAt: null,
      createdAt: now,
      updatedAt: now,
    };

    if (db) {
      await db.insert(schema.integrationDeliveryStatus).values(delivery).onConflictDoNothing();
    } else {
      memory.deliveries.set(delivery.id, delivery);
    }
    queued++;

    // Attempt immediate delivery only if ApiGrade is actively connected/configured
    if (conn.status !== 'suspended') {
      const sent = await attemptDelivery(delivery, params.fetchImpl);
      if (sent.status === 'delivered') delivered++;
    }
  }

  return { queued, delivered };
}

async function attemptDelivery(
  delivery: IntegrationDeliveryRecord,
  fetchImpl?: typeof fetch,
): Promise<IntegrationDeliveryRecord> {
  const attempts = delivery.attempts + 1;
  const now = new Date();
  const res = await callApiGradeServer({
    endpoint: 'dispatch',
    method: 'POST',
    idempotencyKey: delivery.idempotencyKey,
    fetchImpl,
    body: {
      eventId: delivery.eventId,
      eventType: delivery.eventType,
      eventVersion: delivery.eventVersion,
      applicationId: delivery.applicationId,
      organizationId: delivery.merchantId,
      integrationId: delivery.integrationId,
      correlationId: delivery.correlationId,
      idempotencyKey: delivery.idempotencyKey,
      timestamp: delivery.createdAt.toISOString(),
      payload: delivery.payload,
    },
  });

  const isExhausted = attempts >= delivery.maxAttempts;
  const delaySec = BACKOFF_SECONDS[Math.min(attempts - 1, BACKOFF_SECONDS.length - 1)];

  const updated: IntegrationDeliveryRecord = {
    ...delivery,
    attempts,
    status: res.ok ? 'delivered' : isExhausted ? 'dead_letter' : 'retrying',
    nextRetryAt: res.ok || isExhausted ? null : new Date(now.getTime() + delaySec * 1000),
    lastHttpStatus: res.httpStatus ?? null,
    lastLatencyMs: res.latencyMs ?? null,
    lastErrorCode: res.ok ? null : res.errorCode ?? null,
    lastErrorMessage: res.ok ? null : res.errorMessage ?? null,
    deliveredAt: res.ok ? now : null,
    updatedAt: now,
  };

  const db = getDb();
  if (db) {
    await db
      .update(schema.integrationDeliveryStatus)
      .set({
        attempts: updated.attempts,
        status: updated.status,
        nextRetryAt: updated.nextRetryAt,
        lastHttpStatus: updated.lastHttpStatus,
        lastLatencyMs: updated.lastLatencyMs,
        lastErrorCode: updated.lastErrorCode,
        lastErrorMessage: updated.lastErrorMessage,
        deliveredAt: updated.deliveredAt,
        updatedAt: now,
      })
      .where(eq(schema.integrationDeliveryStatus.id, delivery.id));
  } else {
    memory.deliveries.set(delivery.id, updated);
  }

  return updated;
}

export async function processApiGradeRetryQueue(fetchImpl?: typeof fetch) {
  const now = new Date();
  const db = getDb();
  let due: IntegrationDeliveryRecord[];
  if (db) {
    due = (await db
      .select()
      .from(schema.integrationDeliveryStatus)
      .where(
        and(
          eq(schema.integrationDeliveryStatus.direction, 'outbound'),
          or(
            eq(schema.integrationDeliveryStatus.status, 'pending'),
            eq(schema.integrationDeliveryStatus.status, 'retrying'),
          ),
          lte(schema.integrationDeliveryStatus.nextRetryAt, now),
        ),
      )
      .limit(50)) as IntegrationDeliveryRecord[];
  } else {
    due = Array.from(memory.deliveries.values()).filter(
      (d) =>
        d.direction === 'outbound' &&
        (d.status === 'pending' || d.status === 'retrying') &&
        (!d.nextRetryAt || d.nextRetryAt.getTime() <= now.getTime()),
    );
  }

  let delivered = 0;
  let retrying = 0;
  let deadLetter = 0;
  for (const item of due) {
    const res = await attemptDelivery(item, fetchImpl);
    if (res.status === 'delivered') delivered++;
    else if (res.status === 'dead_letter') deadLetter++;
    else retrying++;
  }
  return { processed: due.length, delivered, retrying, deadLetter };
}

export async function replayApiGradeDelivery(params: {
  deliveryId: string;
  actorUserId?: string;
  ipAddress?: string;
  fetchImpl?: typeof fetch;
}) {
  const db = getDb();
  let existing: IntegrationDeliveryRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.integrationDeliveryStatus)
      .where(eq(schema.integrationDeliveryStatus.id, params.deliveryId))
      .limit(1);
    existing = rows[0] as IntegrationDeliveryRecord | undefined;
  } else {
    existing = memory.deliveries.get(params.deliveryId);
  }
  if (!existing) throw new ApiError(404, 'DELIVERY_NOT_FOUND', 'Registo de entrega não encontrado.');
  if (existing.direction !== 'outbound') {
    throw new ApiError(400, 'INVALID_REPLAY_DIRECTION', 'Apenas eventos de saída podem ser reenviados.');
  }

  // Allow replay from dead_letter preserving original eventId & idempotencyKey
  const reset: IntegrationDeliveryRecord = {
    ...existing,
    attempts: existing.status === 'dead_letter' ? Math.max(0, existing.maxAttempts - 1) : existing.attempts,
  };
  const updated = await attemptDelivery(reset, params.fetchImpl);

  await recordIntegrationAuditLog({
    merchantId: existing.merchantId,
    integrationId: existing.integrationId,
    actorUserId: params.actorUserId,
    actorRole: 'admin',
    action: 'delivery.replayed',
    level: updated.status === 'delivered' ? 'info' : 'warning',
    message: `Reenvio manual do evento ${existing.eventType} (${existing.eventId}) -> ${updated.status}.`,
    ipAddress: params.ipAddress,
  });

  return formatPublicDelivery(updated);
}

// ============================================================================
// Inbound Signed Event Receiver (Zero blind financial mutations!)
// ============================================================================

export async function handleApiGradeInboundEvent(params: {
  rawBody: Buffer;
  timestamp?: string;
  signature?: string;
  eventIdHeader?: string;
  ipAddress?: string;
}) {
  const cfg = getApiGradeRuntimeConfig();
  const verification = verifyApiGradeInboundSignature({
    secret: cfg.webhookSecret,
    timestamp: params.timestamp,
    signature: params.signature,
    rawBody: params.rawBody,
  });

  if (!verification.valid) {
    await recordIntegrationAuditLog({
      actorRole: 'apigrade',
      action: 'inbound.rejected',
      level: 'security',
      message: `Evento ApiGrade rejeitado: ${verification.reason}`,
      ipAddress: params.ipAddress,
    });
    const status = verification.reason === 'WEBHOOK_SECRET_NOT_CONFIGURED' ? 503 : 401;
    throw new ApiError(status, verification.reason || 'INVALID_SIGNATURE', 'Assinatura ApiGrade inválida.');
  }

  let parsed: Record<string, unknown>;
  try {
    const val: unknown = JSON.parse(params.rawBody.toString('utf8'));
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
      throw new Error('NOT_OBJECT');
    }
    parsed = val as Record<string, unknown>;
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Payload JSON inválido.');
  }

  const eventId = String(params.eventIdHeader || parsed.eventId || '').trim();
  const eventType = String(parsed.eventType || '').trim();
  if (!eventId || !eventType) {
    throw new ApiError(400, 'MISSING_EVENT_METADATA', 'eventId e eventType são obrigatórios.');
  }

  // Reject duplicate inbound event IDs cleanly (idempotency)
  const db = getDb();
  let duplicate = false;
  if (db) {
    const found = await db
      .select({ id: schema.integrationDeliveryStatus.id })
      .from(schema.integrationDeliveryStatus)
      .where(
        and(
          eq(schema.integrationDeliveryStatus.eventId, eventId),
          eq(schema.integrationDeliveryStatus.direction, 'inbound'),
        ),
      )
      .limit(1);
    duplicate = found.length > 0;
  } else {
    for (const d of memory.deliveries.values()) {
      if (d.eventId === eventId && d.direction === 'inbound') {
        duplicate = true;
        break;
      }
    }
  }
  if (duplicate) {
    return { received: true, duplicate: true, eventId, status: 'duplicate' as const };
  }

  const now = new Date();
  const sanitized = sanitizeApiGradePayload(
    parsed.payload && typeof parsed.payload === 'object' && !Array.isArray(parsed.payload)
      ? (parsed.payload as Record<string, unknown>)
      : {},
  );
  const rec: IntegrationDeliveryRecord = {
    id: generateId('ag_in'),
    eventId,
    idempotencyKey: String(parsed.idempotencyKey || eventId),
    correlationId: String(parsed.correlationId || generateId('corr')),
    direction: 'inbound',
    merchantId: typeof parsed.organizationId === 'string' ? parsed.organizationId : null,
    integrationId: typeof parsed.integrationId === 'string' ? parsed.integrationId : null,
    applicationId: cfg.applicationId,
    eventType,
    eventVersion: String(parsed.eventVersion || '1.0'),
    payload: sanitized,
    status: 'received',
    attempts: 1,
    maxAttempts: 1,
    nextRetryAt: null,
    lastHttpStatus: 200,
    lastLatencyMs: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    deliveredAt: now,
    createdAt: now,
    updatedAt: now,
  };

  if (db) {
    await db.insert(schema.integrationDeliveryStatus).values(rec).onConflictDoNothing();
  } else {
    memory.deliveries.set(rec.id, rec);
  }

  await recordIntegrationAuditLog({
    merchantId: rec.merchantId,
    integrationId: rec.integrationId,
    actorRole: 'apigrade',
    action: 'inbound.received',
    level: 'info',
    message: `Evento recebido via ApiGrade: ${eventType} (${eventId}).`,
    ipAddress: params.ipAddress,
  });

  return { received: true, duplicate: false, eventId, eventType, status: 'received' as const };
}

// ============================================================================
// Query / Overview Helpers (Merchant & Admin)
// ============================================================================

export async function listMerchantDeliveries(merchantId: string, limit = 50) {
  const db = getDb();
  let rows: IntegrationDeliveryRecord[];
  if (db) {
    rows = (await db
      .select()
      .from(schema.integrationDeliveryStatus)
      .where(eq(schema.integrationDeliveryStatus.merchantId, merchantId))
      .orderBy(desc(schema.integrationDeliveryStatus.createdAt))
      .limit(limit)) as IntegrationDeliveryRecord[];
  } else {
    rows = Array.from(memory.deliveries.values())
      .filter((d) => d.merchantId === merchantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit);
  }
  return rows.map(formatPublicDelivery);
}

export async function getMerchantApiGradeStatus(merchantId: string) {
  const conn = await getOrCreateGlobalConnection('production');
  const integrations = await listMerchantApiGradeIntegrations(merchantId);
  const events = await listMerchantDeliveries(merchantId, 30);
  const settings = await getIntegrationSettings(merchantId);
  return {
    connection: formatPublicConnection(conn),
    eventCatalog: APIGRADE_EVENT_CATALOG,
    integrations,
    events,
    settings,
  };
}

export async function getAdminApiGradeOverview() {
  const conn = await getOrCreateGlobalConnection('production');
  const db = getDb();

  let integrations: AppIntegrationRecord[];
  let deliveries: IntegrationDeliveryRecord[];
  let auditLogs: IntegrationAuditLogRecord[];
  let syncJobs: IntegrationSyncJobRecord[];

  if (db) {
    integrations = (await db
      .select()
      .from(schema.appIntegrations)
      .where(isNull(schema.appIntegrations.deletedAt))
      .orderBy(desc(schema.appIntegrations.createdAt))
      .limit(200)) as AppIntegrationRecord[];
    deliveries = (await db
      .select()
      .from(schema.integrationDeliveryStatus)
      .orderBy(desc(schema.integrationDeliveryStatus.createdAt))
      .limit(150)) as IntegrationDeliveryRecord[];
    auditLogs = (await db
      .select()
      .from(schema.integrationAuditLogs)
      .orderBy(desc(schema.integrationAuditLogs.createdAt))
      .limit(100)) as IntegrationAuditLogRecord[];
    syncJobs = (await db
      .select()
      .from(schema.integrationSyncJobs)
      .orderBy(desc(schema.integrationSyncJobs.startedAt))
      .limit(30)) as IntegrationSyncJobRecord[];
  } else {
    integrations = Array.from(memory.integrations.values())
      .filter((r) => !r.deletedAt)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    deliveries = Array.from(memory.deliveries.values())
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 150);
    auditLogs = memory.auditLogs.slice(0, 100);
    syncJobs = Array.from(memory.syncJobs.values())
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
      .slice(0, 30);
  }

  const enrichedIntegrations = await Promise.all(
    integrations.map(async (r) => formatPublicIntegration(r, await getSubscriptionsForIntegration(r.id))),
  );

  const metrics = {
    totalIntegrations: enrichedIntegrations.length,
    activeIntegrations: enrichedIntegrations.filter((i) => i.status === 'active' || i.status === 'connected').length,
    suspendedIntegrations: enrichedIntegrations.filter((i) => i.status === 'suspended').length,
    pendingDeliveries: deliveries.filter((d) => d.status === 'pending' || d.status === 'retrying').length,
    deadLetterDeliveries: deliveries.filter((d) => d.status === 'dead_letter').length,
    deliveredCount: deliveries.filter((d) => d.status === 'delivered' || d.status === 'received').length,
  };

  return {
    connection: formatPublicConnection(conn),
    requiredContract: APIGRADE_REQUIRED_CONTRACT,
    eventCatalog: APIGRADE_EVENT_CATALOG,
    metrics,
    integrations: enrichedIntegrations,
    deliveries: deliveries.map(formatPublicDelivery),
    auditLogs: auditLogs.map((l) => ({
      ...l,
      createdAt: l.createdAt.toISOString(),
    })),
    syncJobs: syncJobs.map((j) => ({
      ...j,
      startedAt: j.startedAt.toISOString(),
      finishedAt: j.finishedAt?.toISOString() ?? null,
    })),
  };
}

export async function adminSetIntegrationStatus(params: {
  integrationId: string;
  status: 'suspended' | 'active' | 'awaiting_connection';
  actorUserId?: string;
  ipAddress?: string;
}) {
  const db = getDb();
  let existing: AppIntegrationRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.appIntegrations)
      .where(eq(schema.appIntegrations.id, params.integrationId))
      .limit(1);
    existing = rows[0] as AppIntegrationRecord | undefined;
  } else {
    existing = memory.integrations.get(params.integrationId);
  }
  if (!existing) throw new ApiError(404, 'INTEGRATION_NOT_FOUND', 'Integração não encontrada.');

  const conn = await getOrCreateGlobalConnection('production');
  const effectiveStatus: ApiGradeConnectionStatus =
    params.status === 'active' && conn.status !== 'active' && conn.status !== 'connected'
      ? 'awaiting_connection'
      : params.status;

  const updated: AppIntegrationRecord = {
    ...existing,
    status: effectiveStatus,
    updatedAt: new Date(),
  };

  if (db) {
    await db
      .update(schema.appIntegrations)
      .set({ status: updated.status, updatedAt: updated.updatedAt })
      .where(eq(schema.appIntegrations.id, existing.id));
  } else {
    memory.integrations.set(existing.id, updated);
  }

  await recordIntegrationAuditLog({
    merchantId: existing.merchantId,
    integrationId: existing.id,
    actorUserId: params.actorUserId,
    actorRole: 'admin',
    action: params.status === 'suspended' ? 'admin.integration_suspended' : 'admin.integration_reactivated',
    level: params.status === 'suspended' ? 'warning' : 'info',
    message: `Administrador alterou o estado de "${existing.name}" para ${effectiveStatus}.`,
    ipAddress: params.ipAddress,
  });

  return formatPublicIntegration(updated, await getSubscriptionsForIntegration(existing.id));
}
