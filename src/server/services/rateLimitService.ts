import { ApiError } from '../lib/http.ts';
import { recordAuditLog } from './auditService.ts';

interface RateLimitEntry {
  count: number;
  windowStartMs: number;
  blockedUntilMs?: number;
}

const globalForRateLimit = globalThis as typeof globalThis & {
  __pagueiRateLimits?: Map<string, RateLimitEntry>;
};

function getRateLimitStore(): Map<string, RateLimitEntry> {
  if (!globalForRateLimit.__pagueiRateLimits) {
    globalForRateLimit.__pagueiRateLimits = new Map<string, RateLimitEntry>();
  }
  return globalForRateLimit.__pagueiRateLimits;
}

export interface RateLimitPolicy {
  scopeKey: string;
  maxRequests: number;
  windowMs: number;
  abuseMultiplier?: number;
  ipAddress?: string;
}

const MAX_RATE_LIMIT_ENTRIES_BEFORE_PRUNE = 2000;
const MAX_RATE_LIMIT_ENTRIES_HARD_CAP = 5000;

export function pruneRateLimitStore(now = Date.now(), defaultWindowMs = 60_000): number {
  const store = getRateLimitStore();
  let removed = 0;
  for (const [key, entry] of store.entries()) {
    const isBlocked = Boolean(entry.blockedUntilMs && entry.blockedUntilMs > now);
    const isExpired = now - entry.windowStartMs >= defaultWindowMs * 10;
    if (!isBlocked && isExpired) {
      store.delete(key);
      removed += 1;
    }
  }
  while (store.size > MAX_RATE_LIMIT_ENTRIES_HARD_CAP) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
    removed += 1;
  }
  return removed;
}

export function checkRateLimit(policy: RateLimitPolicy): {
  allowed: boolean;
  remaining: number;
  resetAtMs: number;
} {
  const now = Date.now();
  const store = getRateLimitStore();
  if (store.size > MAX_RATE_LIMIT_ENTRIES_BEFORE_PRUNE) {
    pruneRateLimitStore(now, policy.windowMs);
  }
  const existing = store.get(policy.scopeKey);

  if (existing?.blockedUntilMs && existing.blockedUntilMs > now) {
    return { allowed: false, remaining: 0, resetAtMs: existing.blockedUntilMs };
  }

  if (!existing || now - existing.windowStartMs >= policy.windowMs) {
    store.set(policy.scopeKey, { count: 1, windowStartMs: now });
    return {
      allowed: true,
      remaining: Math.max(0, policy.maxRequests - 1),
      resetAtMs: now + policy.windowMs,
    };
  }

  existing.count += 1;
  const abuseThreshold = policy.maxRequests * (policy.abuseMultiplier ?? 3);
  if (existing.count >= abuseThreshold) {
    existing.blockedUntilMs = now + policy.windowMs * 5;
    void recordAuditLog({
      action: 'security.rate_limit_abuse_blocked',
      resourceType: 'rate_limit',
      resourceId: policy.scopeKey,
      level: 'security',
      ipAddress: policy.ipAddress,
      metadata: { count: existing.count, maxRequests: policy.maxRequests },
    });
  }

  if (existing.count > policy.maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetAtMs: existing.blockedUntilMs ?? existing.windowStartMs + policy.windowMs,
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, policy.maxRequests - existing.count),
    resetAtMs: existing.windowStartMs + policy.windowMs,
  };
}

export function enforceRateLimit(policy: RateLimitPolicy): void {
  const result = checkRateLimit(policy);
  if (!result.allowed) {
    const retryAfterSec = Math.max(1, Math.ceil((result.resetAtMs - Date.now()) / 1000));
    throw new ApiError(
      429,
      'RATE_LIMIT_EXCEEDED',
      `Demasiados pedidos. Tente novamente dentro de ${retryAfterSec} segundos.`,
      { retryAfterSec },
    );
  }
}
