import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, CheckCircle2, Globe, QrCode, Smartphone } from 'lucide-react';
import type { SiteContentConfig } from '../types/paguei';
import { calculateFeeBreakdown, formatFeePercentLabel, formatKwanza } from '../utils/formatters';
import { Cta3DButton } from './Cta3DButton';
import { ResilientImage } from './ResilientImage';

interface CorePillars3DProps {
  feePercent: number;
  content: SiteContentConfig;
  onOpenActivation: () => void;
}

export function CorePillars3D({ feePercent, content, onOpenActivation }: CorePillars3DProps) {
  const [simAmount, setSimAmount] = useState<number>(100000);
  const feeLabel = formatFeePercentLabel(feePercent);
  const netPercent = 100 - feePercent;
  const breakdown = calculateFeeBreakdown(simAmount, feePercent / 100);

  return (
    <>
      {/* Visual Step & Channel Gallery */}
      <section
        id="como-funciona"
        className="py-16 sm:py-24 bg-[#F0F9FF]/60 dark:bg-[#0E1015] border-b border-zinc-200/80 dark:border-zinc-800 transition-colors"
      >
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div className="max-w-xl">
              <p className="text-xs font-semibold text-[#D9440D] dark:text-[#FF5A1F] mb-2">
                {content.stepsKicker}
              </p>
              <h2
                className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#0A0A0C] dark:text-white leading-[1.1]"
                style={{ textWrap: 'balance' }}
              >
                {content.stepsTitle}
              </h2>
            </div>

            <button
              type="button"
              onClick={onOpenActivation}
              className="text-sm font-bold text-[#0A0A0C] dark:text-[#7DD3FC] hover:text-[#D9440D] dark:hover:text-[#FF5A1F] hover:underline underline-offset-4 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap self-start md:self-auto"
            >
              <span>Ativar agora</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Animated 3-Step Vector Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-10">
            {[
              {
                step: '01',
                title: 'Coloca o teu BI, IBAN e Express',
                sub: 'Tudo feito online em 2 minutos.',
                icon: Smartphone,
                accent: 'text-[#FF5A1F]',
              },
              {
                step: '02',
                title: 'Manda o link, QR ou cola no site',
                sub: 'WhatsApp, Instagram, loja, iFrame, API ou IA.',
                icon: QrCode,
                accent: 'text-[#7DD3FC]',
              },
              {
                step: '03',
                title: 'Recebe direto no teu banco',
                sub: `${netPercent}% cai direto no teu IBAN · Só ${feeLabel} de taxa.`,
                icon: CheckCircle2,
                accent: 'text-[#FF5A1F]',
              },
            ].map((item, idx) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.step}
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.3 }}
                  transition={{ duration: 0.4, delay: idx * 0.08 }}
                  className="p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-[#BAE6FD]/70 dark:border-zinc-800 flex items-center gap-4"
                >
                  <div
                    className={`w-11 h-11 rounded-xl bg-[#0A0A0C] ${item.accent} flex items-center justify-center shrink-0`}
                  >
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display text-base font-bold text-[#0A0A0C] dark:text-white">
                      {item.step}. {item.title}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {item.sub}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>

          {/* Asymmetric Visual Showcase Bento Grid */}
          <div id="canais" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Large Visual Card 1: Mechanical Orange + Baby Blue Links & QR Illustration */}
            <motion.div
              whileHover={{ y: -4 }}
              transition={{ duration: 0.2 }}
              className="lg:col-span-7 rounded-3xl overflow-hidden bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 flex flex-col"
            >
              <div className="h-64 sm:h-72 overflow-hidden bg-[#F8FAFC] dark:bg-[#0A0A0C]">
                <ResilientImage
                  src="/src/assets/images/links_orange_blue_flow_1797006468151.jpg"
                  alt="Ilustração de links de pagamento instantâneo PAGUEI!"
                  fallbackTitle="Links de Pagamento Rápidos"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6 flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-xl font-bold text-[#0A0A0C] dark:text-white">
                    Links de Pagamento Rápidos
                  </h3>
                  <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Manda na conversa com imagem ou banner. O cliente paga em segundos.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenActivation}
                  aria-label="Criar link de pagamento"
                  className="w-11 h-11 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                >
                  <ArrowRight className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </motion.div>

            {/* Right Visual Card 2: Real Commerce Photo */}
            <motion.div
              whileHover={{ y: -4 }}
              transition={{ duration: 0.2 }}
              className="lg:col-span-5 rounded-3xl overflow-hidden bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 flex flex-col"
            >
              <div className="h-64 sm:h-72 overflow-hidden">
                <ResilientImage
                  src="/src/assets/images/hero_angola_commerce_1794828170076.jpg"
                  alt="Empreendedora em Angola a receber pagamento imediato"
                  fallbackTitle="Vendas imediatas em Angola"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6">
                <h3 className="font-display text-xl font-bold text-[#0A0A0C] dark:text-white">
                  Feito para vender hoje
                </h3>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Sem conta empresa. Sem esperar aprovação bancária.
                </p>
              </div>
            </motion.div>

            {/* Bottom Left Visual Card 3: Social Selling */}
            <motion.div
              whileHover={{ y: -4 }}
              transition={{ duration: 0.2 }}
              className="lg:col-span-5 rounded-3xl overflow-hidden bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 flex flex-col"
            >
              <div className="h-56 overflow-hidden">
                <ResilientImage
                  src="/src/assets/images/social_seller_whatsapp_1794828171111.jpg"
                  alt="Vendedora a fechar vendas nas redes sociais com link de pagamento"
                  fallbackTitle="Redes Sociais & Instagram"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6">
                <h3 className="font-display text-lg font-bold text-[#0A0A0C] dark:text-white">
                  Instagram, TikTok &amp; WhatsApp
                </h3>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Confirmação automática sem pedir comprovativos.
                </p>
              </div>
            </motion.div>

            {/* Bottom Right Visual Card 4: Online Stores & Websites */}
            <motion.div
              whileHover={{ y: -4 }}
              transition={{ duration: 0.2 }}
              className="lg:col-span-7 rounded-3xl overflow-hidden bg-[#0A0A0C] border border-zinc-800 text-white grid grid-cols-1 sm:grid-cols-12"
            >
              <div className="sm:col-span-6 p-6 sm:p-7 flex flex-col justify-between">
                <div>
                  <div className="w-10 h-10 rounded-xl bg-[#7DD3FC]/15 text-[#7DD3FC] flex items-center justify-center mb-4">
                    <Globe className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="font-display text-xl font-bold text-white mb-1.5">
                    Lojas, iFrame, API &amp; IA (MCP)
                  </h3>
                  <p className="text-sm text-zinc-300">
                    Cola o checkout no teu site, usa a API ou liga a tua loja a assistentes de IA sem complicações.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onOpenActivation}
                  className="mt-5 text-xs font-bold text-[#FF5A1F] hover:text-[#7DD3FC] hover:underline underline-offset-4 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap self-start transition-colors"
                >
                  <span>Ligar a minha loja</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="sm:col-span-6 min-h-[210px] overflow-hidden">
                <ResilientImage
                  src="/src/assets/images/dev_fintech_workspace_1794828171140.jpg"
                  alt="Empreendedor a ativar pagamentos online PAGUEI! na sua loja em Angola"
                  fallbackTitle="Lojas Online Angola"
                  className="w-full h-full object-cover"
                />
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Interactive Visual 4% Fee Calculator */}
      <section
        id="taxa"
        className="py-16 sm:py-24 bg-white dark:bg-[#0A0A0C] border-b border-zinc-200/80 dark:border-zinc-800 transition-colors"
      >
        <div className="max-w-[1040px] mx-auto px-4 sm:px-6">
          <div className="rounded-3xl bg-[#F0F9FF] dark:bg-[#14161D] border border-[#BAE6FD] dark:border-zinc-800 p-6 sm:p-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6">
                <p className="text-xs font-semibold text-[#D9440D] dark:text-[#FF5A1F] mb-2">
                  {content.feeKicker}
                </p>
                <h2
                  className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#0A0A0C] dark:text-white leading-[1.1] mb-3"
                  style={{ textWrap: 'balance' }}
                >
                  {content.feeTitle.replace(/4%/g, feeLabel)}
                </h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-300 mb-6">
                  {content.feeSubtitle}
                </p>

                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-zinc-500 dark:text-zinc-400">Valor da venda</span>
                    <span className="font-mono text-lg font-extrabold text-[#0A0A0C] dark:text-white tabular-nums">
                      {formatKwanza(simAmount)}
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Simular valor de venda em Kwanzas"
                    min={10000}
                    max={1000000}
                    step={5000}
                    value={simAmount}
                    onChange={(e) => setSimAmount(Number(e.target.value))}
                    className="w-full accent-[#FF5A1F] cursor-pointer"
                  />
                  <div className="flex justify-between text-[11px] font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                    <span>10 000 Kz</span>
                    <span>500 000 Kz</span>
                    <span>1 000 000 Kz</span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="rounded-2xl bg-[#0A0A0C] border border-zinc-800 p-6 text-white space-y-5">
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="text-xs text-zinc-300">Cai direto no teu IBAN ({netPercent}%)</span>
                    <motion.span
                      key={breakdown.netAmount}
                      initial={{ opacity: 0.6, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="font-mono text-2xl sm:text-3xl font-extrabold text-[#7DD3FC] tabular-nums"
                    >
                      {formatKwanza(breakdown.netAmount)}
                    </motion.span>
                  </div>

                  <div className="w-full h-2.5 rounded-full bg-white/15 overflow-hidden flex">
                    <div
                      style={{ width: `${netPercent}%` }}
                      className="h-full bg-[#7DD3FC] transition-all duration-300"
                    />
                    <div
                      style={{ width: `${feePercent}%` }}
                      className="h-full bg-[#FF5A1F] transition-all duration-300"
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 border-t border-white/10">
                    <span className="text-zinc-300">
                      Taxa do sistema ({feeLabel})
                    </span>
                    <span className="font-mono font-bold text-[#FF743D] tabular-nums">
                      -{formatKwanza(breakdown.feeAmount)}
                    </span>
                  </div>

                  <Cta3DButton
                    variant="primary"
                    size="md"
                    onClick={onOpenActivation}
                    className="w-full"
                  >
                    <span>Começar a receber com {feeLabel}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Cta3DButton>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
