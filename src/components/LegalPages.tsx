import { ArrowLeft, Cookie, FileText, Shield } from 'lucide-react';

export type LegalPageType = 'privacy' | 'terms' | 'cookies';

interface LegalPagesProps {
  page: LegalPageType;
  contactEmail: string;
  onBackHome: () => void;
  onNavigateLegal: (page: LegalPageType) => void;
  onOpenCookiePrefs: () => void;
}

export function LegalPages({
  page,
  contactEmail,
  onBackHome,
  onNavigateLegal,
  onOpenCookiePrefs,
}: LegalPagesProps) {
  const email = contactEmail || 'suporte@paguei.ao';

  return (
    <div className="min-h-[70vh] max-w-4xl mx-auto px-4 sm:px-6 py-12">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-sm font-semibold text-zinc-700 dark:text-zinc-200 hover:text-[#FF5A1F] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Voltar ao início
        </button>

        <nav aria-label="Documentos legais" className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <button
            type="button"
            onClick={() => onNavigateLegal('privacy')}
            className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
              page === 'privacy'
                ? 'bg-[#0A0A0C] text-white dark:bg-[#FF5A1F]'
                : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
            }`}
          >
            Privacidade
          </button>
          <button
            type="button"
            onClick={() => onNavigateLegal('terms')}
            className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
              page === 'terms'
                ? 'bg-[#0A0A0C] text-white dark:bg-[#FF5A1F]'
                : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
            }`}
          >
            Termos de Uso
          </button>
          <button
            type="button"
            onClick={() => onNavigateLegal('cookies')}
            className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
              page === 'cookies'
                ? 'bg-[#0A0A0C] text-white dark:bg-[#FF5A1F]'
                : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
            }`}
          >
            Cookies
          </button>
        </nav>
      </div>

      {page === 'privacy' && (
        <article className="mt-8 space-y-6 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
          <header className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FF5A1F]/10 text-[#FF5A1F] flex items-center justify-center">
              <Shield className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0A0C] dark:text-white">
                Política de Privacidade
              </h1>
              <p className="text-xs text-zinc-500">Última atualização: 30 de Dezembro de 2026</p>
            </div>
          </header>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0A0A0C] dark:text-white">1. Compromisso e Enquadramento Legal</h2>
            <p>
              O PAGUEI! trata os dados pessoais em conformidade com os princípios da Lei da Protecção de Dados Pessoais de Angola (Lei n.º 22/11) e boas práticas internacionais de privacidade e minimização de dados.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0A0A0C] dark:text-white">2. Dados que Recolhemos</h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>Dados de conta e contacto (nome, e-mail, telefone e nome comercial).</li>
              <li>Dados necessários para validação de comerciante e liquidação bancária (BI, IBAN e contacto Multicaixa Express).</li>
              <li>Registos operacionais e de auditoria para segurança, prevenção de fraude e cumprimento legal.</li>
              <li>Preferências de tema e consentimento de cookies no navegador.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0A0A0C] dark:text-white">3. Segurança e Retenção</h2>
            <p>
              Todas as comunicações utilizam encriptação HTTPS/TLS. Palavras-passe são armazenadas exclusivamente com hash seguro no servidor, nunca em texto simples. Tokens temporários, sessões expiradas e registos efémeros são limpos periodicamente, enquanto registos financeiros e de auditoria seguem obrigações legais de conservação.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0A0A0C] dark:text-white">4. Direitos do Titular</h2>
            <p>
              Pode solicitar acesso, retificação, atualização ou esclarecimentos sobre os seus dados pessoais contactando{' '}
              <a href={`mailto:${email}`} className="font-semibold text-[#D9440D] dark:text-[#7DD3FC] underline">
                {email}
              </a>
              .
            </p>
          </section>
        </article>
      )}

      {page === 'terms' && (
        <article className="mt-8 space-y-6 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
          <header className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FF5A1F]/10 text-[#FF5A1F] flex items-center justify-center">
              <FileText className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0A0C] dark:text-white">
                Termos de Utilização
              </h1>
              <p className="text-xs text-zinc-500">Última atualização: 30 de Dezembro de 2026</p>
            </div>
          </header>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0A0A0C] dark:text-white">1. Objeto do Serviço</h2>
            <p>
              O PAGUEI! disponibiliza ferramentas tecnológicas para criação de cobranças, links de pagamento, checkout embutido, webhooks assinados e API REST para comerciantes em Angola.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0A0A0C] dark:text-white">2. Taxas e Valor Mínimo</h2>
            <p>
              A utilização padrão não tem taxa de adesão nem mensalidade. Aplica-se uma taxa única de 4% por transação aprovada (salvo acordo comercial específico registado no painel) e um valor mínimo obrigatório de <strong>2.500 Kz</strong> por cobrança ou checkout.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0A0A0C] dark:text-white">3. Segurança da Conta e Uso Aceitável</h2>
            <p>
              Cada comerciante é responsável pela confidencialidade das suas credenciais, chaves de API e segredos de webhook. É proibido utilizar a plataforma para atividades ilícitas, fraude financeira ou recolha abusiva de dados de terceiros.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0A0A0C] dark:text-white">4. Contacto e Suporte</h2>
            <p>
              Dúvidas sobre estes termos podem ser enviadas para{' '}
              <a href={`mailto:${email}`} className="font-semibold text-[#D9440D] dark:text-[#7DD3FC] underline">
                {email}
              </a>
              .
            </p>
          </section>
        </article>
      )}

      {page === 'cookies' && (
        <article className="mt-8 space-y-6 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
          <header className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FF5A1F]/10 text-[#FF5A1F] flex items-center justify-center">
              <Cookie className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0A0C] dark:text-white">
                Política de Cookies
              </h1>
              <p className="text-xs text-zinc-500">Última atualização: 30 de Dezembro de 2026</p>
            </div>
          </header>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0A0A0C] dark:text-white">1. Categorias Utilizadas</h2>
            <ul className="list-disc pl-5 space-y-1">
              <li><strong>Essenciais (sempre ativos):</strong> cookies HttpOnly de sessão e segurança CSRF, mais preferência de tema (claro/escuro) e registo do seu consentimento.</li>
              <li><strong>Analítica (opcional):</strong> só é carregada após consentimento explícito e sem envio de e-mail, telefone, IBAN ou outros dados pessoais.</li>
              <li><strong>Marketing (opcional):</strong> só é carregada após consentimento explícito.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-[#0A0A0C] dark:text-white">2. Alterar Preferências</h2>
            <p>
              Pode rever ou revogar o seu consentimento a qualquer momento através do botão abaixo ou no rodapé do site.
            </p>
            <button
              type="button"
              onClick={onOpenCookiePrefs}
              className="px-4 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e14d17] text-white text-xs font-semibold cursor-pointer"
            >
              Gerir preferências de cookies
            </button>
          </section>
        </article>
      )}
    </div>
  );
}
