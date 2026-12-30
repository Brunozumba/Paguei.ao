/**
 * Consent-gated Analytics & Marketing loader for PAGUEI!.
 * Guarantees:
 * - Zero third-party analytics/marketing scripts load before explicit consent.
 * - Strict PII scrubbing on every tracked event payload.
 * - Full persistence of consent version, timestamp, and category choices in localStorage.
 */

export const CONSENT_STORAGE_KEY = 'paguei_cookie_consent_v1';
export const CONSENT_POLICY_VERSION = '2026-12-30';

export interface CookieConsentState {
  version: string;
  updatedAt: string;
  essential: true;
  analytics: boolean;
  marketing: boolean;
}

const PII_KEY_PATTERN = /(email|mail|phone|tel|telefone|iban|bi|nif|password|senha|token|secret|cpf|card|cvv|holder|address|nome|name)/i;

let analyticsBooted = false;
let marketingBooted = false;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
  }
}

export function readStoredConsent(): CookieConsentState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookieConsentState>;
    if (
      parsed &&
      parsed.version === CONSENT_POLICY_VERSION &&
      typeof parsed.analytics === 'boolean' &&
      typeof parsed.marketing === 'boolean' &&
      typeof parsed.updatedAt === 'string'
    ) {
      return {
        version: parsed.version,
        updatedAt: parsed.updatedAt,
        essential: true,
        analytics: parsed.analytics,
        marketing: parsed.marketing,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveConsent(choices: { analytics: boolean; marketing: boolean }): CookieConsentState {
  const next: CookieConsentState = {
    version: CONSENT_POLICY_VERSION,
    updatedAt: new Date().toISOString(),
    essential: true,
    analytics: Boolean(choices.analytics),
    marketing: Boolean(choices.marketing),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    applyConsentScripts(next);
  }
  return next;
}

function appendExternalScript(id: string, src: string): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(id)) return;
  const script = document.createElement('script');
  script.id = id;
  script.async = true;
  script.src = src;
  script.crossOrigin = 'anonymous';
  document.head.appendChild(script);
}

/**
 * Loads optional GA4, GTM, or Meta Pixel scripts strictly when matching env vars
 * are configured AND the visitor explicitly granted consent.
 */
export function applyConsentScripts(consent: CookieConsentState): void {
  if (typeof window === 'undefined') return;

  const gaId = String(import.meta.env.VITE_GA_MEASUREMENT_ID || '').trim();
  const gtmId = String(import.meta.env.VITE_GTM_ID || '').trim();
  const metaPixelId = String(import.meta.env.VITE_META_PIXEL_ID || '').trim();

  if (consent.analytics && !analyticsBooted) {
    window.dataLayer = window.dataLayer || [];
    if (!window.gtag) {
      window.gtag = function gtag(...args: unknown[]) {
        window.dataLayer?.push(args);
      };
    }
    window.gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: consent.marketing ? 'granted' : 'denied',
      ad_user_data: consent.marketing ? 'granted' : 'denied',
      ad_personalization: consent.marketing ? 'granted' : 'denied',
    });

    if (gaId && /^G-[A-Z0-9]+$/i.test(gaId)) {
      appendExternalScript('paguei-ga4-sdk', `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`);
      window.gtag('js', new Date());
      window.gtag('config', gaId, { anonymize_ip: true, send_page_view: true });
      analyticsBooted = true;
    }

    if (gtmId && /^GTM-[A-Z0-9]+$/i.test(gtmId)) {
      window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      appendExternalScript('paguei-gtm-sdk', `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`);
      analyticsBooted = true;
    }
  } else if (window.gtag) {
    window.gtag('consent', 'update', {
      analytics_storage: consent.analytics ? 'granted' : 'denied',
      ad_storage: consent.marketing ? 'granted' : 'denied',
      ad_user_data: consent.marketing ? 'granted' : 'denied',
      ad_personalization: consent.marketing ? 'granted' : 'denied',
    });
  }

  if (consent.marketing && !marketingBooted && metaPixelId && /^\d{8,20}$/.test(metaPixelId)) {
    appendExternalScript('paguei-meta-pixel', 'https://connect.facebook.net/en_US/fbevents.js');
    marketingBooted = true;
  }
}

/** Strips potential PII keys before dispatching any analytics event. */
export function scrubEventParams(params: Record<string, unknown> = {}): Record<string, string | number | boolean> {
  const clean: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (PII_KEY_PATTERN.test(key)) continue;
    if (typeof value === 'string') {
      if (value.includes('@')) continue; // skip email-like strings
      clean[key] = value.slice(0, 120);
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      clean[key] = value;
    } else if (typeof value === 'boolean') {
      clean[key] = value;
    }
  }
  return clean;
}

export function trackConsentEvent(eventName: string, params: Record<string, unknown> = {}): void {
  const consent = readStoredConsent();
  if (!consent?.analytics) return;
  const safeName = eventName.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 48);
  const safeParams = scrubEventParams(params);
  if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
    window.gtag('event', safeName, safeParams);
  }
}
