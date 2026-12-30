import { useEffect, useState } from 'react';
import { Cookie, ShieldCheck, X } from 'lucide-react';
import {
  applyConsentScripts,
  readStoredConsent,
  saveConsent,
  type CookieConsentState,
} from '../utils/consentAnalytics';

interface CookieConsentBannerProps {
  externalOpen?: boolean;
  onCloseExternal?: () => void;
  onOpenCookiePolicy?: () => void;
}

export function CookieConsentBanner({
  externalOpen = false,
  onCloseExternal,
  onOpenCookiePolicy,
}: CookieConsentBannerProps) {
  const [stored, setStored] = useState<CookieConsentState | null>(null);
  const [ready, setReady] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [marketingEnabled, setMarketingEnabled] = useState(false);

  useEffect(() => {
    const existing = readStoredConsent();
    setStored(existing);
    if (existing) {
      setAnalyticsEnabled(existing.analytics);
      setMarketingEnabled(existing.marketing);
      applyConsentScripts(existing);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (externalOpen) {
      const current = readStoredConsent();
      setAnalyticsEnabled(current?.analytics ?? false);
      setMarketingEnabled(current?.marketing ?? false);
      setPrefsOpen(true);
    }
  }, [externalOpen]);

  const handleClosePrefs = () => {
    setPrefsOpen(false);
    onCloseExternal?.();
  };

  const handleSave = (choices: { analytics: boolean; marketing: boolean }) => {
    const next = saveConsent(choices);
    setStored(next);
    setAnalyticsEnabled(next.analytics);
    setMarketingEnabled(next.marketing);
    handleClosePrefs();
  };

  if (!ready) return null;

  const showBanner = !stored && !prefsOpen;

  return (
    <>
      {showBanner && (
        <div
          role="region"
          aria-label="Consentimento de cookies"
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-50 rounded-2xl bg-[#0D1017] text-white border border-zinc-700/80 shadow-2xl p-4 sm:p-5"
        >
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#FF5A1F]/15 text-[#FF5A1F] flex items-center justify-center shrink-0">
              <Cookie className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold text-white">Privacidade e Cookies</h2>
              <p className="text-xs text-zinc-300 mt-1 leading-relaxed">
                Usamos cookies essenciais para segurança e sessão. Cookies de analítica e marketing só são ativados se aceitar.
                {onOpenCookiePolicy && (
                  <>
                    {' '}
                    <button
                      type="button"
                      onClick={onOpenCookiePolicy}
                      className="underline text-[#7DD3FC] hover:text-white cursor-pointer"
                    >
                      Saber mais
                    </button>
                  </>
                )}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleSave({ analytics: true, marketing: true })}
                  className="px-3.5 py-2 rounded-lg bg-[#FF5A1F] hover:bg-[#e14d17] text-white text-xs font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7DD3FC]"
                >
                  Aceitar todos
                </button>
                <button
                  type="button"
                  onClick={() => handleSave({ analytics: false, marketing: false })}
                  className="px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7DD3FC]"
                >
                  Recusar opcionais
                </button>
                <button
                  type="button"
                  onClick={() => setPrefsOpen(true)}
                  className="px-3 py-2 rounded-lg border border-zinc-700 hover:border-zinc-500 text-zinc-200 text-xs font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7DD3FC]"
                >
                  Personalizar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {prefsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cookie-prefs-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#11131A] text-[#0A0A0C] dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800 shadow-2xl p-6">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#FF5A1F]" aria-hidden="true" />
                <h2 id="cookie-prefs-title" className="text-base font-bold">
                  Preferências de Privacidade e Cookies
                </h2>
              </div>
              <button
                type="button"
                onClick={handleClosePrefs}
                aria-label="Fechar preferências de cookies"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="py-4 space-y-4 text-xs">
              <div className="flex items-start justify-between gap-4 p-3 rounded-xl bg-zinc-50 dark:bg-[#181B24]">
                <div>
                  <p className="font-semibold text-sm">Essenciais</p>
                  <p className="text-zinc-600 dark:text-zinc-400 mt-0.5">
                    Necessários para autenticação, segurança CSRF, preferência de tema e funcionamento do checkout.
                  </p>
                </div>
                <span className="shrink-0 font-semibold text-emerald-700 dark:text-emerald-400">
                  Sempre ativos
                </span>
              </div>

              <label className="flex items-start justify-between gap-4 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                <div>
                  <span className="font-semibold text-sm block">Analítica e Desempenho</span>
                  <span className="text-zinc-600 dark:text-zinc-400 mt-0.5 block">
                    Ajuda-nos a perceber que páginas são úteis sem enviar dados pessoais (emails, telefones ou IBAN).
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={analyticsEnabled}
                  onChange={(e) => setAnalyticsEnabled(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-[#FF5A1F] cursor-pointer"
                />
              </label>

              <label className="flex items-start justify-between gap-4 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                <div>
                  <span className="font-semibold text-sm block">Marketing e Atribuição</span>
                  <span className="text-zinc-600 dark:text-zinc-400 mt-0.5 block">
                    Permite medir campanhas apenas após consentimento explícito.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={marketingEnabled}
                  onChange={(e) => setMarketingEnabled(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-[#FF5A1F] cursor-pointer"
                />
              </label>
            </div>

            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => handleSave({ analytics: false, marketing: false })}
                className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                Recusar opcionais
              </button>
              <button
                type="button"
                onClick={() =>
                  handleSave({ analytics: analyticsEnabled, marketing: marketingEnabled })
                }
                className="px-4 py-2 rounded-lg bg-[#FF5A1F] hover:bg-[#e14d17] text-white text-xs font-semibold cursor-pointer"
              >
                Guardar preferências
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
