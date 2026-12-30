import { generateId } from '../lib/crypto.ts';
import { repo, type AuditLogRecord } from '../storage/store.ts';

export async function recordAuditLog(params: {
  merchantId?: string | null;
  actorUserId?: string | null;
  actorRole?: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  level?: 'info' | 'warning' | 'error' | 'security';
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<AuditLogRecord> {
  const entry: AuditLogRecord = {
    id: generateId('aud'),
    merchantId: params.merchantId ?? null,
    actorUserId: params.actorUserId ?? null,
    actorRole: params.actorRole ?? 'system',
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId ?? null,
    level: params.level ?? 'info',
    ipAddress: params.ipAddress ?? null,
    metadata: sanitizeAuditMetadata(params.metadata ?? {}),
    createdAt: new Date(),
  };

  await repo.insertAuditLog(entry);
  return entry;
}

const SENSITIVE_META_KEY = /(password|secret|token|authorization|card|cvv|iban|bank|account|bi(number)?|nif|phone)/i;

function sanitizeAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeAuditValue);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return sanitizeAuditMetadata(value as Record<string, unknown>);
  }
  return value;
}

function sanitizeAuditMetadata(meta: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    clean[key] = SENSITIVE_META_KEY.test(key) ? '[REDACTED]' : sanitizeAuditValue(value);
  }
  return clean;
}

export async function listAuditLogs(merchantId?: string, limit = 100): Promise<AuditLogRecord[]> {
  return repo.listAuditLogs(merchantId, limit);
}
