// Browser client for PAGUEI! Core REST API (/api/v1/*, /api/health, /oauth/*)
// Keeps session bearer strictly in memory (never writes secrets/tokens to localStorage)
// and relies primarily on HttpOnly cookies set by the backend.

let memorySessionBearer: string | null = null;

export function setMemorySessionBearer(token: string | null) {
  memorySessionBearer = token;
}

export function getMemorySessionBearer(): string | null {
  return memorySessionBearer;
}

export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  meta?: Record<string, unknown>;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    'X-Requested-With': 'PagueiWeb',
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(memorySessionBearer ? { Authorization: `Bearer ${memorySessionBearer}` } : {}),
    ...(options.headers ?? {}),
  };

  const resp = await fetch(path, {
    method,
    credentials: 'include',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const json = (await resp.json().catch(() => ({}))) as ApiEnvelope<T>;
  if (!resp.ok || !json.ok) {
    throw new Error(json.error?.message || `Erro HTTP ${resp.status}`);
  }
  return json.data as T;
}

export interface HealthData {
  service: string;
  version: string;
  status: string;
  timestamp: string;
  storageMode: 'neon-postgres' | 'memory-dev';
  database: {
    configured: boolean;
    status: string;
    latencyMs?: number;
  };
  providers: {
    sandbox: string;
    liveGatewayConfigured: boolean;
    webhookSecretConfigured: boolean;
  };
}

export interface ApiKeyItem {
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

export interface WebhookEndpointItem {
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

export interface DeveloperOverviewData {
  merchant: {
    id: string;
    slug: string;
    businessName: string;
    approvalStatus: string;
    sandboxEnabled: boolean;
    livePaymentsEnabled: boolean;
  };
  stats: {
    totalApiRequests: number;
    successRate: number;
    activeKeysCount: number;
    webhooksCount: number;
    recentErrorsCount: number;
    connectedOAuthApps: number;
  };
  apiKeys: ApiKeyItem[];
  webhooks: WebhookEndpointItem[];
  recentWebhookEvents: Array<{
    id: string;
    eventType: string;
    environment: string;
    resourceId: string;
    createdAt: string;
  }>;
  recentWebhookDeliveries: Array<{
    id: string;
    webhookEndpointId: string;
    webhookEventId: string;
    status: string;
    httpStatus: number | null;
    responseSnippet: string | null;
    attemptNumber: number;
    createdAt: string;
  }>;
  recentErrors: Array<{
    id: string;
    reference: string;
    reason: string;
    createdAt: string;
  }>;
  integrations: Array<{
    id: string;
    type: string;
    name: string;
    environment: string;
    status: string;
    createdAt: string;
  }>;
  oauth: {
    clients: Array<{
      id: string;
      clientId: string;
      name: string;
      isPublic: boolean;
      allowedScopes: string[];
      redirectUris: string[];
      status: string;
      createdAt: string;
    }>;
    connectedApps: Array<{
      consentId: string;
      oauthClientId: string;
      appName: string;
      clientId: string;
      scopes: string[];
      connectedAt: string;
    }>;
  };
  auditLogs: Array<{
    id: string;
    action: string;
    resourceType: string;
    resourceId: string | null;
    level: string;
    createdAt: string;
  }>;
  catalogs: {
    apiKeyPermissions: string[];
    webhookEvents: string[];
    oauthScopes: string[];
    integrationTypes: string[];
  };
}

export interface ProvisionedResult {
  user: {
    id: string;
    email: string;
    role: string;
    fullName: string;
    emailVerifiedAt: string;
  };
  merchant: {
    id: string;
    slug: string;
    businessName: string;
    approvalStatus: string;
    sandboxEnabled: boolean;
    livePaymentsEnabled: boolean;
  };
  developerSetup: {
    ready: boolean;
    docsUrl: string;
    apiKey: ApiKeyItem;
    oneTimeSecretKey: string;
  };
  sessionTokens: {
    sessionToken: string;
    refreshToken: string;
    expiresAt: string;
  };
}

export interface AdminOverviewData {
  users: Array<{
    id: string;
    email: string;
    role: string;
    status: string;
    emailVerified: boolean;
    createdAt: string;
  }>;
  merchants: Array<{
    id: string;
    businessName: string;
    contactEmail: string;
    slug: string;
    approvalStatus: string;
    sandboxEnabled: boolean;
    livePaymentsEnabled: boolean;
    createdAt: string;
  }>;
  apiKeys: Array<{
    id: string;
    merchantId: string;
    name: string;
    environment: string;
    publicKey: string;
    secretKeyMasked: string;
    status: string;
    requestsCount: number;
    lastUsedAt: string | null;
    createdAt: string;
  }>;
  payments: Array<{
    id: string;
    merchantId: string;
    environment: string;
    reference: string;
    amountAoa: number;
    feeAoa: number;
    netAoa: number;
    status: string;
    methodCode: string;
    createdAt: string;
  }>;
  refunds: Array<{
    id: string;
    paymentId: string;
    amountAoa: number;
    status: string;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    resourceType: string;
    level: string;
    createdAt: string;
  }>;
}

export const pagueiApi = {
  getHealth: () => apiRequest<HealthData>('/api/health'),

  register: (payload: {
    fullName: string;
    businessName?: string;
    email: string;
    password: string;
    province?: string;
  }) =>
    apiRequest<{
      user: { id: string; email: string; role: string; emailVerified: boolean };
      verificationRequired: boolean;
      verificationToken?: string;
    }>('/api/v1/auth/register', { method: 'POST', body: payload }),

  verifyEmail: async (payload: { token: string; businessName?: string }) => {
    const data = await apiRequest<ProvisionedResult>('/api/v1/auth/verify-email', {
      method: 'POST',
      body: payload,
    });
    if (data.sessionTokens?.sessionToken) {
      setMemorySessionBearer(data.sessionTokens.sessionToken);
    }
    return data;
  },

  login: async (payload: { email: string; password: string }) => {
    const data = await apiRequest<{
      user: { id: string; email: string; role: string; fullName: string };
      sessionTokens: { sessionToken: string; refreshToken: string; expiresAt: string };
    }>('/api/v1/auth/login', { method: 'POST', body: payload });
    if (data.sessionTokens?.sessionToken) {
      setMemorySessionBearer(data.sessionTokens.sessionToken);
    }
    return data;
  },

  logout: async () => {
    await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    setMemorySessionBearer(null);
  },

  getDeveloperOverview: () => apiRequest<DeveloperOverviewData>('/api/v1/developer/overview'),

  createApiKey: (payload: {
    name: string;
    environment: 'test' | 'live';
    permissions?: string[];
  }) =>
    apiRequest<{ key: ApiKeyItem; oneTimeSecretKey: string }>('/api/v1/developer/keys', {
      method: 'POST',
      body: payload,
    }),

  rotateApiKey: (keyId: string) =>
    apiRequest<{ revokedKeyId: string; key: ApiKeyItem; oneTimeSecretKey: string }>(
      `/api/v1/developer/keys/${encodeURIComponent(keyId)}/rotate`,
      { method: 'POST' },
    ),

  revokeApiKey: (keyId: string) =>
    apiRequest<{ key: ApiKeyItem }>(`/api/v1/developer/keys/${encodeURIComponent(keyId)}/revoke`, {
      method: 'POST',
    }),

  createWebhook: (payload: {
    label: string;
    url: string;
    environment: 'test' | 'live';
    events: string[];
  }) =>
    apiRequest<{ endpoint: WebhookEndpointItem; oneTimeSigningSecret: string }>('/api/v1/webhooks', {
      method: 'POST',
      body: payload,
    }),

  toggleWebhook: (id: string, active: boolean) =>
    apiRequest<{ endpoint: WebhookEndpointItem }>(`/api/v1/webhooks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { active },
    }),

  deleteWebhook: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/v1/webhooks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  testWebhook: (id: string) =>
    apiRequest<{
      delivery: { status: string; httpStatus: number | null; responseSnippet: string | null };
    }>(`/api/v1/webhooks/${encodeURIComponent(id)}/test`, { method: 'POST' }),

  createCheckout: (payload: {
    productName: string;
    description?: string;
    amountAoa: number;
    environment?: 'test' | 'live';
  }) =>
    apiRequest<{
      checkout: {
        id: string;
        productName: string;
        amountAoa: number;
        checkoutUrl: string;
        status: string;
      };
    }>('/api/v1/checkouts', { method: 'POST', body: payload }),

  createPaymentLink: (payload: {
    productName: string;
    description?: string;
    amountAoa: number;
    environment?: 'test' | 'live';
  }) =>
    apiRequest<{
      paymentLink: {
        id: string;
        slug: string;
        url: string;
        productName: string;
        amountAoa: number;
      };
    }>('/api/v1/payment-links', { method: 'POST', body: payload }),

  listPaymentLinks: () =>
    apiRequest<{
      items: Array<{
        id: string;
        slug: string;
        url: string;
        productName: string;
        amountAoa: number;
        environment: string;
        active: boolean;
        createdAt: string;
      }>;
    }>('/api/v1/payment-links'),

  createSandboxPayment: (payload: {
    amountAoa: number;
    customerPhone: string;
    productName: string;
    methodCode: 'mcx_express' | 'bank_reference';
  }) =>
    apiRequest<{
      payment: {
        id: string;
        reference: string;
        amountAoa: number;
        feeAoa: number;
        netAoa: number;
        status: string;
        failureReason: string | null;
        entityCode: string | null;
        atmReferenceNumber: string | null;
      };
    }>('/api/v1/payments', {
      method: 'POST',
      body: { ...payload, environment: 'test' },
      headers: { 'Idempotency-Key': `sbx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}` },
    }),

  refundPayment: (paymentId: string, reason?: string) =>
    apiRequest<{ payment: { id: string; status: string }; refund: { id: string; amountAoa: number } }>(
      `/api/v1/payments/${encodeURIComponent(paymentId)}/refund`,
      { method: 'POST', body: { reason } },
    ),

  createIntegration: (payload: {
    type: string;
    name: string;
    environment: 'test' | 'live';
  }) =>
    apiRequest<{ integration: { id: string; type: string; name: string } }>('/api/v1/integrations', {
      method: 'POST',
      body: payload,
    }),

  deleteIntegration: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/v1/integrations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  createOAuthClient: (payload: {
    name: string;
    redirectUris: string[];
    scopes?: string[];
  }) =>
    apiRequest<{
      client: { id: string; clientId: string; name: string; redirectUris: string[] };
      oneTimeClientSecret: string | null;
    }>('/api/v1/oauth/clients', { method: 'POST', body: payload }),

  disconnectOAuthApp: (oauthClientId: string) =>
    apiRequest<{ disconnected: boolean }>(
      `/api/v1/oauth/apps/${encodeURIComponent(oauthClientId)}/disconnect`,
      { method: 'POST' },
    ),

  getAdminOverview: () => apiRequest<AdminOverviewData>('/api/v1/admin/overview'),

  adminUpdateMerchantApproval: (
    merchantId: string,
    payload: {
      approvalStatus: 'pending_review' | 'approved' | 'suspended' | 'rejected';
      livePaymentsEnabled?: boolean;
      reason?: string;
    },
  ) =>
    apiRequest<{ merchant: unknown }>(
      `/api/v1/admin/merchants/${encodeURIComponent(merchantId)}/approval`,
      { method: 'PATCH', body: payload },
    ),

  adminRevokeApiKey: (keyId: string) =>
    apiRequest<{ key: unknown }>(
      `/api/v1/admin/api-keys/${encodeURIComponent(keyId)}/revoke`,
      { method: 'POST' },
    ),
};
