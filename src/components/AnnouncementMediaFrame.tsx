import { useEffect, useMemo, useState } from 'react';
import { Film, ImageIcon } from 'lucide-react';
import type { AnnouncementMediaFrame as MediaFrameOption, AnnouncementMediaType } from '../types/paguei';
import {
  detectIdealFrameFromDimensions,
  getFrameAspectClass,
  isSafeAnnouncementImageSrc,
  resolveAnnouncementVideo,
} from '../utils/announcementMediaHelper';

interface AnnouncementMediaFrameProps {
  mediaType?: AnnouncementMediaType;
  mediaUrl?: string;
  mediaFrame?: MediaFrameOption;
  title: string;
  autoplayVideo?: boolean;
  compact?: boolean;
  className?: string;
}

/**
 * Automatically frames announcement images & videos into their ideal aspect ratio
 * (16:9 widescreen, 4:3 classic, 1:1 square, or 9:16 vertical) with zero distortion.
 */
export function AnnouncementMediaFrame({
  mediaType = 'none',
  mediaUrl,
  mediaFrame = 'auto',
  title,
  autoplayVideo = false,
  compact = false,
  className = '',
}: AnnouncementMediaFrameProps) {
  const [detectedFrame, setDetectedFrame] = useState<Exclude<MediaFrameOption, 'auto'>>('16:9');
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
    setDetectedFrame('16:9');
  }, [mediaUrl, mediaType]);

  const resolvedVideo = useMemo(
    () => (mediaType === 'video' ? resolveAnnouncementVideo(mediaUrl) : null),
    [mediaType, mediaUrl],
  );

  if (!mediaUrl || mediaType === 'none') return null;

  if (mediaType === 'image') {
    if (!isSafeAnnouncementImageSrc(mediaUrl) || loadFailed) {
      return (
        <div
          className={`w-full aspect-video rounded-xl bg-[#0A0A0C] border border-zinc-800 flex flex-col items-center justify-center gap-1.5 text-zinc-400 text-xs ${className}`}
        >
          <ImageIcon className="w-5 h-5 text-[#FF5A1F]" aria-hidden="true" />
          <span>Imagem indisponível</span>
        </div>
      );
    }

    const activeFrame: Exclude<MediaFrameOption, 'auto'> =
      mediaFrame === 'auto' ? detectedFrame : mediaFrame;
    const isNarrowFrame = activeFrame === '1:1' || activeFrame === '9:16';

    return (
      <div
        className={`w-full overflow-hidden bg-[#0A0A0C] ${isNarrowFrame ? 'flex items-center justify-center px-3 py-2' : ''} ${className}`}
      >
        <div className={`relative overflow-hidden ${getFrameAspectClass(activeFrame, compact)} ${isNarrowFrame ? 'rounded-xl' : ''}`}>
          <img
            src={mediaUrl}
            alt={title}
            loading="lazy"
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth && img.naturalHeight) {
                setDetectedFrame(detectIdealFrameFromDimensions(img.naturalWidth, img.naturalHeight));
              }
            }}
            onError={() => setLoadFailed(true)}
            className="w-full h-full object-cover object-center block"
          />
          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-mono text-zinc-200 pointer-events-none">
            {activeFrame}
          </span>
        </div>
      </div>
    );
  }

  if (mediaType === 'video') {
    if (!resolvedVideo || loadFailed) {
      return (
        <div
          className={`w-full aspect-video rounded-xl bg-[#0A0A0C] border border-zinc-800 flex flex-col items-center justify-center gap-1.5 text-zinc-400 text-xs ${className}`}
        >
          <Film className="w-5 h-5 text-[#FF5A1F]" aria-hidden="true" />
          <span>Vídeo inválido ou indisponível</span>
        </div>
      );
    }

    const activeFrame: Exclude<MediaFrameOption, 'auto'> =
      mediaFrame === 'auto'
        ? resolvedVideo.kind === 'video_embed'
          ? resolvedVideo.recommendedFrame
          : detectedFrame
        : mediaFrame;
    const isNarrowFrame = activeFrame === '1:1' || activeFrame === '9:16';

    if (resolvedVideo.kind === 'video_embed') {
      const embedSrc = autoplayVideo
        ? `${resolvedVideo.src}${resolvedVideo.src.includes('?') ? '&' : '?'}autoplay=1&mute=1`
        : resolvedVideo.src;

      return (
        <div
          className={`w-full overflow-hidden bg-[#0A0A0C] ${isNarrowFrame ? 'flex items-center justify-center px-3 py-2' : ''} ${className}`}
        >
          <div className={`relative overflow-hidden ${getFrameAspectClass(activeFrame, compact)} ${isNarrowFrame ? 'rounded-xl' : ''}`}>
            <iframe
              src={embedSrc}
              title={title}
              className="w-full h-full border-0 block"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        </div>
      );
    }

    return (
      <div
        className={`w-full overflow-hidden bg-[#0A0A0C] ${isNarrowFrame ? 'flex items-center justify-center px-3 py-2' : ''} ${className}`}
      >
        <div className={`relative overflow-hidden ${getFrameAspectClass(activeFrame, compact)} ${isNarrowFrame ? 'rounded-xl' : ''}`}>
          <video
            src={resolvedVideo.src}
            controls
            playsInline
            autoPlay={autoplayVideo}
            muted={autoplayVideo}
            loop={autoplayVideo}
            preload="metadata"
            onLoadedMetadata={(e) => {
              const vid = e.currentTarget;
              if (vid.videoWidth && vid.videoHeight) {
                setDetectedFrame(detectIdealFrameFromDimensions(vid.videoWidth, vid.videoHeight));
              }
            }}
            onError={() => setLoadFailed(true)}
            className="w-full h-full object-cover object-center block"
          />
          <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-mono text-zinc-200 pointer-events-none">
            {activeFrame}
          </span>
        </div>
      </div>
    );
  }

  return null;
}
