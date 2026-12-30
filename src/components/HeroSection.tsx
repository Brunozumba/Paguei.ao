import { motion } from 'motion/react';
import { ArrowRight, Check, Moon, Sun, Zap } from 'lucide-react';
import type { SiteContentConfig } from '../types/paguei';
import { formatFeePercentLabel, formatKwanza } from '../utils/formatters';
import { Cta3DButton } from './Cta3DButton';
import { ResilientImage } from './ResilientImage';

interface HeroSectionProps {
  isDark: boolean;
  feePercent: number;
  content: SiteContentConfig;
  onToggleTheme: () => void;
  onOpenActivation: () => void;
  onOpenLogin: () => void;
  onNavigate: (sectionId: string) => void;
}

export function HeroSection({
  isDark,
  feePercent,
  content,
  onToggleTheme,
  onOpenActivation,
  onOpenLogin,
}: HeroSectionProps) {
  const feeLabel = formatFeePercentLabel(feePercent);
  const netPercent = 100 - feePercent;
  const sampleGross = 150000;
  const sampleFee = Math.round(sampleGross * (feePercent / 100));
  const sampleNet = sampleGross - sampleFee;

  return (
    <section
      id="topo"
      className="relative overflow-hidden pt-10 pb-16 sm:pt-14 sm:pb-24 bg-white dark:bg-[#0A0A0C] border-b border-zinc-200/80 dark:border-zinc-800 transition-colors"
    >
      {/* Subtle Animated Ambient Vector Backdrop (Mechanical Orange + Baby Blue) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 600"
        fill="none"
        className="pointer-events-none absolute -top-20 right-0 w-[860px] h-auto opacity-[0.14] dark:opacity-[0.16]"
      >
        <motion.path
          d="M80 420C280 180 540 520 790 220C950 30 1080 140 1180 90"
          stroke="#FF5A1F"
          strokeWidth="3"
          strokeLinecap="round"
          initial={{ pathLength: 0, opacity: 0.4 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1] }}
        />
        <motion.circle
          cx="790"
          cy="220"
          r="95"
          stroke="#7DD3FC"
          strokeWidth="2"
          strokeDasharray="6 8"
          animate={{ rotate: 360 }}
          transition={{ duration: 36, repeat: Infinity, ease: 'linear' }}
          style={{ transformOrigin: '790px 220px' }}
        />
      </svg>

      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Column */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6 flex flex-col"
          >
            <div className="flex items-center justify-between gap-4 mb-6">
              <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                <span>{content.heroBadgeLocation}</span>
                <span aria-hidden="true">·</span>
                <span>{content.heroBadgeNoBureaucracy}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#D9440D] dark:text-[#FF743D]">
                  Taxa única {feeLabel}
                </span>
              </div>

              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDark ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#F0F9FF] dark:bg-[#14161D] border border-[#BAE6FD] dark:border-zinc-700 text-xs font-semibold text-[#0A0A0C] dark:text-zinc-100 hover:border-[#FF5A1F] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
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

            <h1
              className="font-display font-extrabold tracking-tight text-[#0A0A0C] dark:text-white leading-[1.04] mb-5"
              style={{
                fontSize: 'clamp(2.4rem, 4.4vw, 3.85rem)',
                textWrap: 'balance',
              }}
            >
              {content.heroTitle}
            </h1>

            <p className="text-base sm:text-lg text-zinc-600 dark:text-zinc-300 leading-relaxed max-w-[44ch] mb-8">
              {content.heroSubtitle}
            </p>

            {/* Primary CTA Group */}
            <div className="flex flex-wrap items-center gap-4 mb-9">
              <Cta3DButton variant="primary" size="lg" onClick={onOpenActivation}>
                <Zap className="w-4 h-4" aria-hidden="true" />
                <span>{content.heroPrimaryCta}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Cta3DButton>

              <button
                type="button"
                onClick={onOpenLogin}
                className="min-h-[52px] px-5 py-3 text-sm font-bold text-[#0A0A0C] dark:text-[#7DD3FC] hover:text-[#D9440D] dark:hover:text-[#FF5A1F] transition-colors cursor-pointer whitespace-nowrap"
              >
                {content.heroSecondaryCta}
              </button>
            </div>

            {/* Clean Visual Proof Strip */}
            <div className="pt-6 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-3 gap-4 max-w-md">
              <div>
                <div className="font-display text-2xl sm:text-3xl font-extrabold text-[#D9440D] dark:text-[#FF5A1F] tabular-nums">
                  {feeLabel}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Taxa única
                </div>
              </div>
              <div>
                <div className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0A0C] dark:text-[#7DD3FC] tabular-nums">
                  2 min
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Para ativar
                </div>
              </div>
              <div>
                <div className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0A0C] dark:text-white tabular-nums">
                  0 Kz
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Mensalidade
                </div>
              </div>
            </div>
          </motion.div>

          {/* Right Column: Mechanical Orange + Black + Baby Blue Animated Visual Stage */}
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6 relative"
          >
            <div className="relative rounded-3xl overflow-hidden bg-[#F0F9FF] dark:bg-[#14161D] border border-[#BAE6FD] dark:border-zinc-800 p-4 sm:p-5">
              <div className="relative rounded-2xl overflow-hidden aspect-[4/3] bg-white dark:bg-[#0A0A0C]">
                <ResilientImage
                  src="/src/assets/images/hero_orange_black_payout_1797006464619.jpg"
                  alt="Ilustração em laranja mecânico, preto e azul bebé de pagamento instantâneo por telemóvel em Angola"
                  fallbackTitle="Pagamentos Instantâneos PAGUEI!"
                  className="w-full h-full object-cover"
                />

                {/* Animated Live Payment Confirmation Overlay Card */}
                <motion.div
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute bottom-3 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-4 rounded-2xl bg-[#0A0A0C]/95 backdrop-blur-md border border-[#7DD3FC]/30 p-4 text-white"
                >
                  <div className="flex items-center justify-between gap-3 mb-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <motion.div
                        animate={{ scale: [1, 1.08, 1] }}
                        transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                        className="w-8 h-8 rounded-full bg-[#FF5A1F] text-[#0A0A0C] flex items-center justify-center shrink-0"
                      >
                        <Check className="w-4 h-4 stroke-[3]" aria-hidden="true" />
                      </motion.div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          Pago na hora · Multicaixa Express
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          Cai direto no teu banco · Só {feeLabel} ({formatKwanza(sampleFee)})
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm sm:text-base font-extrabold text-[#7DD3FC] tabular-nums">
                        +{formatKwanza(sampleNet)}
                      </div>
                      <div className="text-[10px] text-[#FF743D] font-mono tabular-nums">
                        {netPercent}% líquido
                      </div>
                    </div>
                  </div>

                  {/* Animated Split Progress Bar (Baby Blue net + Mechanical Orange fee) */}
                  <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden flex">
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: netPercent / 100 }}
                      transition={{ duration: 0.9, delay: 0.35, ease: [0.16, 1, 0.3, 1] }}
                      style={{ transformOrigin: 'left' }}
                      className="h-full bg-[#7DD3FC] rounded-l-full"
                    />
                    <div
                      style={{ width: `${feePercent}%` }}
                      className="h-full bg-[#FF5A1F] rounded-r-full"
                    />
                  </div>
                </motion.div>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
