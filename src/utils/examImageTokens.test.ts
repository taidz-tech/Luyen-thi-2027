import test from 'node:test';
import assert from 'node:assert/strict';
import { attachImagesByTokenDeterministically, stripImageTokens } from './examImageTokens.ts';

test('attachImagesByTokenDeterministically attaches DOCX images to exact matching question & passage without index drift', () => {
  const tokenToDataUrl: Record<string, string> = {
    '[[IMG_TOKEN_0]]': 'data:image/png;base64,PASSAGE_IMG',
    '[[IMG_TOKEN_1]]': 'data:image/png;base64,Q3_GRAPH',
  };

  // Notice Q1 and Q2 have NO images! Only passage and Q3 have images.
  const questions: any[] = [
    {
      sourceSlot: 1,
      id: 'q1',
      prompt: 'Câu 1 không có ảnh.',
      passageContent: 'Đoạn dữ liệu chung có hình [[IMG_TOKEN_0]] minh họa.',
    },
    {
      sourceSlot: 2,
      id: 'q2',
      prompt: 'Câu 2 cũng không có ảnh riêng.',
      passageContent: 'Đoạn dữ liệu chung có hình [[IMG_TOKEN_0]] minh họa.',
    },
    {
      sourceSlot: 3,
      id: 'q3',
      prompt: 'Cho đồ thị hàm số như hình [[IMG_TOKEN_1]].',
      imageToken: '[[IMG_TOKEN_1]]',
    },
  ];

  const result = attachImagesByTokenDeterministically(questions, tokenToDataUrl, {
    1: 'Câu 1 không có ảnh.',
    2: 'Câu 2 cũng không có ảnh riêng.',
    3: 'Cho đồ thị hàm số như hình [[IMG_TOKEN_1]].',
  });

  assert.equal(questions[0].imageUrl, undefined);
  assert.equal(questions[0].passageImageUrl, 'data:image/png;base64,PASSAGE_IMG');
  assert.equal(questions[1].imageUrl, undefined);
  assert.equal(questions[1].passageImageUrl, 'data:image/png;base64,PASSAGE_IMG');
  assert.equal(questions[2].imageUrl, 'data:image/png;base64,Q3_GRAPH');

  // Tokens must be cleanly stripped from visible text
  assert.equal(questions[0].passageContent.includes('[[IMG_TOKEN'), false);
  assert.equal(questions[2].prompt.includes('[[IMG_TOKEN'), false);
  assert.equal(questions[2].imageToken, undefined);
  assert.equal(result.attachedQuestionImages, 1);
  assert.equal(result.attachedPassageImages, 2);
});

test('stripImageTokens cleanly strips tokens while keeping text intact', () => {
  assert.equal(stripImageTokens('Đề bài [[IMG_TOKEN_4]] tiếp theo'), 'Đề bài  tiếp theo');
});
