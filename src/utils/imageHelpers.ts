import { InventoryAsset } from '../types/inventory';

export const MAX_INVENTORY_PHOTOS = 4;

/**
 * Collects up to 4 deduplicated photos from an inventory asset (supports both photoUrls[] and legacy photoUrl).
 */
export function getAssetPhotos(
  asset?: Pick<InventoryAsset, 'photoUrl' | 'photoUrls'> | null
): string[] {
  if (!asset) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  if (Array.isArray(asset.photoUrls)) {
    for (const url of asset.photoUrls) {
      const trimmed = typeof url === 'string' ? url.trim() : '';
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        result.push(trimmed);
      }
      if (result.length >= MAX_INVENTORY_PHOTOS) return result;
    }
  }

  if (typeof asset.photoUrl === 'string') {
    const trimmed = asset.photoUrl.trim();
    if (trimmed && !seen.has(trimmed)) {
      result.push(trimmed);
    }
  }

  return result.slice(0, MAX_INVENTORY_PHOTOS);
}

/**
 * Compresses a captured mobile camera photo or uploaded image so up to 4 photos
 * stay clear when zoomed in while remaining well within Firestore's 1 MB document limit.
 */
export async function compressImageToDataUrl(
  file: File,
  maxDimension = 1024,
  quality = 0.72
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  // Skip re-encoding tiny images (< 140 KB)
  if (rawDataUrl.length < 190000) {
    return rawDataUrl;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file'));
      el.src = rawDataUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const compressed = canvas.toDataURL('image/jpeg', quality);
    return compressed.length < rawDataUrl.length ? compressed : rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}

async function resolvePhotoBlob(photoSrc: string): Promise<{ blob: Blob; ext: string } | null> {
  if (!photoSrc) return null;
  if (photoSrc.startsWith('data:')) {
    const match = photoSrc.match(/^data:([^;]+);base64,(.*)$/);
    if (!match) return null;
    const mime = match[1] || 'image/jpeg';
    const b64 = match[2] || '';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
    return { blob: new Blob([bytes], { type: mime }), ext };
  }

  try {
    const res = await fetch(photoSrc);
    if (!res.ok) return null;
    const blob = await res.blob();
    const mime = blob.type || 'image/jpeg';
    const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
    return { blob, ext };
  } catch {
    return null;
  }
}

/**
 * Downloads an inventory photo directly on both mobile (Android/iOS) and desktop browsers
 * by converting data URLs / remote images into a Blob object URL.
 */
export async function downloadAssetPhoto(
  photoSrc: string,
  baseFileName = 'inventory-photo'
): Promise<boolean> {
  if (!photoSrc) return false;
  const safeBase =
    baseFileName
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'inventory-photo';

  const resolved = await resolvePhotoBlob(photoSrc);
  if (resolved) {
    const url = URL.createObjectURL(resolved.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeBase}.${resolved.ext}`;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    return true;
  }

  const link = document.createElement('a');
  link.href = photoSrc;
  link.download = `${safeBase}.jpg`;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
}

/**
 * Uses the native mobile Share Sheet (e.g. Save Image to Photos on iOS/Android) when available,
 * falling back cleanly to direct file download.
 */
export async function savePhotoOnMobile(
  photoSrc: string,
  baseFileName = 'inventory-photo'
): Promise<'shared' | 'downloaded' | 'failed'> {
  if (!photoSrc) return 'failed';
  const safeBase =
    baseFileName
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'inventory-photo';

  try {
    const resolved = await resolvePhotoBlob(photoSrc);
    if (resolved && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const file = new File([resolved.blob], `${safeBase}.${resolved.ext}`, {
        type: resolved.blob.type || 'image/jpeg'
      });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: safeBase
        });
        return 'shared';
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return 'failed';
    }
  }

  const ok = await downloadAssetPhoto(photoSrc, baseFileName);
  return ok ? 'downloaded' : 'failed';
}

