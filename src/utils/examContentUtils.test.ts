import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecoveryChunkText,
  convertHtmlTablesToMarkdown,
  countSourceQuestions,
  extractSourceQuestionCatalog,
  splitLongExamIntoChunks,
  formatRichExamHtml,
  looksLikePoetryBlock,
  normalizeVietnameseUnicode,
  reconcileParsedQuestionsWithSource,
} from './examContentUtils.ts';

test('convertHtmlTablesToMarkdown preserves multi-column DOCX tables cleanly', () => {
  const html = `
    <p>Dựa vào bảng số liệu dưới đây:</p>
    <table>
      <tr><th>Năm</th><th>2020</th><th>2021</th><th>2022</th></tr>
      <tr><td>GDP (tỉ USD)</td><td>346,6</td><td>366,1</td><td>408,8</td></tr>
      <tr><td>Tốc độ tăng (%)</td><td>2,9</td><td>2,6</td><td>8,0</td></tr>
    </table>
    <p>Câu 1. Tốc độ tăng trưởng cao nhất vào năm nào?</p>
  `;
  const md = convertHtmlTablesToMarkdown(html);
  assert.match(md, /\| Năm \| 2020 \| 2021 \| 2022 \|/);
  assert.match(md, /\| --- \| --- \| --- \| --- \|/);
  assert.match(md, /\| GDP \(tỉ USD\) \| 346,6 \| 366,1 \| 408,8 \|/);
  assert.match(md, /\| Tốc độ tăng \(%\) \| 2,9 \| 2,6 \| 8,0 \|/);
});

test('formatRichExamHtml renders Markdown pipe tables as bordered HTML tables preserving math slots', () => {
  const input = [
    'Bảng phân bố tần số điểm thi:',
    '| Nhóm điểm | [5; 6) | [6; 7) | [7; 8) |',
    '| :--- | :---: | :---: | :---: |',
    '| Tần số | 4 | @@MATHSLOT0@@ | 12 |',
  ].join('\n');

  const html = formatRichExamHtml(input);
  assert.match(html, /<div class="exam-table-wrap"><table class="exam-table">/);
  assert.match(html, /<th class="exam-th text-left">Nhóm điểm<\/th>/);
  assert.match(html, /<th class="exam-th text-center">\[5; 6\)<\/th>/);
  assert.match(html, /@@MATHSLOT0@@/);
  assert.match(html, /12<\/td>/);
});

test('formatRichExamHtml renders explicit [POEM] blocks and auto-detected Vietnamese poetry stanzas', () => {
  const explicitPoem = `[POEM]
Mình về mình có nhớ ta
Mười lăm năm ấy thiết tha mặn nồng.
Mình về mình có nhớ không
Nhìn cây nhớ núi, nhìn sông nhớ nguồn?
[/POEM]`;
  const htmlExplicit = formatRichExamHtml(explicitPoem);
  assert.match(htmlExplicit, /class="exam-poem-block"/);
  assert.match(htmlExplicit, /<p class="exam-poem-line">Mình về mình có nhớ ta<\/p>/);

  const implicitPoem = `Sóng bắt đầu từ gió
Gió bắt đầu từ đâu?
Em cũng không biết nữa
Khi nào ta yêu nhau

Con sóng dưới lòng sâu
Con sóng trên mặt nước
Ôi con sóng nhớ bờ
Ngày đêm không ngủ được`;
  assert.equal(looksLikePoetryBlock(implicitPoem.split('\n\n')[0].split('\n')), true);
  const htmlImplicit = formatRichExamHtml(implicitPoem);
  assert.match(htmlImplicit, /class="exam-poem-block"/);
  // Two stanzas merged into one poem block with two stanza divs
  const stanzaCount = (htmlImplicit.match(/class="exam-poem-stanza"/g) || []).length;
  assert.equal(stanzaCount, 2);
});

test('looksLikePoetryBlock does not misclassify multiple-choice options as poetry', () => {
  const optionsBlock = [
    'A. Đáp án thứ nhất',
    'B. Đáp án thứ hai',
    'C. Đáp án thứ ba',
    'D. Đáp án thứ tư',
  ];
  assert.equal(looksLikePoetryBlock(optionsBlock), false);
});

test('splitLongExamIntoChunks splits strictly at question boundaries and carries active passage', () => {
  const stimulus = 'Dựa vào thông tin dưới đây để trả lời các câu từ 1 đến 4:\nNội dung khoa học quan trọng về tế bào thực vật.';
  const questions = Array.from({ length: 6 }, (_, i) =>
    `Câu ${i + 1}. Nội dung câu hỏi số ${i + 1} rất chi tiết để kiểm tra việc chia đoạn an toàn.\nA. Phương án A\nB. Phương án B\nC. Phương án C\nD. Phương án D`
  ).join('\n\n');
  const fullText = `PHẦN I: KHOA HỌC\n\n${stimulus}\n\n${questions}`;

  assert.equal(countSourceQuestions(fullText), 6);

  const chunks = splitLongExamIntoChunks(fullText, 500);
  assert.ok(chunks.length >= 2, `Expected multiple chunks, got ${chunks.length}`);
  // Every chunk after the first carries the active stimulus context
  assert.match(chunks[1].text, /Nội dung khoa học quan trọng/);
  // No question gets cut in half across chunks
  for (let n = 1; n <= 6; n++) {
    const found = chunks.some((c) => new RegExp(`Câu ${n}\\.`).test(c.text));
    assert.equal(found, true, `Missing Câu ${n} across chunks`);
  }
});

test('normalizeVietnameseUnicode repairs NFD combining marks, split codas, and spacing accents in Vietnamese poetry', () => {
  // 1. Decomposed NFD & PDF-split combining marks (exact words from user screenshot)
  const brokenNfd = [
    'Lời ca 1:',
    'Cô kia că\u0301 t cỏ bên sông,',
    'Có muô\u0301 n ăn nhãn thì lô\u0300 ng sang đây.',
    'Sang đây anh nă\u0301 m cổ tay,',
  ].join('\n');

  const fixedNfd = normalizeVietnameseUnicode(brokenNfd);
  assert.equal(
    fixedNfd,
    [
      'Lời ca 1:',
      'Cô kia cắt cỏ bên sông,',
      'Có muốn ăn nhãn thì lồng sang đây.',
      'Sang đây anh nắm cổ tay,',
    ].join('\n')
  );

  // 2. Spacing accent characters (´ and `) extracted by pdf-parse
  const brokenSpacing = 'Cô kia că´ t cỏ bên sông, Có muô ´ n ăn nhãn thì lô ` ng sang đây. Sang đây anh nă´m cổ tay,';
  assert.equal(
    normalizeVietnameseUnicode(brokenSpacing),
    'Cô kia cắt cỏ bên sông, Có muốn ăn nhãn thì lồng sang đây. Sang đây anh nắm cổ tay,'
  );

  // 3. Reversed combining diacritics (tone before breve)
  assert.equal(normalizeVietnameseUnicode('ca\u0301\u0306t'), 'cắt');

  // 4. Safety: never merge two distinct Vietnamese words ("Có nhà", "Cô kia", "thì lồng")
  assert.equal(normalizeVietnameseUnicode('Co\u0301 nha\u0300 bên sông'), 'Có nhà bên sông');

  // 5. End-to-end through formatRichExamHtml renders clean precomposed poem lines
  const html = formatRichExamHtml(brokenNfd);
  assert.match(html, /class="exam-poem-block"/);
  assert.match(html, /<p class="exam-poem-line">Cô kia cắt cỏ bên sông,<\/p>/);
  assert.match(html, /<p class="exam-poem-line">Có muốn ăn nhãn thì lồng sang đây\.<\/p>/);
  assert.match(html, /<p class="exam-poem-line">Sang đây anh nắm cổ tay,<\/p>/);
});

test('extractSourceQuestionCatalog separates trailing Answer Key and handles THPTQG per-section numbering resets (12 + 4 + 6 = 22)', () => {
  const part1 = Array.from({ length: 12 }, (_, i) => `Câu ${i + 1}. Câu hỏi trắc nghiệm số ${i + 1}\nA. 1\nB. 2\nC. 3\nD. 4`).join('\n\n');
  const part2 = Array.from({ length: 4 }, (_, i) => `Câu ${i + 1}. Câu hỏi Đúng/Sai số ${i + 1}\na) Ý a\nb) Ý b\nc) Ý c\nd) Ý d`).join('\n\n');
  const part3 = Array.from({ length: 6 }, (_, i) => `Câu ${i + 1}. Câu hỏi trả lời ngắn số ${i + 1}`).join('\n\n');
  const answerKey = [
    'BẢNG ĐÁP ÁN VÀ HƯỚNG DẪN GIẢI CHI TIẾT',
    'Câu 1. Chọn A vì ...',
    'Câu 2. Chọn B vì ...',
    'Câu 3. Chọn C vì ...',
  ].join('\n');

  const fullDoc = [
    'PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn.',
    part1,
    'PHẦN II. Câu trắc nghiệm đúng sai.',
    part2,
    'PHẦN III. Câu trắc nghiệm trả lời ngắn.',
    part3,
    answerKey,
  ].join('\n\n');

  const catalog = extractSourceQuestionCatalog(fullDoc);
  assert.equal(catalog.expectedCount, 22, 'Must count exact 12 + 4 + 6 = 22 questions and ignore trailing answer key');
  assert.equal(countSourceQuestions(fullDoc), 22);
  assert.match(catalog.answerKeyText, /BẢNG ĐÁP ÁN/);
  assert.doesNotMatch(catalog.examBodyText, /BẢNG ĐÁP ÁN/);
});

test('splitLongExamIntoChunks expires Q26-30 stimulus cleanly before standalone Q31 and never injects expired passage into next chunk', () => {
  const stimulus26To30 =
    'Dựa vào thông tin dưới đây để trả lời các câu từ 26 đến 30:\n' +
    'Nội dung văn học dùng riêng cho câu 26 tới 30 với độ dài vừa đủ để kiểm thử chia chunk chính xác.';
  const q26To30 = Array.from(
    { length: 5 },
    (_, i) => `Câu ${26 + i}. Câu hỏi dùng chung số ${26 + i} thuộc bài đọc 26-30.\nA. 1\nB. 2\nC. 3\nD. 4`
  ).join('\n\n');
  const q31To34 = Array.from(
    { length: 4 },
    (_, i) => `Câu ${31 + i}. Câu hỏi độc lập số ${31 + i} không có bài đọc chung.\nA. 1\nB. 2\nC. 3\nD. 4`
  ).join('\n\n');

  const examText = `PHẦN I: TIẾNG VIỆT\n\n${stimulus26To30}\n\n${q26To30}\n\n${q31To34}`;
  const catalog = extractSourceQuestionCatalog(examText);
  assert.equal(catalog.expectedCount, 9);
  assert.ok(catalog.slots[4].stimulusBlock.includes('câu 26 tới 30'), 'Q30 must still have stimulus');
  assert.equal(catalog.slots[5].stimulusBlock, '', 'Q31 must NOT inherit expired Q26-30 stimulus');

  // Case A: Chunk boundary lands right after Q30 (max 5 questions per chunk)
  const chunksAt5 = splitLongExamIntoChunks(examText, 2000, 5);
  assert.equal(chunksAt5.length, 2);
  assert.match(chunksAt5[0].text, /Nội dung văn học dùng riêng cho câu 26 tới 30/);
  assert.doesNotMatch(
    chunksAt5[1].text,
    /Nội dung văn học dùng riêng cho câu 26 tới 30/,
    'Chunk starting at standalone Q31+ must NEVER have expired Q26-30 stimulus prepended'
  );

  // Case B: Smaller char budget splits mid-group and later standalone chunk still has zero expired stimulus
  const smallChunks = splitLongExamIntoChunks(examText, 450, 5);
  assert.ok(smallChunks.length >= 3);
  const lastChunk = smallChunks[smallChunks.length - 1];
  assert.doesNotMatch(
    lastChunk.text,
    /Nội dung văn học dùng riêng cho câu 26 tới 30/,
    'Later standalone chunk must NEVER receive expired Q26-30 stimulus'
  );
  const chunkWith30And31 = smallChunks.find((c) => /Câu 30\./.test(c.text) && /Câu 31\./.test(c.text));
  if (chunkWith30And31) {
    assert.match(chunkWith30And31.text, /HẾT NỘI DUNG DÙNG CHUNG/);
  }
});

test('reconcileParsedQuestionsWithSource deduplicates, prunes hallucinated extras, strips slot markers, and recovers missing slots to exact 1:1 count', () => {
  const doc = Array.from(
    { length: 5 },
    (_, i) => `Câu ${i + 1}. Câu hỏi gốc số ${i + 1}\nA. 1\nB. 2\nC. 3\nD. 4`
  ).join('\n\n');
  const catalog = extractSourceQuestionCatalog(doc);
  assert.equal(catalog.expectedCount, 5);

  // Simulate imperfect AI output: slot 3 missing, slot 2 duplicated, slot 99 hallucinated extra, slot 1 has leaked marker
  const imperfectAiOutput = [
    { sourceSlot: 1, prompt: '<<<SLOT_1>>> Câu hỏi gốc số 1', options: ['A', 'B', 'C', 'D'] },
    { sourceSlot: 2, prompt: 'Câu 2 ngắn' },
    { sourceSlot: 2, prompt: 'Câu hỏi gốc số 2 đầy đủ chi tiết hơn', options: ['A', 'B', 'C', 'D'], explanation: 'Giải' },
    { sourceSlot: 4, prompt: 'Câu hỏi gốc số 4', options: ['A', 'B', 'C', 'D'] },
    { sourceSlot: 5, prompt: 'Câu hỏi gốc số 5', options: ['A', 'B', 'C', 'D'] },
    { sourceSlot: 99, prompt: 'Câu bịa thêm ngoài đề', options: ['A', 'B', 'C', 'D'] },
  ];

  const firstPass = reconcileParsedQuestionsWithSource(imperfectAiOutput, catalog.slots);
  assert.equal(firstPass.orderedQuestions.length, 4);
  assert.equal(firstPass.duplicatesRemoved, 1);
  assert.equal(firstPass.extrasRemoved, 1);
  assert.deepEqual(
    firstPass.missingSlots.map((s) => s.slotIndex),
    [3]
  );
  assert.equal(firstPass.orderedQuestions[0].prompt, 'Câu hỏi gốc số 1');
  assert.equal(firstPass.orderedQuestions[1].prompt, 'Câu hỏi gốc số 2 đầy đủ chi tiết hơn');

  // Verify recovery chunk builder includes ONLY slot 3
  const recoveryText = buildRecoveryChunkText(firstPass.missingSlots);
  assert.match(recoveryText, /<<<SLOT_3>>>/);
  assert.doesNotMatch(recoveryText, /<<<SLOT_1>>>/);

  // Merge recovered slot 3 back -> exact 5/5 in exact 1..5 order!
  const finalPass = reconcileParsedQuestionsWithSource(
    [
      ...firstPass.orderedQuestions,
      { sourceSlot: 3, prompt: 'Câu hỏi gốc số 3', options: ['A', 'B', 'C', 'D'] },
    ],
    catalog.slots
  );
  assert.equal(finalPass.orderedQuestions.length, 5);
  assert.equal(finalPass.missingSlots.length, 0);
  assert.deepEqual(
    finalPass.orderedQuestions.map((q) => q.sourceSlot),
    [1, 2, 3, 4, 5]
  );
});


