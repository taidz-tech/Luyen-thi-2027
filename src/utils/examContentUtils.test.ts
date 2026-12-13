import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertHtmlTablesToMarkdown,
  countSourceQuestions,
  splitLongExamIntoChunks,
  formatRichExamHtml,
  looksLikePoetryBlock,
  normalizeVietnameseUnicode,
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

