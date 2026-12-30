import { useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Lock, Mail, RefreshCw, User, X } from 'lucide-react';
import type { AuthSession } from '../types/paguei';
import { pagueiBackend } from '../services/pagueiBackend';
import { Cta3DButton } from './Cta3DButton';

export type ModalTab = 'ativar' | 'login' | 'forgot' | 'reset' | 'verify' | 'suporte';

interface ActivationModalProps {
  isOpen: boolean;
  initialTab: ModalTab;
  initialToken?: string;
  initialEmail?: string;
  onClose: () => void;
  onAuthSuccess: (session: AuthSession, isNewRegistration: boolean) => Promise<void> | void;
  onNotify: (title: string, description?: string, variant?: 'success' | 'info') => void;
}

export function ActivationModal({
  isOpen,
  initialTab,
  initialToken = '',
  initialEmail = '',
  onClose,
  onAuthSuccess,
  onNotify,
}: ActivationModalProps) {
  const [mode, setMode] = useState<ModalTab>(initialTab);

  // Simple Auth state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [tokenInput, setTokenInput] = useState(initialToken);
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  // Clean standalone 24h Support state
  const [supportEmail, setSupportEmail] = useState('');
  const [supportMsg, setSupportMsg] = useState('');
  const [supportSent, setSupportSent] = useState(false);

  if (!isOpen) return null;

  const isAuthMode = mode === 'login' || mode === 'ativar';

  const switchMode = (nextMode: ModalTab) => {
    setMode(nextMode);
    setAuthError('');
    setAuthInfo('');
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();

    if (mode === 'ativar' && fullName.trim().length < 2) {
      setAuthError('Escreve o teu nome para criar a conta.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setAuthError('Indica um endereço de e-mail válido.');
      return;
    }

    if (password.length < 8) {
      setAuthError('A palavra-passe tem de ter pelo menos 8 caracteres.');
      return;
    }

    if (mode === 'ativar' && password !== confirmPassword) {
      setAuthError('As palavras-passe não coincidem.');
      return;
    }

    setAuthError('');
    setAuthInfo('');
    setSubmitting(true);

    try {
      const session =
        mode === 'ativar'
          ? await pagueiBackend.auth.signUpWithEmail({
              name: fullName.trim(),
              email: trimmedEmail,
              password,
            })
          : await pagueiBackend.auth.signInWithEmail({
              email: trimmedEmail,
              password,
            });

      await onAuthSuccess(session, mode === 'ativar');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível concluir o acesso.';
      if (message.startsWith('EMAIL_VERIFICATION_REQUIRED:')) {
        const targetEmail = message.slice('EMAIL_VERIFICATION_REQUIRED:'.length) || trimmedEmail;
        setEmail(targetEmail);
        setMode('verify');
        setAuthError('');
        setAuthInfo(
          `Enviámos um e-mail de verificação para ${targetEmail}. Abra o link na sua caixa de entrada ou cole o código abaixo.`,
        );
        onNotify('Verifique o seu e-mail', `Link de ativação enviado para ${targetEmail}.`, 'info');
      } else {
        setAuthError(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tokenInput.trim().length < 8) {
      setAuthError('Cole o código ou token recebido no seu e-mail.');
      return;
    }
    setAuthError('');
    setAuthInfo('');
    setSubmitting(true);
    try {
      const session = await pagueiBackend.auth.verifyEmailToken(
        tokenInput.trim(),
        fullName.trim() || undefined,
      );
      onNotify(
        'Conta ativada com sucesso!',
        'O seu ambiente Sandbox e a API Key foram gerados automaticamente.',
        'success',
      );
      await onAuthSuccess(session, true);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Código de verificação inválido ou expirado.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    const trimmedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setAuthError('Indica o teu e-mail para reenviar a verificação.');
      return;
    }
    setResending(true);
    setAuthError('');
    try {
      const res = await pagueiBackend.auth.resendVerification(trimmedEmail);
      if (res.verificationToken) {
        setTokenInput(res.verificationToken);
      }
      setAuthInfo(res.message || 'Novo e-mail de verificação enviado.');
      onNotify('Verificação reenviada', `Verifique a caixa de entrada de ${trimmedEmail}.`, 'success');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Não foi possível reenviar o e-mail.');
    } finally {
      setResending(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setAuthError('Indica um endereço de e-mail válido.');
      return;
    }
    setAuthError('');
    setAuthInfo('');
    setSubmitting(true);
    try {
      const res = await pagueiBackend.auth.requestPasswordReset(trimmedEmail);
      if (res.resetToken) {
        setTokenInput(res.resetToken);
      }
      setAuthInfo(
        res.message ||
          'Se o e-mail existir na PAGUEI!, enviámos as instruções de recuperação para a sua caixa de entrada.',
      );
      onNotify('Recuperação solicitada', `Verifique o e-mail ${trimmedEmail}.`, 'info');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Não foi possível iniciar a recuperação de conta.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tokenInput.trim().length < 8) {
      setAuthError('Indica o token de recuperação recebido por e-mail.');
      return;
    }
    if (password.length < 8) {
      setAuthError('A nova palavra-passe deve ter pelo menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('As palavras-passe não coincidem.');
      return;
    }
    setAuthError('');
    setAuthInfo('');
    setSubmitting(true);
    try {
      await pagueiBackend.auth.resetPassword(tokenInput.trim(), password);
      setPassword('');
      setConfirmPassword('');
      setTokenInput('');
      setMode('login');
      setAuthInfo('Palavra-passe atualizada com sucesso! Já pode iniciar sessão.');
      onNotify('Palavra-passe redefinida', 'Todas as sessões anteriores foram encerradas.', 'success');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Token inválido ou expirado. Peça um novo link.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSupportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportEmail.trim() || !supportMsg.trim()) return;
    setSupportSent(true);
    onNotify('Mensagem enviada com sucesso!', undefined, 'success');
  };

  const modalTitle =
    mode === 'suporte'
      ? 'Suporte 24h PAGUEI!'
      : mode === 'forgot'
      ? 'Recuperar Conta PAGUEI!'
      : mode === 'reset'
      ? 'Definir Nova Palavra-passe'
      : mode === 'verify'
      ? 'Confirmar E-mail PAGUEI!'
      : mode === 'login'
      ? 'Login PAGUEI!'
      : 'Criar conta PAGUEI!';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A0A0C]/75"
    >
      <div className="relative w-full max-w-md bg-white dark:bg-[#14161D] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 sm:p-7 shadow-2xl max-h-[90vh] overflow-y-auto">
        {/* Clean Top Row */}
        <div className="flex items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-200 dark:border-slate-700">
          {isAuthMode ? (
            <div className="inline-flex p-1 bg-slate-100 dark:bg-[#0E1015] rounded-lg gap-1">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`min-h-[36px] px-4 py-1.5 text-xs font-bold rounded-md cursor-pointer transition-colors ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#1C1F2A] text-[#0A0A0C] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#0A0A0C] dark:hover:text-white'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => switchMode('ativar')}
                className={`min-h-[36px] px-4 py-1.5 text-xs font-bold rounded-md cursor-pointer transition-colors ${
                  mode === 'ativar'
                    ? 'bg-white dark:bg-[#1C1F2A] text-[#0A0A0C] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#0A0A0C] dark:hover:text-white'
                }`}
              >
                Cadastrar
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              {mode !== 'suporte' && (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  aria-label="Voltar ao login"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
              <span className="font-display text-base font-extrabold text-[#0A0A0C] dark:text-white">
                {mode === 'suporte'
                  ? 'Suporte 24 horas'
                  : mode === 'forgot'
                  ? 'Recuperar Conta'
                  : mode === 'reset'
                  ? 'Nova Palavra-passe'
                  : 'Verificar E-mail'}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#0A0A0C] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {isAuthMode ? (
          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <h3 className="font-display text-2xl font-extrabold text-[#0A0A0C] dark:text-white">
                {mode === 'login' ? 'Entrar na tua conta' : 'Criar conta rápida'}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                {mode === 'login'
                  ? 'Usa o teu e-mail para entrar no painel PAGUEI!.'
                  : 'Em segundos já entras no teu painel para criar links e receber.'}
              </p>
            </div>

            {authInfo && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                {authInfo}
              </div>
            )}

            {mode === 'ativar' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200 mb-1.5"
                >
                  O teu nome
                </label>
                <div className="relative">
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (authError) setAuthError('');
                    }}
                    placeholder="Ex: Bruno Leonardo"
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
                  />
                  <User
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200 mb-1.5"
              >
                E-mail
              </label>
              <div className="relative">
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (authError) setAuthError('');
                  }}
                  placeholder="nome@exemplo.ao"
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
                />
                <Mail
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200"
                >
                  Palavra-passe
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-[11px] font-semibold text-[#D9440D] dark:text-[#FF5A1F] hover:underline underline-offset-4 cursor-pointer"
                  >
                    Esqueci a palavra-passe
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (authError) setAuthError('');
                  }}
                  placeholder="Mínimo 8 caracteres"
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
                />
                <Lock
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>
            </div>

            {mode === 'ativar' && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200 mb-1.5"
                >
                  Confirmar palavra-passe
                </label>
                <div className="relative">
                  <input
                    id="auth-confirm-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (authError) setAuthError('');
                    }}
                    placeholder="Repita a palavra-passe"
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
                  />
                  <Lock
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                </div>
              </div>
            )}

            {authError && (
              <p className="text-xs font-semibold text-[#DC2626] dark:text-rose-400" role="alert">
                {authError}
              </p>
            )}

            <Cta3DButton
              type="submit"
              variant="primary"
              size="lg"
              disabled={submitting}
              className="w-full"
            >
              <span>
                {submitting
                  ? 'A processar...'
                  : mode === 'login'
                  ? 'Entrar'
                  : 'Criar Conta'}
              </span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Cta3DButton>

            <p className="text-center text-xs text-slate-600 dark:text-slate-300 pt-1">
              {mode === 'login' ? (
                <>
                  Ainda não tem conta?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('ativar')}
                    className="font-semibold text-[#0A0A0C] dark:text-[#FF5A1F] hover:underline underline-offset-4 cursor-pointer"
                  >
                    Criar conta
                  </button>
                </>
              ) : (
                <>
                  Já tem conta?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="font-semibold text-[#0A0A0C] dark:text-[#FF5A1F] hover:underline underline-offset-4 cursor-pointer"
                  >
                    Fazer Login
                  </button>
                </>
              )}
            </p>
          </form>
        ) : mode === 'verify' ? (
          <form onSubmit={handleVerifySubmit} className="space-y-4">
            <div>
              <h3 className="font-display text-xl font-extrabold text-[#0A0A0C] dark:text-white">
                Confirme o seu e-mail
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                Ao confirmar, criamos automaticamente o seu espaço de comerciante e a API Key Sandbox.
              </p>
            </div>

            {authInfo && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                {authInfo}
              </div>
            )}

            <div>
              <label
                htmlFor="verify-email"
                className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200 mb-1.5"
              >
                E-mail da conta
              </label>
              <input
                id="verify-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nome@exemplo.ao"
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
              />
            </div>

            <div>
              <label
                htmlFor="verify-token"
                className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200 mb-1.5"
              >
                Código de verificação
              </label>
              <div className="relative">
                <input
                  id="verify-token"
                  type="text"
                  required
                  value={tokenInput}
                  onChange={(e) => {
                    setTokenInput(e.target.value);
                    if (authError) setAuthError('');
                  }}
                  placeholder="Cole o código recebido no e-mail"
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-xs font-mono bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
                />
                <KeyRound
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>
            </div>

            {authError && (
              <p className="text-xs font-semibold text-[#DC2626] dark:text-rose-400" role="alert">
                {authError}
              </p>
            )}

            <Cta3DButton
              type="submit"
              variant="primary"
              size="lg"
              disabled={submitting}
              className="w-full"
            >
              <span>{submitting ? 'A confirmar...' : 'Confirmar Conta e Entrar'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Cta3DButton>

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => void handleResendVerification()}
                disabled={resending}
                className="inline-flex items-center gap-1.5 font-semibold text-[#D9440D] dark:text-[#FF5A1F] hover:underline underline-offset-4 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{resending ? 'A reenviar...' : 'Reenviar e-mail'}</span>
              </button>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-semibold text-slate-600 dark:text-slate-300 hover:underline underline-offset-4 cursor-pointer"
              >
                Voltar ao Login
              </button>
            </div>
          </form>
        ) : mode === 'forgot' ? (
          <form onSubmit={handleForgotSubmit} className="space-y-4">
            <div>
              <h3 className="font-display text-xl font-extrabold text-[#0A0A0C] dark:text-white">
                Recuperar palavra-passe
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                Indique o seu e-mail para receber o link de redefinição seguro (válido por 1 hora).
              </p>
            </div>

            {authInfo && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 font-medium space-y-2">
                <p>{authInfo}</p>
                <button
                  type="button"
                  onClick={() => setMode('reset')}
                  className="font-bold underline underline-offset-4 cursor-pointer"
                >
                  Já tenho o código de recuperação →
                </button>
              </div>
            )}

            <div>
              <label
                htmlFor="forgot-email"
                className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200 mb-1.5"
              >
                E-mail registado
              </label>
              <div className="relative">
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (authError) setAuthError('');
                  }}
                  placeholder="nome@exemplo.ao"
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
                />
                <Mail
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>
            </div>

            {authError && (
              <p className="text-xs font-semibold text-[#DC2626] dark:text-rose-400" role="alert">
                {authError}
              </p>
            )}

            <Cta3DButton
              type="submit"
              variant="primary"
              size="lg"
              disabled={submitting}
              className="w-full"
            >
              <span>{submitting ? 'A enviar...' : 'Enviar Link de Recuperação'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Cta3DButton>

            <p className="text-center text-xs text-slate-600 dark:text-slate-300 pt-1">
              Já recebeu o código?{' '}
              <button
                type="button"
                onClick={() => switchMode('reset')}
                className="font-semibold text-[#0A0A0C] dark:text-[#FF5A1F] hover:underline underline-offset-4 cursor-pointer"
              >
                Redefinir agora
              </button>
            </p>
          </form>
        ) : mode === 'reset' ? (
          <form onSubmit={handleResetSubmit} className="space-y-4">
            <div>
              <h3 className="font-display text-xl font-extrabold text-[#0A0A0C] dark:text-white">
                Definir nova palavra-passe
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                Por segurança, todas as sessões antigas serão terminadas após a alteração.
              </p>
            </div>

            <div>
              <label
                htmlFor="reset-token"
                className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200 mb-1.5"
              >
                Código de recuperação
              </label>
              <div className="relative">
                <input
                  id="reset-token"
                  type="text"
                  required
                  value={tokenInput}
                  onChange={(e) => {
                    setTokenInput(e.target.value);
                    if (authError) setAuthError('');
                  }}
                  placeholder="Cole o token recebido por e-mail"
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-xs font-mono bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
                />
                <KeyRound
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="reset-new-password"
                className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200 mb-1.5"
              >
                Nova palavra-passe
              </label>
              <div className="relative">
                <input
                  id="reset-new-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (authError) setAuthError('');
                  }}
                  placeholder="Mínimo 8 caracteres"
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
                />
                <Lock
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="reset-confirm-password"
                className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200 mb-1.5"
              >
                Confirmar nova palavra-passe
              </label>
              <div className="relative">
                <input
                  id="reset-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (authError) setAuthError('');
                  }}
                  placeholder="Repita a nova palavra-passe"
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
                />
                <Lock
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>
            </div>

            {authError && (
              <p className="text-xs font-semibold text-[#DC2626] dark:text-rose-400" role="alert">
                {authError}
              </p>
            )}

            <Cta3DButton
              type="submit"
              variant="primary"
              size="lg"
              disabled={submitting}
              className="w-full"
            >
              <span>{submitting ? 'A guardar...' : 'Guardar Nova Palavra-passe'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Cta3DButton>
          </form>
        ) : supportSent ? (
          <div className="py-6 text-center">
            <CheckCircle2
              className="w-10 h-10 text-[#D9440D] dark:text-[#FF5A1F] mx-auto mb-3"
              aria-hidden="true"
            />
            <h3 className="font-display text-xl font-bold text-[#0A0A0C] dark:text-white mb-1">
              Mensagem Enviada
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 mb-5">
              Responderemos para <strong className="font-semibold">{supportEmail}</strong> em
              instantes.
            </p>
            <button
              type="button"
              onClick={() => {
                setSupportSent(false);
                setSupportMsg('');
                onClose();
              }}
              className="min-h-[42px] px-5 py-2 bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-sm font-semibold rounded-xl cursor-pointer"
            >
              Fechar
            </button>
          </div>
        ) : (
          <form onSubmit={handleSupportSubmit} className="space-y-4">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Atendimento contínuo para dúvidas sobre a sua conta, integrações ou pagamentos.
            </p>
            <div>
              <label
                htmlFor="s-email"
                className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200 mb-1"
              >
                Seu E-mail
              </label>
              <input
                id="s-email"
                type="email"
                required
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                placeholder="nome@exemplo.ao"
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
              />
            </div>
            <div>
              <label
                htmlFor="s-msg"
                className="block text-xs font-semibold text-[#0A0A0C] dark:text-slate-200 mb-1"
              >
                Mensagem
              </label>
              <textarea
                id="s-msg"
                rows={3}
                required
                value={supportMsg}
                onChange={(e) => setSupportMsg(e.target.value)}
                placeholder="Como podemos ajudar?"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#0E1015] border border-slate-300 dark:border-slate-700 rounded-xl text-[#0A0A0C] dark:text-white focus:outline-none focus:border-[#0A0A0C] dark:focus:border-[#FF5A1F]"
              />
            </div>
            <Cta3DButton type="submit" variant="dark" size="lg" className="w-full">
              <span>Enviar Pedido 24h</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Cta3DButton>
          </form>
        )}
      </div>
    </div>
  );
}
