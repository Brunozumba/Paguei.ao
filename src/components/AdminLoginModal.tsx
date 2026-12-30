import { useState } from 'react';
import { ArrowRight, Lock, Mail, Shield, X } from 'lucide-react';
import { BACKEND_ENV, pagueiBackend } from '../services/pagueiBackend';
import type { AuthSession } from '../types/paguei';
import { Cta3DButton } from './Cta3DButton';

interface AdminLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdminAuthSuccess: (session: AuthSession) => Promise<void> | void;
}

export function AdminLoginModal({
  isOpen,
  onClose,
  onAdminAuthSuccess,
}: AdminLoginModalProps) {
  const [email, setEmail] = useState(BACKEND_ENV.adminEmail || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const session = await pagueiBackend.admin.signIn({ email, password });
      await onAdminAuthSuccess(session);
      setPassword('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível validar o acesso de administrador.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Login do Painel Administrativo PAGUEI!"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A0A0C]/80 backdrop-blur-xs"
    >
      <div className="relative w-full max-w-md bg-white dark:bg-[#14161D] border border-[#BAE6FD] dark:border-zinc-800 rounded-2xl p-6 sm:p-7 shadow-2xl">
        <div className="flex items-center justify-between gap-3 pb-4 mb-5 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#0A0A0C] text-[#FF5A1F] border border-[#7DD3FC]/30 flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <div className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white leading-tight">
                Painel Admin PAGUEI<span className="text-[#FF5A1F]">!</span>
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Aceita qualquer e-mail (Gmail ou domínio próprio)
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de login admin"
            className="w-9 h-9 rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-[#0A0A0C] dark:hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="admin-email"
              className="block text-xs font-semibold text-[#0A0A0C] dark:text-zinc-200 mb-1.5"
            >
              E-mail de Administrador ou Funcionário
            </label>
            <div className="relative">
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError('');
                }}
                placeholder="seuemail@gmail.com ou admin@seudominio.ao"
                className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-[#F0F9FF]/60 dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#FF5A1F]"
              />
              <Mail
                className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-password"
              className="block text-xs font-semibold text-[#0A0A0C] dark:text-zinc-200 mb-1.5"
            >
              Palavra-passe
            </label>
            <div className="relative">
              <input
                id="admin-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Mínimo 8 caracteres"
                className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-[#F0F9FF]/60 dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#FF5A1F]"
              />
              <Lock
                className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#F0F9FF] dark:bg-[#0A0A0C] border border-[#BAE6FD] dark:border-zinc-800 text-[11px] text-zinc-700 dark:text-zinc-300">
            Autenticação segura gerida pelo servidor PAGUEI! (Neon PostgreSQL + sessões HttpOnly).
          </div>

          {error && (
            <p className="text-xs font-semibold text-[#DC2626] dark:text-rose-400" role="alert">
              {error}
            </p>
          )}

          <Cta3DButton
            type="submit"
            variant="primary"
            size="lg"
            disabled={submitting}
            className="w-full"
          >
            <span>{submitting ? 'A validar acesso...' : 'Entrar no Painel Admin'}</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Cta3DButton>
        </form>
      </div>
    </div>
  );
}
