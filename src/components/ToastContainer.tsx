import { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';

export type EventPopupStatus = 'Concluído' | 'Ativo' | 'Aviso' | 'Erro';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant?: 'success' | 'info' | 'warning' | 'error';
  statusLabel?: EventPopupStatus;
  source?: string;
  timestamp?: string;
}

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

function getToneMeta(toast: ToastMessage): {
  iconColor: string;
  icon: 'success' | 'info' | 'warning' | 'error';
} {
  const combined = `${toast.title} ${toast.description ?? ''}`.toLowerCase();
  if (
    toast.variant === 'error' ||
    toast.statusLabel === 'Erro' ||
    /\b(erro|falha|falhou|recusado|bloqueado|inválid[oa])\b/i.test(combined)
  ) {
    return {
      iconColor: 'text-[#DC2626] dark:text-rose-400',
      icon: 'error',
    };
  }
  if (
    toast.variant === 'warning' ||
    toast.statusLabel === 'Aviso' ||
    /\b(atenção|alerta|aviso)\b/i.test(combined)
  ) {
    return {
      iconColor: 'text-[#FF5A1F]',
      icon: 'warning',
    };
  }
  if (toast.variant === 'info') {
    return {
      iconColor: 'text-[#0284C7] dark:text-[#7DD3FC]',
      icon: 'info',
    };
  }
  return {
    iconColor: 'text-[#16A34A] dark:text-emerald-400',
    icon: 'success',
  };
}

/**
 * Tiny, non-blocking 3-second notification micro-toast.
 * Never interrupts or requires the user to close it to keep using the app.
 */
export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  const latest = toasts[toasts.length - 1];

  useEffect(() => {
    if (!latest) return;
    const timer = window.setTimeout(() => {
      onDismiss(latest.id);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [latest, onDismiss]);

  if (!latest) return null;

  const meta = getToneMeta(latest);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[60] pointer-events-none max-w-[300px]"
    >
      <div className="rounded-xl bg-[#0A0A0C]/92 dark:bg-[#14161D]/95 text-white border border-zinc-800 shadow-lg px-3 py-2 flex items-center gap-2">
        <span className={`shrink-0 ${meta.iconColor}`} aria-hidden="true">
          {meta.icon === 'error' ? (
            <XCircle className="w-3.5 h-3.5" />
          ) : meta.icon === 'warning' ? (
            <AlertTriangle className="w-3.5 h-3.5" />
          ) : meta.icon === 'info' ? (
            <Info className="w-3.5 h-3.5" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5" />
          )}
        </span>
        <span className="text-xs font-medium leading-tight truncate">
          {latest.title}
        </span>
      </div>
    </div>
  );
}
