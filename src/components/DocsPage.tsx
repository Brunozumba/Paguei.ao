import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  CreditCard,
  Globe,
  HelpCircle,
  Link2,
  Search,
  Smartphone,
  Zap,
} from 'lucide-react';
import { computeSplitAmounts } from '../services/paymentGateway';
import type { SiteContentConfig } from '../types/paguei';
import { formatFeePercentLabel, formatKwanza } from '../utils/formatters';
import { Cta3DButton } from './Cta3DButton';

interface DocsPageProps {
  feePercent: number;
  content: SiteContentConfig;
  isAuthenticated: boolean;
  onBackHome: () => void;
  onOpenActivation: () => void;
  onOpenWorkspace: () => void;
}

type GuideSectionId =
  | 'comecar'
  | 'bancos'
  | 'links-qr'
  | 'pagar'
  | 'loja-online'
  | 'perguntas';

const GUIDE_SECTIONS: {
  id: GuideSectionId;
  title: string;
  shortTitle: string;
  keywords: string;
  icon: typeof BookOpen;
}[] = [
  {
    id: 'comecar',
    title: 'Começar em 2 Minutos',
    shortTitle: 'Começar',
    keywords: 'criar conta bi iban multicaixa express angola inicio gratis',
    icon: Zap,
  },
  {
    id: 'bancos',
    title: 'Receber no Seu Banco (Taxa 4%)',
    shortTitle: 'Bancos & Taxa',
    keywords: 'iban bai bfa bic atlantico standard bank sol taxa calculadora',
    icon: Building2,
  },
  {
    id: 'links-qr',
    title: 'Links de Pagamento Rápidos',
    shortTitle: 'Links & Páginas',
    keywords: 'link whatsapp instagram banner imagem cobrar pagina subdominio',
    icon: Link2,
  },
  {
    id: 'pagar',
    title: 'Multicaixa Express & Referência ATM',
    shortTitle: 'Express & ATM',
    keywords: 'multicaixa express telemovel referencia bancaria entidade caixa atm',
    icon: CreditCard,
  },
  {
    id: 'loja-online',
    title: 'Usar no Seu Site ou Loja Online',
    shortTitle: 'Lojas Online',
    keywords: 'site loja online botao pagamento taxa extra clientes',
    icon: Globe,
  },
  {
    id: 'perguntas',
    title: 'Perguntas Frequentes & Ajuda 24h',
    shortTitle: 'Dúvidas & Ajuda',
    keywords: 'duvidas empresa aberta mensalidade tempo banco suporte whatsapp',
    icon: HelpCircle,
  },
];

export function DocsPage({
  feePercent,
  content,
  isAuthenticated,
  onBackHome,
  onOpenActivation,
  onOpenWorkspace,
}: DocsPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSection, setActiveSection] = useState<GuideSectionId>('comecar');

  // Simple Kwanzas calculator
  const [simAmount, setSimAmount] = useState(50000);
  const [simCustomFee, setSimCustomFee] = useState(0);
  const [simFeePayer, setSimFeePayer] = useState<'customer' | 'merchant'>('customer');

  const feeLabel = formatFeePercentLabel(feePercent);
  const netPctLabel = formatFeePercentLabel(Math.max(0, 100 - feePercent));

  const splitSim = useMemo(
    () => computeSplitAmounts(simAmount, feePercent, simCustomFee, simFeePayer),
    [simAmount, feePercent, simCustomFee, simFeePayer],
  );

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return GUIDE_SECTIONS;
    return GUIDE_SECTIONS.filter(
      (s) => s.title.toLowerCase().includes(q) || s.keywords.toLowerCase().includes(q),
    );
  }, [searchQuery]);

  const jumpTo = (id: GuideSectionId) => {
    setActiveSection(id);
    const el = document.getElementById(`guia-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="bg-white dark:bg-[#0A0A0C] text-[#0A0A0C] dark:text-zinc-100 transition-colors">
      {/* Header Band */}
      <section className="border-b border-zinc-200 dark:border-zinc-800 bg-[#F0F9FF] dark:bg-[#0E1015]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-12">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-2 text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-[#FF5A1F] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Voltar à página inicial</span>
            </button>

            <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span>Guia Fácil</span>
              <span aria-hidden="true">·</span>
              <span>Angola (Kwanzas)</span>
              <span aria-hidden="true">·</span>
              <span>Taxa única {feeLabel}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
            <div className="lg:col-span-8 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#D9440D] dark:text-[#FF5A1F]">
                <BookOpen className="w-4 h-4" aria-hidden="true" />
                <span>Guia Passo a Passo · {content.brandName}</span>
              </div>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-[#0A0A0C] dark:text-white leading-[1.08] [text-wrap:balance]">
                Como receber pagamentos online em Angola, explicado de forma simples.
              </h1>
              <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 max-w-2xl leading-relaxed">
                Não precisa saber nada de informática nem abrir conta empresarial. Veja em poucos minutos como ativar a sua conta, criar links de pagamento e receber diretamente no seu banco.
              </p>
            </div>

            <div className="lg:col-span-4 flex flex-col sm:flex-row lg:flex-col gap-2.5 lg:items-end">
              <Cta3DButton
                variant="primary"
                size="md"
                onClick={isAuthenticated ? onOpenWorkspace : onOpenActivation}
                className="w-full sm:w-auto"
              >
                <span>{isAuthenticated ? 'Abrir Meu Painel' : 'Criar Conta Grátis'}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Cta3DButton>
              <div className="relative w-full lg:max-w-[300px]">
                <Search
                  className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Procurar uma dúvida..."
                  aria-label="Procurar no guia de uso"
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 text-xs bg-white dark:bg-[#14161D] border border-zinc-300 dark:border-zinc-700 rounded-xl focus:outline-none focus:border-[#FF5A1F]"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-Column Guide Body */}
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Sticky Left Index */}
        <aside
          aria-label="Índice do guia"
          className="lg:col-span-3 lg:sticky lg:top-20 space-y-4"
        >
          <div className="p-4 rounded-2xl bg-[#F0F9FF] dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-1">
            <div className="px-2 pb-2 mb-2 border-b border-zinc-200 dark:border-zinc-800 text-xs font-bold text-zinc-500 dark:text-zinc-400">
              Tópicos ({filteredSections.length})
            </div>

            {filteredSections.length === 0 ? (
              <p className="text-xs text-zinc-500 px-2 py-3">
                Nenhum tópico encontrado para &ldquo;{searchQuery}&rdquo;.
              </p>
            ) : (
              filteredSections.map((sec) => {
                const Icon = sec.icon;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => jumpTo(sec.id)}
                    className={`w-full min-h-[38px] px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C]'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-[#0A0A0C]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{sec.shortTitle}</span>
                  </button>
                );
              })
            )}
          </div>

          <div className="p-4 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white space-y-2 text-xs">
            <div className="font-display font-extrabold text-[#7DD3FC]">Resumo Rápido</div>
            <div className="space-y-1 text-[11px] text-zinc-300">
              <div>Moeda: Kwanza (Kz)</div>
              <div>Mensalidade: 0 Kz (Grátis)</div>
              <div>Taxa por venda: {feeLabel}</div>
              <div>Seu ganho: {netPctLabel} no seu banco</div>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <div className="lg:col-span-9 space-y-12 min-w-0">
          {/* 01. COMEÇAR */}
          <section id="guia-comecar" className="scroll-mt-24 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-[#D9440D] dark:text-[#FF5A1F]">01. Primeiros Passos</p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0A0C] dark:text-white">
                Começar em 2 Minutos
              </h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                Qualquer pessoa em Angola — seja vendedor no WhatsApp, prestador de serviços ou dono de loja — pode começar a receber pagamentos hoje mesmo, sem ir ao banco.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  step: 'Passo 1',
                  title: 'Crie a sua conta grátis',
                  desc: 'Clique em "Começar grátis", escreva o seu e-mail e crie uma palavra-passe.',
                },
                {
                  step: 'Passo 2',
                  title: 'Coloque o seu BI e IBAN',
                  desc: 'No painel, vá a "Minha Conta & Banco" e adicione o seu BI, banco, IBAN e número Multicaixa Express.',
                },
                {
                  step: 'Passo 3',
                  title: 'Comece a cobrar na hora',
                  desc: `Crie um link de pagamento ou cobre diretamente no Express. Receba ${netPctLabel} no seu banco.`,
                },
              ].map((card) => (
                <div
                  key={card.step}
                  className="p-5 rounded-2xl bg-[#F0F9FF] dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-2"
                >
                  <div className="text-xs font-extrabold text-[#D9440D] dark:text-[#FF5A1F]">
                    {card.step}
                  </div>
                  <h3 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
                    {card.title}
                  </h3>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {card.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <hr className="border-zinc-200 dark:border-zinc-800" />

          {/* 02. BANCOS & CALCULADORA */}
          <section id="guia-bancos" className="scroll-mt-24 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-[#0284C7] dark:text-[#7DD3FC]">
                02. Dinheiro no Seu Banco
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0A0C] dark:text-white">
                Todos os Bancos de Angola · Taxa Única de {feeLabel}
              </h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                O dinheiro das suas vendas cai diretamente na sua conta do BAI, BFA, BIC, Millennium Atlântico, Standard Bank, Banco Sol, BNI, Banco Keve ou BPC. Só paga {feeLabel} quando vender.
              </p>
            </div>

            <div className="p-5 sm:p-6 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-extrabold text-white">
                  Calculadora: Veja Quanto Cai na Sua Conta
                </h3>
                <span className="text-xs text-[#7DD3FC]">Simples e transparente</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="doc-sim-amt" className="block text-xs text-zinc-400 mb-1.5">
                    Valor da venda (Kz · Mín. 2.500 Kz)
                  </label>
                  <input
                    id="doc-sim-amt"
                    type="number"
                    min={2500}
                    step={500}
                    value={simAmount}
                    onChange={(e) => setSimAmount(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#14161D] border border-zinc-700 font-mono text-sm font-bold text-white"
                  />
                </div>
                <div>
                  <label htmlFor="doc-sim-fee" className="block text-xs text-zinc-400 mb-1.5">
                    Taxa extra opcional sua (%)
                  </label>
                  <input
                    id="doc-sim-fee"
                    type="number"
                    min={0}
                    max={25}
                    step={0.5}
                    value={simCustomFee}
                    onChange={(e) =>
                      setSimCustomFee(Math.min(25, Math.max(0, Number(e.target.value) || 0)))
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#14161D] border border-zinc-700 font-mono text-sm font-bold text-[#7DD3FC]"
                  />
                </div>
                <div>
                  <label htmlFor="doc-sim-payer" className="block text-xs text-zinc-400 mb-1.5">
                    Quem paga a taxa extra?
                  </label>
                  <select
                    id="doc-sim-payer"
                    value={simFeePayer}
                    onChange={(e) => setSimFeePayer(e.target.value as 'customer' | 'merchant')}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#14161D] border border-zinc-700 text-xs font-bold text-white"
                  >
                    <option value="customer">Cliente paga no total</option>
                    <option value="merchant">Incluída no preço</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-800">
                <div className="p-3.5 rounded-xl bg-[#14161D] border border-zinc-800">
                  <div className="text-[11px] text-zinc-400">Cliente paga</div>
                  <div className="font-mono text-lg font-extrabold text-white tabular-nums mt-0.5">
                    {formatKwanza(splitSim.chargedAmount)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#14161D] border border-zinc-800">
                  <div className="text-[11px] text-zinc-400">Taxa do sistema ({feeLabel})</div>
                  <div className="font-mono text-lg font-extrabold text-[#7DD3FC] tabular-nums mt-0.5">
                    {formatKwanza(splitSim.systemFeeAmount)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#14161D] border border-[#FF5A1F]/40">
                  <div className="text-[11px] text-zinc-300">Cai direto no seu IBAN</div>
                  <div className="font-mono text-lg font-extrabold text-[#FF5A1F] tabular-nums mt-0.5">
                    {formatKwanza(splitSim.merchantNetAmount)}
                  </div>
                </div>
              </div>
            </div>
          </section>

          <hr className="border-zinc-200 dark:border-zinc-800" />

          {/* 03. LINKS & CÓDIGO QR */}
          <section id="guia-links-qr" className="scroll-mt-24 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-[#D9440D] dark:text-[#FF5A1F]">
                03. Vender no WhatsApp, Instagram ou Balcão
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0A0C] dark:text-white">
                Links de Pagamento Rápidos
              </h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                Na página <strong>Checkout &amp; Links</strong> do teu painel, escreve o nome do produto, o preço e adiciona uma imagem ou banner se quiseres. O {content.brandName} cria na hora um link com subdomínio próprio (ex: <strong>teu-produto.paguei.ao</strong>) pronto para mandar no WhatsApp ou redes sociais.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-5 rounded-2xl bg-[#F0F9FF] dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="font-display text-sm font-extrabold text-[#0A0A0C] dark:text-white">
                  Preço Fixo ou Valor Livre
                </div>
                <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Pode definir um preço fixo (por exemplo, 15.000 Kz) ou ativar a opção para o próprio cliente digitar o valor a pagar — ideal para serviços ou doações.
                </p>
              </div>
              <div className="p-5 rounded-2xl bg-[#F0F9FF] dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="font-display text-sm font-extrabold text-[#0A0A0C] dark:text-white">
                  Sem Pedir Comprovativo
                </div>
                <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Assim que o cliente conclui o pagamento, a venda aparece confirmada na hora em <strong>Minhas Vendas</strong>. Chega de esperar fotos de comprovativos falsos.
                </p>
              </div>
            </div>
          </section>

          <hr className="border-zinc-200 dark:border-zinc-800" />

          {/* 04. MULTICAIXA EXPRESS & ATM */}
          <section id="guia-pagar" className="scroll-mt-24 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-[#0284C7] dark:text-[#7DD3FC]">
                04. Como os Seus Clientes Pagam
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0A0C] dark:text-white">
                Multicaixa Express &amp; Referência Bancária ATM
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-5 rounded-2xl bg-[#F0F9FF] dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="flex items-center gap-2 text-[#D9440D] dark:text-[#FF5A1F] font-bold text-xs">
                  <Smartphone className="w-4 h-4" aria-hidden="true" />
                  <span>Pelo Telemóvel (Na Hora)</span>
                </div>
                <h3 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
                  Multicaixa Express
                </h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  O cliente coloca o número de telemóvel, recebe um aviso no aplicativo Multicaixa Express, coloca o PIN e o pagamento fica pago em segundos.
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-[#F0F9FF] dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="flex items-center gap-2 text-[#0284C7] dark:text-[#7DD3FC] font-bold text-xs">
                  <Building2 className="w-4 h-4" aria-hidden="true" />
                  <span>Em Qualquer Banco ou ATM</span>
                </div>
                <h3 className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
                  Referência Bancária ATM
                </h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Geramos automaticamente uma <strong>Entidade</strong> e uma <strong>Referência de 9 números</strong>. O cliente pode pagar no Multicaixa ATM, BAI Directo, BFA Net ou Express.
                </p>
              </div>
            </div>
          </section>

          <hr className="border-zinc-200 dark:border-zinc-800" />

          {/* 05. LOJA ONLINE */}
          <section id="guia-loja-online" className="scroll-mt-24 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-[#D9440D] dark:text-[#FF5A1F]">
                05. Para Quem Já Tem Site
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0A0C] dark:text-white">
                Receber Pagamentos no Seu Site ou Loja Online
              </h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                Se já tem um website ou loja online, entre em <strong>Ligar ao Meu Site</strong> no painel. Com um clique pode copiar o botão de pagamento para colocar na sua página, autorizar o endereço do seu site e até definir uma taxa extra para os seus clientes.
              </p>
            </div>
          </section>

          <hr className="border-zinc-200 dark:border-zinc-800" />

          {/* 06. PERGUNTAS FREQUENTES */}
          <section id="guia-perguntas" className="scroll-mt-24 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-[#0284C7] dark:text-[#7DD3FC]">
                06. Dúvidas Comuns
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0A0C] dark:text-white">
                Perguntas Frequentes
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {[
                {
                  q: 'Preciso de ter empresa aberta para usar?',
                  a: 'Não. Pode criar a sua conta apenas com o seu Bilhete de Identidade (BI), o seu IBAN pessoal e o seu número Multicaixa Express.',
                },
                {
                  q: 'Tenho de pagar alguma mensalidade?',
                  a: `Não paga nada por mês nem para criar conta. Só é descontada a taxa única de ${feeLabel} quando fizer uma venda paga.`,
                },
                {
                  q: 'Onde vai parar o dinheiro das minhas vendas?',
                  a: `Vai diretamente para a conta bancária (IBAN) que configurou em "Minha Conta & Banco".`,
                },
                {
                  q: 'E se eu tiver alguma dúvida enquanto uso?',
                  a: `A nossa equipa em Luanda está disponível 24h por dia em "Ajuda 24h", por e-mail (${content.contactEmail}) ou telefone (${content.contactPhone}).`,
                },
              ].map((faq) => (
                <div
                  key={faq.q}
                  className="p-5 rounded-2xl bg-[#F0F9FF] dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 space-y-1.5"
                >
                  <div className="flex items-start gap-2 font-display text-sm font-extrabold text-[#0A0A0C] dark:text-white">
                    <CheckCircle2 className="w-4 h-4 text-[#FF5A1F] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{faq.q}</span>
                  </div>
                  <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed pl-6">{faq.a}</p>
                </div>
              ))}
            </div>

            {/* Bottom Callout */}
            <div className="p-6 sm:p-8 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-[#7DD3FC]">
                  Rápido, fácil e sem burocracia
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-extrabold">
                  Comece a receber pagamentos hoje mesmo.
                </h3>
                <p className="text-xs text-zinc-400">
                  Apoio 24h · {content.contactEmail} · {content.contactPhone}
                </p>
              </div>
              <Cta3DButton
                variant="primary"
                size="md"
                onClick={isAuthenticated ? onOpenWorkspace : onOpenActivation}
              >
                <span>{isAuthenticated ? 'Abrir Meu Painel' : 'Criar Conta Grátis'}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Cta3DButton>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
