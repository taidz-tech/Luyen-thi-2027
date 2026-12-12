import katex from 'katex';

// Comprehensive LaTeX & Overleaf macro dictionary for Vietnamese THPTQG / V-ACT / HSG exams
export const KATEX_MACROS: Record<string, string> = {
  '\\dfrac': '\\frac{#1}{#2}',
  '\\tfrac': '\\frac{#1}{#2}',
  '\\tbinom': '\\binom{#1}{#2}',
  '\\dbinom': '\\binom{#1}{#2}',
  '\\heva': '\\begin{cases}#1\\end{cases}',
  '\\hoac': '\\left[\\begin{array}{l}#1\\end{array}\\right.',
  '\\widehat': '\\hat{#1}',
  '\\widecheck': '\\check{#1}',
  '\\vect': '\\vec{#1}',
  '\\parallel': '\\mathbin{/\\!\\!/}',
  '\\degree': '^{\\circ}',
  '\\textdegree': '^{\\circ}',
  '\\C': '\\mathbb{C}',
  '\\R': '\\mathbb{R}',
  '\\Z': '\\mathbb{Z}',
  '\\N': '\\mathbb{N}',
  '\\Q': '\\mathbb{Q}',
  '\\le': '\\leqslant',
  '\\ge': '\\geqslant',
  '\\leq': '\\leqslant',
  '\\geq': '\\geqslant',
  '\\immini': '#1',
  '\\ang': '\\widehat{#1}',
};

/**
 * Extract a balanced brace group starting at `openBraceIdx` (which must point to '{').
 * Returns { content, endIdx } or null if unbalanced.
 */
function extractBalancedBraces(str: string, openBraceIdx: number): { content: string; endIdx: number } | null {
  if (str[openBraceIdx] !== '{') return null;
  let depth = 0;
  for (let i = openBraceIdx; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\' && i + 1 < str.length) {
      i++; // skip escaped brace \{ or \}
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return { content: str.slice(openBraceIdx + 1, i), endIdx: i };
      }
    }
  }
  return null;
}

/**
 * Replace Vietnamese Overleaf macros like \heva{...} and \hoac{...} safely even with nested braces (\frac{a}{b}).
 */
export function expandVietnameseMacros(input: string): string {
  let out = input;

  const replaceMacro = (macroName: string, wrap: (inner: string) => string) => {
    const token = `\\${macroName}`;
    let searchFrom = 0;
    while (true) {
      const idx = out.indexOf(token, searchFrom);
      if (idx === -1) break;
      // Ensure it's not part of a longer command name
      const afterToken = idx + token.length;
      if (/[a-zA-Z]/.test(out[afterToken] || '')) {
        searchFrom = afterToken;
        continue;
      }
      let braceStart = afterToken;
      while (braceStart < out.length && /\s/.test(out[braceStart])) braceStart++;
      const extracted = extractBalancedBraces(out, braceStart);
      if (!extracted) {
        searchFrom = afterToken;
        continue;
      }
      const replacement = wrap(extracted.content.trim());
      out = out.slice(0, idx) + replacement + out.slice(extracted.endIdx + 1);
      searchFrom = idx + replacement.length;
    }
  };

  // \immini[opts]{question}{figure} -> keep question only
  const imminiToken = '\\immini';
  let imSearch = 0;
  while (true) {
    const idx = out.indexOf(imminiToken, imSearch);
    if (idx === -1) break;
    let pos = idx + imminiToken.length;
    while (pos < out.length && /\s/.test(out[pos])) pos++;
    if (out[pos] === '[') {
      const closeBracket = out.indexOf(']', pos);
      if (closeBracket !== -1) pos = closeBracket + 1;
    }
    while (pos < out.length && /\s/.test(out[pos])) pos++;
    const first = extractBalancedBraces(out, pos);
    if (!first) {
      imSearch = idx + imminiToken.length;
      continue;
    }
    let pos2 = first.endIdx + 1;
    while (pos2 < out.length && /\s/.test(out[pos2])) pos2++;
    const second = extractBalancedBraces(out, pos2);
    const endCut = second ? second.endIdx + 1 : first.endIdx + 1;
    out = out.slice(0, idx) + first.content.trim() + out.slice(endCut);
    imSearch = idx + first.content.trim().length;
  }

  replaceMacro('heva', (inner) => `\\begin{cases}${inner}\\end{cases}`);
  replaceMacro('hoac', (inner) => `\\left[\\begin{array}{l}${inner}\\end{array}\\right.`);

  return out;
}

/**
 * Repair LaTeX commands corrupted when an LLM outputs single backslashes inside JSON strings:
 * e.g. "\frac" -> "\x0crac", "\begin" -> "\x08egin", "\times" -> "\times", "\right" -> "\right"
 */
export function repairControlCharLatex(input: string): string {
  if (!input) return '';
  return input
    // Form-feed \x0c eaten from \frac, \forall, \flat, \fbox
    .replace(/\x0c(rac|orall|lat|box|rown)/g, '\\f$1')
    // Backspace \x08 eaten from \begin, \beta, \binom, \bar, \boxed, \big, \bmod, \bot, \bullet
    .replace(/\x08(egin|eta|inom|ar|oxed|ig|mod|ot|ullet|ackslash|oldsymbol|f)/g, '\\b$1')
    // Tab \t eaten from \times, \text, \theta, \tan, \to, \tau, \triangle, \tfrac, \tbinom, \tilde, \top
    .replace(/\t(imes|ext(?:bf|it|rm|color)?|heta|an\b|anh\b|o\b|au\b|riangle|frac|binom|ilde|op\b|herefore)/g, '\\t$1')
    // Carriage return \r eaten from \right, \rightarrow, \Rightarrow, \rho, \rangle, \rm
    .replace(/\r(ight|ho\b|angle|m\b|ceil|floor)/g, '\\r$1');
}

/**
 * Strip non-math Overleaf / ex_test layout wrappers without harming real math formulas.
 */
export function stripLatexLayoutCommands(input: string): string {
  if (!input || typeof input !== 'string') return '';
  let out = repairControlCharLatex(input);
  out = expandVietnameseMacros(out);

  return out
    .replace(/\\begin\{(?:ex|bt|vd|enumerate|itemize|list|center|flushleft|flushright|minipage|document)\}/gi, '')
    .replace(/\\end\{(?:ex|bt|vd|enumerate|itemize|list|center|flushleft|flushright|minipage|document)\}/gi, '')
    .replace(/\\documentclass(?:\[[^\]]*\])?\{[^}]*\}/gi, '')
    .replace(/\\usepackage(?:\[[^\]]*\])?\{[^}]*\}/gi, '')
    .replace(/\\choiceTF(?:\s*\[[^\]]*\])?/gi, '')
    .replace(/\\choice(?:\s*\[[^\]]*\])?/gi, '')
    .replace(/\\True\b/gi, '')
    .replace(/\\False\b/gi, '')
    .replace(/\\noindent\b/gi, '')
    .replace(/\\vspace\*?\{[^}]*\}/gi, '')
    .replace(/\\hspace\*?\{[^}]*\}/gi, '')
    .replace(/\\hfill\b/gi, ' ')
    .replace(/\\par\b/gi, '\n')
    .replace(/\\loigiai\{([\s\S]*?)\}/gi, '')
    .replace(/\\textbf\{([^{}]+)\}/gi, '**$1**')
    .replace(/\\textit\{([^{}]+)\}/gi, '*$1*')
    .replace(/\\emph\{([^{}]+)\}/gi, '*$1*')
    .replace(/\\underline\{([^{}]+)\}/gi, '<u>$1</u>')
    .replace(/\\(?:bf|it|rm)\b/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Balance unclosed braces and \left / \right delimiters inside a single math expression.
 */
export function normalizeMathFormula(rawFormula: string): string {
  let formula = repairControlCharLatex(rawFormula).trim();
  if (!formula) return '';

  // Fix accidental double-escaped commands like \\frac -> \frac, but preserve line breaks \\ before space/newline/digit/symbol
  formula = formula.replace(/\\\\(?=(?:frac|dfrac|tfrac|sqrt|vec|vect|widehat|hat|bar|overline|underline|sin|cos|tan|cot|log|ln|lim|int|sum|prod|infty|alpha|beta|gamma|delta|Delta|theta|lambda|pi|sigma|omega|Omega|pm|mp|times|cdot|div|le|ge|leq|geq|leqslant|geqslant|neq|approx|equiv|sim|subset|subseteq|in|notin|cup|cap|to|rightarrow|Rightarrow|Leftrightarrow|iff|forall|exists|partial|nabla|perp|parallel|angle|triangle|binom|mathbb|mathcal|mathrm|mathbf|text|left|right|begin|end|quad|qquad|circ|deg|degree)\b)/g, '\\');

  // Fix common Unicode / shorthand artifacts inside math mode
  formula = formula
    .replace(/−/g, '-')
    .replace(/×/g, '\\times ')
    .replace(/÷/g, '\\div ')
    .replace(/≤/g, '\\le ')
    .replace(/≥/g, '\\ge ')
    .replace(/≠/g, '\\neq ')
    .replace(/∞/g, '\\infty ')
    .replace(/±/g, '\\pm ')
    .replace(/°/g, '^{\\circ}')
    .replace(/\\heva\{/g, '\\heva{')
    .replace(/\\hoac\{/g, '\\hoac{');

  // Expand \heva and \hoac inside math mode cleanly
  formula = expandVietnameseMacros(formula);

  // Balance curly braces { }
  let openBraces = 0;
  for (let i = 0; i < formula.length; i++) {
    if (formula[i] === '\\' && i + 1 < formula.length) {
      i++;
      continue;
    }
    if (formula[i] === '{') openBraces++;
    else if (formula[i] === '}') openBraces--;
  }
  if (openBraces > 0) {
    formula += '}'.repeat(openBraces);
  } else if (openBraces < 0) {
    formula = '{'.repeat(-openBraces) + formula;
  }

  // Balance \left and \right
  const leftCount = (formula.match(/\\left(?![a-zA-Z])/g) || []).length;
  const rightCount = (formula.match(/\\right(?![a-zA-Z])/g) || []).length;
  if (leftCount > rightCount) {
    formula += ' \\right.'.repeat(leftCount - rightCount);
  } else if (rightCount > leftCount) {
    formula = '\\left. '.repeat(rightCount - leftCount) + formula;
  }

  return formula.trim();
}

export interface MathToken {
  type: 'text' | 'math' | 'svg';
  value: string;
  display?: boolean;
}

/**
 * Wrap truly standalone LaTeX expressions inside a plain text segment (guaranteed OUTSIDE $...$).
 */
function wrapStandaloneLatexInPlainText(segment: string): string {
  if (!segment.includes('\\')) return segment;

  // Match standalone commands with up to 2 brace groups (e.g. \frac{a}{b}, \sqrt[3]{x}, \vec{AB}, \infty)
  const standaloneRegex = /\\(?:d?t?frac\{[^{}]*\}\{[^{}]*\}|sqrt(?:\[[^\]]*\])?\{[^{}]*\}|(?:vec|vect|widehat|overline|overrightarrow|mathbb|mathrm|text)\{[^{}]*\}|begin\{(?:cases|array|pmatrix|bmatrix|vmatrix|aligned)\}[\s\S]*?\\end\{(?:cases|array|pmatrix|bmatrix|vmatrix|aligned)\}|(?:Delta|alpha|beta|gamma|theta|lambda|pi|sigma|omega|pm|mp|infty|approx|leq?|geq?|leqslant|geqslant|neq|subset|subseteq|notin|cup|cap|Rightarrow|Leftrightarrow|rightarrow|iff|times|cdot|perp|parallel|forall|exists)\b)/g;

  return segment.replace(standaloneRegex, (m) => `$${m}$`);
}

/**
 * Tokenize rich exam/ebook text into clean text, SVG, and KaTeX-ready math segments.
 * CRITICAL: Never wraps commands that are already inside math delimiters ($...$, $$...$$, \(...\), \[...\]).
 */
export function tokenizeMathText(rawInput: string): MathToken[] {
  if (!rawInput) return [];

  let rawStr = String(rawInput);

  // 1. Decode escaped HTML entities for SVG if present
  if (rawStr.includes('&lt;svg') && rawStr.includes('&lt;/svg&gt;')) {
    rawStr = rawStr
      .replace(/&lt;svg/gi, '<svg')
      .replace(/&lt;\/svg&gt;/gi, '</svg>')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"');
  }

  // 2. Clean raw LaTeX document commands and repair JSON control-char corruptions
  rawStr = stripLatexLayoutCommands(rawStr);

  // 3. First pass: split by SVG and explicit math delimiters ONLY
  const delimiterRegex = /(<svg[\s\S]*?<\/svg>|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$(?:\\\$|[^$\n])+\$|\\\([\s\S]+?\\\))/gi;
  const rawTokens: MathToken[] = [];

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = delimiterRegex.exec(rawStr)) !== null) {
    if (match.index > lastIndex) {
      rawTokens.push({ type: 'text', value: rawStr.slice(lastIndex, match.index) });
    }

    const tokenStr = match[0];
    if (tokenStr.toLowerCase().startsWith('<svg') && tokenStr.toLowerCase().endsWith('</svg>')) {
      rawTokens.push({ type: 'svg', value: tokenStr });
    } else {
      let formula = tokenStr;
      let display = false;

      if (tokenStr.startsWith('$$') && tokenStr.endsWith('$$')) {
        formula = tokenStr.slice(2, -2);
        display = true;
      } else if (tokenStr.startsWith('\\[') && tokenStr.endsWith('\\]')) {
        formula = tokenStr.slice(2, -2);
        display = true;
      } else if (tokenStr.startsWith('$') && tokenStr.endsWith('$')) {
        formula = tokenStr.slice(1, -1);
        display = false;
      } else if (tokenStr.startsWith('\\(') && tokenStr.endsWith('\\)')) {
        formula = tokenStr.slice(2, -2);
        display = false;
      }

      rawTokens.push({
        type: 'math',
        value: normalizeMathFormula(formula),
        display,
      });
    }

    lastIndex = delimiterRegex.lastIndex;
  }

  if (lastIndex < rawStr.length) {
    rawTokens.push({ type: 'text', value: rawStr.slice(lastIndex) });
  }

  // 4. Second pass: for TEXT tokens only, safely wrap any unwrapped standalone LaTeX commands
  const finalTokens: MathToken[] = [];
  for (const tok of rawTokens) {
    if (tok.type !== 'text') {
      finalTokens.push(tok);
      continue;
    }

    const wrapped = wrapStandaloneLatexInPlainText(tok.value);
    if (wrapped === tok.value) {
      finalTokens.push(tok);
      continue;
    }

    // Re-tokenize just this newly wrapped plain-text fragment
    const inlineRegex = /\$(?:\\\$|[^$])+\$/g;
    let subLast = 0;
    let subMatch: RegExpExecArray | null;
    while ((subMatch = inlineRegex.exec(wrapped)) !== null) {
      if (subMatch.index > subLast) {
        finalTokens.push({ type: 'text', value: wrapped.slice(subLast, subMatch.index) });
      }
      finalTokens.push({
        type: 'math',
        value: normalizeMathFormula(subMatch[0].slice(1, -1)),
        display: false,
      });
      subLast = inlineRegex.lastIndex;
    }
    if (subLast < wrapped.length) {
      finalTokens.push({ type: 'text', value: wrapped.slice(subLast) });
    }
  }

  return finalTokens;
}

/**
 * Sanitize and validate a full exam text field (prompt, option, explanation, subQuestion).
 * Repairs broken JSON escapes, cleans Overleaf artifacts, and verifies every math token with KaTeX.
 */
export function sanitizeExamLatexText(input: string): string {
  if (!input || typeof input !== 'string') return '';
  const tokens = tokenizeMathText(input);
  return tokens
    .map((t) => {
      if (t.type === 'text' || t.type === 'svg') return t.value;
      const formula = t.value;
      // Validate with KaTeX; if it throws, perform aggressive fallback cleanup
      let safeFormula = formula;
      try {
        katex.renderToString(safeFormula, {
          displayMode: Boolean(t.display),
          throwOnError: true,
          macros: KATEX_MACROS,
          strict: false,
        });
      } catch {
        safeFormula = safeFormula
          .replace(/\\dfrac/g, '\\frac')
          .replace(/\\tfrac/g, '\\frac')
          .replace(/\\text\{([^{}]*)\}/g, '\\mathrm{$1}')
          .replace(/\\(?:displaystyle|textstyle|scriptstyle)\b/g, '')
          .trim();
      }
      return t.display ? `$$${safeFormula}$$` : `$${safeFormula}$`;
    })
    .join('');
}

/**
 * Render a single math formula with KaTeX safely (never throws raw errors to UI).
 */
export function renderKatexSafe(formula: string, displayMode: boolean = false): string {
  const normalized = normalizeMathFormula(formula);
  try {
    return katex.renderToString(normalized, {
      displayMode,
      throwOnError: false,
      errorColor: '#f59e0b',
      macros: KATEX_MACROS,
      strict: false,
      trust: false,
      output: 'htmlAndMathml',
    });
  } catch {
    return normalized;
  }
}
