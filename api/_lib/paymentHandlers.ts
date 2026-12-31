import {
  appendServerSystemLog,
  buildSafeGatewayPayload,
  formatAngolaDateTime,
  getPaymentApiKey,
  getWebhookSecret,
  mapMoMenuCreatePaymentStatus,
  isOriginAllowed,
  PAYMENT_GATEWAY_BASE_URL,
  persistLivePaymentToNeon,
  resolveMerchantPayoutContext,
  sanitizeReference,
  translateGatewayError,
  type ApiRequest,
  type ApiResponse,
} from './paymentCore.ts';
import { checkDatabaseHealth } from '../../src/server/db/client.ts';
import { getStorageMode, repo } from '../../src/server/storage/store.ts';
import {
  findPaymentByReferenceOrProviderId,
  reconcilePaymentFromProviderWebhook,
} from '../../src/server/services/paymentEngine.ts';

// -----------------------------------------------------------------------------
// 1. GET /api/payments/health
// -----------------------------------------------------------------------------
export async function handlePaymentHealth(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const apiKey = getPaymentApiKey();
  const apiKeyConfigured = Boolean(apiKey);
  const webhookSecretConfigured = Boolean(getWebhookSecret());
  const databaseHealth = await checkDatabaseHealth();
  const databaseConfigured = databaseHealth.configured;
  const databaseConnected = databaseHealth.connected;
  const storageMode = getStorageMode();
  const authorizedDomainsConfigured = Boolean((process.env.AUTHORIZED_DOMAINS || '').trim());

  const wantsProbe =
    req.query?.probe === '1' ||
    (typeof req.url === 'string' && req.url.includes('probe=1'));

  let upstreamAuth: 'valid' | 'invalid_key' | 'access_denied' | 'unreachable' | 'skipped' = 'skipped';
  let upstreamStatus: number | undefined;

  if (wantsProbe && apiKeyConfigured) {
    try {
      const probeRes = await fetch(
        `${PAYMENT_GATEWAY_BASE_URL}/api/payment/status/paguei_health_probe`,
        {
          method: 'GET',
          headers: { Accept: 'application/json', 'x-api-key': apiKey },
          signal: AbortSignal.timeout(6000),
        },
      );
      upstreamStatus = probeRes.status;
      upstreamAuth =
        probeRes.status === 401 ? 'invalid_key'
          : probeRes.status === 403 ? 'access_denied'
            : probeRes.status >= 500 ? 'unreachable'
              : 'valid';
    } catch {
      upstreamAuth = 'unreachable';
    }
  }

  const ready =
    apiKeyConfigured &&
    webhookSecretConfigured &&
    databaseConfigured &&
    databaseConnected &&
    storageMode === 'neon-postgres' &&
    upstreamAuth === 'valid';

  const missing: string[] = [];
  if (!apiKeyConfigured) missing.push('MOMENU_API_KEY');
  else if (upstreamAuth === 'invalid_key') missing.push('MOMENU_API_KEY_INVALID');
  else if (upstreamAuth === 'access_denied') missing.push('MOMENU_ACCESS_DENIED');
  else if (upstreamAuth === 'skipped') missing.push('MOMENU_AUTHENTICATION_NOT_TESTED');
  else if (upstreamAuth === 'unreachable') missing.push('MOMENU_API_UNREACHABLE');
  if (!webhookSecretConfigured) missing.push('MOMENU_WEBHOOK_SECRET');
  if (!databaseConfigured) missing.push('DATABASE_URL');
  else if (!databaseConnected) missing.push('NEON_DATABASE_CONNECTION');

  res.status(200).json({
    ok: ready,
    ready,
    mode: 'production',
    apiKeyConfigured,
    webhookSecretConfigured,
    databaseConfigured,
    databaseConnected,
    databaseLatencyMs: databaseHealth.latencyMs,
    storageMode,
    authorizedDomainsConfigured,
    ...(wantsProbe ? { upstreamAuth, upstreamStatus } : {}),
    webhooks: {
      primary: '/api/payments/webhook',
      alternate: '/api/momenu/webhook',
      signatureAlgorithm: 'HMAC-SHA256',
    },
    missing,
    message:
      upstreamAuth === 'invalid_key'
        ? 'A MoMenu devolveu HTTP 401 INVALID_API_KEY. A chave configurada no servidor é desconhecida ou está desactivada. Os dados bancários do comerciante no Paguei não substituem esta chave.'
        : upstreamAuth === 'access_denied'
        ? 'A MoMenu devolveu HTTP 403. A chave chegou ao fornecedor, mas a conta, o domínio autorizado ou a permissão da operação foi recusada. Verifique o portal MoMenu.'
        : upstreamAuth === 'unreachable'
        ? 'O servidor do Paguei não conseguiu validar a API MoMenu. O serviço pode estar indisponível ou a ligação expirou.'
        : upstreamAuth === 'skipped'
        ? 'A API Key existe, mas ainda não foi validada. Execute a verificação de ligação sem criar uma cobrança.'
        : !databaseConnected
        ? 'A base de dados Neon não está acessível. Nenhuma cobrança deve ser iniciada.'
        : ready
        ? 'Pagamentos reais em Produção, Neon e Webhook assinado HMAC-SHA256 activos e prontos.'
        : `Falta configurar ou validar no servidor: ${missing.join(' e ')}.`,
  });
}

async function validateLivePaymentMerchant(merchantId: string): Promise<
  | { ok: true }
  | { ok: false; status: number; error: string; message: string }
> {
  const health = await checkDatabaseHealth();
  if (!health.configured || !health.connected) {
    return {
      ok: false,
      status: 503,
      error: 'PAYMENT_DATABASE_UNAVAILABLE',
      message: 'A base de dados não está disponível. A cobrança não foi enviada ao fornecedor.',
    };
  }

  let merchant;
  try {
    merchant = await repo.findMerchantById(merchantId);
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'PAYMENT_DATABASE_UNAVAILABLE',
      message: 'Não foi possível validar a conta do comerciante. A cobrança não foi enviada.',
    };
  }

  if (!merchant) {
    return {
      ok: false,
      status: 404,
      error: 'MERCHANT_NOT_FOUND',
      message: 'A conta do comerciante não existe na base de dados. A cobrança não foi enviada.',
    };
  }

  if (
    merchant.approvalStatus !== 'approved' ||
    !merchant.livePaymentsEnabled ||
    Boolean(merchant.suspensionReason)
  ) {
    return {
      ok: false,
      status: 403,
      error: 'MERCHANT_LIVE_PAYMENTS_DISABLED',
      message: 'A conta do comerciante não está aprovada ou não tem pagamentos reais activos.',
    };
  }

  return { ok: true };
}

// -----------------------------------------------------------------------------
// 2. POST /api/payments/mcx
// -----------------------------------------------------------------------------
export async function handlePaymentMcx(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({
      success: false,
      mode: 'production',
      message: 'Método não permitido.',
    });
    return;
  }

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  const requestHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (!isOriginAllowed(origin, requestHost)) {
    res.status(403).json({
      success: false,
      mode: 'production',
      error: 'ORIGIN_NOT_AUTHORIZED',
      message: 'Este domínio ainda não está autorizado para receber pagamentos.',
    });
    return;
  }

  const apiKey = getPaymentApiKey();
  if (!apiKey) {
    res.status(503).json({
      success: false,
      mode: 'production',
      error: 'PAYMENT_GATEWAY_KEY_NOT_CONFIGURED',
      message:
        'A chave de produção dos pagamentos ainda não foi adicionada nas definições do servidor (MOMENU_API_KEY).',
    });
    return;
  }

  const reqBody = req.body ?? {};
  const merchantIdInput = reqBody.merchantReferenceId ?? reqBody.merchantId;
  if (typeof merchantIdInput !== 'string' || !merchantIdInput.trim()) {
    res.status(400).json({
      success: false,
      mode: 'production',
      error: 'MERCHANT_ID_REQUIRED',
      message: 'Identificador do comerciante em falta. A cobrança não foi enviada.',
    });
    return;
  }
  const rawMerchantId = sanitizeReference(merchantIdInput, 'mrc');
  const readiness = await validateLivePaymentMerchant(rawMerchantId);
  if (!readiness.ok) {
    res.status(readiness.status).json({
      success: false,
      mode: 'production',
      error: readiness.error,
      message: readiness.message,
    });
    return;
  }
  const resolvedContext = await resolveMerchantPayoutContext(rawMerchantId);

  const built = buildSafeGatewayPayload(reqBody, 'mcx', resolvedContext);
  if (!built.ok) {
    res.status(built.status).json({
      success: false,
      mode: 'production',
      error: built.error,
      message: built.message,
    });
    return;
  }

  const { data: safe, upstreamBody } = built;
  const rawIdem =
    typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'].trim() : '';
  const idempotencyKey =
    rawIdem && rawIdem.length <= 255 ? rawIdem : `pg_mcx_${safe.externalReference}_${Date.now()}`;

  try {
    const upstream = await fetch(`${PAYMENT_GATEWAY_BASE_URL}/api/payment/mcx`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-api-key': apiKey,
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(upstreamBody),
      signal: AbortSignal.timeout(35000),
    });

    const text = await upstream.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = { raw: text };
    }

    const nested = (parsed.data as Record<string, unknown> | undefined) ?? {};

    if (!upstream.ok || parsed.success === false) {
      const errorCode = String(parsed.code || parsed.errorCode || nested.code || nested.errorCode || (upstream.status === 401 ? 'INVALID_API_KEY' : upstream.status === 403 ? 'ACCESS_DENIED' : parsed.error || nested.error || `HTTP_${upstream.status}`));
      const upstreamMsg = translateGatewayError(
        errorCode,
        String(parsed.message || nested.message || parsed.error || nested.error || ''),
        'mcx',
      );

      await appendServerSystemLog(
        'error',
        'gateway',
        `MCX recusado (${errorCode})`,
        `Ref: ${safe.externalReference} · Valor: ${safe.amount} Kz · ${upstreamMsg}`,
      );

      res.status(upstream.status >= 400 ? upstream.status : 422).json({
        success: false,
        mode: 'production',
        error: errorCode,
        message: upstreamMsg,
        splitBreakdown: safe.splitBreakdown,
      });
      return;
    }

    const transactionId = String(
      parsed.transactionId || parsed.id || nested.transactionId || nested.id || safe.externalReference,
    );
    const invoiceUrl = parsed.invoiceUrl || nested.invoiceUrl;
    const rawStatus = String(parsed.status || nested.status || '').toLowerCase();
    const status = mapMoMenuCreatePaymentStatus(rawStatus, parsed.success ?? nested.success);
    const providerMessage = String(parsed.message || nested.message || '').trim();

    const nowDate = new Date();
    const eventDateTime = formatAngolaDateTime(nowDate);

    const recordedInNeon = await persistLivePaymentToNeon({
      merchantId: safe.merchantReferenceId,
      reference: safe.externalReference,
      providerTransactionId: transactionId,
      channel: 'mcx_express',
      amountAoa: safe.amount,
      splitBreakdown: safe.splitBreakdown,
      status: status === 'confirmed' ? 'succeeded' : status,
      failureReason: status === 'failed' ? providerMessage || 'MoMenu reported payment failure' : undefined,
      customerName: safe.customerName || 'Cliente Multicaixa Express',
      customerPhone: safe.phone?.local || '923000000',
      customerNif: safe.customerNif,
      productName: safe.productName,
      invoiceUrl: typeof invoiceUrl === 'string' ? invoiceUrl : undefined,
      idempotencyKey,
    });
    if (!recordedInNeon) {
      await appendServerSystemLog(
        'error',
        'gateway',
        'Pagamento MCX aceite pelo MoMenu mas não gravado na Neon',
        `merchantId=${safe.merchantReferenceId} · ref=${safe.externalReference}`,
      );
    }

    await appendServerSystemLog(
      'info',
      'gateway',
      `MCX ${status === 'pending' ? 'enviado' : status === 'failed' ? 'falhado' : 'liquidado'} em produção`,
      `${eventDateTime} · Ref: ${safe.externalReference} · Tx: ${transactionId} · ${safe.amount} Kz · ${safe.splitBreakdown.reason}`,
    );

    res.status(200).json({
      success: status !== 'failed',
      mode: 'production',
      transactionId,
      externalReference: safe.externalReference,
      status,
      recordedInNeon,
      eventDateTime,
      recordedAt: nowDate.toISOString(),
      invoiceUrl: typeof invoiceUrl === 'string' ? invoiceUrl : undefined,
      splitBreakdown: safe.splitBreakdown,
      message:
        status === 'pending'
          ? 'Pedido enviado para o Multicaixa Express do cliente. Assim que confirmar, o ganho líquido entra direto na conta cadastrada.'
          : status === 'failed'
            ? providerMessage || 'O MoMenu informou que o pagamento foi recusado, cancelado ou expirou. Não foi confirmado.'
            : 'Pagamento Multicaixa Express confirmado com repasse direto para a conta cadastrada do comerciante.',
    });
  } catch (error) {
    console.error('[PAGUEI] Falha na chamada MoMenu MCX', { errorName: error instanceof Error ? error.name : 'unknown' });
    res.status(502).json({
      success: false,
      mode: 'production',
      error: 'PAYMENT_GATEWAY_UNREACHABLE',
      message:
        'Não foi possível comunicar com o serviço de pagamentos neste momento. Tente novamente dentro de alguns segundos.',
    });
  }
}

// -----------------------------------------------------------------------------
// 3. POST /api/payments/reference
// -----------------------------------------------------------------------------
export async function handlePaymentReference(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({
      success: false,
      mode: 'production',
      message: 'Método não permitido.',
    });
    return;
  }

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  const requestHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (!isOriginAllowed(origin, requestHost)) {
    res.status(403).json({
      success: false,
      mode: 'production',
      error: 'ORIGIN_NOT_AUTHORIZED',
      message: 'Este domínio ainda não está autorizado para emitir referências.',
    });
    return;
  }

  const apiKey = getPaymentApiKey();
  if (!apiKey) {
    res.status(503).json({
      success: false,
      mode: 'production',
      error: 'PAYMENT_GATEWAY_KEY_NOT_CONFIGURED',
      message:
        'A chave de produção dos pagamentos ainda não foi adicionada nas definições do servidor (MOMENU_API_KEY).',
    });
    return;
  }

  const reqBody = req.body ?? {};
  const merchantIdInput = reqBody.merchantReferenceId ?? reqBody.merchantId;
  if (typeof merchantIdInput !== 'string' || !merchantIdInput.trim()) {
    res.status(400).json({
      success: false,
      mode: 'production',
      error: 'MERCHANT_ID_REQUIRED',
      message: 'Identificador do comerciante em falta. A cobrança não foi enviada.',
    });
    return;
  }
  const rawMerchantId = sanitizeReference(merchantIdInput, 'mrc');
  const readiness = await validateLivePaymentMerchant(rawMerchantId);
  if (!readiness.ok) {
    res.status(readiness.status).json({
      success: false,
      mode: 'production',
      error: readiness.error,
      message: readiness.message,
    });
    return;
  }
  const resolvedContext = await resolveMerchantPayoutContext(rawMerchantId);

  const built = buildSafeGatewayPayload(reqBody, 'reference', resolvedContext);
  if (!built.ok) {
    res.status(built.status).json({
      success: false,
      mode: 'production',
      error: built.error,
      message: built.message,
    });
    return;
  }

  const { data: safe, upstreamBody } = built;
  const rawIdem =
    typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'].trim() : '';
  const idempotencyKey =
    rawIdem && rawIdem.length <= 255 ? rawIdem : `pg_ref_${safe.externalReference}_${Date.now()}`;

  try {
    const upstream = await fetch(`${PAYMENT_GATEWAY_BASE_URL}/api/payment/reference`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-api-key': apiKey,
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(upstreamBody),
      signal: AbortSignal.timeout(35000),
    });

    const text = await upstream.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = { raw: text };
    }

    const nested = (parsed.data as Record<string, unknown> | undefined) ?? {};

    if (!upstream.ok || parsed.success === false) {
      const errorCode = String(parsed.code || parsed.errorCode || nested.code || nested.errorCode || (upstream.status === 401 ? 'INVALID_API_KEY' : upstream.status === 403 ? 'ACCESS_DENIED' : parsed.error || nested.error || `HTTP_${upstream.status}`));
      const upstreamMsg = translateGatewayError(
        errorCode,
        String(parsed.message || nested.message || parsed.error || nested.error || ''),
        'reference',
      );

      await appendServerSystemLog(
        'error',
        'gateway',
        `Referência ATM recusada (${errorCode})`,
        `Ref: ${safe.externalReference} · Valor: ${safe.amount} Kz · ${upstreamMsg}`,
      );

      res.status(upstream.status >= 400 ? upstream.status : 422).json({
        success: false,
        mode: 'production',
        error: errorCode,
        message: upstreamMsg,
        splitBreakdown: safe.splitBreakdown,
      });
      return;
    }

    const operationId = String(parsed.operationId || nested.operationId || '');
    const transactionId = String(
      parsed.transactionId || parsed.id || nested.transactionId || nested.id || operationId || safe.externalReference,
    );
    const referenceNumber = String(
      parsed.referenceNumber ||
        parsed.reference ||
        nested.referenceNumber ||
        nested.reference ||
        '',
    );
    const entity = String(parsed.entity || nested.entity || '10142');
    const dueDate = String(
      parsed.dueDate ||
        parsed.expiresAt ||
        nested.dueDate ||
        new Date(Date.now() + 48 * 3600 * 1000).toISOString().slice(0, 10),
    );
    const invoiceUrl = parsed.invoiceUrl || nested.invoiceUrl;

    const nowDate = new Date();
    const eventDateTime = formatAngolaDateTime(nowDate);

    const recordedInNeon = await persistLivePaymentToNeon({
      merchantId: safe.merchantReferenceId,
      reference: safe.externalReference,
      providerTransactionId: transactionId,
      channel: 'bank_reference',
      amountAoa: safe.amount,
      splitBreakdown: safe.splitBreakdown,
      status: 'pending',
      customerName: safe.customerName || 'Cliente Referência ATM',
      customerPhone: safe.phone?.local || '923000000',
      customerNif: safe.customerNif,
      productName: safe.productName,
      entity,
      referenceNumber: referenceNumber || undefined,
      invoiceUrl: typeof invoiceUrl === 'string' ? invoiceUrl : undefined,
      idempotencyKey,
    });
    if (!recordedInNeon) {
      await appendServerSystemLog(
        'error',
        'gateway',
        'Referência ATM emitida pelo MoMenu mas não gravada na Neon',
        `merchantId=${safe.merchantReferenceId} · ref=${safe.externalReference}`,
      );
    }

    await appendServerSystemLog(
      'info',
      'gateway',
      'Referência ATM emitida em produção',
      `${eventDateTime} · Ref: ${safe.externalReference} · Entidade: ${entity} · Referência: ${referenceNumber} · ${safe.amount} Kz · ${safe.splitBreakdown.reason}`,
    );

    res.status(200).json({
      success: true,
      mode: 'production',
      operationId: operationId || undefined,
      transactionId,
      externalReference: safe.externalReference,
      entity,
      referenceNumber,
      dueDate,
      eventDateTime,
      recordedAt: nowDate.toISOString(),
      invoiceUrl: typeof invoiceUrl === 'string' ? invoiceUrl : undefined,
      splitBreakdown: safe.splitBreakdown,
      recordedInNeon,
      message:
        'Referência Bancária ATM emitida em produção. Assim que o cliente pagar, a confirmação chega via webhook e o valor líquido entra direto na conta cadastrada.',
    });
  } catch (error) {
    console.error('[PAGUEI] Falha na chamada MoMenu Referência ATM', { errorName: error instanceof Error ? error.name : 'unknown' });
    res.status(502).json({
      success: false,
      mode: 'production',
      error: 'PAYMENT_GATEWAY_UNREACHABLE',
      message:
        'Não foi possível comunicar com o serviço bancário neste momento. Tente novamente dentro de alguns segundos.',
    });
  }
}

// -----------------------------------------------------------------------------
// 4. GET /api/payments/status
// -----------------------------------------------------------------------------
function readQueryParam(req: ApiRequest, key: string): string {
  if (req.query && req.query[key]) {
    const val = req.query[key];
    return Array.isArray(val) ? String(val[0] ?? '').trim() : String(val).trim();
  }
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      return (parsed.searchParams.get(key) || '').trim();
    } catch {
      return '';
    }
  }
  return '';
}

function isSafeId(value: string): boolean {
  return /^[A-Za-z0-9._-]{2,120}$/.test(value);
}

export async function handlePaymentStatus(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const transactionId = readQueryParam(req, 'transactionId');
  const reference = readQueryParam(req, 'reference');

  if (!transactionId && !reference) {
    res.status(400).json({
      ok: false,
      error: 'MISSING_IDENTIFIER',
      message: 'Indique transactionId ou reference para verificar o estado.',
    });
    return;
  }

  if ((transactionId && !isSafeId(transactionId)) || (reference && !isSafeId(reference))) {
    res.status(400).json({
      ok: false,
      error: 'INVALID_IDENTIFIER',
      message: 'Identificador de transação inválido.',
    });
    return;
  }

  let dbStatus: string | null = null;
  let dbInvoiceUrl: string | undefined;
  let dbReference = reference;
  let dbTransactionId = transactionId;

  try {
    const existing = await findPaymentByReferenceOrProviderId({
      reference: reference || undefined,
      providerTransactionId: transactionId || undefined,
    });
    if (existing) {
      dbStatus = existing.status;
      dbInvoiceUrl = existing.invoiceUrl || undefined;
      dbReference = existing.reference || dbReference;
      dbTransactionId = existing.providerTransactionId || dbTransactionId;
    }
  } catch {
    // Fall through to gateway status check
  }

  if (dbStatus === 'succeeded') {
    res.status(200).json({
      ok: true,
      mode: 'production',
      status: 'paid',
      settlementStatus: 'Liquidado',
      reference: dbReference,
      transactionId: dbTransactionId,
      invoiceUrl: dbInvoiceUrl,
      source: 'webhook_database',
    });
    return;
  }

  const apiKey = getPaymentApiKey();
  const lookupId = dbTransactionId || transactionId;

  if (apiKey && lookupId) {
    try {
      const upstream = await fetch(
        `${PAYMENT_GATEWAY_BASE_URL}/api/payment/status/${encodeURIComponent(lookupId)}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'x-api-key': apiKey,
          },
          signal: AbortSignal.timeout(10000),
        },
      );

      if (upstream.ok) {
        const data = (await upstream.json()) as {
          status?: string;
          paidAt?: string;
          invoiceUrl?: string;
          failureReason?: string;
          paymentMethod?: string;
          amount?: number; data?: { status?: string; invoiceUrl?: string };
        };

        const nested = data?.data && typeof data.data === 'object' ? data.data : {}; const rawStatus = String(data.status || nested.status || 'open').toLowerCase();
        const normalized: 'paid' | 'open' | 'failed' =
          rawStatus === 'paid' || rawStatus === 'confirmed'
            ? 'paid'
            : rawStatus === 'failed' || rawStatus === 'cancelled' || rawStatus === 'expired'
            ? 'failed'
            : 'open';

        if (normalized === 'paid' || normalized === 'failed') {
          await reconcilePaymentFromProviderWebhook({
            reference: dbReference || undefined,
            providerTransactionId: lookupId || undefined,
            status: normalized === 'paid' ? 'succeeded' : 'failed',
            invoiceUrl: typeof (data.invoiceUrl || nested.invoiceUrl) === 'string' ? (data.invoiceUrl || nested.invoiceUrl) : undefined,
          }).catch(() => {});
        }

        res.status(200).json({
          ok: true,
          mode: 'production',
          status: normalized,
          settlementStatus:
            normalized === 'paid' ? 'Liquidado' : normalized === 'failed' ? 'Estornado' : 'Pendente',
          reference: dbReference,
          transactionId: lookupId,
          paidAt: data.paidAt,
          invoiceUrl: data.invoiceUrl || nested.invoiceUrl || dbInvoiceUrl,
          failureReason: data.failureReason,
          source: 'gateway_live',
        });
        return;
      }
    } catch {
      // Return last known status cleanly
    }
  }

  res.status(200).json({
    ok: true,
    mode: 'production',
    status: dbStatus === 'failed' || dbStatus === 'refunded' ? 'failed' : 'open',
    settlementStatus:
      dbStatus === 'failed' || dbStatus === 'refunded' ? 'Estornado' : 'Pendente',
    reference: dbReference,
    transactionId: lookupId,
    invoiceUrl: dbInvoiceUrl,
    source: dbStatus ? 'database' : 'pending',
  });
}
