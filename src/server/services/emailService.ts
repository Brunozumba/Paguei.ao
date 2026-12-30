import { Resend } from 'resend';
import { getEnvConfig } from '../config/env.ts';
import { recordAuditLog } from './auditService.ts';

export interface EmailSendPayload {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  from?: string;
  replyTo?: string;
  tags?: Array<{ name: string; value: string }>;
  idempotencyKey?: string;
}

export interface EmailSendResult {
  sent: boolean;
  skipped: boolean;
  provider: 'resend' | 'mock-test' | 'unconfigured';
  emailId?: string;
  attempts: number;
  error?: string;
  statusCode?: number;
}

export type CustomEmailTransport = (
  payload: EmailSendPayload & { from: string },
) => Promise<{
  data: { id: string } | null;
  error: { message: string; statusCode?: number | null; name?: string } | null;
  headers?: Record<string, string | undefined>;
}>;

let resendClient: Resend | null = null;
let cachedApiKey = '';
let testTransport: CustomEmailTransport | null = null;

export function setEmailTransportForTests(transport: CustomEmailTransport | null): void {
  testTransport = transport;
}

export function isResendConfigured(): boolean {
  return Boolean((process.env.RESEND_API_KEY || '').trim()) || Boolean(testTransport);
}

function getResendClient(): Resend | null {
  const apiKey = getEnvConfig().resendApiKey;
  if (!apiKey) return null;
  if (!resendClient || cachedApiKey !== apiKey) {
    resendClient = new Resend(apiKey);
    cachedApiKey = apiKey;
  }
  return resendClient;
}

export function escapeHtml(input: string): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeSafeLink(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    if (
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function formatAoa(amount: number): string {
  return `${Math.round(amount).toLocaleString('pt-PT')} Kz`;
}

function formatDateTimePt(date = new Date()): string {
  return new Intl.DateTimeFormat('pt-AO', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Africa/Luanda',
  }).format(date);
}

function renderBrandedEmailLayout(params: {
  preheader: string;
  badge: string;
  title: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
  isBroadcast?: boolean;
}): string {
  const safeCtaUrl = sanitizeSafeLink(params.ctaUrl);
  const env = getEnvConfig();
  const safeAppUrl = sanitizeSafeLink(env.appUrl) || 'https://pagueiao.vercel.app';

  return `<!DOCTYPE html>
<html lang="pt">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(params.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F0F9FF;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0A0A0C;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(params.preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F0F9FF;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#FFFFFF;border-radius:16px;border:1px solid #E2E8F0;overflow:hidden;">
          <tr>
            <td style="background-color:#0A0A0C;padding:22px 28px;">
              <span style="font-size:20px;font-weight:800;letter-spacing:-0.02em;color:#FFFFFF;">PAGUEI<span style="color:#FF5A1F;">!</span></span>
              <span style="display:inline-block;margin-left:10px;padding:3px 8px;border-radius:6px;background-color:#181B24;color:#7DD3FC;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">${escapeHtml(params.badge)}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 14px;font-size:21px;line-height:1.3;font-weight:800;color:#0A0A0C;">${escapeHtml(params.title)}</h1>
              <div style="font-size:14px;line-height:1.65;color:#334155;">
                ${params.bodyHtml}
              </div>
              ${
                safeCtaUrl && params.ctaLabel
                  ? `<div style="margin:24px 0 8px;">
                      <a href="${escapeHtml(safeCtaUrl)}" style="display:inline-block;padding:12px 22px;background-color:#FF5A1F;color:#0A0A0C;text-decoration:none;font-size:14px;font-weight:800;border-radius:10px;">${escapeHtml(params.ctaLabel)}</a>
                    </div>
                    <p style="margin:8px 0 0;font-size:11px;color:#64748B;word-break:break-all;">Se o botão não abrir, copie este link: ${escapeHtml(safeCtaUrl)}</p>`
                  : ''
              }
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;font-size:11px;line-height:1.5;color:#64748B;">
              <p style="margin:0 0 4px;">${escapeHtml(
                params.footerNote ||
                  'PAGUEI! Pagamentos Angola · Infraestrutura segura em Kwanzas (AOA).',
              )}</p>
              ${
                params.isBroadcast
                  ? `<p style="margin:4px 0 0;">Recebeu este comunicado por ser comerciante registado em <a href="${escapeHtml(safeAppUrl)}" style="color:#0284C7;">${escapeHtml(safeAppUrl)}</a>. Para deixar de receber anúncios, responda com "CANCELAR".</p>`
                  : `<p style="margin:4px 0 0;">Nunca partilhe a sua palavra-passe ou Secret Key (sk_...) por e-mail. Suporte: ${escapeHtml(env.resendReplyTo)}</p>`
              }
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function isRetryableStatus(statusCode?: number | null): boolean {
  if (!statusCode) return true; // network/timeout failure
  return statusCode === 429 || (statusCode >= 500 && statusCode <= 599);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Core Resend email dispatcher following https://resend.com/setup.md:
 * - Official `resend` Node SDK (checks `{ data, error }`, never assumes throw)
 * - Idempotency key per attempt/event
 * - Backoff retries ONLY on network errors, 5xx, and 429 (respecting retry-after); never retries other 4xx
 * - Logs redacted metadata & Resend email ID to audit_logs
 */
export async function sendTransactionalEmail(
  payload: EmailSendPayload,
  auditContext?: {
    emailType: string;
    merchantId?: string | null;
    actorUserId?: string | null;
  },
): Promise<EmailSendResult> {
  const env = getEnvConfig();
  const from = payload.from || env.resendFromEmail;
  const replyTo = payload.replyTo || env.resendReplyTo;
  const recipients = Array.isArray(payload.to) ? payload.to : [payload.to];
  const cleanRecipients = recipients.map((r) => r.trim().toLowerCase()).filter(Boolean);

  if (cleanRecipients.length === 0) {
    return {
      sent: false,
      skipped: true,
      provider: 'unconfigured',
      attempts: 0,
      error: 'Destinatário vazio.',
    };
  }

  const client = testTransport ? null : getResendClient();
  if (!client && !testTransport) {
    return {
      sent: false,
      skipped: true,
      provider: 'unconfigured',
      attempts: 0,
      error: 'RESEND_API_KEY não configurado no servidor.',
    };
  }

  const maxAttempts = 3;
  let attemptsRun = 0;
  let lastError = '';
  let lastStatus: number | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    attemptsRun = attempt;
    try {
      let data: { id: string } | null = null;
      let error: { message: string; statusCode?: number | null; name?: string } | null = null;
      let retryAfterHeader: string | undefined;

      if (testTransport) {
        const res = await testTransport({ ...payload, to: cleanRecipients, from, replyTo });
        data = res.data;
        error = res.error;
        retryAfterHeader = res.headers?.['retry-after'];
      } else if (client) {
        const sendOptions = payload.idempotencyKey
          ? { idempotencyKey: payload.idempotencyKey.slice(0, 256) }
          : undefined;

        const res = await client.emails.send(
          {
            from,
            to: cleanRecipients,
            replyTo,
            subject: payload.subject,
            html: payload.html,
            text: payload.text,
            tags: payload.tags,
          },
          sendOptions,
        );
        data = res.data;
        error = res.error as { message: string; statusCode?: number | null; name?: string } | null;
      }

      if (!error && data?.id) {
        await recordAuditLog({
          merchantId: auditContext?.merchantId ?? null,
          actorUserId: auditContext?.actorUserId ?? null,
          action: 'email.sent',
          resourceType: 'email',
          resourceId: data.id,
          level: 'info',
          metadata: {
            emailType: auditContext?.emailType || 'transactional',
            provider: testTransport ? 'mock-test' : 'resend',
            recipientCount: cleanRecipients.length,
            recipientSample: cleanRecipients[0],
            idempotencyKey: payload.idempotencyKey ?? null,
            attempts: attempt,
          },
        }).catch(() => {});

        return {
          sent: true,
          skipped: false,
          provider: testTransport ? 'mock-test' : 'resend',
          emailId: data.id,
          attempts: attempt,
        };
      }

      lastError = error?.message || 'Erro desconhecido ao enviar e-mail via Resend.';
      lastStatus = typeof error?.statusCode === 'number' ? error.statusCode : undefined;

      if (!isRetryableStatus(lastStatus) || attempt >= maxAttempts) {
        break;
      }

      const retryAfterSec = retryAfterHeader ? Number.parseFloat(retryAfterHeader) : Number.NaN;
      const delayMs = Number.isFinite(retryAfterSec)
        ? Math.min(2000, Math.max(50, retryAfterSec * 1000))
        : Math.min(1500, 150 * Math.pow(2, attempt - 1));
      await sleep(delayMs);
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Falha de rede ao comunicar com Resend.';
      lastStatus = undefined;
      if (attempt >= maxAttempts) break;
      await sleep(Math.min(1500, 150 * Math.pow(2, attempt - 1)));
    }
  }

  await recordAuditLog({
    merchantId: auditContext?.merchantId ?? null,
    actorUserId: auditContext?.actorUserId ?? null,
    action: 'email.failed',
    resourceType: 'email',
    level: 'warning',
    metadata: {
      emailType: auditContext?.emailType || 'transactional',
      recipientSample: cleanRecipients[0],
      statusCode: lastStatus ?? null,
      error: lastError.slice(0, 180),
      idempotencyKey: payload.idempotencyKey ?? null,
    },
  }).catch(() => {});

  return {
    sent: false,
    skipped: false,
    provider: testTransport ? 'mock-test' : 'resend',
    attempts: attemptsRun,
    error: lastError,
    statusCode: lastStatus,
  };
}

// ============================================================================
// High-Level PAGUEI! Domain Email Triggers
// ============================================================================

export async function sendAccountVerificationEmail(params: {
  to: string;
  fullName: string;
  verificationToken: string;
  verificationId: string;
  userId: string;
}): Promise<EmailSendResult> {
  const env = getEnvConfig();
  const verifyUrl = `${env.appUrl}/?verifyToken=${encodeURIComponent(params.verificationToken)}`;
  const safeName = escapeHtml(params.fullName || 'Comerciante');

  const html = renderBrandedEmailLayout({
    preheader: 'Confirme o seu e-mail para ativar a sua conta e API PAGUEI!.',
    badge: 'Verificação de Conta',
    title: `Olá ${params.fullName || 'Comerciante'}, confirme o seu e-mail`,
    bodyHtml: `
      <p style="margin:0 0 12px;">Bem-vindo ao <strong>PAGUEI!</strong>. Falta apenas confirmar o seu endereço de e-mail para ativar automaticamente o seu espaço de comerciante, o ambiente Sandbox e a sua primeira chave de API.</p>
      <p style="margin:0 0 12px;">Clique no botão abaixo ou cole o código de verificação na janela de confirmação:</p>
      <div style="margin:14px 0;padding:12px 16px;background-color:#F8FAFC;border:1px solid #CBD5E1;border-radius:10px;font-family:monospace;font-size:13px;color:#0A0A0C;word-break:break-all;">
        ${escapeHtml(params.verificationToken)}
      </div>
      <p style="margin:0;font-size:12px;color:#64748B;">Este link expira em 24 horas. Se não criou esta conta, pode ignorar este e-mail com segurança.</p>
    `,
    ctaLabel: 'Confirmar Minha Conta',
    ctaUrl: verifyUrl,
  });

  const text = [
    `Olá ${params.fullName || 'Comerciante'},`,
    '',
    'Confirme o seu e-mail para ativar automaticamente a sua conta e API PAGUEI!:',
    verifyUrl,
    '',
    `Código de verificação: ${params.verificationToken}`,
    'Válido por 24 horas.',
  ].join('\n');

  return sendTransactionalEmail(
    {
      to: params.to,
      subject: 'Confirme a sua conta PAGUEI! Angola',
      html,
      text,
      idempotencyKey: `verify-email/${params.verificationId}`,
      tags: [{ name: 'category', value: 'account_verification' }],
    },
    { emailType: 'account_verification', actorUserId: params.userId },
  );
}

export async function sendWelcomeEmail(params: {
  to: string;
  fullName: string;
  businessName: string;
  publicKey: string;
  merchantId: string;
  userId: string;
}): Promise<EmailSendResult> {
  const env = getEnvConfig();
  const dashboardUrl = `${env.appUrl}/painel`;

  const html = renderBrandedEmailLayout({
    preheader: 'A sua conta PAGUEI! e o seu ambiente Sandbox estão prontos.',
    badge: 'Bem-vindo',
    title: `A sua conta ${params.businessName} está ativa!`,
    bodyHtml: `
      <p style="margin:0 0 12px;">Olá <strong>${escapeHtml(params.fullName)}</strong>, o seu e-mail foi confirmado com sucesso.</p>
      <p style="margin:0 0 12px;">O seu espaço de comerciante e as credenciais Sandbox foram criados automaticamente:</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:14px 0;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;">
        <tr><td style="padding:10px 14px;font-size:12px;color:#64748B;">Loja / Workspace</td><td style="padding:10px 14px;font-size:12px;font-weight:700;color:#0A0A0C;text-align:right;">${escapeHtml(params.businessName)}</td></tr>
        <tr><td style="padding:10px 14px;font-size:12px;color:#64748B;border-top:1px solid #E2E8F0;">Public Key (Sandbox)</td><td style="padding:10px 14px;font-size:12px;font-family:monospace;color:#0A0A0C;text-align:right;border-top:1px solid #E2E8F0;">${escapeHtml(params.publicKey)}</td></tr>
        <tr><td style="padding:10px 14px;font-size:12px;color:#64748B;border-top:1px solid #E2E8F0;">Taxa única</td><td style="padding:10px 14px;font-size:12px;font-weight:700;color:#0A0A0C;text-align:right;border-top:1px solid #E2E8F0;">4% por venda confirmada</td></tr>
      </table>
      <p style="margin:0;font-size:12px;color:#64748B;">Por segurança, a sua Secret Key (sk_...) nunca é enviada por e-mail e está acessível apenas no momento da criação ou rotação no painel de programador.</p>
    `,
    ctaLabel: 'Abrir Meu Painel PAGUEI!',
    ctaUrl: dashboardUrl,
  });

  const text = [
    `Olá ${params.fullName},`,
    `A sua conta ${params.businessName} no PAGUEI! está ativa.`,
    `Public Key (Sandbox): ${params.publicKey}`,
    `Aceda ao painel: ${dashboardUrl}`,
  ].join('\n');

  return sendTransactionalEmail(
    {
      to: params.to,
      subject: `Bem-vindo ao PAGUEI!, ${params.businessName}!`,
      html,
      text,
      idempotencyKey: `welcome/${params.merchantId}`,
      tags: [{ name: 'category', value: 'welcome' }],
    },
    { emailType: 'welcome', merchantId: params.merchantId, actorUserId: params.userId },
  );
}

export async function sendPasswordResetEmail(params: {
  to: string;
  fullName: string;
  resetToken: string;
  resetId: string;
  userId: string;
}): Promise<EmailSendResult> {
  const env = getEnvConfig();
  const resetUrl = `${env.appUrl}/?resetToken=${encodeURIComponent(params.resetToken)}`;

  const html = renderBrandedEmailLayout({
    preheader: 'Instruções para recuperar a sua palavra-passe PAGUEI!.',
    badge: 'Recuperação de Conta',
    title: 'Recuperar a sua palavra-passe',
    bodyHtml: `
      <p style="margin:0 0 12px;">Olá <strong>${escapeHtml(params.fullName || 'Utilizador')}</strong>,</p>
      <p style="margin:0 0 12px;">Recebemos um pedido para redefinir a palavra-passe da sua conta PAGUEI!. Clique no botão abaixo para escolher uma nova senha segura:</p>
      <div style="margin:14px 0;padding:12px 16px;background-color:#F8FAFC;border:1px solid #CBD5E1;border-radius:10px;font-family:monospace;font-size:13px;color:#0A0A0C;word-break:break-all;">
        ${escapeHtml(params.resetToken)}
      </div>
      <p style="margin:0;font-size:12px;color:#64748B;">Este pedido expira em <strong>1 hora</strong>. Se não pediu esta alteração, ignore este e-mail — a sua palavra-passe atual permanece protegida.</p>
    `,
    ctaLabel: 'Definir Nova Palavra-passe',
    ctaUrl: resetUrl,
  });

  const text = [
    `Olá ${params.fullName || 'Utilizador'},`,
    '',
    'Para redefinir a sua palavra-passe PAGUEI!, abra o link abaixo (válido por 1 hora):',
    resetUrl,
    '',
    `Código de recuperação: ${params.resetToken}`,
    'Se não solicitou esta alteração, ignore este e-mail.',
  ].join('\n');

  return sendTransactionalEmail(
    {
      to: params.to,
      subject: 'Recuperação de palavra-passe — PAGUEI!',
      html,
      text,
      idempotencyKey: `password-reset/${params.resetId}`,
      tags: [{ name: 'category', value: 'password_reset' }],
    },
    { emailType: 'password_reset', actorUserId: params.userId },
  );
}

export async function sendPasswordChangedEmail(params: {
  to: string;
  fullName: string;
  changedByAdmin: boolean;
  userId: string;
  eventId: string;
}): Promise<EmailSendResult> {
  const env = getEnvConfig();
  const when = formatDateTimePt();

  const html = renderBrandedEmailLayout({
    preheader: 'A palavra-passe da sua conta PAGUEI! foi atualizada.',
    badge: 'Alerta de Segurança',
    title: 'Palavra-passe atualizada com sucesso',
    bodyHtml: `
      <p style="margin:0 0 12px;">Olá <strong>${escapeHtml(params.fullName || 'Utilizador')}</strong>,</p>
      <p style="margin:0 0 12px;">${
        params.changedByAdmin
          ? 'Um administrador da plataforma PAGUEI! atualizou a palavra-passe da sua conta.'
          : 'Confirmamos que a palavra-passe da sua conta PAGUEI! foi alterada.'
      }</p>
      <p style="margin:0 0 12px;font-size:13px;color:#475569;"><strong>Data/Hora (Luanda):</strong> ${escapeHtml(when)}</p>
      <p style="margin:0;font-size:12px;color:#64748B;">Todas as sessões anteriores foram encerradas automaticamente por segurança. Se não reconhece esta atividade, contacte imediatamente o suporte em ${escapeHtml(env.resendReplyTo)}.</p>
    `,
    ctaLabel: 'Aceder ao PAGUEI!',
    ctaUrl: env.appUrl,
  });

  const text = [
    `Olá ${params.fullName || 'Utilizador'},`,
    params.changedByAdmin
      ? 'Um administrador da plataforma PAGUEI! atualizou a palavra-passe da sua conta.'
      : 'A palavra-passe da sua conta PAGUEI! foi alterada com sucesso.',
    `Data/Hora: ${when}`,
    'Todas as sessões anteriores foram encerradas por segurança.',
  ].join('\n');

  return sendTransactionalEmail(
    {
      to: params.to,
      subject: 'Segurança PAGUEI! — Palavra-passe atualizada',
      html,
      text,
      idempotencyKey: `password-changed/${params.eventId}`,
      tags: [{ name: 'category', value: 'security_alert' }],
    },
    { emailType: 'password_changed', actorUserId: params.userId },
  );
}

export async function sendPaymentConfirmedEmail(params: {
  to: string;
  businessName: string;
  paymentId: string;
  reference: string;
  productName: string;
  methodCode: string;
  environment: string;
  amountAoa: number;
  feeAoa: number;
  netAoa: number;
  merchantId: string;
}): Promise<EmailSendResult> {
  const env = getEnvConfig();
  const when = formatDateTimePt();
  const methodLabel =
    params.methodCode === 'bank_reference' ? 'Referência Bancária ATM' : 'Multicaixa Express';
  const envLabel = params.environment === 'live' ? 'Produção (Real)' : 'Sandbox (Teste)';

  const html = renderBrandedEmailLayout({
    preheader: `Recebeu ${formatAoa(params.amountAoa)} (${params.reference}) na sua conta PAGUEI!.`,
    badge: params.environment === 'live' ? 'Pagamento Confirmado' : 'Pagamento Sandbox',
    title: `Pagamento recebido: ${formatAoa(params.amountAoa)}`,
    bodyHtml: `
      <p style="margin:0 0 12px;">Olá <strong>${escapeHtml(params.businessName)}</strong>, um novo pagamento foi confirmado automaticamente na sua conta PAGUEI!.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:14px 0;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;">
        <tr><td style="padding:10px 14px;font-size:12px;color:#64748B;">Produto / Descrição</td><td style="padding:10px 14px;font-size:12px;font-weight:700;color:#0A0A0C;text-align:right;">${escapeHtml(params.productName)}</td></tr>
        <tr><td style="padding:10px 14px;font-size:12px;color:#64748B;border-top:1px solid #E2E8F0;">Referência</td><td style="padding:10px 14px;font-size:12px;font-family:monospace;color:#0A0A0C;text-align:right;border-top:1px solid #E2E8F0;">${escapeHtml(params.reference)}</td></tr>
        <tr><td style="padding:10px 14px;font-size:12px;color:#64748B;border-top:1px solid #E2E8F0;">Método</td><td style="padding:10px 14px;font-size:12px;color:#0A0A0C;text-align:right;border-top:1px solid #E2E8F0;">${escapeHtml(methodLabel)}</td></tr>
        <tr><td style="padding:10px 14px;font-size:12px;color:#64748B;border-top:1px solid #E2E8F0;">Ambiente</td><td style="padding:10px 14px;font-size:12px;color:#0A0A0C;text-align:right;border-top:1px solid #E2E8F0;">${escapeHtml(envLabel)}</td></tr>
        <tr><td style="padding:10px 14px;font-size:12px;color:#64748B;border-top:1px solid #E2E8F0;">Valor Bruto</td><td style="padding:10px 14px;font-size:12px;font-weight:700;color:#0A0A0C;text-align:right;border-top:1px solid #E2E8F0;">${escapeHtml(formatAoa(params.amountAoa))}</td></tr>
        <tr><td style="padding:10px 14px;font-size:12px;color:#64748B;border-top:1px solid #E2E8F0;">Taxa Plataforma (4%)</td><td style="padding:10px 14px;font-size:12px;color:#64748B;text-align:right;border-top:1px solid #E2E8F0;">- ${escapeHtml(formatAoa(params.feeAoa))}</td></tr>
        <tr><td style="padding:10px 14px;font-size:13px;font-weight:800;color:#16A34A;border-top:1px solid #E2E8F0;">Valor Líquido (96%)</td><td style="padding:10px 14px;font-size:13px;font-weight:800;color:#16A34A;text-align:right;border-top:1px solid #E2E8F0;">${escapeHtml(formatAoa(params.netAoa))}</td></tr>
        <tr><td style="padding:10px 14px;font-size:12px;color:#64748B;border-top:1px solid #E2E8F0;">Data / Hora</td><td style="padding:10px 14px;font-size:12px;color:#0A0A0C;text-align:right;border-top:1px solid #E2E8F0;">${escapeHtml(when)}</td></tr>
      </table>
    `,
    ctaLabel: 'Ver Transações no Painel',
    ctaUrl: `${env.appUrl}/painel/transacoes`,
  });

  const text = [
    `Pagamento confirmado no PAGUEI! (${envLabel})`,
    `Loja: ${params.businessName}`,
    `Produto: ${params.productName}`,
    `Referência: ${params.reference}`,
    `Método: ${methodLabel}`,
    `Bruto: ${formatAoa(params.amountAoa)} | Taxa: ${formatAoa(params.feeAoa)} | Líquido: ${formatAoa(params.netAoa)}`,
    `Data/Hora: ${when}`,
  ].join('\n');

  return sendTransactionalEmail(
    {
      to: params.to,
      subject: `Pagamento confirmado: ${formatAoa(params.amountAoa)} (${params.reference})`,
      html,
      text,
      idempotencyKey: `payment-confirmed/${params.paymentId}`,
      tags: [
        { name: 'category', value: 'payment_receipt' },
        { name: 'environment', value: params.environment === 'live' ? 'live' : 'test' },
      ],
    },
    { emailType: 'payment_confirmed', merchantId: params.merchantId },
  );
}

export async function sendMerchantApprovalEmail(params: {
  to: string;
  businessName: string;
  merchantId: string;
  approvalStatus: 'pending_review' | 'approved' | 'suspended' | 'rejected';
  livePaymentsEnabled: boolean;
  reason?: string;
  actorUserId: string;
}): Promise<EmailSendResult> {
  const env = getEnvConfig();
  const isApproved = params.approvalStatus === 'approved' && params.livePaymentsEnabled;
  const title = isApproved
    ? 'Conta aprovada para Pagamentos Reais (Produção)!'
    : params.approvalStatus === 'suspended'
    ? 'Aviso importante sobre o estado da sua conta'
    : 'Atualização do estado da sua conta PAGUEI!';

  const statusText = isApproved
    ? 'A sua conta comercial foi verificada e aprovada pela equipa PAGUEI!. Já pode gerar chaves de Produção (pk_live_ / sk_live_) e receber pagamentos reais em Kwanzas.'
    : params.approvalStatus === 'suspended'
    ? `A sua conta encontra-se temporariamente suspensa.${params.reason ? ` Motivo: ${params.reason}` : ''}`
    : params.approvalStatus === 'rejected'
    ? `A verificação da sua conta precisa de revisão adicional.${params.reason ? ` Nota: ${params.reason}` : ''}`
    : 'A sua conta está em análise de verificação pela equipa PAGUEI!.';

  const html = renderBrandedEmailLayout({
    preheader: title,
    badge: isApproved ? 'Produção Ativa' : 'Estado da Conta',
    title,
    bodyHtml: `
      <p style="margin:0 0 12px;">Olá <strong>${escapeHtml(params.businessName)}</strong>,</p>
      <p style="margin:0 0 12px;">${escapeHtml(statusText)}</p>
    `,
    ctaLabel: isApproved ? 'Gerar Chave de Produção' : 'Aceder ao Meu Painel',
    ctaUrl: isApproved ? `${env.appUrl}/painel/desenvolvedor` : `${env.appUrl}/painel`,
  });

  const text = [`Olá ${params.businessName},`, '', statusText, '', `${env.appUrl}/painel`].join('\n');

  return sendTransactionalEmail(
    {
      to: params.to,
      subject: `PAGUEI! — ${title}`,
      html,
      text,
      idempotencyKey: `merchant-status/${params.merchantId}/${params.approvalStatus}/${Date.now()}`,
      tags: [{ name: 'category', value: 'account_status' }],
    },
    { emailType: 'merchant_approval', merchantId: params.merchantId, actorUserId: params.actorUserId },
  );
}

export async function sendAnnouncementBroadcastEmail(params: {
  broadcastId: string;
  title: string;
  message: string;
  ctaLabel?: string;
  ctaUrl?: string;
  recipients: Array<{ email: string; name: string; merchantId?: string }>;
  actorUserId: string;
}): Promise<{
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  emailIds: string[];
  errors: string[];
}> {
  let sentCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  const emailIds: string[] = [];
  const errors: string[] = [];

  for (const recipient of params.recipients) {
    const html = renderBrandedEmailLayout({
      preheader: params.message.slice(0, 120),
      badge: 'Comunicado PAGUEI!',
      title: params.title,
      bodyHtml: `
        <p style="margin:0 0 12px;">Olá <strong>${escapeHtml(recipient.name || 'Comerciante')}</strong>,</p>
        <p style="margin:0 0 12px;white-space:pre-line;">${escapeHtml(params.message)}</p>
      `,
      ctaLabel: params.ctaLabel,
      ctaUrl: params.ctaUrl,
      isBroadcast: true,
    });

    const text = [
      `Olá ${recipient.name || 'Comerciante'},`,
      '',
      params.title,
      params.message,
      params.ctaUrl ? `\nMais detalhes: ${params.ctaUrl}` : '',
    ].join('\n');

    const res = await sendTransactionalEmail(
      {
        to: recipient.email,
        subject: `PAGUEI! — ${params.title}`,
        html,
        text,
        idempotencyKey: `broadcast/${params.broadcastId}/${recipient.email.toLowerCase()}`,
        tags: [{ name: 'category', value: 'announcement_broadcast' }],
      },
      {
        emailType: 'announcement_broadcast',
        merchantId: recipient.merchantId ?? null,
        actorUserId: params.actorUserId,
      },
    );

    if (res.sent) {
      sentCount += 1;
      if (res.emailId) emailIds.push(res.emailId);
    } else if (res.skipped) {
      skippedCount += 1;
    } else {
      failedCount += 1;
      if (res.error) errors.push(`${recipient.email}: ${res.error}`);
    }
  }

  return {
    totalRecipients: params.recipients.length,
    sentCount,
    failedCount,
    skippedCount,
    emailIds,
    errors: errors.slice(0, 10),
  };
}

export async function sendResendTestEmail(params: {
  to: string;
  actorUserId: string;
}): Promise<EmailSendResult> {
  const env = getEnvConfig();
  const when = formatDateTimePt();

  const html = renderBrandedEmailLayout({
    preheader: 'Teste de envio transacional Resend no PAGUEI!.',
    badge: 'Teste Resend',
    title: 'Envio de e-mail PAGUEI! operacional',
    bodyHtml: `
      <p style="margin:0 0 12px;">Este é um e-mail de verificação enviado pelo servidor PAGUEI! através do <strong>Resend</strong>.</p>
      <p style="margin:0 0 8px;"><strong>Remetente:</strong> ${escapeHtml(env.resendFromEmail)}</p>
      <p style="margin:0;"><strong>Data / Hora:</strong> ${escapeHtml(when)}</p>
    `,
    ctaLabel: 'Abrir Painel Admin',
    ctaUrl: `${env.appUrl}/admin`,
  });

  return sendTransactionalEmail(
    {
      to: params.to,
      subject: 'Teste Resend — PAGUEI! Angola',
      html,
      text: `Teste de envio Resend no PAGUEI! concluído em ${when}. Remetente: ${env.resendFromEmail}`,
      idempotencyKey: `test-email/${params.actorUserId}/${Math.floor(Date.now() / 5000)}`,
      tags: [{ name: 'category', value: 'admin_test' }],
    },
    { emailType: 'admin_test', actorUserId: params.actorUserId },
  );
}
