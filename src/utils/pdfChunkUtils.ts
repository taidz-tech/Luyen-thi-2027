/**
 * Pure utilities for Firestore PDF chunking, ID sanitization, and blank-page canvas detection.
 */

export const MAX_FIRESTORE_ID_LEN = 128;
export const DEFAULT_PDF_CHUNK_CHARS = 480000; // ~480 KB per chunk, safely under Firestore 1 MiB doc limit

/**
 * Normalizes any document/exam ID to match Firestore security rule pattern ^[a-zA-Z0-9_\-]+$ (1..128 chars).
 */
export function sanitizeFirestoreId(rawId: string, fallbackPrefix = 'item'): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_FIRESTORE_ID_LEN);

  if (cleaned.length >= 1) return cleaned;
  return `${fallbackPrefix}-${Date.now()}`;
}

/**
 * Slices a base64 PDF payload into bounded Firestore-safe chunks (< 650,000 chars each).
 */
export function sliceBase64IntoChunks(
  base64Payload: string,
  chunkSize: number = DEFAULT_PDF_CHUNK_CHARS
): string[] {
  const clean = String(base64Payload || '')
    .replace(/^data:[^;]+;base64,/, '')
    .replace(/\s+/g, '');

  if (!clean) return [];
  const safeSize = Math.max(10000, Math.min(600000, Math.floor(chunkSize)));
  const chunks: string[] = [];
  for (let offset = 0; offset < clean.length; offset += safeSize) {
    chunks.push(clean.slice(offset, offset + safeSize));
  }
  return chunks;
}

/**
 * Reassembles ordered chunk documents back into a clean base64 string.
 */
export function reassembleBase64Chunks(
  chunks: Array<{ chunkIndex: number; data: string }>
): string {
  if (!Array.isArray(chunks) || chunks.length === 0) return '';
  return [...chunks]
    .sort((a, b) => a.chunkIndex - b.chunkIndex)
    .map((c) => c.data || '')
    .join('');
}

/**
 * Computes an adaptive safe PDF render scale so high-DPI scanned/Canva/A3 PDFs never exceed
 * browser Canvas backing-store limits (which silently produce 100% blank white pages!).
 */
export function computeSafePdfScale(
  pageWidth: number,
  pageHeight: number,
  requestedScale: number = 1.4,
  maxDimension: number = 1800,
  maxPixelArea: number = 2_600_000
): number {
  const w = Math.max(1, pageWidth || 600);
  const h = Math.max(1, pageHeight || 800);
  const target = Math.max(0.25, Math.min(3.0, requestedScale || 1.4));

  const dimScale = maxDimension / Math.max(w, h);
  const areaScale = Math.sqrt(maxPixelArea / (w * h));
  const safeMax = Math.min(dimScale, areaScale);

  return Math.max(0.2, Math.min(target, safeMax));
}

/**
 * Fast grid pixel sampler: detects whether a rendered PDF canvas is virtually 100% solid white
 * (typical failure mode when PDF.js misses CMaps, WASM JPX/JBIG2 decoders, or fails font/alpha compositing).
 */
export function isPixelDataVirtuallyBlank(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number
): boolean {
  if (!rgba || width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return true;
  }

  const cols = Math.min(24, width);
  const rows = Math.min(32, height);
  let totalSampled = 0;
  let nonWhiteCount = 0;

  for (let r = 0; r < rows; r++) {
    const y = Math.min(height - 1, Math.floor(((r + 0.5) * height) / rows));
    for (let c = 0; c < cols; c++) {
      const x = Math.min(width - 1, Math.floor(((c + 0.5) * width) / cols));
      const idx = (y * width + x) * 4;
      const red = rgba[idx];
      const green = rgba[idx + 1];
      const blue = rgba[idx + 2];
      const alpha = rgba[idx + 3];
      totalSampled++;
      // Count any visible non-white pixel (dark text, gray lines, colored graphics)
      if (alpha > 10 && (red < 245 || green < 245 || blue < 245)) {
        nonWhiteCount++;
      }
    }
  }

  // If fewer than 0.3% of sampled points have any ink, the page rendered virtually blank
  return totalSampled > 0 && nonWhiteCount / totalSampled < 0.003;
}
