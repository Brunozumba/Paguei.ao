import { motion } from 'motion/react';
import { ArrowRight, Zap } from 'lucide-react';
import type { SiteContentConfig } from '../types/paguei';
import { formatFeePercentLabel } from '../utils/formatters';
import { Cta3DButton } from './Cta3DButton';

interface Cta3DBannerProps {
  feePercent: number;
  content: SiteContentConfig;
  onOpenActivation: () => void;
  onOpenSupport: () => void;
}

export function Cta3DBanner({
  feePercent,
  content,
  onOpenActivation,
  onOpenSupport,
}: Cta3DBannerProps) {
  const feeLabel = formatFeePercentLabel(feePercent);

  return (
    <section
      id="comecar"
      className="py-16 sm:py-24 bg-white dark:bg-[#0A0A0C] border-b border-zinc-200/80 dark:border-zinc-800 transition-colors"
    >
      <div className="max-w-[1120px] mx-auto px-4 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl bg-[#0A0A0C] border border-zinc-800 p-8 sm:p-14 text-white">
          {/* Animated Decorative Vector Waves (Mechanical Orange + Baby Blue) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 800 320"
            fill="none"
            className="pointer-events-none absolute right-0 top-0 h-full w-auto opacity-30"
          >
            <motion.path
              d="M120 320C220 190 420 260 560 120C640 40 720 40 800 20"
              stroke="#FF5A1F"
              strokeWidth="3"
              initial={{ pathLength: 0 }}
              whileInView={{ pathLength: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
            />
            <motion.circle
              cx="620"
              cy="150"
              r="110"
              stroke="#7DD3FC"
              strokeWidth="1.8"
              strokeDasharray="6 6"
              animate={{ rotate: -360 }}
              transition={{ duration: 40, repeat: Infinity, ease: 'linear' }}
              style={{ transformOrigin: '620px 150px' }}
            />
          </svg>

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="max-w-xl">
              <p className="text-xs font-semibold text-[#7DD3FC] mb-3">
                Taxa única {feeLabel} · Zero mensalidades · Suporte 24h
              </p>
              <h2
                className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.06] mb-3"
                style={{ textWrap: 'balance' }}
              >
                {content.ctaBannerTitle}
              </h2>
              <p className="text-base text-zinc-300">{content.ctaBannerSubtitle}</p>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
              <Cta3DButton variant="primary" size="lg" onClick={onOpenActivation}>
                <Zap className="w-4 h-4" aria-hidden="true" />
                <span>{content.ctaBannerButton}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Cta3DButton>

              <button
                type="button"
                onClick={onOpenSupport}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#7DD3FC] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                Falar com suporte 24h →
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
