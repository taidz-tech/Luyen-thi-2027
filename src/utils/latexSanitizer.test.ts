import test from 'node:test';
import assert from 'node:assert/strict';
import katex from 'katex';
import {
  repairControlCharLatex,
  expandVietnameseMacros,
  tokenizeMathText,
  sanitizeExamLatexText,
  KATEX_MACROS,
} from './latexSanitizer';

test('repairControlCharLatex restores JSON-eaten LaTeX backslashes', () => {
  assert.equal(repairControlCharLatex('\x0crac{1}{2}'), '\\frac{1}{2}');
  assert.equal(repairControlCharLatex('\x08egin{cases}x=1\\end{cases}'), '\\begin{cases}x=1\\end{cases}');
  assert.equal(repairControlCharLatex('a \times b + \text{cm}'), 'a \\times b + \\text{cm}');
  assert.equal(repairControlCharLatex('\\left(x\right)'), '\\left(x\\right)');
});

test('expandVietnameseMacros handles nested braces in \\heva and \\hoac', () => {
  const input = '\\heva{\\frac{1}{2}x + y = 3 \\\\ x - y = 1}';
  const out = expandVietnameseMacros(input);
  assert.equal(out, '\\begin{cases}\\frac{1}{2}x + y = 3 \\\\ x - y = 1\\end{cases}');
});

test('tokenizeMathText never double-wraps valid LaTeX inside $...$', () => {
  const input = 'Cho hàm số $y = \\frac{2x - 1}{x + 1}$ có đồ thị $(C)$ và $\\Delta > 0$.';
  const tokens = tokenizeMathText(input);
  const mathTokens = tokens.filter((t) => t.type === 'math');
  assert.equal(mathTokens.length, 3);
  assert.equal(mathTokens[0].value, 'y = \\frac{2x - 1}{x + 1}');
  assert.equal(mathTokens[1].value, '(C)');
  assert.equal(mathTokens[2].value, '\\Delta > 0');

  // Verify every math token compiles strictly in KaTeX with zero errors
  for (const m of mathTokens) {
    assert.doesNotThrow(() => {
      katex.renderToString(m.value, { throwOnError: true, macros: KATEX_MACROS });
    });
  }
});

test('tokenizeMathText wraps unwrapped standalone LaTeX commands outside math mode', () => {
  const input = 'Giá trị của \\frac{a^2}{2} khi x \\to \\infty là dương.';
  const tokens = tokenizeMathText(input);
  const mathValues = tokens.filter((t) => t.type === 'math').map((t) => t.value);
  assert.ok(mathValues.includes('\\frac{a^2}{2}'));
  assert.ok(mathValues.includes('\\infty'));
});

test('sanitizeExamLatexText strips Overleaf tags and repairs unclosed braces', () => {
  const raw = '\\begin{ex}\\True Cho $\\frac{x+1}{2$ và \\textbf{tích phân} $\\int_0^1 x^2 dx$.\\end{ex}';
  const cleaned = sanitizeExamLatexText(raw);
  assert.ok(!cleaned.includes('\\begin{ex}'));
  assert.ok(!cleaned.includes('\\True'));
  assert.ok(cleaned.includes('$\\frac{x+1}{2}$'));
  assert.ok(cleaned.includes('**tích phân**'));
});
