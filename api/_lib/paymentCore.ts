import { getEnvConfig } from '../../src/server/config/env.ts';
import { appendPlatformSystemLog } from '../../src/server/services/platformDataService.ts';

/** Resolves a provider-specific webhook secret without exposing it to the client. */
export function getWebhookSecretForProvider(providerCode: string): string {
  const config = getEnvConfig();
  if (providerCode === 'izi_pay') return config.iziPayWebhookSecret;
  if (providerCode === 'custom_http') return config.paymentProviderWebhookSecret;
  return '';
}

export function getWebhookSecret(): string {
  return getWebhookSecretForProvider(getEnvConfig().paymentProviderCode);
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
