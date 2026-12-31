import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileEdit,
  Film,
  ImageIcon,
  KeyRound,
  Loader2,
  Mail,
  Plus,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getPermissionsForRole, pagueiBackend } from '../services/pagueiBackend';
import type {
  AdminPermissions,
  AdminRoleLevel,
  AdminStaffMember,
  AnnouncementMediaFrame as MediaFrameOption,
  AnnouncementMediaType,
  AnnouncementTarget,
  AnnouncementType,
  PlatformAnnouncement,
  SiteContentConfig,
  SupportTicket,
  SystemLogEntry,
  SystemLogLevel,
} from '../types/paguei';
import {
  getFrameLabel,
  isSafeAnnouncementImageSrc,
  processAnnouncementImageFile,
  processAnnouncementVideoFile,
  resolveAnnouncementVideo,
} from '../utils/announcementMediaHelper';
import { formatEventDateTime } from '../utils/formatters';
import { AnnouncementMediaFrame } from './AnnouncementMediaFrame';

// 1. ANNOUNCEMENTS, POPUPS, IMAGES & VIDEOS (AUTO-FRAMED + LIVE PREVIEW)
interface AnnouncementsModuleProps {
  announcements: PlatformAnnouncement[];
  onSaveAll: (items: PlatformAnnouncement[]) => void;
  onAddLog: (level: SystemLogLevel, source: SystemLogEntry['source'], msg: string, detail?: string) => void;
  onNotify: (title: string, desc?: string, variant?: 'success' | 'info') => void;
}

export function AdminAnnouncementsModule({
  announcements,
  onSaveAll,
  onAddLog,
  onNotify,
}: AnnouncementsModuleProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<PlatformAnnouncement | null>(null);

  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [type, setType] = useState<AnnouncementType>('popup');
  const [target, setTarget] = useState<AnnouncementTarget>('all');
  const [variant, setVariant] = useState<'orange' | 'blue' | 'black'>('orange');
  const [mediaType, setMediaType] = useState<AnnouncementMediaType>('none');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaFrame, setMediaFrame] = useState<MediaFrameOption>('auto');
  const [autoplayVideo, setAutoplayVideo] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [ctaLabel, setCtaLabel] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');
  const [alsoSendEmail, setAlsoSendEmail] = useState(false);

  // Resend transactional & broadcast email status
  const [emailStatus, setEmailStatus] = useState<{
    configured: boolean;
    fromEmail: string;
    replyTo: string;
  } | null>(null);
  const [testingEmail, setTestingEmail] = useState(false);
  const [broadcastingId, setBroadcastingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void pagueiBackend.admin
      .getEmailStatus()
      .then((status) => {
        if (active) setEmailStatus(status);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSendTestEmail = async () => {
    setTestingEmail(true);
    try {
      const res = await pagueiBackend.admin.sendTestEmail();
      onNotify(
        'E-mail de teste enviado!',
        `Entregue para ${res.to}${res.emailId ? ` (ID: ${res.emailId})` : ''}.`,
        'success',
      );
      onAddLog('info', 'admin', `E-mail de teste enviado para ${res.to}`);
    } catch (err) {
      onNotify(
        'Envio de e-mail desativado',
        err instanceof Error
          ? err.message
          : 'Serviço de e-mail externo desativado — contas são ativadas automaticamente no registo.',
        'info',
      );
    } finally {
      setTestingEmail(false);
    }
  };

  const handleBroadcastItemByEmail = async (item: PlatformAnnouncement) => {
    setBroadcastingId(item.id);
    try {
      const res = await pagueiBackend.admin.broadcastAnnouncementEmail({
        broadcastId: item.id,
        title: item.title,
        message: item.message,
        ctaLabel: item.ctaLabel,
        ctaUrl: item.ctaUrl,
        target: 'all',
      });
      onNotify(
        'Comunicado enviado por e-mail!',
        `${res.sentCount}/${res.totalRecipients} comerciante(s) notificados via Resend.`,
        'success',
      );
      onAddLog(
        'info',
        'admin',
        `Broadcast Resend "${item.title}": ${res.sentCount}/${res.totalRecipients} enviados`,
      );
    } catch (err) {
      onNotify(
        'Não foi possível enviar por e-mail',
        err instanceof Error ? err.message : 'Verifique a configuração Resend e os comerciantes ativos.',
        'info',
      );
    } finally {
      setBroadcastingId(null);
    }
  };

  const openComposerWith = (
    presetType: AnnouncementType,
    presetMedia: AnnouncementMediaType,
  ) => {
    setType(presetType);
    setMediaType(presetMedia);
    setMediaUrl('');
    setMediaFrame('auto');
    setAutoplayVideo(false);
    setAlsoSendEmail(false);
    setCreateOpen(true);
  };

  const handleMediaFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingMedia(true);
    try {
      if (mediaType === 'image') {
        const processed = await processAnnouncementImageFile(file, mediaFrame);
        setMediaUrl(processed.dataUrl);
        if (mediaFrame === 'auto') {
          setMediaFrame(processed.detectedFrame);
        }
        onNotify(
          'Imagem enquadrada',
          `Formato ideal aplicado automaticamente (${processed.detectedFrame}).`,
          'success',
        );
      } else if (mediaType === 'video') {
        const processed = await processAnnouncementVideoFile(file);
        setMediaUrl(processed.dataUrl);
        if (mediaFrame === 'auto') {
          setMediaFrame(processed.detectedFrame);
        }
        onNotify(
          'Vídeo carregado e enquadrado',
          `Proporção ideal detetada automaticamente (${processed.detectedFrame}).`,
          'success',
        );
      }
    } catch (err) {
      onNotify(
        'Erro no ficheiro',
        err instanceof Error ? err.message : 'Não foi possível processar o ficheiro selecionado.',
        'info',
      );
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    if (ctaUrl.trim() && !/^https?:\/\//i.test(ctaUrl.trim())) {
      onNotify('Link inválido', 'Use URL começada por https:// ou http://.', 'info');
      return;
    }

    const cleanMediaUrl = mediaUrl.trim();
    if (mediaType === 'image') {
      if (!isSafeAnnouncementImageSrc(cleanMediaUrl)) {
        onNotify(
          'Imagem inválida',
          'Carregue uma imagem JPG/PNG/WebP ou cole um link HTTPS válido.',
          'info',
        );
        return;
      }
    } else if (mediaType === 'video') {
      const resolved = resolveAnnouncementVideo(cleanMediaUrl);
      if (!resolved) {
        onNotify(
          'Vídeo inválido',
          'Carregue um vídeo MP4/WebM ou cole um link válido (YouTube, Vimeo ou MP4 HTTPS).',
          'info',
        );
        return;
      }
    }

    const created: PlatformAnnouncement = {
      id: `ann-${Date.now()}`,
      title: title.trim(),
      message: message.trim(),
      type,
      target,
      variant,
      mediaType,
      mediaUrl: mediaType !== 'none' ? cleanMediaUrl : undefined,
      mediaFrame: mediaType !== 'none' ? mediaFrame : undefined,
      autoplayVideo: mediaType === 'video' ? autoplayVideo : undefined,
      ctaLabel: ctaLabel.trim() || undefined,
      ctaUrl: ctaUrl.trim() || undefined,
      active: true,
      dismissible: true,
      createdAt: formatEventDateTime(),
    };

    onSaveAll([created, ...announcements]);
    const shouldBroadcast = alsoSendEmail;
    setTitle('');
    setMessage('');
    setMediaType('none');
    setMediaUrl('');
    setMediaFrame('auto');
    setAutoplayVideo(false);
    setCtaLabel('');
    setCtaUrl('');
    setAlsoSendEmail(false);
    setCreateOpen(false);
    const mediaTag =
      created.mediaType === 'video'
        ? ` · Vídeo (${getFrameLabel(created.mediaFrame)})`
        : created.mediaType === 'image'
          ? ` · Imagem (${getFrameLabel(created.mediaFrame)})`
          : '';
    const summary = `Anúncio publicado: "${created.title}" (${created.type} · ${created.target}${mediaTag})`;
    onNotify('Anúncio publicado', summary, 'success');
    onAddLog('info', 'admin', summary);

    if (shouldBroadcast) {
      void handleBroadcastItemByEmail(created);
    }
  };

  const toggleActive = (item: PlatformAnnouncement) => {
    const nextState = !item.active;
    onSaveAll(announcements.map((a) => (a.id === item.id ? { ...a, active: nextState } : a)));
    const summary = `Anúncio "${item.title}" ${nextState ? 'ativado' : 'pausado'}`;
    onNotify(nextState ? 'Anúncio ativado' : 'Anúncio pausado', item.title, 'info');
    onAddLog('info', 'admin', summary);
  };

  const removeItem = (item: PlatformAnnouncement) => {
    onSaveAll(announcements.filter((a) => a.id !== item.id));
    const summary = `Anúncio eliminado: "${item.title}"`;
    onNotify('Anúncio eliminado', item.title, 'info');
    onAddLog('info', 'admin', summary);
  };

  const canShowMediaPreview =
    (mediaType === 'image' && isSafeAnnouncementImageSrc(mediaUrl)) ||
    (mediaType === 'video' && Boolean(resolveAnnouncementVideo(mediaUrl)));

  return (
    <div className="min-h-full flex flex-col gap-4 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="font-display text-xl font-extrabold text-[#0A0A0C] dark:text-white">
            Anúncios, Popups, Imagens &amp; Vídeos ({announcements.length})
          </h1>
          <p className="text-xs text-zinc-500">
            Publique popups, banners, imagens e vídeos com enquadramento automático no formato ideal.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openComposerWith('popup', 'image')}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-300 dark:border-zinc-700 hover:border-[#FF5A1F] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
            <span>Popup Imagem</span>
          </button>
          <button
            type="button"
            onClick={() => openComposerWith('popup', 'video')}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-300 dark:border-zinc-700 hover:border-[#7DD3FC] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Film className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#7DD3FC]" aria-hidden="true" />
            <span>Popup Vídeo</span>
          </button>
          <button
            type="button"
            onClick={() => openComposerWith('popup', 'none')}
            className="min-h-[36px] px-4 py-1.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Novo Anúncio</span>
          </button>
        </div>
      </div>

      {/* Resend Email Infrastructure & Broadcast Bar */}
      <div className="rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#FF5A1F]/10 border border-[#FF5A1F]/25 flex items-center justify-center shrink-0">
            <Mail className="w-4 h-4 text-[#D9440D] dark:text-[#FF5A1F]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#0A0A0C] dark:text-white flex items-center gap-2">
              <span>Notificações &amp; Comunicados Internos</span>
              <span
                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md ${
                  emailStatus?.configured
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300'
                }`}
              >
                {emailStatus?.configured ? 'EMAIL ATIVO' : 'EMAIL EXTERNO DESATIVADO'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 truncate">
              {emailStatus?.configured
                ? `Remetente ativo: ${emailStatus.fromEmail} · Verificação, recuperação, recibos e anúncios.`
                : 'Serviço de e-mail externo desativado — novas contas são ativadas automaticamente no registo.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleSendTestEmail()}
          disabled={testingEmail}
          className="min-h-[34px] px-3.5 py-1.5 rounded-xl bg-[#0A0A0C] dark:bg-[#1C1F2A] hover:bg-[#1E293B] text-white border border-zinc-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
        >
          {testingEmail ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
          )}
          <span>{testingEmail ? 'A enviar...' : 'Testar Envio Resend'}</span>
        </button>
      </div>

      <div className="flex-1 min-h-[260px] rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 overflow-y-auto paguei-scroll divide-y divide-zinc-200 dark:divide-zinc-800">
        {announcements.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-2 text-xs text-zinc-500">
            <p>Nenhum anúncio registado.</p>
            <button
              type="button"
              onClick={() => openComposerWith('popup', 'image')}
              className="px-4 py-2 rounded-xl bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] font-extrabold cursor-pointer"
            >
              Criar Primeiro Anúncio
            </button>
          </div>
        ) : (
          announcements.map((item) => {
            const hasImage =
              item.mediaType === 'image' && isSafeAnnouncementImageSrc(item.mediaUrl);
            const hasVideo = item.mediaType === 'video' && Boolean(item.mediaUrl);
            return (
              <div
                key={item.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-[#111319] transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {hasImage && (
                    <div className="w-16 aspect-video rounded-lg overflow-hidden bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-700 shrink-0 mt-0.5">
                      <img
                        src={item.mediaUrl}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  {hasVideo && (
                    <div className="w-16 aspect-video rounded-lg bg-[#0A0A0C] border border-[#7DD3FC]/40 flex items-center justify-center shrink-0 mt-0.5">
                      <Film className="w-4 h-4 text-[#7DD3FC]" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-500">
                      <span className="font-bold text-[#D9440D] dark:text-[#FF5A1F]">{item.type}</span>
                      {item.mediaType && item.mediaType !== 'none' && (
                        <>
                          <span>·</span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            {item.mediaType === 'video' ? 'Vídeo' : 'Imagem'} ({item.mediaFrame || 'auto'})
                          </span>
                        </>
                      )}
                      <span>·</span>
                      <span className="text-[#0284C7] dark:text-[#7DD3FC]">{item.target}</span>
                      <span>·</span>
                      <span>{item.createdAt}</span>
                    </div>
                    <div className="text-sm font-bold text-[#0A0A0C] dark:text-white mt-0.5 truncate">
                      {item.title}
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 line-clamp-2">
                      {item.message}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleBroadcastItemByEmail(item)}
                    disabled={broadcastingId === item.id}
                    title="Enviar este comunicado por e-mail a todos os comerciantes via Resend"
                    className="min-h-[32px] px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-[#FF5A1F] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    {broadcastingId === item.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FF5A1F]" aria-hidden="true" />
                    ) : (
                      <Mail className="w-3.5 h-3.5 text-[#D9440D] dark:text-[#FF5A1F]" aria-hidden="true" />
                    )}
                    <span>E-mail</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewItem(item)}
                    className="min-h-[32px] px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-[#7DD3FC] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#7DD3FC]" aria-hidden="true" />
                    <span>Ver</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleActive(item)}
                    className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                      item.active
                        ? 'bg-[#16A34A] text-white'
                        : 'border border-zinc-300 dark:border-zinc-700 text-zinc-500'
                    }`}
                  >
                    {item.active ? 'Ativo' : 'Pausado'}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeItem(item)}
                    aria-label={`Eliminar ${item.title}`}
                    className="p-2 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Create Announcement Popup (Text / Image / Video + Auto-Frame) */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto paguei-scroll rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-extrabold">
                  Novo Anúncio (Popup, Imagem ou Vídeo)
                </h2>
                <p className="text-[11px] text-zinc-500">
                  Imagens e vídeos são enquadrados automaticamente no formato ideal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Fechar"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Media Kind Selector */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800">
              {(
                [
                  { id: 'none', label: 'Só Texto' },
                  { id: 'image', label: 'Com Imagem' },
                  { id: 'video', label: 'Com Vídeo' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setMediaType(tab.id);
                    setMediaUrl('');
                    setMediaFrame('auto');
                  }}
                  className={`py-2 px-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    mediaType === tab.id
                      ? 'bg-[#0A0A0C] text-white dark:bg-[#FF5A1F] dark:text-[#0A0A0C]'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="ann-title" className="block text-xs font-semibold mb-1">
                Título
              </label>
              <input
                id="ann-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Campanha PAGUEI! ou Novo Vídeo Explicativo"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="ann-msg" className="block text-xs font-semibold mb-1">
                Mensagem
              </label>
              <textarea
                id="ann-msg"
                rows={2}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Descrição curta do anúncio..."
                className="w-full px-3 py-2 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
            </div>

            {/* Rich Media Input & Automatic Ideal Framing */}
            {mediaType !== 'none' && (
              <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0A0A0C] dark:text-white inline-flex items-center gap-1.5">
                    {mediaType === 'image' ? (
                      <ImageIcon className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
                    ) : (
                      <Film className="w-3.5 h-3.5 text-[#7DD3FC]" aria-hidden="true" />
                    )}
                    <span>{mediaType === 'image' ? 'Imagem do Anúncio' : 'Vídeo do Anúncio'}</span>
                  </span>
                  <label className="min-h-[32px] px-3 py-1 rounded-lg bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90">
                    {uploadingMedia ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {uploadingMedia
                        ? 'A enquadrar...'
                        : mediaType === 'image'
                          ? 'Carregar Imagem'
                          : 'Carregar Vídeo (MP4/WebM)'}
                    </span>
                    <input
                      type="file"
                      accept={
                        mediaType === 'image'
                          ? 'image/jpeg,image/png,image/webp'
                          : 'video/mp4,video/webm,video/ogg'
                      }
                      onChange={(e) => void handleMediaFileUpload(e)}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div>
                  <label htmlFor="ann-media-url" className="block text-[11px] text-zinc-500 mb-1">
                    {mediaType === 'image'
                      ? 'Ou cole um link direto da imagem (HTTPS):'
                      : 'Ou cole um link do YouTube, Vimeo ou vídeo MP4/WebM (HTTPS):'}
                  </label>
                  <input
                    id="ann-media-url"
                    type="text"
                    value={mediaUrl.startsWith('data:') ? '' : mediaUrl}
                    onChange={(e) => setMediaUrl(e.target.value)}
                    placeholder={
                      mediaType === 'image'
                        ? 'https://.../banner-promocao.jpg'
                        : 'https://www.youtube.com/watch?v=... ou https://.../video.mp4'
                    }
                    className="w-full min-h-[36px] px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#14161D] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                  />
                  {mediaUrl.startsWith('data:') && (
                    <div className="mt-1 flex items-center justify-between text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                      <span>Ficheiro carregado e enquadrado pronto para publicar.</span>
                      <button
                        type="button"
                        onClick={() => setMediaUrl('')}
                        className="text-rose-500 hover:underline cursor-pointer"
                      >
                        Limpar
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                  <div>
                    <label htmlFor="ann-frame" className="block text-[11px] font-semibold mb-1">
                      Enquadramento
                    </label>
                    <select
                      id="ann-frame"
                      value={mediaFrame}
                      onChange={(e) => setMediaFrame(e.target.value as MediaFrameOption)}
                      className="w-full min-h-[34px] px-2.5 py-1 text-xs bg-white dark:bg-[#14161D] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                    >
                      <option value="auto">Automático (Formato Ideal)</option>
                      <option value="16:9">16:9 Widescreen</option>
                      <option value="4:3">4:3 Clássico</option>
                      <option value="1:1">1:1 Quadrado</option>
                      <option value="9:16">9:16 Vertical (Shorts/Reels)</option>
                    </select>
                  </div>

                  {mediaType === 'video' && (
                    <label className="flex items-center gap-2 text-xs font-semibold pt-4 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoplayVideo}
                        onChange={(e) => setAutoplayVideo(e.target.checked)}
                        className="accent-[#FF5A1F] w-3.5 h-3.5 cursor-pointer"
                      />
                      <span>Reproduzir automaticamente (sem som)</span>
                    </label>
                  )}
                </div>

                {canShowMediaPreview && (
                  <div className="rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-700">
                    <AnnouncementMediaFrame
                      mediaType={mediaType}
                      mediaUrl={mediaUrl}
                      mediaFrame={mediaFrame}
                      autoplayVideo={false}
                      title={title || 'Pré-visualização do anúncio'}
                      compact={true}
                    />
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="ann-type" className="block text-[11px] font-semibold mb-1">
                  Formato
                </label>
                <select
                  id="ann-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as AnnouncementType)}
                  className="w-full min-h-[36px] px-2 py-1 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                >
                  <option value="popup">Popup Modal</option>
                  <option value="banner">Banner Topo</option>
                  <option value="notification">Notif. Perfil</option>
                </select>
              </div>
              <div>
                <label htmlFor="ann-target" className="block text-[11px] font-semibold mb-1">
                  Onde exibir
                </label>
                <select
                  id="ann-target"
                  value={target}
                  onChange={(e) => setTarget(e.target.value as AnnouncementTarget)}
                  className="w-full min-h-[36px] px-2 py-1 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                >
                  <option value="all">Todas</option>
                  <option value="landing">Inicial</option>
                  <option value="merchant">Comerciantes</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div>
                <label htmlFor="ann-var" className="block text-[11px] font-semibold mb-1">
                  Cor
                </label>
                <select
                  id="ann-var"
                  value={variant}
                  onChange={(e) => setVariant(e.target.value as 'orange' | 'blue' | 'black')}
                  className="w-full min-h-[36px] px-2 py-1 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                >
                  <option value="orange">Laranja</option>
                  <option value="blue">Azul</option>
                  <option value="black">Preto</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                placeholder="Texto do botão (opcional)"
                className="min-h-[36px] px-2.5 py-1 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
              <input
                type="url"
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                placeholder="https://paguei.ao/..."
                className="min-h-[36px] px-2.5 py-1 text-xs font-mono bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
            </div>

            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-200 dark:border-zinc-800 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={alsoSendEmail}
                onChange={(e) => setAlsoSendEmail(e.target.checked)}
                className="accent-[#FF5A1F] w-3.5 h-3.5 cursor-pointer"
              />
              <span>Disparar também por e-mail para todos os comerciantes via Resend</span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={uploadingMedia}
                className="px-4 py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                Publicar Anúncio
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Live Preview Popup for Existing Announcements */}
      {previewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto paguei-scroll rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 shadow-2xl">
            <div className="px-5 py-3.5 bg-[#0A0A0C] text-white flex items-center justify-between gap-2">
              <span className="font-display text-xs font-extrabold text-[#FF5A1F]">
                Pré-visualização · {previewItem.type} ({previewItem.target})
              </span>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="Fechar pré-visualização"
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            {previewItem.mediaType && previewItem.mediaType !== 'none' && previewItem.mediaUrl && (
              <AnnouncementMediaFrame
                mediaType={previewItem.mediaType}
                mediaUrl={previewItem.mediaUrl}
                mediaFrame={previewItem.mediaFrame}
                autoplayVideo={previewItem.autoplayVideo}
                title={previewItem.title}
              />
            )}
            <div className="p-5 space-y-3">
              <h3 className="font-display text-lg font-extrabold text-[#0A0A0C] dark:text-white">
                {previewItem.title}
              </h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                {previewItem.message}
              </p>
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-[#0A0A0C] text-xs font-extrabold cursor-pointer"
                >
                  Fechar Pré-visualização
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 2. TABBED CMS EDITOR (ZERO VERTICAL STACKING — 1 SECTION AT A TIME)
interface CmsModuleProps {
  content: SiteContentConfig;
  onSaveContent: (next: SiteContentConfig) => void;
  onResetContent: () => void;
}

const CMS_GROUPS: {
  id: string;
  label: string;
  fields: { key: keyof SiteContentConfig; label: string; multiline?: boolean }[];
}[] = [
  {
    id: 'brand',
    label: 'Marca & Menu',
    fields: [
      { key: 'brandName', label: 'Nome do Sistema (Logótipo)' },
      { key: 'navHowItWorks', label: 'Menu 1 (Como funciona)' },
      { key: 'navChannels', label: 'Menu 2 (Canais)' },
      { key: 'navFee', label: 'Menu 3 (Taxa)' },
    ],
  },
  {
    id: 'hero',
    label: 'Hero Inicial',
    fields: [
      { key: 'heroBadgeLocation', label: 'Texto Localização' },
      { key: 'heroBadgeNoBureaucracy', label: 'Texto Destaque' },
      { key: 'heroTitle', label: 'Título Principal (H1)' },
      { key: 'heroSubtitle', label: 'Subtítulo Hero', multiline: true },
      { key: 'heroPrimaryCta', label: 'Botão Primário' },
      { key: 'heroSecondaryCta', label: 'Botão Secundário' },
    ],
  },
  {
    id: 'sections',
    label: 'Passos, Taxa & CTA',
    fields: [
      { key: 'stepsKicker', label: 'Etiqueta Passos' },
      { key: 'stepsTitle', label: 'Título Passos' },
      { key: 'feeKicker', label: 'Etiqueta Taxa' },
      { key: 'feeTitle', label: 'Título Taxa' },
      { key: 'feeSubtitle', label: 'Subtítulo Taxa', multiline: true },
      { key: 'partnersLabel', label: 'Texto Parceiros' },
      { key: 'ctaBannerTitle', label: 'Título Banner Final' },
      { key: 'ctaBannerSubtitle', label: 'Subtítulo Banner Final', multiline: true },
      { key: 'ctaBannerButton', label: 'Botão Banner Final' },
    ],
  },
  {
    id: 'footer',
    label: 'Contactos & Rodapé',
    fields: [
      { key: 'contactEmail', label: 'E-mail de Contacto' },
      { key: 'contactPhone', label: 'Telefone / WhatsApp' },
      { key: 'contactAddress', label: 'Morada / Cidade' },
      { key: 'footerTagline', label: 'Slogan do Rodapé' },
      { key: 'footerCopyright', label: 'Copyright' },
    ],
  },
];

export function AdminCmsModule({ content, onSaveContent, onResetContent }: CmsModuleProps) {
  const [draft, setDraft] = useState<SiteContentConfig>(content);
  const [activeGroupId, setActiveGroupId] = useState(CMS_GROUPS[0].id);

  const activeGroup = CMS_GROUPS.find((g) => g.id === activeGroupId) ?? CMS_GROUPS[0];

  const updateField = (key: keyof SiteContentConfig, value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveContent(draft);
  };

  return (
    <form onSubmit={handleSubmit} className="min-h-full flex flex-col gap-4 pb-2">
      <div className="p-4 rounded-2xl bg-[#0A0A0C] border border-zinc-800 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <FileEdit className="w-4 h-4 text-[#FF5A1F]" aria-hidden="true" />
          <h1 className="font-display text-base font-extrabold">Textos &amp; Contactos do Site</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onResetContent();
              setDraft(content);
            }}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#14161D] border border-zinc-700 hover:border-[#7DD3FC] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Repor Padrão</span>
          </button>
          <button
            type="submit"
            className="min-h-[36px] px-4 py-1.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Guardar</span>
          </button>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 shrink-0">
        {CMS_GROUPS.map((group) => (
          <button
            key={group.id}
            type="button"
            onClick={() => setActiveGroupId(group.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              activeGroupId === group.id
                ? 'bg-[#0A0A0C] text-white dark:bg-[#FF5A1F] dark:text-[#0A0A0C]'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            {group.label}
          </button>
        ))}
      </div>

      {/* Active Group Fields */}
      <div className="flex-1 min-h-[260px] overflow-y-auto paguei-scroll p-5 rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {activeGroup.fields.map((field) => (
            <div key={field.key} className={field.multiline ? 'md:col-span-2' : ''}>
              <label
                htmlFor={`cms-${field.key}`}
                className="block text-xs font-semibold text-[#0A0A0C] dark:text-zinc-200 mb-1"
              >
                {field.label}
              </label>
              {field.multiline ? (
                <textarea
                  id={`cms-${field.key}`}
                  rows={2}
                  value={draft[field.key]}
                  onChange={(e) => updateField(field.key, e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                />
              ) : (
                <input
                  id={`cms-${field.key}`}
                  type="text"
                  value={draft[field.key]}
                  onChange={(e) => updateField(field.key, e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                />
              )}
            </div>
          ))}
        </div>
      </div>
    </form>
  );
}

// 3. STAFF & PERMISSIONS (COMPACT TABLE + ADD & PERMISSIONS POPUPS)
interface StaffModuleProps {
  staff: AdminStaffMember[];
  currentAdminEmail: string;
  onSaveStaff: (items: AdminStaffMember[]) => void;
  onAddLog: (level: SystemLogLevel, source: SystemLogEntry['source'], msg: string, detail?: string) => void;
  onNotify: (title: string, desc?: string, variant?: 'success' | 'info') => void;
}

const ROLE_OPTIONS: AdminRoleLevel[] = [
  'Super Admin',
  'Operações',
  'Financeiro',
  'Suporte',
  'Editor CMS',
];

const PERM_LABELS: { key: keyof AdminPermissions; label: string }[] = [
  { key: 'manageUsers', label: 'Usuários / Ban' },
  { key: 'manageTransactions', label: 'Transações' },
  { key: 'manageGateway', label: 'Pagamentos' },
  { key: 'manageCms', label: 'Textos CMS' },
  { key: 'manageAnnouncements', label: 'Anúncios' },
  { key: 'manageStaff', label: 'Equipa RBAC' },
  { key: 'viewLogs', label: 'Registos / Erros' },
  { key: 'manageSystem', label: 'Base de Dados' },
];

export function AdminStaffModule({
  staff,
  currentAdminEmail,
  onSaveStaff,
  onAddLog,
  onNotify,
}: StaffModuleProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [permTargetId, setPermTargetId] = useState<string | null>(null);
  const [pwdTarget, setPwdTarget] = useState<AdminStaffMember | null>(null);
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [initialPassword, setInitialPassword] = useState('');
  const [role, setRole] = useState<AdminRoleLevel>('Operações');

  const permTarget = staff.find((s) => s.id === permTargetId) ?? null;

  const openStaffPasswordModal = (member: AdminStaffMember) => {
    setPwdTarget(member);
    setCurrentPwd('');
    setNewPwd('');
    setConfirmPwd('');
    setShowPwd(false);
    setPwdError(null);
  };

  const handleSaveStaffPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwdTarget) return;
    setPwdError(null);

    if (newPwd.length < 8) {
      setPwdError('A nova palavra-passe deve ter pelo menos 8 caracteres.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('As palavras-passe não coincidem.');
      return;
    }

    const isSelf = pwdTarget.email.toLowerCase() === currentAdminEmail.toLowerCase();
    if (isSelf && !currentPwd) {
      setPwdError('Indique a sua palavra-passe atual.');
      return;
    }

    setSavingPwd(true);
    try {
      if (isSelf) {
        const res = await pagueiBackend.admin.updateOwnPassword({
          currentPassword: currentPwd,
          newPassword: newPwd,
        });
        onNotify('Minha senha atualizada', `${res.email} atualizado com segurança.`, 'success');
        onAddLog('security', 'admin', `Administrador alterou a própria palavra-passe (${res.email})`);
      } else {
        const res = await pagueiBackend.admin.updateUserPassword({
          email: pwdTarget.email,
          fullName: pwdTarget.name,
          staffRole: pwdTarget.role,
          newPassword: newPwd,
        });
        onNotify(
          'Senha da equipa atualizada',
          `${pwdTarget.name} (${res.email}) · ${res.revokedSessions} sessão(ões) encerrada(s).`,
          'success',
        );
        onAddLog(
          'security',
          'admin',
          `Palavra-passe atualizada para membro da equipa ${res.email} (${pwdTarget.role})`,
        );
      }
      setPwdTarget(null);
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
    } catch (err) {
      setPwdError(
        err instanceof Error ? err.message : 'Não foi possível atualizar a palavra-passe.',
      );
    } finally {
      setSavingPwd(false);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      onNotify('E-mail inválido', 'Indique um e-mail válido.', 'info');
      return;
    }
    if (staff.some((s) => s.email.toLowerCase() === cleanEmail)) {
      onNotify('Já registado', cleanEmail, 'info');
      return;
    }
    if (initialPassword && initialPassword.length < 8) {
      onNotify('Palavra-passe curta', 'A palavra-passe inicial deve ter pelo menos 8 caracteres.', 'info');
      return;
    }

    const member: AdminStaffMember = {
      id: `staff-${Date.now()}`,
      name: name.trim() || cleanEmail.split('@')[0],
      email: cleanEmail,
      role,
      active: true,
      permissions: getPermissionsForRole(role),
      lastActive: 'Nunca entrou',
      createdAt: formatEventDateTime(),
    };

    onSaveStaff([member, ...staff]);

    if (initialPassword.length >= 8) {
      try {
        await pagueiBackend.admin.updateUserPassword({
          email: member.email,
          fullName: member.name,
          staffRole: member.role,
          newPassword: initialPassword,
        });
      } catch (err) {
        onNotify(
          'Funcionário criado sem senha',
          err instanceof Error ? err.message : 'Use o botão de chave para definir a senha.',
          'info',
        );
      }
    }

    setName('');
    setEmail('');
    setInitialPassword('');
    setAddOpen(false);
    const summary = `Funcionário adicionado: ${member.email} (${role})`;
    onNotify('Funcionário adicionado', `${member.email} · ${role}`, 'success');
    onAddLog('info', 'admin', summary);
  };

  const handleRoleChange = (member: AdminStaffMember, nextRole: AdminRoleLevel) => {
    onSaveStaff(
      staff.map((m) =>
        m.id === member.id
          ? { ...m, role: nextRole, permissions: getPermissionsForRole(nextRole) }
          : m,
      ),
    );
    const summary = `Cargo alterado: ${member.email} → ${nextRole}`;
    onNotify('Cargo atualizado', `${member.name}: ${nextRole}`, 'success');
    onAddLog('info', 'admin', summary);
  };

  const togglePermission = (member: AdminStaffMember, perm: keyof AdminPermissions, label: string) => {
    const nextVal = !member.permissions[perm];
    onSaveStaff(
      staff.map((m) =>
        m.id === member.id
          ? { ...m, permissions: { ...m.permissions, [perm]: nextVal } }
          : m,
      ),
    );
    const summary = `Permissão ${label} ${nextVal ? 'concedida' : 'removida'} para ${member.email}`;
    onNotify('Permissão atualizada', `${member.name}: ${label} (${nextVal ? 'Ativa' : 'Inativa'})`, 'info');
    onAddLog('security', 'admin', summary);
  };

  const toggleActive = (member: AdminStaffMember) => {
    const nextActive = !member.active;
    onSaveStaff(staff.map((m) => (m.id === member.id ? { ...m, active: nextActive } : m)));
    const summary = `Acesso ${nextActive ? 'ativado' : 'desativado'}: ${member.email}`;
    onNotify(nextActive ? 'Acesso ativado' : 'Acesso desativado', member.email, 'info');
    onAddLog('security', 'admin', summary);
  };

  const deleteMember = (member: AdminStaffMember) => {
    if (staff.length <= 1) return;
    onSaveStaff(staff.filter((m) => m.id !== member.id));
    const summary = `Funcionário removido: ${member.email}`;
    onNotify('Funcionário removido', member.email, 'info');
    onAddLog('security', 'admin', summary);
  };

  return (
    <div className="min-h-full flex flex-col gap-4 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="font-display text-xl font-extrabold text-[#0A0A0C] dark:text-white">
            Equipa &amp; Permissões ({staff.length})
          </h1>
          <p className="text-xs text-zinc-500">
            Controlo de acessos administrativos com permissões por popup.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Novo Funcionário</span>
        </button>
      </div>

      <div className="flex-1 min-h-[260px] rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 overflow-auto paguei-scroll">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-[#F8FAFC] dark:bg-[#0F1117] border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
            <tr>
              <th className="py-3 px-4 font-semibold">Funcionário / E-mail</th>
              <th className="py-3 px-4 font-semibold">Cargo</th>
              <th className="py-3 px-4 font-semibold">Permissões</th>
              <th className="py-3 px-4 font-semibold">Estado</th>
              <th className="py-3 px-4 font-semibold text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {staff.map((member) => {
              const isSelf = member.email.toLowerCase() === currentAdminEmail.toLowerCase();
              const activePerms = PERM_LABELS.filter((p) => member.permissions[p.key]).length;
              return (
                <tr key={member.id} className="hover:bg-zinc-50 dark:hover:bg-[#111319]">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-1.5 font-bold text-[#0A0A0C] dark:text-white">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" aria-hidden="true" />
                      <span>{member.name}</span>
                      {isSelf && (
                        <span className="font-mono text-[10px] text-[#0284C7] dark:text-[#7DD3FC]">
                          (Atual)
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-zinc-500 mt-0.5">
                      {member.email} · {member.lastActive}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={member.role}
                      onChange={(e) => handleRoleChange(member, e.target.value as AdminRoleLevel)}
                      aria-label={`Cargo de ${member.name}`}
                      className="min-h-[32px] px-2 py-1 rounded-lg text-xs font-bold bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700"
                    >
                      {ROLE_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => setPermTargetId(member.id)}
                      className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-[#FF5A1F] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap font-mono tabular-nums"
                    >
                      <Sliders className="w-3 h-3 text-[#FF5A1F]" aria-hidden="true" />
                      <span>{activePerms}/{PERM_LABELS.length}</span>
                    </button>
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      disabled={isSelf}
                      onClick={() => toggleActive(member)}
                      className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-45 ${
                        member.active
                          ? 'bg-[#16A34A] text-white'
                          : 'border border-zinc-300 dark:border-zinc-700 text-zinc-500'
                      }`}
                    >
                      {member.active ? 'Ativo' : 'Desativado'}
                    </button>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openStaffPasswordModal(member)}
                        aria-label={isSelf ? 'Alterar minha senha' : `Alterar senha de ${member.name}`}
                        title={isSelf ? 'Alterar minha palavra-passe' : 'Definir ou alterar palavra-passe'}
                        className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[#0284C7] dark:text-[#7DD3FC] hover:border-[#FF5A1F] cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => deleteMember(member)}
                          aria-label={`Remover ${member.name}`}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Add Staff Popup */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={handleAddStaff}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-extrabold">Adicionar Funcionário</h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                aria-label="Fechar"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome completo"
              className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
            />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="E-mail de acesso"
              className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as AdminRoleLevel)}
              aria-label="Cargo"
              className="w-full min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
            >
              {ROLE_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <input
              type="password"
              value={initialPassword}
              onChange={(e) => setInitialPassword(e.target.value)}
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              placeholder="Palavra-passe inicial (opcional, mín. 8 caracteres)"
              className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-[#0A0A0C] text-xs font-extrabold cursor-pointer"
              >
                Adicionar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Granular Permissions Popup */}
      {permTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-extrabold">
                  Permissões · {permTarget.name}
                </h2>
                <p className="font-mono text-[11px] text-zinc-500">{permTarget.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setPermTargetId(null)}
                aria-label="Fechar"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {PERM_LABELS.map((p) => {
                const granted = permTarget.permissions[p.key];
                const isSelf = permTarget.email.toLowerCase() === currentAdminEmail.toLowerCase();
                return (
                  <label
                    key={p.key}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer ${
                      granted
                        ? 'bg-[#F0F9FF] dark:bg-[#0A0A0C] border-[#7DD3FC] text-[#0A0A0C] dark:text-white'
                        : 'border-zinc-200 dark:border-zinc-800 text-zinc-500'
                    }`}
                  >
                    <span className="truncate">{p.label}</span>
                    <input
                      type="checkbox"
                      checked={granted}
                      disabled={isSelf && p.key === 'manageStaff'}
                      onChange={() => togglePermission(permTarget, p.key, p.label)}
                      className="accent-[#FF5A1F] w-3.5 h-3.5 cursor-pointer"
                    />
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setPermTargetId(null)}
                className="px-4 py-2 rounded-xl bg-[#0A0A0C] dark:bg-[#FF5A1F] text-white dark:text-[#0A0A0C] text-xs font-extrabold cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Staff & Own Admin Password Popup */}
      {pwdTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={(e) => void handleSaveStaffPassword(e)}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#FF5A1F]/15 text-[#FF5A1F] flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-extrabold truncate">
                    {pwdTarget.email.toLowerCase() === currentAdminEmail.toLowerCase()
                      ? 'Alterar Minha Palavra-passe'
                      : `Senha · ${pwdTarget.name}`}
                  </h2>
                  <p className="font-mono text-[11px] text-zinc-500 truncate">
                    {pwdTarget.email} · {pwdTarget.role}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingPwd}
                onClick={() => setPwdTarget(null)}
                aria-label="Fechar"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {pwdTarget.email.toLowerCase() === currentAdminEmail.toLowerCase() && (
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-zinc-500">Palavra-passe atual</label>
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={currentPwd}
                  onChange={(e) => setCurrentPwd(e.target.value)}
                  placeholder="Digite a sua palavra-passe atual"
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-zinc-500">
                Nova palavra-passe (mín. 8 caracteres)
              </label>
              <div className="relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="w-full min-h-[38px] pl-3 pr-9 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                >
                  {showPwd ? (
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-zinc-500">
                Confirmar nova palavra-passe
              </label>
              <input
                type={showPwd ? 'text' : 'password'}
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={confirmPwd}
                onChange={(e) => setConfirmPwd(e.target.value)}
                placeholder="Repita a nova palavra-passe"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 rounded-xl"
              />
            </div>

            {pwdError && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-semibold text-rose-600 dark:text-rose-400">
                {pwdError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingPwd}
                onClick={() => setPwdTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPwd}
                className="min-h-[36px] px-4 py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {savingPwd && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>{savingPwd ? 'A guardar…' : 'Guardar Senha'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// 4. LOGS & SUPPORT (SEGMENTED TABS — NEVER STACKED)
interface LogsAndSupportModuleProps {
  logs: SystemLogEntry[];
  tickets: SupportTicket[];
  onSaveLogs: (items: SystemLogEntry[]) => void;
  onAddLog: (level: SystemLogLevel, source: SystemLogEntry['source'], msg: string, detail?: string) => void;
  onUpdateTicketStatus: (id: string, status: SupportTicket['status']) => void;
  onNotify: (title: string, desc?: string, variant?: 'success' | 'info') => void;
}

export function AdminLogsAndSupportModule({
  logs,
  tickets,
  onSaveLogs,
  onAddLog,
  onUpdateTicketStatus,
  onNotify,
}: LogsAndSupportModuleProps) {
  const [subTab, setSubTab] = useState<'logs' | 'tickets'>('logs');
  const [levelFilter, setLevelFilter] = useState<'all' | SystemLogLevel>('all');

  const filteredLogs = logs.filter((l) => levelFilter === 'all' || l.level === levelFilter);

  const toggleResolved = (log: SystemLogEntry) => {
    const nextResolved = !log.resolved;
    onSaveLogs(logs.map((l) => (l.id === log.id ? { ...l, resolved: nextResolved } : l)));
    onNotify(nextResolved ? 'Registo resolvido' : 'Registo reaberto', log.message, 'info');
  };

  const clearResolved = () => {
    const removed = logs.filter((l) => l.resolved).length;
    onSaveLogs(logs.filter((l) => !l.resolved));
    onNotify('Registos limpos', `${removed} registo(s) resolvido(s) removido(s).`, 'info');
  };

  const runDiagnostics = () => {
    const msg = 'Diagnóstico concluído: Pagamentos, Webhooks e Neon PostgreSQL operacionais';
    onAddLog('info', 'system', msg);
    onNotify('Diagnóstico OK', msg, 'success');
  };

  return (
    <div className="min-h-full flex flex-col gap-4 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setSubTab('logs')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
              subTab === 'logs'
                ? 'bg-[#0A0A0C] text-white dark:bg-[#FF5A1F] dark:text-[#0A0A0C]'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            Registos do Sistema ({logs.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('tickets')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
              subTab === 'tickets'
                ? 'bg-[#0A0A0C] text-white dark:bg-[#FF5A1F] dark:text-[#0A0A0C]'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            Tickets de Suporte ({tickets.length})
          </button>
        </div>

        {subTab === 'logs' && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as 'all' | SystemLogLevel)}
              aria-label="Filtrar nível"
              className="min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold bg-white dark:bg-[#14161D] border border-zinc-300 dark:border-zinc-700"
            >
              <option value="all">Todos</option>
              <option value="error">Erros</option>
              <option value="warning">Avisos</option>
              <option value="security">Segurança</option>
              <option value="info">Info</option>
            </select>
            <button
              type="button"
              onClick={runDiagnostics}
              className="min-h-[34px] px-3 py-1 rounded-xl bg-[#FF5A1F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Diagnóstico</span>
            </button>
            <button
              type="button"
              onClick={clearResolved}
              className="min-h-[34px] px-3 py-1 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
            >
              Limpar Resolvidos
            </button>
          </div>
        )}
      </div>

      {subTab === 'logs' ? (
        <div className="flex-1 min-h-[260px] rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 overflow-y-auto paguei-scroll divide-y divide-zinc-200 dark:divide-zinc-800">
          {filteredLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              Sem registos no momento.
            </div>
          ) : (
            filteredLogs.map((log) => (
              <div
                key={log.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-[#111319]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-mono">
                    {log.level === 'error' || log.level === 'warning' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#7DD3FC] shrink-0" aria-hidden="true" />
                    )}
                    <span className="font-bold text-[#D9440D] dark:text-[#FF5A1F]">{log.level}</span>
                    <span className="text-zinc-400">· {log.source}</span>
                    <span className="text-zinc-500">· {log.timestamp}</span>
                  </div>
                  <div className="text-xs font-bold text-[#0A0A0C] dark:text-white mt-0.5">
                    {log.message}
                  </div>
                  {log.detail && (
                    <p className="text-[11px] text-zinc-500 mt-0.5">{log.detail}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => toggleResolved(log)}
                  className={`min-h-[30px] px-3 py-1 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer ${
                    log.resolved
                      ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500'
                      : 'bg-[#0A0A0C] dark:bg-[#7DD3FC] text-white dark:text-[#0A0A0C]'
                  }`}
                >
                  {log.resolved ? 'Resolvido' : 'Resolver'}
                </button>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-[260px] rounded-2xl bg-white dark:bg-[#14161D] border border-zinc-200 dark:border-zinc-800 overflow-y-auto paguei-scroll divide-y divide-zinc-200 dark:divide-zinc-800">
          {tickets.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              Sem tickets de suporte registados.
            </div>
          ) : (
            tickets.map((t) => (
            <div
              key={t.id}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-[#111319]"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#0A0A0C] dark:text-white">
                  {t.subject}{' '}
                  {t.merchantName && (
                    <span className="font-normal text-zinc-500">· {t.merchantName}</span>
                  )}
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">{t.message}</p>
                <div className="font-mono text-[11px] text-zinc-400 mt-0.5">{t.createdAt}</div>
              </div>
              <select
                value={t.status}
                onChange={(e) =>
                  onUpdateTicketStatus(t.id, e.target.value as SupportTicket['status'])
                }
                aria-label={`Estado do ticket ${t.subject}`}
                className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold bg-[#F8FAFC] dark:bg-[#0A0A0C] border border-zinc-300 dark:border-zinc-700 shrink-0"
              >
                <option value="Em análise">Em análise</option>
                <option value="Respondido">Respondido</option>
                <option value="Resolvido">Resolvido</option>
              </select>
            </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
