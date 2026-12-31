import { getEnvConfig } from '../config/env.ts';
import {
  generateId,
  generateSecureToken,
  hashPassword,
  hashSessionToken,
  sha256Hex,
  verifyPassword,
} from '../lib/crypto.ts';
import { ApiError } from '../lib/http.ts';
import {
  repo,
  type MerchantRecord,
  type SessionRecord,
  type UserProfileRecord,
  type UserRecord,
} from '../storage/store.ts';
import { createApiKeyForMerchant, type PublicApiKeyView } from './apiKeyService.ts';
import { recordAuditLog } from './auditService.ts';
import {
  isResendConfigured,
  sendAccountVerificationEmail,
  sendPasswordChangedEmail,
  sendPasswordResetEmail,
  sendWelcomeEmail,
} from './emailService.ts';

export type RbacRole =
  | 'super_admin'
  | 'admin'
  | 'operator'
  | 'support'
  | 'merchant'
  | 'developer'
  | 'team_member';

export const ADMIN_ROLES: RbacRole[] = ['super_admin', 'admin', 'operator', 'support'];

export function isAdminRole(role: string): boolean {
  return (ADMIN_ROLES as string[]).includes(role);
}

function slugifyMerchant(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `${base || 'loja'}-${Math.floor(1000 + Math.random() * 8999)}`;
}

export interface RegisterResult {
  user: {
    id: string;
    email: string;
    role: string;
    emailVerified: boolean;
  };
  verificationRequired: boolean;
  autoActivated?: boolean;
  emailSent?: boolean;
  /** Returned only outside strict production SMTP mode so dev/preview/tests can complete verification without fake mail servers */
  verificationToken?: string;
  /** Returned only when auto-activated in production without an email provider configured */
  provisioned?: EmailVerifyProvisioningResult;
}

export async function registerUser(params: {
  fullName: string;
  businessName?: string;
  email: string;
  password: string;
  province?: string;
  ipAddress?: string;
}): Promise<RegisterResult> {
  const email = params.email.trim().toLowerCase();
  const existing = await repo.findUserByEmail(email);
  if (existing) {
    throw new ApiError(409, 'EMAIL_ALREADY_REGISTERED', 'Este e-mail já está registado.');
  }

  const env = getEnvConfig();
  const isBootstrapAdmin =
    Boolean(env.adminBootstrapEmail) && email === env.adminBootstrapEmail;

  const passwordHash = await hashPassword(params.password);
  const now = new Date();
  const user: UserRecord = {
    id: generateId('usr'),
    email,
    passwordHash,
    role: isBootstrapAdmin ? 'super_admin' : 'merchant',
    status: 'active',
    emailVerifiedAt: null,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await repo.insertUser(user);

  const profile: UserProfileRecord = {
    id: generateId('prf'),
    userId: user.id,
    fullName: params.fullName.trim().slice(0, 120),
    phone: null,
    avatarUrl: null,
    biNumber: null,
    province: params.province?.trim() || 'Luanda',
    locale: 'pt-AO',
    createdAt: now,
    updatedAt: now,
  };
  await repo.insertUserProfile(profile);

  // Store intended businessName in a pending email verification token
  const rawVerificationToken = `ev_${generateSecureToken(24)}`;
  const verificationId = generateId('evr');
  await repo.insertEmailVerification({
    id: verificationId,
    userId: user.id,
    tokenHash: sha256Hex(rawVerificationToken),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    verifiedAt: null,
    createdAt: now,
  });

  // Dispatch real verification email via Resend (never blocks registration on email error)
  const emailDispatch = await sendAccountVerificationEmail({
    to: email,
    fullName: profile.fullName,
    verificationToken: rawVerificationToken,
    verificationId,
    userId: user.id,
  }).catch(() => ({ sent: false, skipped: true, provider: 'unconfigured' as const, attempts: 0 }));

  await recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'auth.registered',
    resourceType: 'user',
    resourceId: user.id,
    level: 'info',
    ipAddress: params.ipAddress,
    metadata: {
      email,
      requestedBusinessName: params.businessName || params.fullName,
      verificationEmailSent: emailDispatch.sent,
    },
  });

  // Production without an email provider: auto-activate and provision workspace cleanly
  // (never leak raw verification tokens in HTTP responses).
  if (process.env.NODE_ENV === 'production' && !isResendConfigured() && !emailDispatch.sent) {
    const provisioned = await verifyEmailAndAutoProvision({
      token: rawVerificationToken,
      businessName: params.businessName || params.fullName,
      ipAddress: params.ipAddress,
    });
    return {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        emailVerified: true,
      },
      verificationRequired: false,
      autoActivated: true,
      emailSent: false,
      provisioned,
    };
  }

  // Never expose raw verification tokens from production HTTP responses when SMTP is enabled.
  const hideRawToken = process.env.NODE_ENV === 'production';

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      emailVerified: false,
    },
    verificationRequired: true,
    emailSent: emailDispatch.sent,
    verificationToken: hideRawToken ? undefined : rawVerificationToken,
  };
}

export async function resendVerificationEmail(emailInput: string, ipAddress?: string) {
  const email = emailInput.trim().toLowerCase();
  const user = await repo.findUserByEmail(email);
  if (!user || user.emailVerifiedAt) {
    // Never reveal account existence or verification state
    return { sent: true };
  }
  const profile = await repo.findProfileByUserId(user.id);
  const rawVerificationToken = `ev_${generateSecureToken(24)}`;
  const verificationId = generateId('evr');
  await repo.insertEmailVerification({
    id: verificationId,
    userId: user.id,
    tokenHash: sha256Hex(rawVerificationToken),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    verifiedAt: null,
    createdAt: new Date(),
  });

  const dispatch = await sendAccountVerificationEmail({
    to: user.email,
    fullName: profile?.fullName || user.email.split('@')[0],
    verificationToken: rawVerificationToken,
    verificationId,
    userId: user.id,
  }).catch(() => ({ sent: false, skipped: true, provider: 'unconfigured' as const, attempts: 0 }));

  await recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'auth.verification_email_resent',
    resourceType: 'user',
    resourceId: user.id,
    level: 'info',
    ipAddress,
    metadata: { sent: dispatch.sent },
  });

  return {
    sent: true,
    emailDelivered: dispatch.sent,
  };
}

export interface EmailVerifyProvisioningResult {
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
  application: {
    id: string;
    name: string;
    environment: string;
  };
  developerSetup: {
    ready: boolean;
    docsUrl: string;
    apiKey: PublicApiKeyView;
    /** Shown ONCE upon automatic provisioning — never returned again by any endpoint */
    oneTimeSecretKey: string;
  };
  sessionTokens: {
    sessionToken: string;
    refreshToken: string;
    expiresAt: string;
  };
}

/**
 * Automatic Onboarding Flow (Section 3):
 * When a user confirms their email, the backend automatically:
 * 1. Marks user verified
 * 2. Ensures profile exists
 * 3. Creates merchant workspace + membership + merchant_settings
 * 4. Enables sandbox environment
 * 5. Generates cryptographic pk_test_... / sk_test_... (secret stored ONLY as hash)
 * 6. Creates default application + REST integration record
 * 7. Prepares developer area & welcome notification
 * 8. Returns one-time sk_test_... for immediate copy (never returned again)
 */
export async function verifyEmailAndAutoProvision(params: {
  token: string;
  businessName?: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<EmailVerifyProvisioningResult> {
  const tokenHash = sha256Hex(params.token.trim());
  const ver = await repo.findEmailVerificationByHash(tokenHash);
  if (!ver) {
    throw new ApiError(400, 'INVALID_VERIFICATION_TOKEN', 'Token de verificação inválido.');
  }
  if (ver.verifiedAt) {
    throw new ApiError(409, 'EMAIL_ALREADY_VERIFIED', 'Este e-mail já foi confirmado anteriormente.');
  }
  if (ver.expiresAt.getTime() < Date.now()) {
    throw new ApiError(400, 'VERIFICATION_TOKEN_EXPIRED', 'Token de verificação expirado.');
  }

  const user = await repo.findUserById(ver.userId);
  if (!user) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'Utilizador não encontrado.');
  }

  const now = new Date();
  await repo.markEmailVerificationUsed(ver.id, tokenHash);
  await repo.updateUser(user.id, { emailVerifiedAt: now, lastLoginAt: now });

  let profile = await repo.findProfileByUserId(user.id);
  if (!profile) {
    profile = await repo.insertUserProfile({
      id: generateId('prf'),
      userId: user.id,
      fullName: user.email.split('@')[0],
      phone: null,
      avatarUrl: null,
      biNumber: null,
      province: 'Luanda',
      locale: 'pt-AO',
      createdAt: now,
      updatedAt: now,
    });
  }

  const businessName = (params.businessName?.trim() || profile.fullName || 'Minha Loja').slice(0, 120);
  const merchant: MerchantRecord = {
    id: generateId('mrc'),
    ownerUserId: user.id,
    slug: slugifyMerchant(businessName),
    businessName,
    contactEmail: user.email,
    accountMode: 'Particular (BI)',
    biNumber: profile.biNumber ?? '',
    bankName: 'BAI - Banco Angolano de Investimentos',
    accountHolder: profile.fullName,
    iban: '',
    expressPhone: profile.phone ?? '',
    province: profile.province,
    approvalStatus: 'pending_review',
    livePaymentsEnabled: false,
    sandboxEnabled: true,
    suspensionReason: null,
    metadata: {},
    createdAt: now,
    updatedAt: now,
  };
  await repo.insertMerchant(merchant);

  await repo.insertMerchantMember({
    id: generateId('mem'),
    merchantId: merchant.id,
    userId: user.id,
    role: 'merchant',
    permissions: ['*'],
    status: 'active',
    createdAt: now,
  });

  await repo.insertMerchantSettings({
    id: generateId('mset'),
    merchantId: merchant.id,
    feePercent: '4.00',
    customFeePercent: '0.00',
    feePayer: 'customer',
    authorizedDomains: [`${merchant.slug}.paguei.ao`],
    settlementMode: 'controlled_payout',
    defaultCurrency: 'AOA',
    updatedAt: now,
  });

  const application = await repo.insertApplication({
    id: generateId('app'),
    merchantId: merchant.id,
    name: `${businessName} — App Sandbox`,
    description: 'Aplicação criada automaticamente após verificação de e-mail.',
    environment: 'test',
    status: 'active',
    websiteUrl: null,
    createdAt: now,
    updatedAt: now,
  });

  await repo.insertIntegration({
    id: generateId('int'),
    merchantId: merchant.id,
    type: 'rest_api',
    name: 'API REST PAGUEI! (Sandbox)',
    environment: 'test',
    status: 'active',
    config: { applicationId: application.id },
    createdAt: now,
    updatedAt: now,
  });

  const { key: apiKey, oneTimeSecretKey } = await createApiKeyForMerchant({
    merchant,
    userId: user.id,
    actorRole: user.role,
    name: 'Chave Sandbox Automática',
    environment: 'test',
    applicationId: application.id,
    ipAddress: params.ipAddress,
  });

  await repo.insertNotification({
    id: generateId('ntf'),
    userId: user.id,
    merchantId: merchant.id,
    title: `Bem-vindo ao PAGUEI!, ${profile.fullName}!`,
    message:
      'O teu ambiente Sandbox e a tua primeira API Key de teste foram criados automaticamente. Guarda a Secret Key num local seguro.',
    category: 'developer',
    readAt: null,
    createdAt: now,
  });

  const sessionTokens = await createSession({
    userId: user.id,
    activeMerchantId: merchant.id,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  await recordAuditLog({
    merchantId: merchant.id,
    actorUserId: user.id,
    actorRole: user.role,
    action: 'auth.email_verified_and_provisioned',
    resourceType: 'merchant',
    resourceId: merchant.id,
    level: 'info',
    ipAddress: params.ipAddress,
    metadata: { applicationId: application.id, apiKeyId: apiKey.id },
  });

  // Non-blocking welcome email (never includes Secret Key)
  await sendWelcomeEmail({
    to: user.email,
    fullName: profile.fullName,
    businessName: merchant.businessName,
    publicKey: apiKey.publicKey,
    merchantId: merchant.id,
    userId: user.id,
  }).catch(() => {});

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      fullName: profile.fullName,
      emailVerifiedAt: now.toISOString(),
    },
    merchant: {
      id: merchant.id,
      slug: merchant.slug,
      businessName: merchant.businessName,
      approvalStatus: merchant.approvalStatus,
      sandboxEnabled: merchant.sandboxEnabled,
      livePaymentsEnabled: merchant.livePaymentsEnabled,
    },
    application: {
      id: application.id,
      name: application.name,
      environment: application.environment,
    },
    developerSetup: {
      ready: true,
      docsUrl: '/developers/docs/quickstart',
      apiKey,
      oneTimeSecretKey,
    },
    sessionTokens,
  };
}

export async function createSession(params: {
  userId: string;
  activeMerchantId: string | null;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ sessionToken: string; refreshToken: string; expiresAt: string }> {
  const sessionToken = `pgs_${generateSecureToken(32)}`;
  const refreshToken = `pgr_${generateSecureToken(32)}`;
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);

  const session: SessionRecord = {
    id: generateId('ses'),
    userId: params.userId,
    activeMerchantId: params.activeMerchantId,
    tokenHash: hashSessionToken(sessionToken),
    refreshTokenHash: hashSessionToken(refreshToken),
    ipAddress: params.ipAddress ?? null,
    userAgent: params.userAgent ?? null,
    expiresAt,
    revokedAt: null,
    createdAt: new Date(),
  };

  await repo.insertSession(session);
  return { sessionToken, refreshToken, expiresAt: expiresAt.toISOString() };
}

export async function loginWithEmail(params: {
  email: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const email = params.email.trim().toLowerCase();
  const user = await repo.findUserByEmail(email);
  if (!user) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'E-mail ou palavra-passe incorretos.');
  }
  if (user.status !== 'active') {
    throw new ApiError(403, 'ACCOUNT_INACTIVE', 'Esta conta encontra-se suspensa ou banida.');
  }

  const ok = await verifyPassword(params.password, user.passwordHash);
  if (!ok) {
    await recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'auth.login_failed',
      resourceType: 'session',
      level: 'security',
      ipAddress: params.ipAddress,
      metadata: { email },
    });
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'E-mail ou palavra-passe incorretos.');
  }

  if (!user.emailVerifiedAt) {
    throw new ApiError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Confirme o seu e-mail antes de iniciar sessão.',
    );
  }

  const workspaces = await repo.listMerchantsForUser(user.id);
  const activeMerchant = workspaces[0]?.merchant ?? null;
  await repo.updateUser(user.id, { lastLoginAt: new Date() });

  const sessionTokens = await createSession({
    userId: user.id,
    activeMerchantId: activeMerchant?.id ?? null,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  await recordAuditLog({
    merchantId: activeMerchant?.id ?? null,
    actorUserId: user.id,
    actorRole: user.role,
    action: 'auth.login_succeeded',
    resourceType: 'session',
    level: 'info',
    ipAddress: params.ipAddress,
  });

  const profile = await repo.findProfileByUserId(user.id);

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      fullName: profile?.fullName ?? user.email.split('@')[0],
      emailVerifiedAt: user.emailVerifiedAt.toISOString(),
    },
    merchant: activeMerchant,
    workspaces: workspaces.map((w) => ({
      merchantId: w.merchant.id,
      businessName: w.merchant.businessName,
      role: w.membership.role,
      approvalStatus: w.merchant.approvalStatus,
    })),
    sessionTokens,
  };
}

export async function refreshSession(params: {
  refreshToken: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const hash = hashSessionToken(params.refreshToken);
  const session = await repo.findSessionByRefreshHash(hash);
  if (!session || session.revokedAt) {
    throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Sessão expirada ou revogada.');
  }

  // Rotate old session and issue fresh session + refresh tokens
  await repo.updateSession(session.id, { revokedAt: new Date() });

  const tokens = await createSession({
    userId: session.userId,
    activeMerchantId: session.activeMerchantId,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  return tokens;
}

export async function revokeSessionByToken(sessionToken: string, ipAddress?: string): Promise<void> {
  if (!sessionToken) return;
  const session = await repo.findSessionByTokenHash(hashSessionToken(sessionToken));
  if (!session) return;
  await repo.updateSession(session.id, { revokedAt: new Date() });
  await recordAuditLog({
    merchantId: session.activeMerchantId,
    actorUserId: session.userId,
    action: 'auth.logout',
    resourceType: 'session',
    resourceId: session.id,
    level: 'info',
    ipAddress,
  });
}

export async function requestPasswordReset(emailInput: string, ipAddress?: string) {
  const email = emailInput.trim().toLowerCase();
  const user = await repo.findUserByEmail(email);
  if (!user) {
    // Never leak whether email exists
    return { requested: true };
  }
  const profile = await repo.findProfileByUserId(user.id);
  const rawToken = `pr_${generateSecureToken(24)}`;
  const resetId = generateId('pwr');
  await repo.insertPasswordReset({
    id: resetId,
    userId: user.id,
    tokenHash: sha256Hex(rawToken),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    usedAt: null,
    createdAt: new Date(),
  });

  const emailRes = await sendPasswordResetEmail({
    to: user.email,
    fullName: profile?.fullName || user.email.split('@')[0],
    resetToken: rawToken,
    resetId,
    userId: user.id,
  }).catch(() => ({ sent: false, skipped: true, provider: 'unconfigured' as const, attempts: 0 }));

  await recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'auth.password_reset_requested',
    resourceType: 'user',
    resourceId: user.id,
    level: 'security',
    ipAddress,
    metadata: { emailSent: emailRes.sent },
  });
  return {
    requested: true,
    emailSent: emailRes.sent,
    resetToken: process.env.NODE_ENV === 'production' ? undefined : rawToken,
  };
}

export async function resetPasswordWithToken(params: {
  token: string;
  newPassword: string;
  ipAddress?: string;
}) {
  const tokenHash = sha256Hex(params.token.trim());
  const rec = await repo.findPasswordResetByHash(tokenHash);
  if (!rec || rec.usedAt || rec.expiresAt.getTime() < Date.now()) {
    throw new ApiError(400, 'INVALID_RESET_TOKEN', 'Token de recuperação inválido ou expirado.');
  }
  const newHash = await hashPassword(params.newPassword);
  await repo.updateUser(rec.userId, { passwordHash: newHash });
  await repo.markPasswordResetUsed(rec.id, tokenHash);
  const revokedSessions = await repo.revokeUserSessions(rec.userId);

  const user = await repo.findUserById(rec.userId);
  const profile = await repo.findProfileByUserId(rec.userId);
  if (user) {
    await sendPasswordChangedEmail({
      to: user.email,
      fullName: profile?.fullName || user.email.split('@')[0],
      changedByAdmin: false,
      userId: user.id,
      eventId: rec.id,
    }).catch(() => {});
  }

  await recordAuditLog({
    actorUserId: rec.userId,
    action: 'auth.password_reset_completed',
    resourceType: 'user',
    resourceId: rec.userId,
    level: 'security',
    ipAddress: params.ipAddress,
    metadata: { revokedSessions },
  });
  return { passwordReset: true, revokedSessions };
}

export async function authenticateSessionToken(sessionToken: string): Promise<{
  user: UserRecord;
  profile: UserProfileRecord | null;
  merchant: MerchantRecord | null;
  session: SessionRecord;
  workspaces: Array<{ merchantId: string; businessName: string; role: string; approvalStatus: string }>;
}> {
  if (!sessionToken) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Sessão não autenticada.');
  }
  const session = await repo.findSessionByTokenHash(hashSessionToken(sessionToken));
  if (!session || session.revokedAt || session.expiresAt.getTime() < Date.now()) {
    throw new ApiError(401, 'SESSION_EXPIRED', 'A sua sessão expirou. Inicie sessão novamente.');
  }

  const user = await repo.findUserById(session.userId);
  if (!user || user.status !== 'active') {
    throw new ApiError(401, 'ACCOUNT_UNAVAILABLE', 'Conta inativa ou indisponível.');
  }

  const profile = await repo.findProfileByUserId(user.id);
  const workspaces = await repo.listMerchantsForUser(user.id);
  const activeMerchant =
    workspaces.find((w) => w.merchant.id === session.activeMerchantId)?.merchant ??
    workspaces[0]?.merchant ??
    null;

  return {
    user,
    profile,
    merchant: activeMerchant,
    session,
    workspaces: workspaces.map((w) => ({
      merchantId: w.merchant.id,
      businessName: w.merchant.businessName,
      role: w.membership.role,
      approvalStatus: w.merchant.approvalStatus,
    })),
  };
}

export async function getAdminBootstrapStatus(): Promise<{
  needsBootstrap: boolean;
  bootstrapEmailConfigured: boolean;
}> {
  const env = getEnvConfig();
  const users = await repo.listUsers();
  const hasAdminUser = users.some((u) => isAdminRole(u.role));
  return {
    needsBootstrap: !hasAdminUser,
    bootstrapEmailConfigured: Boolean(env.adminBootstrapEmail),
  };
}

/**
 * Authenticates an Admin or Staff operator via Neon PostgreSQL `users` + `admin_staff`.
 * First-run bootstrap: if no admin user exists yet and the email matches `ADMIN_BOOTSTRAP_EMAIL`
 * (and `ADMIN_BOOTSTRAP_PASSWORD` if set in server env), atomically hashes and persists the
 * initial Super Admin account with `scrypt` so subsequent logins strictly require that password.
 */
export async function loginAdminWithEmail(params: {
  email: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const email = params.email.trim().toLowerCase();
  const env = getEnvConfig();
  const envPasscode = env.adminBootstrapPasscode || (process.env.ADMIN_BOOTSTRAP_PASSWORD || '').trim();

  let user = await repo.findUserByEmail(email);

  // First-run atomic bootstrap for the configured admin owner email
  if (!user) {
    const allUsers = await repo.listUsers();
    const hasAnyAdmin = allUsers.some((u) => isAdminRole(u.role));
    const isDesignatedBootstrap =
      Boolean(env.adminBootstrapEmail) && email === env.adminBootstrapEmail;

    if (!hasAnyAdmin && isDesignatedBootstrap) {
      if (envPasscode && params.password !== envPasscode) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Credenciais administrativas inválidas.');
      }
      if (!envPasscode && params.password.length < 8) {
        throw new ApiError(
          400,
          'WEAK_BOOTSTRAP_PASSWORD',
          'No primeiro acesso, defina uma palavra-passe administrativa com pelo menos 8 caracteres.',
        );
      }
      const now = new Date();
      const passwordHash = await hashPassword(params.password);
      user = await repo.insertUser({
        id: generateId('adm'),
        email,
        passwordHash,
        role: 'super_admin',
        status: 'active',
        emailVerifiedAt: now,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      });
      await repo.insertUserProfile({
        id: generateId('prf'),
        userId: user.id,
        fullName: 'Administrador Principal',
        phone: null,
        avatarUrl: null,
        biNumber: null,
        province: 'Luanda',
        locale: 'pt-AO',
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  if (!user) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'E-mail ou palavra-passe administrativa incorretos.');
  }

  if (user.status !== 'active') {
    throw new ApiError(403, 'ACCOUNT_INACTIVE', 'Conta administrativa suspensa ou inativa.');
  }

  if (!isAdminRole(user.role)) {
    throw new ApiError(403, 'ADMIN_REQUIRED', 'Esta conta não possui permissões de Administrador.');
  }

  // If ADMIN_BOOTSTRAP_PASSWORD is set in server env and this is the bootstrap email, it takes precedence
  const envOverrideOk =
    Boolean(envPasscode) &&
    Boolean(env.adminBootstrapEmail) &&
    email === env.adminBootstrapEmail &&
    params.password === envPasscode;

  if (!envOverrideOk) {
    const validPwd = await verifyPassword(params.password, user.passwordHash);
    if (!validPwd) {
      await recordAuditLog({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'admin.login_failed',
        resourceType: 'session',
        level: 'security',
        ipAddress: params.ipAddress,
        metadata: { email },
      });
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'E-mail ou palavra-passe administrativa incorretos.');
    }
  }

  await repo.updateUser(user.id, { lastLoginAt: new Date() });
  const sessionTokens = await createSession({
    userId: user.id,
    activeMerchantId: null,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  await recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'admin.login_succeeded',
    resourceType: 'session',
    level: 'info',
    ipAddress: params.ipAddress,
  });

  const profile = await repo.findProfileByUserId(user.id);
  const staffRoleLabel =
    user.role === 'super_admin'
      ? 'Super Admin'
      : user.role === 'support'
      ? 'Suporte'
      : 'Operações';

  return {
    user: {
      id: user.id,
      email: user.email,
      role: 'admin' as const,
      rbacRole: user.role,
      staffRole: staffRoleLabel,
      fullName: profile?.fullName ?? 'Administrador',
      createdAt: user.createdAt.toISOString(),
    },
    sessionTokens,
  };
}

function mapStaffRoleToRbac(staffRole?: string): 'super_admin' | 'admin' | 'operator' | 'support' {
  const normalized = (staffRole || '').trim().toLowerCase();
  if (normalized === 'super admin' || normalized === 'super_admin') return 'super_admin';
  if (normalized === 'suporte' || normalized === 'support') return 'support';
  if (normalized === 'admin' || normalized === 'administrador') return 'admin';
  return 'operator';
}

/**
 * Allows an authenticated platform administrator to set or update the password
 * of ANY user in the system (merchants, admin staff, or their own admin account).
 * - Hashes the password server-side with `scrypt`.
 * - Enforces privilege checks (non-super_admin cannot edit a super_admin's password).
 * - Requires verifying `currentPassword` when updating one's own password if `requireCurrentPasswordForSelf` is true.
 * - Immediately revokes all active sessions of the target user (preserving only the acting session when updating self).
 * - Writes a redacted security audit log entry (never logs plaintext passwords).
 */
export async function adminUpdateUserPassword(params: {
  actorUserId: string;
  actorRole: string;
  actorSessionId?: string;
  targetUserId?: string;
  targetMerchantId?: string;
  targetEmail?: string;
  targetFullName?: string;
  targetStaffRole?: string;
  newPassword: string;
  currentPassword?: string;
  requireCurrentPasswordForSelf?: boolean;
  ipAddress?: string;
}): Promise<{
  userId: string;
  email: string;
  role: string;
  isSelf: boolean;
  createdAccount: boolean;
  revokedSessions: number;
  updatedAt: string;
}> {
  if (!isAdminRole(params.actorRole)) {
    throw new ApiError(403, 'ADMIN_REQUIRED', 'Acesso reservado a administradores da plataforma.');
  }

  const newPassword = params.newPassword;
  if (!newPassword || newPassword.length < 8 || newPassword.length > 128) {
    throw new ApiError(
      400,
      'INVALID_PASSWORD',
      'A nova palavra-passe deve ter entre 8 e 128 caracteres.',
    );
  }

  let targetUser = params.targetUserId
    ? await repo.findUserById(params.targetUserId.trim())
    : null;

  if (!targetUser && params.targetMerchantId) {
    const merchant = await repo.findMerchantById(params.targetMerchantId.trim());
    if (merchant) {
      targetUser = await repo.findUserById(merchant.ownerUserId);
    }
  }

  const cleanEmail = params.targetEmail?.trim().toLowerCase() || '';
  if (!targetUser && cleanEmail) {
    targetUser = await repo.findUserByEmail(cleanEmail);
  }

  let createdAccount = false;

  // If the target is an admin staff member (or merchant created without a user row yet),
  // provision their Neon `users` account on demand so they can authenticate immediately.
  if (!targetUser && cleanEmail) {
    const now = new Date();
    const mappedRole = params.targetStaffRole
      ? mapStaffRoleToRbac(params.targetStaffRole)
      : 'merchant';

    if (mappedRole === 'super_admin' && params.actorRole !== 'super_admin') {
      throw new ApiError(
        403,
        'SUPER_ADMIN_REQUIRED',
        'Apenas um Super Admin pode criar ou alterar a senha de outro Super Admin.',
      );
    }

    const passwordHash = await hashPassword(newPassword);
    targetUser = await repo.insertUser({
      id: generateId(mappedRole === 'merchant' ? 'usr' : 'adm'),
      email: cleanEmail,
      passwordHash,
      role: mappedRole,
      status: 'active',
      emailVerifiedAt: now,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    });
    await repo.insertUserProfile({
      id: generateId('prf'),
      userId: targetUser.id,
      fullName: params.targetFullName?.trim() || cleanEmail.split('@')[0] || 'Utilizador PAGUEI!',
      phone: null,
      avatarUrl: null,
      biNumber: null,
      province: 'Luanda',
      locale: 'pt-AO',
      createdAt: now,
      updatedAt: now,
    });
    createdAccount = true;
  }

  if (!targetUser) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'Utilizador não encontrado para atualização de palavra-passe.');
  }

  const isSelf = targetUser.id === params.actorUserId;

  // Prevent privilege escalation: non-super_admin cannot modify a super_admin's password
  if (!isSelf && targetUser.role === 'super_admin' && params.actorRole !== 'super_admin') {
    throw new ApiError(
      403,
      'SUPER_ADMIN_REQUIRED',
      'Apenas um Super Admin pode alterar a palavra-passe de um Super Admin.',
    );
  }

  // When changing own password via self-service endpoint, verify current password
  if (isSelf && params.requireCurrentPasswordForSelf) {
    const providedCurrent = params.currentPassword || '';
    if (!providedCurrent) {
      throw new ApiError(
        400,
        'CURRENT_PASSWORD_REQUIRED',
        'Indique a sua palavra-passe atual para confirmar a alteração.',
      );
    }
    const env = getEnvConfig();
    const envPasscode = env.adminBootstrapPasscode || (process.env.ADMIN_BOOTSTRAP_PASSWORD || '').trim();
    const envOverrideOk =
      Boolean(envPasscode) &&
      Boolean(env.adminBootstrapEmail) &&
      targetUser.email === env.adminBootstrapEmail &&
      providedCurrent === envPasscode;

    const currentMatches = envOverrideOk || (await verifyPassword(providedCurrent, targetUser.passwordHash));
    if (!currentMatches) {
      await recordAuditLog({
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'admin.own_password_change_denied',
        resourceType: 'user',
        resourceId: targetUser.id,
        level: 'security',
        ipAddress: params.ipAddress,
        metadata: { email: targetUser.email, reason: 'invalid_current_password' },
      });
      throw new ApiError(401, 'INVALID_CURRENT_PASSWORD', 'A palavra-passe atual está incorreta.');
    }
  }

  if (!createdAccount) {
    const newHash = await hashPassword(newPassword);
    await repo.updateUser(targetUser.id, { passwordHash: newHash });
  }

  // Revoke active sessions of target user (keep acting admin's current session alive if editing self)
  const revokedSessions = await repo.revokeUserSessions(
    targetUser.id,
    isSelf ? params.actorSessionId : undefined,
  );

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: isSelf ? 'admin.own_password_updated' : 'admin.user_password_updated',
    resourceType: 'user',
    resourceId: targetUser.id,
    level: 'security',
    ipAddress: params.ipAddress,
    metadata: {
      targetEmail: targetUser.email,
      targetRole: targetUser.role,
      createdAccount,
      revokedSessions,
    },
  });

  // Non-blocking security notification email
  const targetProfile = await repo.findProfileByUserId(targetUser.id);
  await sendPasswordChangedEmail({
    to: targetUser.email,
    fullName: targetProfile?.fullName || targetUser.email.split('@')[0],
    changedByAdmin: !isSelf,
    userId: targetUser.id,
    eventId: `${targetUser.id}-${Date.now()}`,
  }).catch(() => {});

  return {
    userId: targetUser.id,
    email: targetUser.email,
    role: targetUser.role,
    isSelf,
    createdAccount,
    revokedSessions,
    updatedAt: new Date().toISOString(),
  };
}


