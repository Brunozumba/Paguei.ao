import { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { canInstall, isIOS, hasNativePrompt, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (!canInstall) return null;

  const handleClick = async () => {
    if (hasNativePrompt) {
      await promptInstall();
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-label="Instalar aplicação PAGUEI!"
        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0A0A0C] dark:bg-[#1E222D] text-white border border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#FF5A1F] hover:border-[#FF5A1F] transition-colors cursor-pointer whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Instalar App</span>
      </button>

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#11131A] text-[#0A0A0C] dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800 p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h3 id="ios-install-title" className="text-sm font-bold">
                Instalar PAGUEI! no iPhone / iPad
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Fechar instruções"
                className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <ol className="mt-3 space-y-2 text-xs text-zinc-600 dark:text-zinc-300 list-decimal pl-4">
              <li>
                Toque no botão <Share className="inline w-3.5 h-3.5 mx-0.5" aria-hidden="true" />{' '}
                <strong>Partilhar</strong> no Safari.
              </li>
              <li>
                Selecione <strong>Adicionar ao ecrã principal</strong>.
              </li>
              <li>
                Confirme em <strong>Adicionar</strong> para abrir como app.
              </li>
            </ol>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-amber-600 text-white text-xs font-semibold shadow-lg inline-flex items-center gap-2"
    >
      <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
      <span>Sem ligação à internet — a mostrar conteúdo guardado.</span>
    </div>
  );
}
