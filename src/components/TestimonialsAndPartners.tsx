import type { SiteContentConfig } from '../types/paguei';

interface AngolanPartner {
  name: string;
  city: string;
}

const ANGOLAN_PARTNERS: AngolanPartner[] = [
  { name: 'KwanzaCloud', city: 'Luanda' },
  { name: 'Maianga Street', city: 'Luanda' },
  { name: 'Benguela Fresh', city: 'Benguela' },
  { name: 'Talatona Tech', city: 'Talatona' },
  { name: 'Kamba Digital', city: 'Luanda' },
  { name: 'Huambo Express', city: 'Huambo' },
  { name: 'Ilha Gourmet', city: 'Luanda' },
  { name: 'Lobito PayHub', city: 'Lobito' },
];

function PartnerLogoMark({ index }: { index: number }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {index % 3 === 0 ? (
        <>
          <rect x="2" y="2" width="9" height="9" rx="2" className="fill-[#0A0A0C] dark:fill-white" />
          <rect x="13" y="13" width="9" height="9" rx="2" fill="#FF5A1F" />
          <rect x="13" y="2" width="9" height="9" rx="2" fill="#7DD3FC" />
        </>
      ) : index % 3 === 1 ? (
        <>
          <circle cx="12" cy="12" r="9" className="stroke-[#0A0A0C] dark:stroke-[#7DD3FC]" strokeWidth="2.4" />
          <circle cx="12" cy="12" r="4" fill="#FF5A1F" />
        </>
      ) : (
        <>
          <path d="M12 2L21 7V17L12 22L3 17V7L12 2Z" className="stroke-[#0A0A0C] dark:stroke-white" strokeWidth="2.2" />
          <path d="M12 7L17 10V14L12 17L7 14V10L12 7Z" fill="#7DD3FC" />
        </>
      )}
    </svg>
  );
}

interface TestimonialsAndPartnersProps {
  content: SiteContentConfig;
}

export function TestimonialsAndPartners({ content }: TestimonialsAndPartnersProps) {
  return (
    <section
      id="parceiros"
      className="py-12 sm:py-16 bg-[#F0F9FF]/60 dark:bg-[#0E1015] border-b border-zinc-200/80 dark:border-zinc-800 transition-colors"
    >
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
        <p className="text-center text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-6">
          {content.partnersLabel}
        </p>

        <div
          aria-label="Marcas parceiras em Angola"
          className="relative overflow-hidden py-1"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-12 z-10 bg-gradient-to-r from-[#F0F9FF] dark:from-[#0E1015] to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-12 z-10 bg-gradient-to-l from-[#F0F9FF] dark:from-[#0E1015] to-transparent"
          />

          <div className="flex w-max animate-logo-slide">
            {[0, 1].map((dupIndex) => (
              <div
                key={dupIndex}
                aria-hidden={dupIndex === 1}
                className="flex items-center gap-4 pr-4"
              >
                {ANGOLAN_PARTNERS.map((partner, idx) => (
                  <div
                    key={`${dupIndex}-${partner.name}`}
                    className="px-4 py-3 rounded-xl bg-white dark:bg-[#14161D] border border-[#BAE6FD]/80 dark:border-zinc-800 flex items-center gap-3 shrink-0"
                  >
                    <PartnerLogoMark index={idx} />
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <span className="font-display text-sm font-bold text-[#0A0A0C] dark:text-white">
                        {partner.name}
                      </span>
                      <span className="text-xs text-zinc-400">· {partner.city}</span>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
