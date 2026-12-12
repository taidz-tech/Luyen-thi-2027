import test from 'node:test';
import assert from 'node:assert/strict';
import { safeParseAiJson } from './jsonRepair.ts';

test('repairs unescaped LaTeX backslashes inside AI exam JSON', () => {
  const broken = `{
    "title": "Đề Toán 2027",
    "questions": [
      {
        "id": "q1",
        "type": "multiple_choice",
        "prompt": "Tính $\\sqrt{x^2 + 1}$ và $\\frac{a}{b}$ với \\alpha > 0, \\begin{cases} x=1 \\\\ y=2 \\end{cases} và \\theta = 30^\\circ.",
        "options": ["A. \\frac{1}{2}", "B. \\sqrt{2}", "C. \\cdot 3", "D. \\underline{4}"],
        "correctOptionIndex": 0,
      }
    ],
  }`;

  // Construct actual single-backslash broken JSON string as emitted by LLMs
  const llmRaw = broken.replace(/\\\\/g, '\\');
  const parsed = safeParseAiJson(llmRaw);
  assert.equal(parsed.title, 'Đề Toán 2027');
  assert.equal(parsed.questions.length, 1);
  assert.match(parsed.questions[0].prompt, /\\sqrt/);
  assert.match(parsed.questions[0].prompt, /\\frac/);
  assert.match(parsed.questions[0].prompt, /\\begin\{cases\}/);
  assert.match(parsed.questions[0].options[3], /\\underline/);
});

test('extracts JSON wrapped in prose and markdown fences', () => {
  const raw = 'Dưới đây là đề thi đã phân tích:\n```json\n{"title":"Test","questions":[{"id":"q1","prompt":"2+2=?"}]}\n```\nChúc bạn thi tốt!';
  const parsed = safeParseAiJson(raw);
  assert.equal(parsed.title, 'Test');
  assert.equal(parsed.questions.length, 1);
});

test('salvages complete questions from truncated long-exam JSON', () => {
  const truncated = `{"title":"Đề dài 50 câu","subject":"Toán Học","questions":[{"id":"q1","type":"multiple_choice","prompt":"Câu 1: 1+1=?","options":["A. 1","B. 2","C. 3","D. 4"],"correctOptionIndex":1},{"id":"q2","type":"multiple_choice","prompt":"Câu 2: 2+2=?","options":["A. 4","B. 5","C. 6","D. 7"],"correctOptionIndex":0},{"id":"q3","prompt":"Câu 3 bị cắt ngang`;
  const parsed = safeParseAiJson(truncated);
  assert.equal(parsed.title, 'Đề dài 50 câu');
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[1].id, 'q2');
});
