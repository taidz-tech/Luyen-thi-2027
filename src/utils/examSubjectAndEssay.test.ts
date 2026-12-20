import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_SUBJECT_OPTIONS,
  countEssayWordsAndChars,
  formatHsgLabel,
  getEssayWorkspaceProfile,
  isEssayAnswerProvided,
  isStemCalculationSubject,
  matchesSubjectFilter,
} from './examSubjectAndEssay.ts';

test('ADMIN_SUBJECT_OPTIONS includes Lịch Sử, Địa Lý, Tin Học, GDKT-PL', () => {
  const values = ADMIN_SUBJECT_OPTIONS.map((o) => o.value);
  for (const required of ['Lịch Sử', 'Địa Lý', 'Tin Học', 'GDKT-PL', 'Toán Học', 'Ngữ Văn']) {
    assert.ok(values.includes(required), `Missing required subject ${required}`);
  }
});

test('matchesSubjectFilter aligns new names with legacy seed short names', () => {
  assert.equal(matchesSubjectFilter('Sử', 'Lịch Sử'), true);
  assert.equal(matchesSubjectFilter('Địa', 'Địa Lý'), true);
  assert.equal(matchesSubjectFilter('Tin', 'Tin Học'), true);
  assert.equal(matchesSubjectFilter('Giáo dục kinh tế & pháp luật', 'GDKT-PL'), true);
  assert.equal(matchesSubjectFilter('Vật Lí', 'Vật Lý'), true);
  assert.equal(matchesSubjectFilter('Lịch Sử', 'Địa Lý'), false);
});

test('getEssayWorkspaceProfile distinguishes STEM photo-first vs Ngữ Văn Làm văn & Non-STEM typed workspace', () => {
  assert.equal(isStemCalculationSubject('Toán Học'), true);
  assert.equal(isStemCalculationSubject('Vật Lý'), true);
  assert.equal(isStemCalculationSubject('Ngữ Văn'), false);
  assert.equal(isStemCalculationSubject('Lịch Sử'), false);

  const mathProfile = getEssayWorkspaceProfile('Toán Học', {
    type: 'essay',
    prompt: 'Giải phương trình bậc 3',
  });
  assert.equal(mathProfile.mode, 'stem_calculation');
  assert.equal(mathProfile.prefersTypedEditor, false);

  const vanProfile = getEssayWorkspaceProfile('Ngữ Văn', {
    type: 'essay',
    section: 'Phần II: Làm văn',
    prompt: 'Viết bài văn nghị luận phân tích bài thơ Tây Tiến.',
  });
  assert.equal(vanProfile.mode, 'ngu_van_lam_van');
  assert.equal(vanProfile.prefersTypedEditor, true);

  const suProfile = getEssayWorkspaceProfile('Lịch Sử', {
    type: 'essay',
    prompt: 'Phân tích ý nghĩa lịch sử của chiến thắng Điện Biên Phủ 1954.',
  });
  assert.equal(suProfile.mode, 'non_stem_written');
  assert.equal(suProfile.prefersTypedEditor, true);
});

test('isEssayAnswerProvided accepts both typedText and imageBase64', () => {
  assert.equal(isEssayAnswerProvided(undefined), false);
  assert.equal(isEssayAnswerProvided({ typedText: '   ' }), false);
  assert.equal(isEssayAnswerProvided({ typedText: 'Mở bài nghị luận...' }), true);
  assert.equal(isEssayAnswerProvided({ imageBase64: 'data:image/jpeg;base64,abc' }), true);
});

test('countEssayWordsAndChars and formatHsgLabel behave accurately', () => {
  const counts = countEssayWordsAndChars('  Văn học là nhân học.  ');
  assert.equal(counts.words, 5);
  assert.equal(counts.chars, 20);

  assert.equal(
    formatHsgLabel('Kỳ Thi Chọn Học Sinh Giỏi Quốc Gia 2027'),
    'Kỳ Thi Chọn Học Sinh Giỏi Tỉnh / Thành Phố 2027'
  );
});
