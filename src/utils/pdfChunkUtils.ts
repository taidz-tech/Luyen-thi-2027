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
 * Sanitizes a Firestore database ID from env/config.
 * Rejects accidental Google Analytics measurement IDs (e.g. "G-8KDHPS0QZF") and defaults cleanly to "(default)".
 */
export function sanitizeFirestoreDatabaseId(rawDbId?: string | null): string {
  const trimmed = String(rawDbId || '').trim();
  if (!trimmed || trimmed === '(default)' || /^G-[A-Z0-9]{6,}$/i.test(trimmed)) {
    return '(default)';
  }
  return trimmed;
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
  needsEmailPasswordProvider: boolean;
  hostname: string;
  consoleUrl: string;
  providersConsoleUrl: string;
}

const PROFILE_SCHOOL_DELIMITER = ' ||| ';

/**
 * Encodes a user's display name and school into Firebase Auth `displayName`
 * so both fields follow the student/admin across every device and browser profile immediately.
 */
export function encodeUserProfileDisplay(name: string, school: string): string {
  const cleanName = String(name || '').replace(/\|\|\|/g, '').trim().slice(0, 80);
  const cleanSchool = String(school || '').replace(/\|\|\|/g, '').trim().slice(0, 100);
  if (!cleanSchool) return cleanName || 'Thí Sinh 2027';
  return `${cleanName || 'Thí Sinh 2027'}${PROFILE_SCHOOL_DELIMITER}${cleanSchool}`;
}

/**
 * Decodes Firebase Auth `displayName` back into `{ name, school }`.
 */
export function decodeUserProfileDisplay(
  displayName?: string | null,
  fallbackEmail?: string | null,
  defaultSchool = 'Thí Sinh Ôn Thi 2027'
): { name: string; school: string } {
  const raw = String(displayName || '').trim();
  const fallbackName = String(fallbackEmail || '').split('@')[0] || 'Thí Sinh 2027';
  if (!raw) {
    return { name: fallbackName, school: defaultSchool };
  }
  const sepIdx = raw.indexOf(PROFILE_SCHOOL_DELIMITER);
  if (sepIdx >= 0) {
    const parsedName = raw.slice(0, sepIdx).trim() || fallbackName;
    const parsedSchool = raw.slice(sepIdx + PROFILE_SCHOOL_DELIMITER.length).trim() || defaultSchool;
    return { name: parsedName, school: parsedSchool };
  }
  return { name: raw, school: defaultSchool };
}

/**
 * Classifies Firebase Auth errors into clear Vietnamese messages and detects:
 * - Render/custom domain `auth/unauthorized-domain` (Google Sign-In)
 * - Disabled Email/Password provider `auth/operation-not-allowed`
 * - Common Email/Password credential & registration errors
 */
export function classifyFirebaseAuthError(
  error: unknown,
  currentHostname: string = '',
  projectId: string = 'luyen-127fc'
): ClassifiedAuthError {
  const rawCode = String((error as any)?.code || '');
  const rawMessage = String((error as any)?.message || error || '');
  const combined = `${rawCode} ${rawMessage}`.toLowerCase();
  const safeHost = String(currentHostname || '').trim();
  const encodedProject = encodeURIComponent(projectId);
  const consoleUrl = `https://console.firebase.google.com/project/${encodedProject}/authentication/settings`;
  const providersConsoleUrl = `https://console.firebase.google.com/project/${encodedProject}/authentication/providers`;

  if (combined.includes('auth/unauthorized-domain') || combined.includes('unauthorized-domain')) {
    return {
      code: 'auth/unauthorized-domain',
      message: safeHost
        ? `Tên miền "${safeHost}" chưa được thêm vào danh sách Miền được ủy quyền (Authorized domains) của Firebase.`
        : 'Tên miền web hiện tại (Render) chưa được cấp phép đăng nhập Google trong Firebase Console.',
      needsAuthorizedDomain: true,
      needsEmailPasswordProvider: false,
      hostname: safeHost,
      consoleUrl,
      providersConsoleUrl,
    };
  }

  if (
    combined.includes('auth/operation-not-allowed') ||
    combined.includes('auth/admin-restricted-operation') ||
    combined.includes('auth/configuration-not-found') ||
    combined.includes('operation-not-allowed')
  ) {
    return {
      code: 'auth/operation-not-allowed',
      message:
        'Chức năng tài khoản Đám Mây bằng Email & Mật khẩu chưa được bật trong Firebase Console. Bật 1 lần duy nhất (10 giây) để mọi tài khoản đồng bộ trên mọi thiết bị & Render!',
      needsAuthorizedDomain: false,
      needsEmailPasswordProvider: true,
      hostname: safeHost,
      consoleUrl,
      providersConsoleUrl,
    };
  }

  if (combined.includes('auth/email-already-in-use')) {
    return {
      code: 'auth/email-already-in-use',
      message: 'Email này đã được đăng ký tài khoản đám mây trước đó. Vui lòng chuyển sang tab Đăng Nhập.',
      needsAuthorizedDomain: false,
      needsEmailPasswordProvider: false,
      hostname: safeHost,
      consoleUrl,
      providersConsoleUrl,
    };
  }

  if (
    combined.includes('auth/invalid-credential') ||
    combined.includes('auth/wrong-password') ||
    combined.includes('auth/user-not-found') ||
    combined.includes('auth/invalid-login-credentials')
  ) {
    return {
      code: 'auth/invalid-credential',
      message:
        'Email hoặc mật khẩu không đúng (hoặc tài khoản này trước đây đăng nhập bằng nút Google — hãy thử bấm "Đăng Nhập Nhanh Bằng Google").',
      needsAuthorizedDomain: false,
      needsEmailPasswordProvider: false,
      hostname: safeHost,
      consoleUrl,
      providersConsoleUrl,
    };
  }

  if (combined.includes('auth/weak-password')) {
    return {
      code: 'auth/weak-password',
      message: 'Mật khẩu quá yếu. Vui lòng đặt mật khẩu tối thiểu 6 ký tự.',
      needsAuthorizedDomain: false,
      needsEmailPasswordProvider: false,
      hostname: safeHost,
      consoleUrl,
      providersConsoleUrl,
    };
  }

  if (combined.includes('auth/invalid-email')) {
    return {
      code: 'auth/invalid-email',
      message: 'Định dạng Email không hợp lệ. Vui lòng kiểm tra lại.',
      needsAuthorizedDomain: false,
      needsEmailPasswordProvider: false,
      hostname: safeHost,
      consoleUrl,
      providersConsoleUrl,
    };
  }

  if (combined.includes('auth/too-many-requests')) {
    return {
      code: 'auth/too-many-requests',
      message: 'Bạn thao tác quá nhiều lần liên tiếp. Vui lòng đợi 1 phút rồi thử lại.',
      needsAuthorizedDomain: false,
      needsEmailPasswordProvider: false,
      hostname: safeHost,
      consoleUrl,
      providersConsoleUrl,
    };
  }

  if (combined.includes('auth/popup-closed-by-user') || combined.includes('auth/cancelled-popup-request')) {
    return {
      code: 'auth/popup-closed-by-user',
      message: 'Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất. Vui lòng bấm thử lại.',
      needsAuthorizedDomain: false,
      needsEmailPasswordProvider: false,
      hostname: safeHost,
      consoleUrl,
      providersConsoleUrl,
    };
  }

  if (combined.includes('auth/popup-blocked')) {
    return {
      code: 'auth/popup-blocked',
      message: 'Trình duyệt đang chặn cửa sổ bật lên (Pop-up). Hãy cho phép Pop-up cho trang web này rồi thử lại.',
      needsAuthorizedDomain: false,
      needsEmailPasswordProvider: false,
      hostname: safeHost,
      consoleUrl,
      providersConsoleUrl,
    };
  }

  if (combined.includes('auth/network-request-failed')) {
    return {
      code: 'auth/network-request-failed',
      message: 'Lỗi kết nối mạng tới máy chủ Google/Firebase. Vui lòng kiểm tra Internet rồi thử lại.',
      needsAuthorizedDomain: false,
      needsEmailPasswordProvider: false,
      hostname: safeHost,
      consoleUrl,
      providersConsoleUrl,
    };
  }

  return {
    code: rawCode || 'auth/unknown',
    message: rawMessage || 'Không thể kết nối xác thực lúc này. Vui lòng thử lại.',
    needsAuthorizedDomain: false,
    needsEmailPasswordProvider: false,
    hostname: safeHost,
    consoleUrl,
    providersConsoleUrl,
  };
}

export interface GuestUserProfile {
  id: string;
  name: string;
  email: string;
  school: string;
  role: 'user';
  isGuest: true;
  createdAt: number;
}

/**
 * Sanitizes optional Name & School entered by a guest student (no account or password needed).
 */
export function sanitizeGuestProfile(input: { name?: string; school?: string }): {
  name: string;
  school: string;
} {
  const cleanName = String(input?.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const cleanSchool = String(input?.school || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return {
    name: cleanName || 'Thí Sinh Tự Do',
    school: cleanSchool || 'Ôn Thi THPTQG & V-ACT 2027',
  };
}

/**
 * Builds a deterministic or freshly generated Guest Student profile so visitors enter the portal immediately.
 */
export function buildGuestUser(
  existingId?: string,
  overrides?: { name?: string; school?: string }
): GuestUserProfile {
  const safeId =
    existingId && /^guest-[a-zA-Z0-9_-]{4,64}$/.test(existingId)
      ? existingId
      : `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const profile = sanitizeGuestProfile(overrides || {});
  return {
    id: safeId,
    name: profile.name,
    email: '',
    school: profile.school,
    role: 'user',
    isGuest: true,
    createdAt: Date.now(),
  };
}



