import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeFirestoreId,
  sanitizeFirestoreDatabaseId,
  sliceBase64IntoChunks,
  reassembleBase64Chunks,
  computeSafePdfScale,
  isPixelDataVirtuallyBlank,
  trimExamQuestionsToFirestoreBudget,
  classifyFirebaseAuthError,
  encodeUserProfileDisplay,
  decodeUserProfileDisplay,
  sanitizeGuestProfile,
  buildGuestUser,
} from './pdfChunkUtils.ts';

test('sanitizeFirestoreId guarantees valid Firestore ID pattern and length', () => {
  assert.equal(sanitizeFirestoreId('exam-toan-2027_v1'), 'exam-toan-2027_v1');
  assert.equal(sanitizeFirestoreId('đề thi / 2027 @#$'), 'thi-2027');
  const longId = sanitizeFirestoreId('a'.repeat(200));
  assert.equal(longId.length, 128);
  assert.match(longId, /^[a-zA-Z0-9_-]+$/);
});

test('sanitizeFirestoreDatabaseId rejects accidental Google Analytics G-XXXX measurement IDs', () => {
  assert.equal(sanitizeFirestoreDatabaseId('G-8KDHPS0QZF'), '(default)');
  assert.equal(sanitizeFirestoreDatabaseId(''), '(default)');
  assert.equal(sanitizeFirestoreDatabaseId('(default)'), '(default)');
  assert.equal(sanitizeFirestoreDatabaseId('my-custom-db-1'), 'my-custom-db-1');
});

test('sliceBase64IntoChunks and reassembleBase64Chunks round-trip cleanly regardless of order', () => {
  const payload = 'JVBERi0xLjQK' + 'ABCD1234'.repeat(5000);
  const chunks = sliceBase64IntoChunks(`data:application/pdf;base64,${payload}`, 12000);
  assert.ok(chunks.length >= 4);
  assert.ok(chunks.every((c) => c.length <= 12000));

  const shuffled = chunks
    .map((data, chunkIndex) => ({ chunkIndex, data }))
    .reverse();
  assert.equal(reassembleBase64Chunks(shuffled), payload);
});

test('computeSafePdfScale caps huge scanned A3/300dpi PDF pages safely below canvas area limits', () => {
  // Normal A4 PDF (595 x 842 pt) stays crisp at requested 1.4x
  const normalScale = computeSafePdfScale(595, 842, 1.4);
  assert.equal(normalScale, 1.4);

  // Huge scanned 4000 x 5600 PDF gets clamped so canvas width/height <= 1800 and area <= 2.6M px
  const hugeScale = computeSafePdfScale(4000, 5600, 1.4);
  assert.ok(hugeScale * 5600 <= 1800.1);
  assert.ok(hugeScale * 4000 * (hugeScale * 5600) <= 2_600_001);
});

test('isPixelDataVirtuallyBlank distinguishes solid white failed renders from real rendered pages', () => {
  const w = 40;
  const h = 40;
  const allWhite = new Uint8ClampedArray(w * h * 4).fill(255);
  assert.equal(isPixelDataVirtuallyBlank(allWhite, w, h), true);

  // Add dark text pixels across a few rows
  const withText = new Uint8ClampedArray(allWhite);
  for (let y = 10; y < 14; y++) {
    for (let x = 5; x < 35; x++) {
      const i = (y * w + x) * 4;
      withText[i] = 20;
      withText[i + 1] = 20;
      withText[i + 2] = 20;
      withText[i + 3] = 255;
    }
  }
  assert.equal(isPixelDataVirtuallyBlank(withText, w, h), false);
});

test('trimExamQuestionsToFirestoreBudget preserves all questions while stripping oversized base64 images over budget', () => {
  const bigBase64 = 'data:image/png;base64,' + 'A'.repeat(450_000);
  const questions = [
    { id: 'q1', prompt: 'Câu 1: Tính $x^2 + 1$', imageUrl: bigBase64 },
    { id: 'q2', prompt: 'Câu 2: Giải phương trình', imageUrl: bigBase64 },
    { id: 'q3', prompt: 'Câu 3: Không có ảnh' },
  ];
  const result = trimExamQuestionsToFirestoreBudget(questions, 500_000);
  assert.equal(result.questions.length, 3);
  assert.ok(result.trimmedInlineImages >= 1);
  assert.ok(result.estimatedBytes <= 500_000);
  assert.equal(result.questions[0].prompt, 'Câu 1: Tính $x^2 + 1$');
  assert.equal(result.questions[2].prompt, 'Câu 3: Không có ảnh');
});

test('classifyFirebaseAuthError detects Render auth/unauthorized-domain and disabled Email/Password provider', () => {
  const classified = classifyFirebaseAuthError(
    { code: 'auth/unauthorized-domain', message: 'Firebase: Error (auth/unauthorized-domain).' },
    'luyenthi-2027.onrender.com',
    'gen-lang-client-0244611000'
  );
  assert.equal(classified.needsAuthorizedDomain, true);
  assert.equal(classified.needsEmailPasswordProvider, false);
  assert.equal(classified.hostname, 'luyenthi-2027.onrender.com');
  assert.equal(
    classified.consoleUrl,
    'https://console.firebase.google.com/project/gen-lang-client-0244611000/authentication/settings'
  );

  const disabledEmail = classifyFirebaseAuthError(
    { code: 'auth/operation-not-allowed', message: 'Firebase: Error (auth/operation-not-allowed).' },
    'luyenthi-2027.onrender.com',
    'gen-lang-client-0244611000'
  );
  assert.equal(disabledEmail.needsEmailPasswordProvider, true);
  assert.equal(
    disabledEmail.providersConsoleUrl,
    'https://console.firebase.google.com/project/gen-lang-client-0244611000/authentication/providers'
  );

  const popupClosed = classifyFirebaseAuthError(
    new Error('Firebase: Error (auth/popup-closed-by-user).'),
    'thptqg-vact-2027-academy.onrender.com'
  );
  assert.equal(popupClosed.needsAuthorizedDomain, false);
  assert.equal(popupClosed.code, 'auth/popup-closed-by-user');
  assert.equal(
    popupClosed.consoleUrl,
    'https://console.firebase.google.com/project/luyen-127fc/authentication/settings'
  );
});

test('encodeUserProfileDisplay and decodeUserProfileDisplay round-trip Vietnamese names and schools cleanly', () => {
  const encoded = encodeUserProfileDisplay('Nguyễn Văn An', 'THPT Chuyên Lê Hồng Phong');
  const decoded = decodeUserProfileDisplay(encoded, 'an@gmail.com');
  assert.equal(decoded.name, 'Nguyễn Văn An');
  assert.equal(decoded.school, 'THPT Chuyên Lê Hồng Phong');

  const plainDecoded = decodeUserProfileDisplay('Trần Minh Khôi', 'khoi@gmail.com', 'THPT Quốc Gia');
  assert.equal(plainDecoded.name, 'Trần Minh Khôi');
  assert.equal(plainDecoded.school, 'THPT Quốc Gia');
});

test('sanitizeGuestProfile and buildGuestUser provide instant zero-login defaults and sanitize custom names', () => {
  const defaults = sanitizeGuestProfile({});
  assert.equal(defaults.name, 'Thí Sinh Tự Do');
  assert.equal(defaults.school, 'Ôn Thi THPTQG & V-ACT 2027');

  const custom = sanitizeGuestProfile({
    name: '  Trần   Minh Anh  ',
    school: '  THPT Chuyên   KHTN ',
  });
  assert.equal(custom.name, 'Trần Minh Anh');
  assert.equal(custom.school, 'THPT Chuyên KHTN');

  const guest = buildGuestUser('guest-abc1234', custom);
  assert.equal(guest.id, 'guest-abc1234');
  assert.equal(guest.role, 'user');
  assert.equal(guest.isGuest, true);
  assert.equal(guest.name, 'Trần Minh Anh');
  assert.equal(guest.school, 'THPT Chuyên KHTN');
});



