import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOET_NLXH_CORE_CRITERIA,
  classifyEssayTaskType,
  computeScaledCriterionPoints,
  detectNlvhPromptGenre,
  buildEssayRubricPromptInstruction,
} from './essayRubricUtils.ts';

test('MOET_NLXH_CORE_CRITERIA preserves all 5 required criteria totaling 100%', () => {
  assert.equal(MOET_NLXH_CORE_CRITERIA.length, 5);
  const sum = MOET_NLXH_CORE_CRITERIA.reduce((acc, c) => acc + c.weightPercent, 0);
  assert.equal(sum, 100);
  assert.equal(MOET_NLXH_CORE_CRITERIA[0].label, 'Đúng vấn đề & lập trường rõ ràng');
  assert.equal(MOET_NLXH_CORE_CRITERIA[3].label, 'Dẫn chứng cập nhật, có kiểm chứng');
});

test('classifyEssayTaskType accurately separates NLXH, NLVH, Reading, and Non-Literature flexible grading', () => {
  assert.equal(
    classifyEssayTaskType({
      subject: 'Ngữ Văn',
      section: 'Phần II: Làm văn',
      prompt: 'Viết bài văn nghị luận xã hội về trách nhiệm của tuổi trẻ trước mạng xã hội.',
    }),
    'lit_nlxh'
  );
  assert.equal(
    classifyEssayTaskType({
      subject: 'Ngữ Văn',
      section: 'Phần II: Làm văn',
      prompt: 'Phân tích vẻ đẹp hình tượng nhân vật Tràng trong đoạn trích Vợ nhặt.',
    }),
    'lit_nlvh'
  );
  assert.equal(
    classifyEssayTaskType({
      subject: 'Ngữ Văn',
      section: 'Phần I: Đọc hiểu',
      prompt: 'Xác định thể thơ và biện pháp tu từ trong hai dòng đầu.',
    }),
    'lit_reading'
  );
  assert.equal(
    classifyEssayTaskType({
      subject: 'GDKT-PL',
      section: 'Tự luận',
      prompt: 'Hãy xử lý tình huống bảo vệ quyền lợi người tiêu dùng.',
    }),
    'other_subject_flexible'
  );
});

test('detectNlvhPromptGenre detects comparison, poem, prose character, and 200-word paragraph', () => {
  assert.equal(detectNlvhPromptGenre('So sánh điểm giống và khác nhau giữa hai đoạn thơ sau.'), 'comparison');
  assert.equal(detectNlvhPromptGenre('Cảm nhận khổ thơ đầu bài thơ Tây Tiến.'), 'poem');
  assert.equal(detectNlvhPromptGenre('Phân tích nhân vật Mị trong đêm tình mùa xuân.'), 'prose_character');
  assert.equal(detectNlvhPromptGenre('Viết đoạn văn khoảng 200 chữ phân tích hình ảnh mùa thu.'), 'paragraph_200');
});

test('computeScaledCriterionPoints sums precisely to maxPoints', () => {
  const scaled = computeScaledCriterionPoints(4.0, MOET_NLXH_CORE_CRITERIA);
  const total = Number(scaled.reduce((acc, s) => acc + s.maxPoints, 0).toFixed(2));
  assert.equal(total, 4.0);
});

test('buildEssayRubricPromptInstruction embeds all 5 NLXH criteria or flexible rule for other subjects', () => {
  const nlxhPrompt = buildEssayRubricPromptInstruction({
    category: 'lit_nlxh',
    maxPoints: 4,
    subject: 'Ngữ Văn',
    hasSourceKey: false,
    liveMoetRubricNote: 'Áp dụng quy định mới nhất năm học 2026-2027.',
  });
  assert.ok(nlxhPrompt.includes('Đúng vấn đề & lập trường rõ ràng'));
  assert.ok(nlxhPrompt.includes('Dẫn chứng cập nhật, có kiểm chứng'));
  assert.ok(nlxhPrompt.includes('2026-2027'));

  const flexPrompt = buildEssayRubricPromptInstruction({
    category: 'other_subject_flexible',
    maxPoints: 2,
    subject: 'Địa Lý',
    hasSourceKey: false,
  });
  assert.ok(flexPrompt.includes('CHỈ CẦN ĐỦ Ý, HỢP LÍ, HỢP TÌNH HUỐNG'));
});
