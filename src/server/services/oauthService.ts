import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import * as schema from '../db/schema.ts';
import {
  generateId,
  generateSecureToken,
  hashOAuthToken,
  sha256Hex,
  verifyPkceS256,
} from '../lib/crypto.ts';
import { ApiError, isValidRedirectUri } from '../lib/http.ts';
import {
  getMemoryStore,
  repo,
  type OAuthAccessTokenRecord,
  type OAuthAuthCodeRecord,
  type OAuthClientRecord,
  type OAuthConsentRecord,
  type OAuthRedirectUriRecord,
  type OAuthRefreshTokenRecord,
} from '../storage/store.ts';
import { recordAuditLog } from './auditService.ts';

export const OAUTH_SCOPES = [
  'payments:create',
  'payments:read',
  'payments:refund',
  'transactions:read',
  'payment_links:create',
  'webhooks:manage',
  'settlements:read',
  'merchant:read',
  'reports:read',
] as const;

export type OAuthScope = (typeof OAUTH_SCOPES)[number];

const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes (short-lived)
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const AUTH_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export async function createOAuthClient(params: {
  merchantId: string;
  actorUserId: string;
  name: string;
  redirectUris: string[];
  scopes?: string[];
  isPublic?: boolean;
}) {
  if (!params.redirectUris.length) {
    throw new ApiError(400, 'REDIRECT_URI_REQUIRED', 'Informe pelo menos um redirect_uri válido.');
  }
  for (const uri of params.redirectUris) {
    if (!isValidRedirectUri(uri)) {
      throw new ApiError(
        400,
        'INVALID_REDIRECT_URI',
        `redirect_uri inválido ou inseguro: ${uri}. Use HTTPS exacto (sem wildcards).`,
      );
    }
  }

  const allowedScopes =
    params.scopes && params.scopes.length > 0
      ? params.scopes.filter((s) => (OAUTH_SCOPES as readonly string[]).includes(s))
      : [...OAUTH_SCOPES];

  const isPublic = params.isPublic !== false;
  const rawSecret = isPublic ? null : `pgcs_${generateSecureToken(24)}`;
  const now = new Date();

  const client: OAuthClientRecord = {
    id: generateId('oac'),
    merchantId: params.merchantId,
    clientId: `pg_client_${generateSecureToken(14)}`,
    clientSecretHash: rawSecret ? hashOAuthToken(rawSecret) : null,
    name: params.name.trim().slice(0, 80),
    isPublic,
    allowedScopes,
    status: 'active',
    createdAt: now,
  };

  const uriRows: OAuthRedirectUriRecord[] = params.redirectUris.map((uri) => ({
    id: generateId('ouri'),
    oauthClientId: client.id,
    merchantId: params.merchantId,
    uri: uri.trim(),
    createdAt: now,
  }));

  const db = getDb();
  if (db) {
    await db.insert(schema.oauthClients).values(client);
    await db.insert(schema.oauthRedirectUris).values(uriRows);
  } else {
    const store = getMemoryStore();
    store.oauthClients.set(client.id, client);
    for (const row of uriRows) store.oauthRedirectUris.set(row.id, row);
  }

  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'oauth.client_created',
    resourceType: 'oauth_client',
    resourceId: client.id,
    level: 'security',
    metadata: { clientId: client.clientId, redirectUris: params.redirectUris, allowedScopes },
  });

  return {
    client: {
      id: client.id,
      clientId: client.clientId,
      name: client.name,
      isPublic: client.isPublic,
      allowedScopes: client.allowedScopes,
      redirectUris: uriRows.map((u) => u.uri),
      status: client.status,
      createdAt: client.createdAt.toISOString(),
    },
    oneTimeClientSecret: rawSecret,
  };
}

async function findOAuthClientByClientId(clientId: string): Promise<{
  client: OAuthClientRecord;
  redirectUris: string[];
} | null> {
  const db = getDb();
  if (db) {
    const rows = await db
      .select()
      .from(schema.oauthClients)
      .where(eq(schema.oauthClients.clientId, clientId))
      .limit(1);
    const client = rows[0];
    if (!client) return null;
    const uris = await db
      .select()
      .from(schema.oauthRedirectUris)
      .where(eq(schema.oauthRedirectUris.oauthClientId, client.id));
    return { client, redirectUris: uris.map((u) => u.uri) };
  }

  const store = getMemoryStore();
  for (const c of store.oauthClients.values()) {
    if (c.clientId === clientId) {
      const uris = Array.from(store.oauthRedirectUris.values())
        .filter((u) => u.oauthClientId === c.id)
        .map((u) => u.uri);
      return { client: c, redirectUris: uris };
    }
  }
  return null;
}

export async function authorizeOAuthPkce(params: {
  userId: string;
  merchantId: string;
  clientId: string;
  redirectUri: string;
  responseType: string;
  scope: string;
  state: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  approved: boolean;
}) {
  if (params.responseType !== 'code') {
    throw new ApiError(400, 'UNSUPPORTED_RESPONSE_TYPE', 'Apenas response_type=code é suportado.');
  }
  if (!params.state || params.state.length < 8) {
    throw new ApiError(400, 'INVALID_STATE', 'Parâmetro state anti-CSRF obrigatório (mínimo 8 caracteres).');
  }
  if (params.codeChallengeMethod !== 'S256' || !params.codeChallenge || params.codeChallenge.length < 32) {
    throw new ApiError(
      400,
      'PKCE_S256_REQUIRED',
      'PKCE com code_challenge_method=S256 é obrigatório.',
    );
  }

  const found = await findOAuthClientByClientId(params.clientId);
  if (!found || found.client.status !== 'active') {
    throw new ApiError(400, 'INVALID_CLIENT', 'Aplicação OAuth inválida ou inativa.');
  }

  // Exact registered redirect_uri match only (no arbitrary URLs or wildcards)
  if (!found.redirectUris.includes(params.redirectUri)) {
    throw new ApiError(
      400,
      'INVALID_REDIRECT_URI',
      'redirect_uri não corresponde a nenhum URI registado para esta aplicação.',
    );
  }

  const requestedScopes = params.scope
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const invalidScopes = requestedScopes.filter(
    (s) =>
      !(OAUTH_SCOPES as readonly string[]).includes(s) || !found.client.allowedScopes.includes(s),
  );
  if (requestedScopes.length === 0 || invalidScopes.length > 0) {
    throw new ApiError(
      400,
      'INVALID_SCOPE',
      `Scopes inválidos ou não autorizados: ${invalidScopes.join(', ')}`,
    );
  }

  if (!params.approved) {
    return {
      consentRequired: true,
      client: {
        clientId: found.client.clientId,
        name: found.client.name,
      },
      scopes: requestedScopes,
      redirectUri: params.redirectUri,
      state: params.state,
    };
  }

  const now = new Date();
  const rawCode = `pgac_${generateSecureToken(24)}`;
  const authCode: OAuthAuthCodeRecord = {
    id: generateId('oacode'),
    codeHash: sha256Hex(rawCode),
    oauthClientId: found.client.id,
    userId: params.userId,
    merchantId: params.merchantId,
    redirectUri: params.redirectUri,
    scopes: requestedScopes,
    codeChallenge: params.codeChallenge,
    codeChallengeMethod: 'S256',
    expiresAt: new Date(now.getTime() + AUTH_CODE_TTL_MS),
    consumedAt: null,
    createdAt: now,
  };

  const consent: OAuthConsentRecord = {
    id: generateId('ocns'),
    oauthClientId: found.client.id,
    userId: params.userId,
    merchantId: params.merchantId,
    scopes: requestedScopes,
    revokedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  const db = getDb();
  if (db) {
    await db.insert(schema.oauthAuthorizationCodes).values(authCode);
    await db
      .insert(schema.oauthConsents)
      .values(consent)
      .onConflictDoUpdate({
        target: [
          schema.oauthConsents.oauthClientId,
          schema.oauthConsents.userId,
          schema.oauthConsents.merchantId,
        ],
        set: { scopes: requestedScopes, revokedAt: null, updatedAt: now },
      });
  } else {
    const store = getMemoryStore();
    store.oauthAuthorizationCodes.set(authCode.codeHash, authCode);
    store.oauthConsents.set(
      `${found.client.id}:${params.userId}:${params.merchantId}`,
      consent,
    );
  }

  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.userId,
    action: 'oauth.consent_granted',
    resourceType: 'oauth_client',
    resourceId: found.client.id,
    level: 'security',
    metadata: { scopes: requestedScopes },
  });

  const redirectTarget = new URL(params.redirectUri);
  redirectTarget.searchParams.set('code', rawCode);
  redirectTarget.searchParams.set('state', params.state);

  return {
    consentRequired: false,
    code: rawCode,
    state: params.state,
    redirectTo: redirectTarget.toString(),
  };
}

async function revokeOAuthTokenFamily(familyId: string, merchantId: string): Promise<void> {
  const now = new Date();
  const db = getDb();
  if (db) {
    await db
      .update(schema.oauthAccessTokens)
      .set({ revokedAt: now })
      .where(eq(schema.oauthAccessTokens.familyId, familyId));
    await db
      .update(schema.oauthRefreshTokens)
      .set({ revokedAt: now })
      .where(eq(schema.oauthRefreshTokens.familyId, familyId));
  } else {
    const store = getMemoryStore();
    for (const [k, tok] of store.oauthAccessTokens.entries()) {
      if (tok.familyId === familyId) store.oauthAccessTokens.set(k, { ...tok, revokedAt: now });
    }
    for (const [k, tok] of store.oauthRefreshTokens.entries()) {
      if (tok.familyId === familyId) store.oauthRefreshTokens.set(k, { ...tok, revokedAt: now });
    }
  }

  await recordAuditLog({
    merchantId,
    action: 'oauth.refresh_token_reuse_detected_family_revoked',
    resourceType: 'oauth_token_family',
    resourceId: familyId,
    level: 'security',
  });
}

async function issueOAuthTokenPair(params: {
  oauthClientId: string;
  userId: string;
  merchantId: string;
  scopes: string[];
  familyId: string;
}) {
  const now = new Date();
  const rawAccessToken = `pgat_${generateSecureToken(32)}`;
  const rawRefreshToken = `pgrt_${generateSecureToken(32)}`;

  const accessRec: OAuthAccessTokenRecord = {
    id: generateId('oat'),
    tokenHash: hashOAuthToken(rawAccessToken),
    familyId: params.familyId,
    oauthClientId: params.oauthClientId,
    userId: params.userId,
    merchantId: params.merchantId,
    scopes: params.scopes,
    expiresAt: new Date(now.getTime() + ACCESS_TOKEN_TTL_MS),
    revokedAt: null,
    createdAt: now,
  };

  const refreshRec: OAuthRefreshTokenRecord = {
    id: generateId('ort'),
    tokenHash: hashOAuthToken(rawRefreshToken),
    familyId: params.familyId,
    oauthClientId: params.oauthClientId,
    userId: params.userId,
    merchantId: params.merchantId,
    scopes: params.scopes,
    expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
    rotatedAt: null,
    revokedAt: null,
    createdAt: now,
  };

  const db = getDb();
  if (db) {
    await db.insert(schema.oauthAccessTokens).values(accessRec);
    await db.insert(schema.oauthRefreshTokens).values(refreshRec);
  } else {
    const store = getMemoryStore();
    store.oauthAccessTokens.set(accessRec.tokenHash, accessRec);
    store.oauthRefreshTokens.set(refreshRec.tokenHash, refreshRec);
  }

  return {
    token_type: 'Bearer',
    access_token: rawAccessToken,
    expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
    refresh_token: rawRefreshToken,
    scope: params.scopes.join(' '),
  };
}

export async function exchangeOAuthToken(params: {
  grantType: string;
  clientId: string;
  code?: string;
  redirectUri?: string;
  codeVerifier?: string;
  refreshToken?: string;
}) {
  const found = await findOAuthClientByClientId(params.clientId);
  if (!found || found.client.status !== 'active') {
    throw new ApiError(401, 'INVALID_CLIENT', 'Cliente OAuth inválido.');
  }

  if (params.grantType === 'authorization_code') {
    if (!params.code || !params.redirectUri || !params.codeVerifier) {
      throw new ApiError(
        400,
        'INVALID_REQUEST',
        'code, redirect_uri e code_verifier (PKCE) são obrigatórios.',
      );
    }

    const codeHash = sha256Hex(params.code);
    const db = getDb();
    let codeRec: OAuthAuthCodeRecord | undefined;
    if (db) {
      const rows = await db
        .select()
        .from(schema.oauthAuthorizationCodes)
        .where(eq(schema.oauthAuthorizationCodes.codeHash, codeHash))
        .limit(1);
      codeRec = rows[0];
    } else {
      codeRec = getMemoryStore().oauthAuthorizationCodes.get(codeHash);
    }

    if (
      !codeRec ||
      codeRec.oauthClientId !== found.client.id ||
      codeRec.redirectUri !== params.redirectUri ||
      codeRec.consumedAt ||
      codeRec.expiresAt.getTime() < Date.now()
    ) {
      throw new ApiError(400, 'INVALID_GRANT', 'Código de autorização inválido, usado ou expirado.');
    }

    if (!verifyPkceS256(params.codeVerifier, codeRec.codeChallenge)) {
      throw new ApiError(400, 'PKCE_VERIFICATION_FAILED', 'Verificação PKCE S256 falhou.');
    }

    const now = new Date();
    if (db) {
      await db
        .update(schema.oauthAuthorizationCodes)
        .set({ consumedAt: now })
        .where(eq(schema.oauthAuthorizationCodes.id, codeRec.id));
    } else {
      getMemoryStore().oauthAuthorizationCodes.set(codeHash, { ...codeRec, consumedAt: now });
    }

    return issueOAuthTokenPair({
      oauthClientId: found.client.id,
      userId: codeRec.userId,
      merchantId: codeRec.merchantId,
      scopes: codeRec.scopes,
      familyId: generateId('ofam'),
    });
  }

  if (params.grantType === 'refresh_token') {
    if (!params.refreshToken) {
      throw new ApiError(400, 'INVALID_REQUEST', 'refresh_token é obrigatório.');
    }

    const hash = hashOAuthToken(params.refreshToken);
    const db = getDb();
    let rtRec: OAuthRefreshTokenRecord | undefined;
    if (db) {
      const rows = await db
        .select()
        .from(schema.oauthRefreshTokens)
        .where(eq(schema.oauthRefreshTokens.tokenHash, hash))
        .limit(1);
      rtRec = rows[0];
    } else {
      rtRec = getMemoryStore().oauthRefreshTokens.get(hash);
    }

    if (!rtRec || rtRec.oauthClientId !== found.client.id) {
      throw new ApiError(400, 'INVALID_GRANT', 'Refresh token inválido.');
    }

    // Refresh token reuse detection: if already rotated or revoked, revoke entire family!
    if (rtRec.rotatedAt || rtRec.revokedAt) {
      await revokeOAuthTokenFamily(rtRec.familyId, rtRec.merchantId);
      throw new ApiError(
        401,
        'REFRESH_TOKEN_REUSE_DETECTED',
        'Reutilização de refresh token detectada. Toda a família de tokens foi revogada por segurança.',
      );
    }

    if (rtRec.expiresAt.getTime() < Date.now()) {
      throw new ApiError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token expirado.');
    }

    const now = new Date();
    if (db) {
      await db
        .update(schema.oauthRefreshTokens)
        .set({ rotatedAt: now })
        .where(eq(schema.oauthRefreshTokens.id, rtRec.id));
    } else {
      getMemoryStore().oauthRefreshTokens.set(hash, { ...rtRec, rotatedAt: now });
    }

    return issueOAuthTokenPair({
      oauthClientId: rtRec.oauthClientId,
      userId: rtRec.userId,
      merchantId: rtRec.merchantId,
      scopes: rtRec.scopes,
      familyId: rtRec.familyId,
    });
  }

  throw new ApiError(400, 'UNSUPPORTED_GRANT_TYPE', 'grant_type não suportado.');
}

export async function introspectOAuthToken(rawToken: string) {
  const hash = hashOAuthToken(rawToken);
  const db = getDb();
  let rec: OAuthAccessTokenRecord | undefined;
  if (db) {
    const rows = await db
      .select()
      .from(schema.oauthAccessTokens)
      .where(eq(schema.oauthAccessTokens.tokenHash, hash))
      .limit(1);
    rec = rows[0];
  } else {
    rec = getMemoryStore().oauthAccessTokens.get(hash);
  }

  if (!rec || rec.revokedAt || rec.expiresAt.getTime() < Date.now()) {
    return { active: false };
  }

  return {
    active: true,
    sub: rec.userId,
    merchant_id: rec.merchantId,
    scope: rec.scopes.join(' '),
    exp: Math.floor(rec.expiresAt.getTime() / 1000),
    iat: Math.floor(rec.createdAt.getTime() / 1000),
    token_type: 'Bearer',
  };
}

export async function revokeOAuthToken(rawToken: string) {
  const hash = hashOAuthToken(rawToken);
  const now = new Date();
  const db = getDb();
  if (db) {
    await db
      .update(schema.oauthAccessTokens)
      .set({ revokedAt: now })
      .where(eq(schema.oauthAccessTokens.tokenHash, hash));
    await db
      .update(schema.oauthRefreshTokens)
      .set({ revokedAt: now })
      .where(eq(schema.oauthRefreshTokens.tokenHash, hash));
  } else {
    const store = getMemoryStore();
    const at = store.oauthAccessTokens.get(hash);
    if (at) store.oauthAccessTokens.set(hash, { ...at, revokedAt: now });
    const rt = store.oauthRefreshTokens.get(hash);
    if (rt) store.oauthRefreshTokens.set(hash, { ...rt, revokedAt: now });
  }
  return { revoked: true };
}

export async function getOAuthUserInfo(rawAccessToken: string) {
  const introspected = await introspectOAuthToken(rawAccessToken);
  if (!introspected.active || !introspected.sub || !introspected.merchant_id) {
    throw new ApiError(401, 'INVALID_ACCESS_TOKEN', 'Access token OAuth inválido ou expirado.');
  }
  const user = await repo.findUserById(introspected.sub);
  const profile = await repo.findProfileByUserId(introspected.sub);
  const merchant = await repo.findMerchantById(introspected.merchant_id);

  return {
    sub: introspected.sub,
    email: user?.email,
    name: profile?.fullName,
    merchant: merchant
      ? {
          id: merchant.id,
          businessName: merchant.businessName,
          approvalStatus: merchant.approvalStatus,
        }
      : null,
    scope: introspected.scope,
  };
}

export async function listMerchantOAuthApps(merchantId: string) {
  const db = getDb();
  let clients: OAuthClientRecord[];
  let uris: OAuthRedirectUriRecord[];
  let consents: OAuthConsentRecord[];
  if (db) {
    clients = await db
      .select()
      .from(schema.oauthClients)
      .where(eq(schema.oauthClients.merchantId, merchantId))
      .orderBy(desc(schema.oauthClients.createdAt));
    uris = await db
      .select()
      .from(schema.oauthRedirectUris)
      .where(eq(schema.oauthRedirectUris.merchantId, merchantId));
    consents = await db
      .select()
      .from(schema.oauthConsents)
      .where(eq(schema.oauthConsents.merchantId, merchantId));
  } else {
    const store = getMemoryStore();
    clients = Array.from(store.oauthClients.values()).filter((c) => c.merchantId === merchantId);
    uris = Array.from(store.oauthRedirectUris.values()).filter((u) => u.merchantId === merchantId);
    consents = Array.from(store.oauthConsents.values()).filter((c) => c.merchantId === merchantId);
  }

  return {
    clients: clients.map((c) => ({
      id: c.id,
      clientId: c.clientId,
      name: c.name,
      isPublic: c.isPublic,
      allowedScopes: c.allowedScopes,
      redirectUris: uris.filter((u) => u.oauthClientId === c.id).map((u) => u.uri),
      status: c.status,
      createdAt: c.createdAt.toISOString(),
    })),
    connectedApps: consents
      .filter((c) => !c.revokedAt)
      .map((c) => {
        const client = clients.find((cl) => cl.id === c.oauthClientId);
        return {
          consentId: c.id,
          oauthClientId: c.oauthClientId,
          appName: client?.name ?? 'Aplicação OAuth',
          clientId: client?.clientId ?? c.oauthClientId,
          scopes: c.scopes,
          connectedAt: c.createdAt.toISOString(),
        };
      }),
  };
}

export async function disconnectOAuthApp(params: {
  merchantId: string;
  oauthClientId: string;
  actorUserId: string;
}) {
  const now = new Date();
  const db = getDb();
  if (db) {
    await db
      .update(schema.oauthConsents)
      .set({ revokedAt: now, updatedAt: now })
      .where(
        and(
          eq(schema.oauthConsents.oauthClientId, params.oauthClientId),
          eq(schema.oauthConsents.merchantId, params.merchantId),
        ),
      );
    await db
      .update(schema.oauthAccessTokens)
      .set({ revokedAt: now })
      .where(
        and(
          eq(schema.oauthAccessTokens.oauthClientId, params.oauthClientId),
          eq(schema.oauthAccessTokens.merchantId, params.merchantId),
        ),
      );
    await db
      .update(schema.oauthRefreshTokens)
      .set({ revokedAt: now })
      .where(
        and(
          eq(schema.oauthRefreshTokens.oauthClientId, params.oauthClientId),
          eq(schema.oauthRefreshTokens.merchantId, params.merchantId),
        ),
      );
  } else {
    const store = getMemoryStore();
    for (const [k, c] of store.oauthConsents.entries()) {
      if (c.oauthClientId === params.oauthClientId && c.merchantId === params.merchantId) {
        store.oauthConsents.set(k, { ...c, revokedAt: now, updatedAt: now });
      }
    }
    for (const [k, t] of store.oauthAccessTokens.entries()) {
      if (t.oauthClientId === params.oauthClientId && t.merchantId === params.merchantId) {
        store.oauthAccessTokens.set(k, { ...t, revokedAt: now });
      }
    }
    for (const [k, t] of store.oauthRefreshTokens.entries()) {
      if (t.oauthClientId === params.oauthClientId && t.merchantId === params.merchantId) {
        store.oauthRefreshTokens.set(k, { ...t, revokedAt: now });
      }
    }
  }

  await recordAuditLog({
    merchantId: params.merchantId,
    actorUserId: params.actorUserId,
    action: 'oauth.app_disconnected',
    resourceType: 'oauth_client',
    resourceId: params.oauthClientId,
    level: 'security',
  });

  return { disconnected: true };
}
