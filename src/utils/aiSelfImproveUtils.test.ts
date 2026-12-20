import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calibrateDifficultyLabel,
  chunkKnowledgeText,
  cosineSimilarity,
  createDeterministicFallbackEmbedding,
  parseRssItemsXml,
  selectQuestionsForFeedbackLoop,
  topKVectorSearch,
} from './aiSelfImproveUtils.ts';

test('chunkKnowledgeText splits long text with overlap and preserves readability', () => {
  const paragraph1 = 'Phương pháp khảo sát hàm số bậc ba y = ax^3 + bx^2 + cx + d dựa vào đạo hàm y\' = 3ax^2 + 2bx + c. '.repeat(5);
  const paragraph2 = 'Để tìm cực trị của hàm số, ta giải phương trình y\' = 0 và xét bảng biến thiên theo dấu của đạo hàm bậc nhất. '.repeat(5);
  const paragraph3 = 'Nếu phương trình y\' = 0 có hai nghiệm phân biệt thì hàm số đạt hai cực trị tại hai điểm đó.';

  const chunks = chunkKnowledgeText(`${paragraph1}\n\n${paragraph2}\n\n${paragraph3}`, 350, 60);
  assert.ok(chunks.length >= 3, `Expected at least 3 chunks, got ${chunks.length}`);
  assert.ok(chunks.every((c) => c.length <= 360));
});

test('cosineSimilarity & topKVectorSearch prioritize exact questionId & Golden Context', () => {
  const qVec = createDeterministicFallbackEmbedding('hàm số bậc ba cực trị đạo hàm');
  const unrelatedVec = createDeterministicFallbackEmbedding('chiến dịch điện biên phủ lịch sử 1954');
  const relatedVec = createDeterministicFallbackEmbedding('hàm số bậc ba đạo hàm y\' cực đại cực tiểu');

  assert.ok(cosineSimilarity(qVec, relatedVec) > cosineSimilarity(qVec, unrelatedVec));

  const results = topKVectorSearch(
    qVec,
    [
      {
        id: 'doc_1',
        subject: 'Lịch Sử',
        isGoldenContext: false,
        embedding: unrelatedVec,
        content: 'Lịch sử Việt Nam 1954',
      },
      {
        id: 'doc_2',
        subject: 'Toán Học',
        isGoldenContext: false,
        embedding: relatedVec,
        content: 'Lý thuyết đạo hàm và cực trị',
      },
      {
        id: 'golden_q1',
        subject: 'Toán Học',
        questionId: 'q_15',
        isGoldenContext: true,
        embedding: relatedVec,
        content: 'Bản mẫu chuẩn Golden Context cho Câu 15',
      },
    ],
    { topK: 2, subject: 'Toán', questionId: 'q_15' }
  );

  assert.equal(results.length, 2);
  assert.equal(results[0].id, 'golden_q1');
  assert.equal(results[0].isGoldenContext, true);
});

test('calibrateDifficultyLabel maps global user accuracy rates accurately', () => {
  // Insufficient attempts keeps current label
  const tooFew = calibrateDifficultyLabel({ totalAttempts: 2, correctCount: 0, currentDifficulty: 'medium' });
  assert.equal(tooFew.difficulty, 'medium');
  assert.equal(tooFew.changed, false);

  // >= 80% -> easy (Nhận biết)
  const easy = calibrateDifficultyLabel({ totalAttempts: 20, correctCount: 17, currentDifficulty: 'hard' });
  assert.equal(easy.difficulty, 'easy');
  assert.equal(easy.vietnameseLabel, 'Nhận biết');
  assert.equal(easy.changed, true);

  // 55%..79% -> medium (Thông hiểu)
  const med = calibrateDifficultyLabel({ totalAttempts: 10, correctCount: 6, currentDifficulty: 'easy' });
  assert.equal(med.difficulty, 'medium');
  assert.equal(med.vietnameseLabel, 'Thông hiểu');

  // 30%..54% -> hard (Vận dụng)
  const hard = calibrateDifficultyLabel({ totalAttempts: 10, correctCount: 4, currentDifficulty: 'medium' });
  assert.equal(hard.difficulty, 'hard');
  assert.equal(hard.vietnameseLabel, 'Vận dụng');

  // < 30% -> very_hard (Vận dụng cao)
  const vhard = calibrateDifficultyLabel({ totalAttempts: 10, correctCount: 2, currentDifficulty: 'hard' });
  assert.equal(vhard.difficulty, 'very_hard');
  assert.equal(vhard.vietnameseLabel, 'Vận dụng cao');
});

test('selectQuestionsForFeedbackLoop catches > 60% wrong questions and unresolved thumbs-down feedback', () => {
  const candidates = selectQuestionsForFeedbackLoop(
    [
      {
        questionId: 'q_wrong_75',
        subject: 'Toán Học',
        totalAttempts: 8,
        correctCount: 2,
        wrongCount: 6,
        dailyAttempts: 8,
        dailyWrongCount: 6,
        lastUpdatedAt: Date.now(),
        promptSnippet: 'Câu hỏi xác suất khó',
      },
      {
        questionId: 'q_easy_10',
        subject: 'Toán Học',
        totalAttempts: 10,
        correctCount: 9,
        wrongCount: 1,
        dailyAttempts: 10,
        dailyWrongCount: 1,
        lastUpdatedAt: Date.now(),
      },
    ],
    [
      {
        id: 'fb_1',
        questionId: 'q_wrong_75',
        subject: 'Toán Học',
        rating: 'down',
        previousExplanation: 'Giải tắt',
        createdAt: Date.now(),
      },
      {
        id: 'fb_2',
        questionId: 'q_thumbs_only',
        subject: 'Vật Lý',
        rating: 'down',
        questionPrompt: 'Dao động điều hòa',
        previousExplanation: 'Khó hiểu bước 2',
        createdAt: Date.now(),
      },
      {
        id: 'fb_3',
        questionId: 'q_already_fixed',
        subject: 'Hóa Học',
        rating: 'down',
        resolvedInLoop: true,
        createdAt: Date.now(),
      },
    ]
  );

  assert.equal(candidates.length, 2);
  const both = candidates.find((c) => c.questionId === 'q_wrong_75');
  assert.equal(both?.reason, 'both');
  const thumbs = candidates.find((c) => c.questionId === 'q_thumbs_only');
  assert.equal(thumbs?.reason, 'thumbs_down');
});

test('parseRssItemsXml extracts clean articles from Vietnamese education RSS XML', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel>
    <item>
      <title><![CDATA[Bộ GD&ĐT công bố cấu trúc đề thi THPTQG 2027]]></title>
      <link>https://example.edu.vn/thptqg-2027</link>
      <description><![CDATA[<p>Cấu trúc mới gồm <strong>4 môn</strong> tự chọn và 2 môn bắt buộc.</p>]]></description>
      <pubDate>Mon, 20 Dec 2026 02:00:00 +0700</pubDate>
    </item>
  </channel></rss>`;

  const items = parseRssItemsXml(xml, 'Giáo dục 2027', 5);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Bộ GD&ĐT công bố cấu trúc đề thi THPTQG 2027');
  assert.ok(!items[0].summary.includes('<strong>'));
  assert.equal(items[0].source, 'Giáo dục 2027');
});
