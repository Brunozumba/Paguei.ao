/**
 * Safe announcement media helper for Images & Videos with Automatic Ideal Framing.
 * - Images: strictly allows JPEG/PNG/WebP (blocks SVG/HTML XSS), detects orientation
 *   automatically, and frames cleanly into ideal aspect ratio (16:9, 1:1, or 9:16).
 * - Videos: supports MP4/WebM/OGG direct uploads or HTTPS URLs, plus YouTube & Vimeo
 *   links normalized into strict privacy-enhanced embed URLs with auto-framing.
 */

import type { AnnouncementMediaFrame } from '../types/paguei';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/ogg']);
const MAX_IMAGE_BYTES = 6 * 1024 * 1024; // 6 MB
const MAX_VIDEO_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB local data URL cap

export type ResolvedMediaKind = 'image' | 'video_file' | 'video_embed' | 'invalid';

export interface ResolvedAnnouncementMedia {
  kind: ResolvedMediaKind;
  src: string;
  recommendedFrame: Exclude<AnnouncementMediaFrame, 'auto'>;
  providerLabel: string;
}

export function isSafeAnnouncementImageSrc(raw?: string | null): raw is string {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.length <= 2_500_000;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function resolveAnnouncementVideo(raw?: string | null): ResolvedAnnouncementMedia | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Uploaded data URL video (MP4 / WebM / OGG only)
  if (/^data:video\/(mp4|webm|ogg);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    if (trimmed.length > 12_000_000) return null;
    return {
      kind: 'video_file',
      src: trimmed,
      recommendedFrame: '16:9',
      providerLabel: 'Vídeo Carregado',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

  // YouTube standard, short links, embed, and Shorts
  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtu.be' ||
    host === 'youtube-nocookie.com'
  ) {
    let videoId = '';
    let isShort = false;

    if (host === 'youtu.be') {
      videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (parsed.pathname.startsWith('/shorts/')) {
      videoId = parsed.pathname.split('/')[2] || '';
      isShort = true;
    } else if (parsed.pathname.startsWith('/embed/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    } else {
      videoId = parsed.searchParams.get('v') || '';
    }

    if (/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      return {
        kind: 'video_embed',
        src: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`,
        recommendedFrame: isShort ? '9:16' : '16:9',
        providerLabel: isShort ? 'YouTube Shorts' : 'YouTube',
      };
    }
    return null;
  }

  // Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const match = parsed.pathname.match(/\/(?:video\/)?(\d{6,12})/);
    if (match?.[1]) {
      return {
        kind: 'video_embed',
        src: `https://player.vimeo.com/video/${match[1]}?title=0&byline=0&portrait=0`,
        recommendedFrame: '16:9',
        providerLabel: 'Vimeo',
      };
    }
    return null;
  }

  // Direct MP4 / WebM / OGG video link
  return {
    kind: 'video_file',
    src: parsed.toString(),
    recommendedFrame: '16:9',
    providerLabel: 'Vídeo Direto',
  };
}

export function detectIdealFrameFromDimensions(
  width: number,
  height: number,
): Exclude<AnnouncementMediaFrame, 'auto'> {
  if (!width || !height) return '16:9';
  const ratio = width / height;
  if (ratio >= 1.45) return '16:9';
  if (ratio >= 1.15) return '4:3';
  if (ratio >= 0.85) return '1:1';
  return '9:16';
}

export function getFrameAspectClass(
  frame: Exclude<AnnouncementMediaFrame, 'auto'>,
  compact = false,
): string {
  switch (frame) {
    case '16:9':
      return 'aspect-video w-full';
    case '4:3':
      return 'aspect-[4/3] w-full';
    case '1:1':
      return compact ? 'aspect-square w-full max-w-[260px] mx-auto' : 'aspect-square w-full max-w-[360px] mx-auto';
    case '9:16':
      return compact ? 'aspect-[9/16] max-h-[260px] mx-auto' : 'aspect-[9/16] max-h-[380px] mx-auto';
  }
}

export function getFrameLabel(frame: AnnouncementMediaFrame | undefined): string {
  switch (frame) {
    case '16:9':
      return '16:9 Widescreen';
    case '4:3':
      return '4:3 Clássico';
    case '1:1':
      return '1:1 Quadrado';
    case '9:16':
      return '9:16 Vertical';
    default:
      return 'Automático (Ideal)';
  }
}

/**
 * Validates and center-crops an uploaded announcement image into its ideal aspect ratio
 * so banners and popups always look crisp and balanced with zero distortion.
 */
export async function processAnnouncementImageFile(
  file: File,
  preferredFrame: AnnouncementMediaFrame = 'auto',
): Promise<{ dataUrl: string; detectedFrame: Exclude<AnnouncementMediaFrame, 'auto'> }> {
  if (!ALLOWED_IMAGE_MIMES.has(file.type)) {
    throw new Error('Formato de imagem inválido. Utilize JPG, PNG ou WebP.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Imagem demasiado grande. Máximo permitido: 6 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const targetFrame: Exclude<AnnouncementMediaFrame, 'auto'> =
      preferredFrame === 'auto' ? detectIdealFrameFromDimensions(natW, natH) : preferredFrame;

    const targetDims: Record<Exclude<AnnouncementMediaFrame, 'auto'>, { w: number; h: number }> = {
      '16:9': { w: 960, h: 540 },
      '4:3': { w: 880, h: 660 },
      '1:1': { w: 720, h: 720 },
      '9:16': { w: 540, h: 960 },
    };

    const { w: outW, h: outH } = targetDims[targetFrame];
    const targetRatio = outW / outH;
    const srcRatio = natW / natH;

    let sx = 0;
    let sy = 0;
    let sw = natW;
    let sh = natH;

    if (srcRatio > targetRatio) {
      sw = Math.round(natH * targetRatio);
      sx = Math.round((natW - sw) / 2);
    } else {
      sh = Math.round(natW / targetRatio);
      sy = Math.round((natH - sh) / 2);
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível processar a imagem no navegador.');
    }

    ctx.fillStyle = '#0A0A0C';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    if (!isSafeAnnouncementImageSrc(dataUrl)) {
      throw new Error('A imagem processada excedeu o limite seguro.');
    }
    return { dataUrl, detectedFrame: targetFrame };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Validates an uploaded MP4/WebM/OGG video file, auto-detects its natural aspect ratio,
 * and returns a safe base64 Data URL for immediate preview & announcement playback.
 */
export async function processAnnouncementVideoFile(
  file: File,
): Promise<{ dataUrl: string; detectedFrame: Exclude<AnnouncementMediaFrame, 'auto'> }> {
  if (!ALLOWED_VIDEO_MIMES.has(file.type)) {
    throw new Error('Formato de vídeo inválido. Utilize MP4, WebM ou OGG (ou cole link YouTube/Vimeo).');
  }
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    throw new Error('Vídeo excede 8 MB para carregamento direto. Para vídeos maiores, cole um link HTTPS, YouTube ou Vimeo.');
  }

  const objectUrl = URL.createObjectURL(file);
  let detectedFrame: Exclude<AnnouncementMediaFrame, 'auto'> = '16:9';
  try {
    detectedFrame = await new Promise<Exclude<AnnouncementMediaFrame, 'auto'>>((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.onloadedmetadata = () => {
        resolve(detectIdealFrameFromDimensions(video.videoWidth, video.videoHeight));
      };
      video.onerror = () => resolve('16:9');
      video.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      if (!res.startsWith('data:video/')) {
        reject(new Error('Falha ao converter o vídeo carregado.'));
        return;
      }
      resolve(res);
    };
    reader.onerror = () => reject(new Error('Erro ao ler o ficheiro de vídeo.'));
    reader.readAsDataURL(file);
  });

  return { dataUrl, detectedFrame };
}
