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

export const FIRESTORE_SAFE_EXAM_BYTES = 820_000;

/**
 * Estimates UTF-8 byte length of a string (works identically in Browser & Node.js).
 */
export function estimateUtf8Bytes(input: string): number {
  if (!input) return 0;
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input).length;
  }
  return unescape(encodeURIComponent(input)).length;
}

/**
 * Ensures an exam's questions array fits safely below Firestore's 1 MiB document limit.
 * Preserves 100% of question text, options, answers, passages, LaTeX, and explanations;
 * only trims oversized inline base64 `imageUrl`s if total JSON size exceeds maxBytes.
 */
export function trimExamQuestionsToFirestoreBudget<T extends Record<string, any>>(
  questions: T[],
  maxBytes: number = FIRESTORE_SAFE_EXAM_BYTES
): { questions: T[]; trimmedInlineImages: number; estimatedBytes: number } {
  const cloned = (questions || []).slice(0, 150).map((q) => ({ ...q }));
  let bytes = estimateUtf8Bytes(JSON.stringify(cloned));
  if (bytes <= maxBytes) {
    return { questions: cloned, trimmedInlineImages: 0, estimatedBytes: bytes };
  }

  let trimmedInlineImages = 0;

  // Pass 1: Strip oversized inline base64 imageUrl data URLs (> 12 KB) from heaviest questions first
  const byImgSize = cloned
    .map((q, idx) => ({
      idx,
      imgLen: typeof q.imageUrl === 'string' && q.imageUrl.startsWith('data:') ? q.imageUrl.length : 0,
    }))
    .filter((item) => item.imgLen > 12_000)
    .sort((a, b) => b.imgLen - a.imgLen);

  for (const item of byImgSize) {
    if (bytes <= maxBytes) break;
    delete cloned[item.idx].imageUrl;
    trimmedInlineImages++;
    bytes = estimateUtf8Bytes(JSON.stringify(cloned));
  }

  // Pass 2: If still above budget (e.g. massive raw SVGs), trim oversized illustrationSvg > 30 KB
  if (bytes > maxBytes) {
    for (let i = 0; i < cloned.length && bytes > maxBytes; i++) {
      const svg = cloned[i].illustrationSvg;
      if (typeof svg === 'string' && svg.length > 30_000) {
        delete cloned[i].illustrationSvg;
        trimmedInlineImages++;
        bytes = estimateUtf8Bytes(JSON.stringify(cloned));
      }
    }
  }

  return { questions: cloned, trimmedInlineImages, estimatedBytes: bytes };
}

export interface ClassifiedAuthError {
  code: string;
  message: string;
  needsAuthorizedDomain: boolean;
  hostname: string;
  consoleUrl: string;
}

/**
 * Classifies Firebase Auth errors into clear Vietnamese messages and detects Render/custom domain
 * `auth/unauthorized-domain` so the UI can show a 1-click Copy Hostname + Firebase Console fix card.
 */
export function classifyFirebaseAuthError(
  error: unknown,
  currentHostname: string = '',
  projectId: string = 'gen-lang-client-0244611000'
): ClassifiedAuthError {
  const rawCode = String((error as any)?.code || '');
  const rawMessage = String((error as any)?.message || error || '');
  const combined = `${rawCode} ${rawMessage}`.toLowerCase();
  const safeHost = String(currentHostname || '').trim();
  const consoleUrl = `https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/authentication/settings`;

  if (combined.includes('auth/unauthorized-domain') || combined.includes('unauthorized-domain')) {
    return {
      code: 'auth/unauthorized-domain',
      message: safeHost
        ? `Tên miền "${safeHost}" chưa được thêm vào danh sách Miền được ủy quyền (Authorized domains) của Firebase.`
        : 'Tên miền web hiện tại (Render) chưa được cấp phép đăng nhập Google trong Firebase Console.',
      needsAuthorizedDomain: true,
      hostname: safeHost,
      consoleUrl,
    };
  }

  if (combined.includes('auth/popup-closed-by-user') || combined.includes('auth/cancelled-popup-request')) {
    return {
      code: 'auth/popup-closed-by-user',
      message: 'Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất. Vui lòng bấm thử lại.',
      needsAuthorizedDomain: false,
      hostname: safeHost,
      consoleUrl,
    };
  }

  if (combined.includes('auth/popup-blocked')) {
    return {
      code: 'auth/popup-blocked',
      message: 'Trình duyệt đang chặn cửa sổ bật lên (Pop-up). Hãy cho phép Pop-up cho trang web này rồi thử lại.',
      needsAuthorizedDomain: false,
      hostname: safeHost,
      consoleUrl,
    };
  }

  if (combined.includes('auth/network-request-failed')) {
    return {
      code: 'auth/network-request-failed',
      message: 'Lỗi kết nối mạng tới máy chủ Google/Firebase. Vui lòng kiểm tra Internet rồi thử lại.',
      needsAuthorizedDomain: false,
      hostname: safeHost,
      consoleUrl,
    };
  }

  return {
    code: rawCode || 'auth/unknown',
    message: rawMessage || 'Không thể đăng nhập bằng Google lúc này. Vui lòng thử lại.',
    needsAuthorizedDomain: false,
    hostname: safeHost,
    consoleUrl,
  };
}

