import { Moon, Sun } from 'lucide-react';
import type { SiteContentConfig } from '../types/paguei';
import { formatFeePercentLabel } from '../utils/formatters';
import { PWAInstallButton } from './PWAInstallButton';
import type { LegalPageType } from './LegalPages';

interface FooterProps {
  isDark: boolean;
  feePercent: number;
  content: SiteContentConfig;
  onToggleTheme: () => void;
  onNavigate: (sectionId: string) => void;
  onOpenDocs: () => void;
  onOpenLogin: () => void;
  onOpenAdminLogin: () => void;
  onOpenLegal?: (page: LegalPageType) => void;
  onOpenCookiePrefs?: () => void;
}

export function Footer({
  isDark,
  feePercent,
  content,
  onToggleTheme,
  onNavigate,
  onOpenDocs,
  onOpenLogin,
  onOpenAdminLogin,
  onOpenLegal,
  onOpenCookiePrefs,
}: FooterProps) {
  const feeLabel = formatFeePercentLabel(feePercent);
  const brandBase = content.brandName.replace(/!+$/, '');
  const hasBang = content.brandName.endsWith('!');

  return (
    <footer className="bg-white dark:bg-[#0A0A0C] transition-colors">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-8 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <a
              href="#topo"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('topo');
              }}
              aria-label={`Ir para a página inicial ${content.brandName}`}
              className="font-display text-xl font-extrabold tracking-tight text-[#0A0A0C] dark:text-white hover:opacity-85 transition-opacity inline-block"
            >
              {brandBase}
              {hasBang && <span className="text-[#FF5A1F]">!</span>}
            </a>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {content.footerTagline}
            </p>
            <p className="text-[11px] text-zinc-400 dark:text-zinc-500 mt-1.5">
              {content.contactEmail} · {content.contactPhone} · {content.contactAddress}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <nav
              aria-label="Links do rodapé"
              className="flex flex-wrap items-center gap-5 text-sm text-zinc-600 dark:text-zinc-300"
            >
              <a
                href="#como-funciona"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('como-funciona');
                }}
                className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] transition-colors whitespace-nowrap"
              >
                {content.navHowItWorks}
              </a>
              <a
                href="#canais"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('canais');
                }}
                className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] transition-colors whitespace-nowrap"
              >
                {content.navChannels}
              </a>
              <a
                href="#taxa"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('taxa');
                }}
                className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] transition-colors whitespace-nowrap"
              >
                {content.navFee}
              </a>
              <button
                type="button"
                onClick={onOpenDocs}
                className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] font-semibold text-[#D9440D] dark:text-[#FF5A1F] transition-colors cursor-pointer whitespace-nowrap"
              >
                Guia de Uso
              </button>
              <button
                type="button"
                onClick={onOpenLogin}
                className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Login Comerciante
              </button>
            </nav>

            <div className="flex items-center gap-2.5">
              <PWAInstallButton />
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDark ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#F0F9FF] dark:bg-[#14161D] border border-[#BAE6FD] dark:border-zinc-700 text-xs font-semibold text-[#0A0A0C] dark:text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {isDark ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
                    <span>Claro</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-[#0A0A0C]" aria-hidden="true" />
                    <span>Escuro</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-zinc-500 dark:text-zinc-400">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span>{content.footerCopyright}</span>
            {onOpenLegal && (
              <nav aria-label="Links legais" className="flex flex-wrap items-center gap-3">
                <a
                  href="/privacidade"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenLegal('privacy');
                  }}
                  className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] transition-colors"
                >
                  Privacidade
                </a>
                <a
                  href="/termos"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenLegal('terms');
                  }}
                  className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] transition-colors"
                >
                  Termos
                </a>
                <a
                  href="/cookies"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenLegal('cookies');
                  }}
                  className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] transition-colors"
                >
                  Cookies
                </a>
              </nav>
            )}
            {onOpenCookiePrefs && (
              <button
                type="button"
                onClick={onOpenCookiePrefs}
                className="underline hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] transition-colors cursor-pointer"
              >
                Gerir Cookies
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span>Taxa única {feeLabel} · Zero mensalidades · Suporte 24h</span>

            <button
              type="button"
              onClick={onOpenAdminLogin}
              aria-label="Acesso ao painel administrativo"
              title="Painel Admin"
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center opacity-45 hover:opacity-100 hover:bg-zinc-100 dark:hover:bg-[#14161D] transition-all cursor-pointer focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5A1F] shrink-0"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 32 32"
                fill="none"
                aria-hidden="true"
              >
                <rect width="32" height="32" rx="8" className="fill-[#0A0A0C] dark:fill-[#1A1C24]" />
                <rect
                  x="1.5"
                  y="1.5"
                  width="29"
                  height="29"
                  rx="6.5"
                  stroke="#7DD3FC"
                  strokeOpacity="0.45"
                  strokeWidth="1.2"
                />
                <path
                  d="M9.5 22.5V9.5H15.8C18.7 9.5 20.8 11.4 20.8 14.1C20.8 16.8 18.7 18.7 15.8 18.7H12.9V22.5H9.5ZM12.9 15.8H15.5C16.7 15.8 17.5 15.1 17.5 14.1C17.5 13.1 16.7 12.4 15.5 12.4H12.9V15.8Z"
                  fill="#FFFFFF"
                />
                <rect x="22.3" y="9.5" width="2.7" height="8.8" rx="1.35" fill="#FF5A1F" />
                <circle cx="23.65" cy="21.1" r="1.5" fill="#7DD3FC" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
