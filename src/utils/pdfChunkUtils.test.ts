import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeFirestoreId,
  sliceBase64IntoChunks,
  reassembleBase64Chunks,
  computeSafePdfScale,
  isPixelDataVirtuallyBlank,
} from './pdfChunkUtils.ts';

test('sanitizeFirestoreId guarantees valid Firestore ID pattern and length', () => {
  assert.equal(sanitizeFirestoreId('exam-toan-2027_v1'), 'exam-toan-2027_v1');
  assert.equal(sanitizeFirestoreId('đề thi / 2027 @#$'), 'thi-2027');
  const longId = sanitizeFirestoreId('a'.repeat(200));
  assert.equal(longId.length, 128);
  assert.match(longId, /^[a-zA-Z0-9_-]+$/);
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
