import { getEnvConfig } from '../../src/server/config/env.ts';
import { appendPlatformSystemLog } from '../../src/server/services/platformDataService.ts';

/** Resolves only the active provider's server-side webhook secret. */
export function getWebhookSecret(): string {
  const config = getEnvConfig();
  return config.paymentProviderCode === 'izi_pay'
    ? config.iziPayWebhookSecret
    : config.paymentProviderWebhookSecret;
}

/** Logging is best-effort and must never interrupt payment/webhook processing. */
export async function appendServerSystemLog(
  level: 'info' | 'warning' | 'error' | 'security',
  source: 'gateway' | 'webhook' | 'api' | 'system',
  message: string,
  detail?: string,
): Promise<void> {
  try {
    await appendPlatformSystemLog({
      level,
      source,
      message: message.slice(0, 240),
      detail: detail ? detail.slice(0, 400) : undefined,
    });
  } catch {
    // Non-fatal logging.
  }
}
