import {
  formatAngolaDateTime,
  generateId,
  generateMerchantKeyPair,
  hashApiKey,
  maskSecretKey,
} from '../lib/crypto.ts';
import { ApiError } from '../lib/http.ts';
import { repo, type ApiKeyRecord, type MerchantRecord } from '../storage/store.ts';
import { recordAuditLog } from './auditService.ts';

export const ALL_API_KEY_PERMISSIONS = [
  'payments:create',
  'payments:read',
  'payments:cancel',
  'payments:refund',
  'checkouts:create',
  'checkouts:read',
  'payment_links:create',
  'payment_links:read',
  'transactions:read',
  'webhooks:manage',
  'integrations:manage',
  'mcp:execute',
  'reports:read',
] as const;

export type ApiKeyPermission = (typeof ALL_API_KEY_PERMISSIONS)[number];

export interface PublicApiKeyView {
  id: string;
  merchantId: string;
  applicationId: string | null;
  name: string;
  environment: 'test' | 'live';
  publicKey: string;
  secretKeyMasked: string;
  status: string;
  permissions: string[];
  requestsCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  createdAtLabel: string;
  revokedAt: string | null;
}

export function toPublicApiKeyView(key: ApiKeyRecord & { permissions: string[] }): PublicApiKeyView {
  return {
    id: key.id,
    merchantId: key.merchantId,
    applicationId: key.applicationId,
    name: key.name,
    environment: key.environment === 'live' ? 'live' : 'test',
    publicKey: key.publicKey,
    secretKeyMasked: maskSecretKey(key.keyPrefix, key.lastFour),
    status: key.status,
    permissions: key.permissions,
    requestsCount: key.requestsCount,
    lastUsedAt: key.lastUsedAt ? key.lastUsedAt.toISOString() : null,
    createdAt: key.createdAt.toISOString(),
    createdAtLabel: formatAngolaDateTime(key.createdAt),
    revokedAt: key.revokedAt ? key.revokedAt.toISOString() : null,
  };
}

export async function createApiKeyForMerchant(params: {
  merchant: MerchantRecord;
  userId: string;
  actorRole: string;
  name: string;
  environment: 'test' | 'live';
  permissions?: string[];
  applicationId?: string | null;
  ipAddress?: string;
}): Promise<{ key: PublicApiKeyView; oneTimeSecretKey: string }> {
  if (params.environment === 'live') {
    if (params.merchant.approvalStatus !== 'approved' || !params.merchant.livePaymentsEnabled) {
      throw new ApiError(
        403,
        'LIVE_ENVIRONMENT_NOT_APPROVED',
        'A chave de produção só fica disponível depois da aprovação da conta para pagamentos reais. Utilize o ambiente Sandbox (test).',
      );
    }
  }

  const validPerms =
    params.permissions && params.permissions.length > 0
      ? params.permissions.filter((p): p is ApiKeyPermission =>
          (ALL_API_KEY_PERMISSIONS as readonly string[]).includes(p),
        )
      : [...ALL_API_KEY_PERMISSIONS];

  const pair = generateMerchantKeyPair(params.environment);
  const now = new Date();
  const rec: ApiKeyRecord = {
    id: generateId('key'),
    merchantId: params.merchant.id,
    userId: params.userId,
    applicationId: params.applicationId ?? null,
    name: params.name.trim().slice(0, 80) || `Chave ${params.environment.toUpperCase()}`,
    environment: params.environment,
    keyType: 'secret',
    publicKey: pair.publicKey,
    keyPrefix: pair.keyPrefix,
    secretHash: pair.secretHash,
    lastFour: pair.lastFour,
    status: 'active',
    requestsCount: 0,
    lastUsedAt: null,
    revokedAt: null,
    createdAt: now,
  };

  await repo.insertApiKey(rec, validPerms);

  await recordAuditLog({
    merchantId: params.merchant.id,
    actorUserId: params.userId,
    actorRole: params.actorRole,
    action: 'api_key.created',
    resourceType: 'api_key',
    resourceId: rec.id,
    level: 'security',
    ipAddress: params.ipAddress,
    metadata: {
      environment: rec.environment,
      name: rec.name,
      permissions: validPerms,
      publicKey: rec.publicKey,
    },
  });

  return {
    key: toPublicApiKeyView({ ...rec, permissions: validPerms }),
    oneTimeSecretKey: pair.secretKey,
  };
}

export async function listMerchantApiKeys(merchantId: string): Promise<PublicApiKeyView[]> {
  const keys = await repo.listApiKeysByMerchant(merchantId);
  return keys.map(toPublicApiKeyView);
}

export async function rotateMerchantApiKey(params: {
  merchant: MerchantRecord;
  keyId: string;
  userId: string;
  actorRole: string;
  ipAddress?: string;
}): Promise<{ revokedKeyId: string; key: PublicApiKeyView; oneTimeSecretKey: string }> {
  const existing = await repo.findApiKeyById(params.keyId);
  if (!existing || existing.merchantId !== params.merchant.id) {
    throw new ApiError(404, 'API_KEY_NOT_FOUND', 'Chave API não encontrada para este comerciante.');
  }
  if (existing.status === 'revoked') {
    throw new ApiError(409, 'API_KEY_ALREADY_REVOKED', 'Esta chave já foi revogada.');
  }

  await repo.updateApiKey(existing.id, { status: 'rotated', revokedAt: new Date() });

  const created = await createApiKeyForMerchant({
    merchant: params.merchant,
    userId: params.userId,
    actorRole: params.actorRole,
    name: `${existing.name} (Rodada)`,
    environment: existing.environment === 'live' ? 'live' : 'test',
    permissions: existing.permissions,
    applicationId: existing.applicationId,
    ipAddress: params.ipAddress,
  });

  await recordAuditLog({
    merchantId: params.merchant.id,
    actorUserId: params.userId,
    actorRole: params.actorRole,
    action: 'api_key.rotated',
    resourceType: 'api_key',
    resourceId: existing.id,
    level: 'security',
    ipAddress: params.ipAddress,
    metadata: { replacedByKeyId: created.key.id, environment: existing.environment },
  });

  return {
    revokedKeyId: existing.id,
    key: created.key,
    oneTimeSecretKey: created.oneTimeSecretKey,
  };
}

export async function revokeMerchantApiKey(params: {
  merchantId: string;
  keyId: string;
  actorUserId: string;
  actorRole: string;
  isAdminOverride?: boolean;
  ipAddress?: string;
}): Promise<PublicApiKeyView> {
  const existing = await repo.findApiKeyById(params.keyId);
  if (!existing) {
    throw new ApiError(404, 'API_KEY_NOT_FOUND', 'Chave API não encontrada.');
  }
  if (!params.isAdminOverride && existing.merchantId !== params.merchantId) {
    throw new ApiError(403, 'TENANT_FORBIDDEN', 'Sem permissão para revogar esta chave.');
  }

  const now = new Date();
  await repo.updateApiKey(existing.id, { status: 'revoked', revokedAt: now });

  await recordAuditLog({
    merchantId: existing.merchantId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'api_key.revoked',
    resourceType: 'api_key',
    resourceId: existing.id,
    level: 'security',
    ipAddress: params.ipAddress,
    metadata: { environment: existing.environment, adminOverride: Boolean(params.isAdminOverride) },
  });

  return toPublicApiKeyView({ ...existing, status: 'revoked', revokedAt: now });
}

export async function authenticateSecretApiKey(
  rawSecretKey: string,
  requiredPermission?: ApiKeyPermission,
): Promise<{
  apiKey: ApiKeyRecord & { permissions: string[] };
  merchant: MerchantRecord;
  environment: 'test' | 'live';
}> {
  const trimmed = rawSecretKey.trim();
  if (!/^sk_(test|live)_[a-f0-9]{24,}$/.test(trimmed)) {
    throw new ApiError(401, 'INVALID_API_KEY', 'Chave secreta API inválida.');
  }

  const hash = hashApiKey(trimmed);
  const key = await repo.findApiKeyBySecretHash(hash);
  if (!key || key.status !== 'active' || key.revokedAt) {
    throw new ApiError(401, 'API_KEY_REVOKED_OR_INVALID', 'Chave API revogada ou inválida.');
  }

  const merchant = await repo.findMerchantById(key.merchantId);
  if (!merchant) {
    throw new ApiError(401, 'MERCHANT_NOT_FOUND', 'Comerciante associado à chave não encontrado.');
  }
  if (merchant.approvalStatus === 'suspended' || merchant.approvalStatus === 'rejected') {
    throw new ApiError(403, 'MERCHANT_SUSPENDED', 'Esta conta de comerciante está suspensa.');
  }

  const env: 'test' | 'live' = key.environment === 'live' ? 'live' : 'test';
  if (env === 'live' && (!merchant.livePaymentsEnabled || merchant.approvalStatus !== 'approved')) {
    throw new ApiError(403, 'LIVE_MODE_DISABLED', 'O ambiente de produção não está autorizado para esta conta.');
  }

  if (requiredPermission && !key.permissions.includes(requiredPermission)) {
    throw new ApiError(
      403,
      'INSUFFICIENT_API_KEY_PERMISSION',
      `Esta chave API não tem permissão para '${requiredPermission}'.`,
    );
  }

  await repo.updateApiKey(key.id, {
    requestsCount: key.requestsCount + 1,
    lastUsedAt: new Date(),
  });

  return { apiKey: key, merchant, environment: env };
}
