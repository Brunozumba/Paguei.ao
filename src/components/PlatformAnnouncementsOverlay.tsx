import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, ExternalLink, Film, ImageIcon, Megaphone, Play, Sparkles, X } from 'lucide-react';
import type { AnnouncementTarget, PlatformAnnouncement } from '../types/paguei';
import { isSafeAnnouncementImageSrc } from '../utils/announcementMediaHelper';
import { AnnouncementMediaFrame } from './AnnouncementMediaFrame';

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getDismissedIds(): string[] {
  try {
    const raw = sessionStorage.getItem('paguei_dismissed_announcements_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function saveDismissedIds(ids: string[]) {
  try {
    sessionStorage.setItem('paguei_dismissed_announcements_v1', JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

function matchesTarget(item: PlatformAnnouncement, view: AnnouncementTarget): boolean {
  return item.active && (item.target === 'all' || item.target === view);
}

interface PlatformAnnouncementsOverlayProps {
  announcements: PlatformAnnouncement[];
  currentView: AnnouncementTarget;
  onCtaAction?: () => void;
}

export function PlatformAnnouncementsOverlay({
  announcements,
  currentView,
  onCtaAction,
}: PlatformAnnouncementsOverlayProps) {
  const [dismissedIds, setDismissedIds] = useState<string[]>(() => getDismissedIds());
  const [expandedBanner, setExpandedBanner] = useState<PlatformAnnouncement | null>(null);

  const handleDismiss = (id: string) => {
    setDismissedIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      saveDismissedIds(next);
      return next;
    });
  };

  const activeBanners = useMemo(
    () =>
      announcements.filter(
        (a) => a.type === 'banner' && matchesTarget(a, currentView) && !dismissedIds.includes(a.id),
      ),
    [announcements, currentView, dismissedIds],
  );

  const activePopup = useMemo(
    () =>
      announcements.find(
        (a) => a.type === 'popup' && matchesTarget(a, currentView) && !dismissedIds.includes(a.id),
      ) ?? null,
    [announcements, currentView, dismissedIds],
  );

  const modalAnnouncement = expandedBanner ?? activePopup;
  const isBannerExpansion = Boolean(expandedBanner);

  return (
    <>
      {/* Top Banner Announcements */}
      {activeBanners.length > 0 && (
        <div className="relative z-40">
          {activeBanners.slice(0, 2).map((banner) => {
            const safeUrl = getSafeExternalUrl(banner.ctaUrl);
            const hasMedia =
              Boolean(banner.mediaUrl) &&
              banner.mediaType !== undefined &&
              banner.mediaType !== 'none';
            const variantClasses =
              banner.variant === 'orange'
                ? 'bg-[#FF5A1F] text-[#0A0A0C] border-b border-[#D9440D]'
                : banner.variant === 'blue'
                  ? 'bg-[#F0F9FF] dark:bg-[#0E1A24] text-[#0A0A0C] dark:text-[#BAE6FD] border-b border-[#BAE6FD] dark:border-[#7DD3FC]/30'
                  : 'bg-[#0A0A0C] text-white border-b border-zinc-800';

            return (
              <div key={banner.id} className={`${variantClasses} transition-colors`}>
                <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {hasMedia &&
                    banner.mediaType === 'image' &&
                    isSafeAnnouncementImageSrc(banner.mediaUrl) ? (
                      <button
                        type="button"
                        onClick={() => setExpandedBanner(banner)}
                        className="w-11 h-7 rounded-md overflow-hidden border border-black/20 shrink-0 cursor-pointer hover:opacity-90"
                        title="Expandir imagem do anúncio"
                      >
                        <img
                          src={banner.mediaUrl}
                          alt={banner.title}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ) : hasMedia && banner.mediaType === 'video' ? (
                      <button
                        type="button"
                        onClick={() => setExpandedBanner(banner)}
                        className="px-2 py-1 rounded-md bg-black/25 hover:bg-black/35 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        title="Assistir vídeo do anúncio"
                      >
                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                        <span>Vídeo</span>
                      </button>
                    ) : (
                      <Megaphone
                        className={`w-4 h-4 shrink-0 ${
                          banner.variant === 'black' ? 'text-[#FF5A1F]' : ''
                        }`}
                        aria-hidden="true"
                      />
                    )}

                    <p className="truncate sm:whitespace-normal">
                      <span className="font-bold mr-1.5">{banner.title}</span>
                      <span className="opacity-90">{banner.message}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {hasMedia && (
                      <button
                        type="button"
                        onClick={() => setExpandedBanner(banner)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                          banner.variant === 'orange'
                            ? 'bg-[#0A0A0C]/15 hover:bg-[#0A0A0C]/25 text-[#0A0A0C]'
                            : 'bg-white/10 hover:bg-white/20'
                        }`}
                      >
                        {banner.mediaType === 'video' ? (
                          <Film className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <ImageIcon className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>{banner.mediaType === 'video' ? 'Assistir' : 'Ver'}</span>
                      </button>
                    )}

                    {banner.ctaLabel && safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap transition-opacity hover:opacity-85 ${
                          banner.variant === 'orange'
                            ? 'bg-[#0A0A0C] text-white'
                            : 'bg-[#FF5A1F] text-[#0A0A0C]'
                        }`}
                      >
                        <span>{banner.ctaLabel}</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    )}
                    {banner.ctaLabel && !safeUrl && onCtaAction && (
                      <button
                        type="button"
                        onClick={onCtaAction}
                        className={`px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-opacity hover:opacity-85 ${
                          banner.variant === 'orange'
                            ? 'bg-[#0A0A0C] text-white'
                            : 'bg-[#FF5A1F] text-[#0A0A0C]'
                        }`}
                      >
                        {banner.ctaLabel}
                      </button>
                    )}
                    {banner.dismissible && (
                      <button
                        type="button"
                        onClick={() => handleDismiss(banner.id)}
                        aria-label="Fechar anúncio"
                        className="p-1 rounded-md opacity-70 hover:opacity-100 cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Centered Popup Announcement (Text, Auto-Framed Image, or Auto-Framed Video) */}
      <AnimatePresence>
        {modalAnnouncement && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A0A0C]/75 backdrop-blur-sm">
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="popup-announcement-title"
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ duration: 0.22 }}
              className={`w-full ${
                modalAnnouncement.mediaType && modalAnnouncement.mediaType !== 'none'
                  ? 'max-w-lg'
                  : 'max-w-md'
              } max-h-[92vh] overflow-y-auto paguei-scroll rounded-2xl border shadow-2xl ${
                modalAnnouncement.variant === 'black'
                  ? 'bg-[#0A0A0C] text-white border-zinc-800'
                  : modalAnnouncement.variant === 'blue'
                    ? 'bg-[#F0F9FF] dark:bg-[#14161D] text-[#0A0A0C] dark:text-white border-[#BAE6FD] dark:border-zinc-800'
                    : 'bg-white dark:bg-[#14161D] text-[#0A0A0C] dark:text-white border-[#FF5A1F]/40'
              }`}
            >
              <div
                className={`px-5 py-3.5 flex items-center justify-between gap-3 sticky top-0 z-10 ${
                  modalAnnouncement.variant === 'orange'
                    ? 'bg-[#FF5A1F] text-[#0A0A0C]'
                    : modalAnnouncement.variant === 'blue'
                      ? 'bg-[#7DD3FC] text-[#0A0A0C]'
                      : 'bg-[#14161D] text-white border-b border-zinc-800'
                }`}
              >
                <div className="flex items-center gap-2 font-display text-sm font-extrabold">
                  {modalAnnouncement.mediaType === 'video' ? (
                    <Film className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : modalAnnouncement.mediaType === 'image' ? (
                    <ImageIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {modalAnnouncement.mediaType === 'video'
                      ? 'Anúncio em Vídeo'
                      : modalAnnouncement.mediaType === 'image'
                        ? 'Anúncio em Destaque'
                        : 'Aviso do Sistema'}
                  </span>
                </div>
                {(isBannerExpansion || modalAnnouncement.dismissible) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isBannerExpansion) {
                        setExpandedBanner(null);
                      } else {
                        handleDismiss(modalAnnouncement.id);
                      }
                    }}
                    aria-label="Fechar popup"
                    className="p-1 rounded-lg opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Automatically Framed Media Hero (Image or Video) */}
              {modalAnnouncement.mediaType &&
                modalAnnouncement.mediaType !== 'none' &&
                modalAnnouncement.mediaUrl && (
                  <AnnouncementMediaFrame
                    mediaType={modalAnnouncement.mediaType}
                    mediaUrl={modalAnnouncement.mediaUrl}
                    mediaFrame={modalAnnouncement.mediaFrame}
                    autoplayVideo={modalAnnouncement.autoplayVideo}
                    title={modalAnnouncement.title}
                  />
                )}

              <div className="p-5 sm:p-6 space-y-4">
                <h3
                  id="popup-announcement-title"
                  className="font-display text-lg sm:text-xl font-extrabold leading-tight"
                >
                  {modalAnnouncement.title}
                </h3>
                <p
                  className={`text-sm leading-relaxed ${
                    modalAnnouncement.variant === 'black'
                      ? 'text-zinc-300'
                      : 'text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {modalAnnouncement.message}
                </p>

                <div className="pt-2 flex items-center justify-end gap-3">
                  {(isBannerExpansion || modalAnnouncement.dismissible) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isBannerExpansion) {
                          setExpandedBanner(null);
                        } else {
                          handleDismiss(modalAnnouncement.id);
                        }
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-[#0A0A0C] dark:hover:text-white cursor-pointer"
                    >
                      Fechar
                    </button>
                  )}

                  {modalAnnouncement.ctaLabel && getSafeExternalUrl(modalAnnouncement.ctaUrl) && (
                    <a
                      href={getSafeExternalUrl(modalAnnouncement.ctaUrl) ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        if (isBannerExpansion) setExpandedBanner(null);
                        else handleDismiss(modalAnnouncement.id);
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold inline-flex items-center gap-1.5"
                    >
                      <span>{modalAnnouncement.ctaLabel}</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  )}

                  {modalAnnouncement.ctaLabel && !getSafeExternalUrl(modalAnnouncement.ctaUrl) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isBannerExpansion) setExpandedBanner(null);
                        else handleDismiss(modalAnnouncement.id);
                        onCtaAction?.();
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#E5480F] text-[#0A0A0C] text-xs font-extrabold cursor-pointer"
                    >
                      {modalAnnouncement.ctaLabel}
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

interface ProfileNotificationsStripProps {
  announcements: PlatformAnnouncement[];
  target: AnnouncementTarget;
}

export function ProfileNotificationsStrip({
  announcements,
  target,
}: ProfileNotificationsStripProps) {
  const [dismissed, setDismissed] = useState<string[]>(() => getDismissedIds());

  const notifications = useMemo(
    () =>
      announcements.filter(
        (a) =>
          a.type === 'notification' &&
          matchesTarget(a, target) &&
          !dismissed.includes(a.id),
      ),
    [announcements, target, dismissed],
  );

  if (notifications.length === 0) return null;

  const dismiss = (id: string) => {
    setDismissed((prev) => {
      const next = [...prev, id];
      saveDismissedIds(next);
      return next;
    });
  };

  return (
    <div className="space-y-2.5 mb-6" aria-label="Notificações do perfil">
      {notifications.map((item) => {
        const safeUrl = getSafeExternalUrl(item.ctaUrl);
        const hasMedia = Boolean(item.mediaUrl && item.mediaType && item.mediaType !== 'none');
        const cardStyle =
          item.variant === 'orange'
            ? 'bg-[#FF5A1F]/10 dark:bg-[#FF5A1F]/15 border-[#FF5A1F]/35 text-[#0A0A0C] dark:text-white'
            : item.variant === 'black'
              ? 'bg-[#0A0A0C] border-zinc-800 text-white'
              : 'bg-[#F0F9FF] dark:bg-[#0E1A24] border-[#BAE6FD] dark:border-[#7DD3FC]/30 text-[#0A0A0C] dark:text-white';

        return (
          <div
            key={item.id}
            className={`rounded-xl border overflow-hidden ${cardStyle}`}
          >
            {hasMedia && (
              <AnnouncementMediaFrame
                mediaType={item.mediaType}
                mediaUrl={item.mediaUrl}
                mediaFrame={item.mediaFrame}
                autoplayVideo={item.autoplayVideo}
                title={item.title}
                compact={true}
              />
            )}
            <div className="px-4 py-3 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    item.variant === 'orange'
                      ? 'bg-[#FF5A1F] text-[#0A0A0C]'
                      : item.variant === 'black'
                        ? 'bg-zinc-800 text-[#7DD3FC]'
                        : 'bg-[#0A0A0C] text-[#7DD3FC]'
                  }`}
                >
                  <Bell className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold leading-snug">{item.title}</div>
                  <p
                    className={`text-xs mt-0.5 leading-relaxed ${
                      item.variant === 'black'
                        ? 'text-zinc-300'
                        : 'text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {item.message}
                  </p>
                  {item.ctaLabel && safeUrl && (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[#D9440D] dark:text-[#FF5A1F] hover:underline"
                    >
                      <span>{item.ctaLabel}</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>

              {item.dismissible && (
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label="Dispensar notificação"
                  className="p-1 rounded-md opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
