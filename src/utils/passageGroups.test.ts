import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPassageGroups,
  extractDeclaredPassageRange,
  getActivePassageForIndex,
  normalizeAndPropagatePassages,
} from './passageGroups';
import { Question } from '../types';

function makeMcq(id: string, extra: Partial<Question> = {}): Question {
  return {
    id,
    type: 'multiple_choice',
    prompt: `Prompt ${id}`,
    options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'],
    correctOptionIndex: 0,
    points: 0.25,
    explanation: 'Expl',
    ...extra,
  } as Question;
}

test('extractDeclaredPassageRange recognizes Vietnamese V-ACT and THPTQG English range formats', () => {
  assert.deepEqual(
    extractDeclaredPassageRange('Dựa vào thông tin dưới đây để trả lời các câu từ 26 đến 30:'),
    { startNum: 26, endNum: 30 }
  );
  assert.deepEqual(
    extractDeclaredPassageRange('Câu 26 – Câu 30'),
    { startNum: 26, endNum: 30 }
  );
  assert.deepEqual(
    extractDeclaredPassageRange('Dựa vào ngữ liệu sau trả lời các câu 26, 27, 28 và 29'),
    { startNum: 26, endNum: 29 }
  );
  assert.deepEqual(
    extractDeclaredPassageRange(
      'Read the following passage and mark the letter A, B, C, or D on your answer sheet to indicate the best answer to each of the following questions from 1 to 8.'
    ),
    { startNum: 1, endNum: 8 }
  );
  assert.deepEqual(
    extractDeclaredPassageRange('Questions 31-35'),
    { startNum: 31, endNum: 35 }
  );
  // Years in prose must NOT trigger false ranges
  assert.equal(
    extractDeclaredPassageRange('Trong giai đoạn lịch sử 1945 - 1975, đất nước trải qua nhiều biến động.'),
    null
  );
});

test('buildPassageGroups keeps Q1-Q3 in group 1, Q4 standalone, Q5-Q6 in group 2', () => {
  const questions: Question[] = [
    makeMcq('q1', { passageId: 'p1', passageContent: 'Passage One Text', passageInstruction: 'Read 1-3' }),
    makeMcq('q2', { passageId: 'p1', passageContent: 'Passage One Text', passageInstruction: 'Read 1-3' }),
    makeMcq('q3', { passageId: 'p1', passageContent: 'Passage One Text', passageInstruction: 'Read 1-3' }),
    makeMcq('q4'),
    makeMcq('q5', { passageId: 'p2', passageContent: 'Passage Two Text', passageInstruction: 'Read 5-6' }),
    makeMcq('q6', { passageId: 'p2', passageContent: 'Passage Two Text', passageInstruction: 'Read 5-6' }),
  ];

  const groups = buildPassageGroups(questions);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].questionIndices, [0, 1, 2]);
  assert.equal(groups[0].rangeLabel, 'Câu 1 – Câu 3');
  assert.deepEqual(groups[1].questionIndices, [4, 5]);
  assert.equal(groups[1].rangeLabel, 'Câu 5 – Câu 6');

  const activeQ2 = getActivePassageForIndex(questions, 1);
  assert.ok(activeQ2);
  assert.equal(activeQ2.group.groupId, 'p1');
  assert.equal(activeQ2.positionInGroup, 2);
  assert.equal(activeQ2.totalInGroup, 3);
  assert.equal(activeQ2.isLastInGroup, false);

  const activeQ3 = getActivePassageForIndex(questions, 2);
  assert.ok(activeQ3);
  assert.equal(activeQ3.isLastInGroup, true);
  assert.equal(activeQ3.nextIndexAfterGroup, 3);

  assert.equal(getActivePassageForIndex(questions, 3), null);
});

test('normalizeAndPropagatePassages propagates range from instruction to following questions', () => {
  const raw = [
    {
      id: 'q1',
      prompt: 'Question 1',
      passageInstruction: 'Read the following passage and answer questions from 1 to 3.',
      passageContent: 'Shared English passage body.',
    },
    { id: 'q2', prompt: 'Question 2' },
    { id: 'q3', prompt: 'Question 3' },
    { id: 'q4', prompt: 'Standalone Question 4' },
  ];

  const normalized = normalizeAndPropagatePassages(raw);
  assert.equal(normalized[0].passageContent, 'Shared English passage body.');
  assert.equal(normalized[1].passageContent, 'Shared English passage body.');
  assert.equal(normalized[2].passageContent, 'Shared English passage body.');
  assert.equal(normalized[1].passageId, normalized[0].passageId);
  assert.equal(normalized[2].passageId, normalized[0].passageId);
  assert.equal(normalized[3].passageContent, undefined);
});

test('V-ACT Q26-30 shared passage NEVER leaks into Q31-32 even if AI copied passageContent/passageId, and cleanly switches to new passage at Q33-35', () => {
  // Build 36 questions (indices 0..35 representing Câu 1..Câu 36)
  const raw: Record<string, any>[] = Array.from({ length: 36 }, (_, idx) => ({
    id: `q${idx + 1}`,
    section: 'Phần I: Tiếng Việt',
    prompt: `Câu hỏi số ${idx + 1}`,
  }));

  const passage26To30 = 'Đoạn ngữ liệu chung dùng riêng cho Câu 26 đến Câu 30.';
  const passage33To35 = 'Đoạn ngữ liệu mới dành riêng cho Câu 33 đến Câu 35.';

  // AI attaches passage26To30 to Q26..Q30 AND mistakenly leaks it onto Q31 and Q32!
  for (let i = 25; i <= 31; i++) {
    raw[i].passageId = 'vact_p_26_30';
    raw[i].passageInstruction = 'Dựa vào thông tin dưới đây để trả lời các câu từ 26 đến 30:';
    raw[i].passageRange = 'Câu 26 - Câu 30';
    raw[i].passageContent = passage26To30;
  }

  // Q33..Q35 has a DIFFERENT shared passage
  raw[32].passageId = 'vact_p_33_35';
  raw[32].passageInstruction = 'Dựa vào thông tin dưới đây để trả lời các câu từ 33 đến 35:';
  raw[32].passageContent = passage33To35;

  // 1) Test buildPassageGroups directly on ALREADY-SAVED leaky exam data (e.g. from Firestore)
  const savedQuestions = raw.map((r) => makeMcq(r.id, r));
  for (let i = 25; i <= 29; i++) {
    const active = getActivePassageForIndex(savedQuestions, i);
    assert.ok(active, `Q${i + 1} should have passage 26-30`);
    assert.equal(active.group.content, passage26To30);
    assert.equal(active.group.rangeLabel, 'Câu 26 – Câu 30');
  }
  // Q31 (idx 30) and Q32 (idx 31) MUST NOT show leaked Q26-30 passage!
  assert.equal(getActivePassageForIndex(savedQuestions, 30), null, 'Q31 must NOT show expired Q26-30 passage');
  assert.equal(getActivePassageForIndex(savedQuestions, 31), null, 'Q32 must NOT show expired Q26-30 passage');

  // 2) Test normalizeAndPropagatePassages strips leaked Q31 & Q32 fields and propagates Q33..Q35 cleanly
  const normalized = normalizeAndPropagatePassages(raw);
  for (let i = 25; i <= 29; i++) {
    assert.equal(normalized[i].passageContent, passage26To30, `Normalized Q${i + 1} should keep Q26-30 passage`);
  }
  assert.equal(normalized[30].passageContent, undefined, 'Normalized Q31 must have leaked passage stripped');
  assert.equal(normalized[30].passageId, undefined, 'Normalized Q31 must have leaked passageId stripped');
  assert.equal(normalized[31].passageContent, undefined, 'Normalized Q32 must have leaked passage stripped');

  // Q33..Q35 cleanly get the NEW passage
  for (let i = 32; i <= 34; i++) {
    assert.equal(normalized[i].passageContent, passage33To35, `Normalized Q${i + 1} should get new Q33-35 passage`);
  }
  // Q36 (idx 35) is standalone again -> NO passage!
  assert.equal(normalized[35].passageContent, undefined, 'Q36 standalone must have no passage');
});

test('Unbounded passage terminates automatically when crossing exam sections', () => {
  const raw = [
    {
      id: 'q1',
      section: 'Phần I: Tiếng Việt',
      prompt: 'Câu 1',
      passageId: 'p_unbounded',
      passageContent: 'Đoạn văn Tiếng Việt không ghi rõ số câu.',
    },
    {
      id: 'q2',
      section: 'Phần II: Tiếng Anh',
      prompt: 'Câu 2 standalone English',
      passageId: 'p_unbounded',
      passageContent: 'Đoạn văn Tiếng Việt không ghi rõ số câu.',
    },
  ];
  // Even without a range, buildPassageGroups should split across different sections
  const qs = raw.map((r) => makeMcq(r.id, r));
  const groups = buildPassageGroups(qs);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].questionIndices, [0]);
});
