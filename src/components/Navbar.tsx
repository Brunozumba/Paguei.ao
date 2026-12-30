import { ArrowRight, LayoutDashboard } from 'lucide-react';
import type { SiteContentConfig } from '../types/paguei';
import { Cta3DButton } from './Cta3DButton';

interface NavbarProps {
  isAuthenticated: boolean;
  businessName?: string;
  content: SiteContentConfig;
  isDocsActive?: boolean;
  onGoHome: () => void;
  onNavigate: (sectionId: string) => void;
  onOpenDocs: () => void;
  onOpenDevelopers?: () => void;
  onOpenActivation: () => void;
  onOpenLogin: () => void;
  onOpenWorkspace: () => void;
}

export function Navbar({
  isAuthenticated,
  businessName,
  content,
  isDocsActive = false,
  onGoHome,
  onNavigate,
  onOpenDocs,
  onOpenDevelopers,
  onOpenActivation,
  onOpenLogin,
  onOpenWorkspace,
}: NavbarProps) {
  const brandBase = content.brandName.replace(/!+$/, '');
  const hasBang = content.brandName.endsWith('!');

  return (
    <header className="sticky top-0 z-40 bg-white/90 dark:bg-[#0A0A0C]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-zinc-800 transition-colors">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        <a
          href="#topo"
          onClick={(e) => {
            e.preventDefault();
            onGoHome();
          }}
          aria-label={`Ir para a página inicial ${content.brandName}`}
          className="font-display text-xl font-extrabold tracking-tight text-[#0A0A0C] dark:text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF5A1F]"
        >
          {brandBase}
          {hasBang && <span className="text-[#FF5A1F]">!</span>}
        </a>

        <nav
          aria-label="Navegação principal"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600 dark:text-zinc-300"
        >
          <a
            href="#como-funciona"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('como-funciona');
            }}
            className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-1"
          >
            {content.navHowItWorks}
          </a>
          <a
            href="#canais"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('canais');
            }}
            className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-1"
          >
            {content.navChannels}
          </a>
          <a
            href="#taxa"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('taxa');
            }}
            className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-1"
          >
            {content.navFee}
          </a>
          <button
            type="button"
            onClick={onOpenDocs}
            aria-current={isDocsActive ? 'page' : undefined}
            className={`hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer ${
              isDocsActive ? 'text-[#D9440D] dark:text-[#FF5A1F] font-bold underline' : ''
            }`}
          >
            Guia de Uso
          </button>
          {onOpenDevelopers && (
            <button
              type="button"
              onClick={onOpenDevelopers}
              className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer font-semibold text-[#FF5A1F]"
            >
              Developers &amp; API
            </button>
          )}
          {!isAuthenticated && (
            <button
              type="button"
              onClick={onOpenLogin}
              className="hover:text-[#0A0A0C] dark:hover:text-[#7DD3FC] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer"
            >
              Entrar
            </button>
          )}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenDocs}
            className={`md:hidden text-xs font-bold whitespace-nowrap shrink-0 py-1.5 cursor-pointer ${
              isDocsActive
                ? 'text-[#FF5A1F] underline underline-offset-4'
                : 'text-zinc-600 dark:text-zinc-300 hover:text-[#FF5A1F]'
            }`}
          >
            Guia
          </button>

          {isAuthenticated ? (
            <Cta3DButton size="md" variant="primary" onClick={onOpenWorkspace}>
              <LayoutDashboard className="w-4 h-4" aria-hidden="true" />
              <span className="truncate max-w-[140px]">
                {businessName ? `Painel · ${businessName}` : 'Meu Painel'}
              </span>
            </Cta3DButton>
          ) : (
            <Cta3DButton size="md" variant="primary" onClick={onOpenActivation}>
              <span>Começar grátis</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Cta3DButton>
          )}
        </div>
      </div>
    </header>
  );
}
