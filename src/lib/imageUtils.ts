import type { ChatImageAttachment } from '../types/rag';

export const ALLOWED_IMAGE_MIME_TYPES = new Set<ChatImageAttachment['mimeType']>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const MAX_ATTACHED_IMAGES = 4;
export const MAX_IMAGE_DIMENSION = 1280;
export const DEFAULT_IMAGE_QUALITY = 0.82;

export function isSupportedImageMime(mime: string): mime is ChatImageAttachment['mimeType'] {
  return ALLOWED_IMAGE_MIME_TYPES.has(mime as ChatImageAttachment['mimeType']);
}

/**
 * Pure aspect-ratio preserving resize dimension calculator.
 */
export function computeTargetDimensions(
  width: number,
  height: number,
  maxDimension = MAX_IMAGE_DIMENSION
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const longest = Math.max(safeW, safeH);
  if (longest <= maxDimension) {
    return { width: safeW, height: safeH };
  }
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

/**
 * Parse a base64 image data URL into its MIME type and raw base64 payload.
 */
export function parseImageDataUrl(dataUrl: string): {
  mimeType: ChatImageAttachment['mimeType'];
  base64: string;
} | null {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl.trim()
  );
  if (!match) return null;
  const mime = match[1];
  const base64 = match[2];
  if (!isSupportedImageMime(mime) || base64.length < 8) return null;
  return { mimeType: mime, base64 };
}

/**
 * Normalize an incoming image Blob/File in the browser: downscale large field
 * photos (e.g. 12MP phone shots) to <= 1280px JPEG for fast mobile upload and
 * compact IndexedDB persistence.
 */
export async function compressImageFileToAttachment(
  file: Blob,
  options: {
    name?: string;
    source: ChatImageAttachment['source'];
    maxDimension?: number;
    quality?: number;
  }
): Promise<ChatImageAttachment> {
  const maxDim = options.maxDimension ?? MAX_IMAGE_DIMENSION;
  const quality = options.quality ?? DEFAULT_IMAGE_QUALITY;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取该图片文件，请确认格式为 JPG / PNG / WebP'));
      el.src = objectUrl;
    });

    const target = computeTargetDimensions(img.naturalWidth, img.naturalHeight, maxDim);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('浏览器不支持图像处理上下文');
    }
    ctx.drawImage(img, 0, 0, target.width, target.height);

    const outputMime: ChatImageAttachment['mimeType'] =
      file.type === 'image/png' && target.width * target.height < 640 * 640
        ? 'image/png'
        : 'image/jpeg';
    const dataUrl = canvas.toDataURL(outputMime, quality);
    const parsed = parseImageDataUrl(dataUrl);
    if (!parsed) {
      throw new Error('图片编码失败，请重试');
    }

    return {
      id: `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name:
        options.name?.trim() ||
        (options.source === 'camera' ? `现场拍照_${new Date().toTimeString().slice(0, 8)}` : '现场图片'),
      mimeType: parsed.mimeType,
      base64: parsed.base64,
      dataUrl,
      source: options.source,
      width: target.width,
      height: target.height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Capture a frame directly from an active HTMLVideoElement into a compressed attachment.
 */
export function captureVideoFrameToAttachment(
  video: HTMLVideoElement,
  maxDimension = MAX_IMAGE_DIMENSION,
  quality = DEFAULT_IMAGE_QUALITY
): ChatImageAttachment {
  if (!video.videoWidth || !video.videoHeight) {
    throw new Error('摄像头画面尚未就绪，请稍候重试');
  }
  const target = computeTargetDimensions(video.videoWidth, video.videoHeight, maxDimension);
  const canvas = document.createElement('canvas');
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('浏览器不支持画面截取');
  }
  ctx.drawImage(video, 0, 0, target.width, target.height);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const parsed = parseImageDataUrl(dataUrl);
  if (!parsed) {
    throw new Error('拍照编码失败，请重试');
  }
  const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
  return {
    id: `cam-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: `现场拍照_${stamp}.jpg`,
    mimeType: parsed.mimeType,
    base64: parsed.base64,
    dataUrl,
    source: 'camera',
    width: target.width,
    height: target.height,
  };
}
