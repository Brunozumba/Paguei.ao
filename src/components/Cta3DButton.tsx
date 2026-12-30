import { type ReactNode } from 'react';
import { motion } from 'motion/react';

interface Cta3DButtonProps {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'dark' | 'light';
  size?: 'md' | 'lg';
  type?: 'button' | 'submit';
  disabled?: boolean;
  className?: string;
}

export function Cta3DButton({
  children,
  onClick,
  variant = 'primary',
  size = 'lg',
  type = 'button',
  disabled = false,
  className = '',
}: Cta3DButtonProps) {
  const palette =
    variant === 'primary'
      ? 'bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] shadow-[0_12px_28px_-8px_rgba(255,90,31,0.55)] border border-[#FF8A5B]/50'
      : variant === 'dark'
      ? 'bg-[#0A0A0C] hover:bg-[#1A1C24] dark:bg-[#7DD3FC] dark:hover:bg-[#BAE6FD] text-white dark:text-[#0A0A0C] shadow-[0_10px_26px_-10px_rgba(10,10,12,0.5)] border border-white/10'
      : 'bg-[#F0F9FF] hover:bg-[#E0F2FE] dark:bg-[#14161D] dark:hover:bg-[#1D202A] text-[#0A0A0C] dark:text-white border border-[#BAE6FD] dark:border-slate-700 shadow-xs';

  const sizing =
    size === 'lg'
      ? 'min-h-[52px] px-7 py-3.5 text-[15px]'
      : 'min-h-[42px] px-5 py-2.5 text-sm';

  return (
    <motion.button
      type={type}
      disabled={disabled}
      onClick={onClick}
      whileHover={disabled ? undefined : { y: -2, scale: 1.01 }}
      whileTap={disabled ? undefined : { y: 1, scale: 0.985 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      className={`group relative overflow-hidden inline-flex items-center justify-center gap-2.5 rounded-xl font-bold select-none whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF5A1F] ${
        disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
      } ${palette} ${sizing} ${className}`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 bg-gradient-to-r from-transparent via-white/30 to-transparent"
      />
      <span className="relative z-10 inline-flex items-center justify-center gap-2">
        {children}
      </span>
    </motion.button>
  );
}
