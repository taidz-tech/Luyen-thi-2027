/**
 * Pure utilities for high-fidelity exam document extraction & real-exam visual formatting:
 * 1. DOCX HTML <table> -> Markdown pipe table conversion (preserves multi-column V-ACT/THPTQG data tables)
 * 2. Smart long-exam chunking at exact question boundaries (prevents missing/truncated questions on 40-120Q files)
 * 3. Rich exam HTML renderer supporting bordered numeric tables, lyrical poetry blocks ([POEM] & auto-detected stanzas),
 *    and safe formatting tags while leaving @@MATHSLOTn@@ KaTeX placeholders untouched.
 */

export interface ExamTextChunk {
  text: string;
  activeStimulus: string;
  chunkIndex: number;
  totalChunks: number;
}

function decodeBasicHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripTagsKeepingUnderline(html: string): string {
  return decodeBasicHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(?:p|div|li)>/gi, ' ')
      .replace(/<u>([\s\S]*?)<\/u>/gi, '<u>$1</u>')
      .replace(/<(?!\/?u>)[^>]+>/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * Converts HTML <table> elements (e.g. from Mammoth DOCX conversion) into clean Markdown pipe tables
 * so multi-column statistics/science/math tables stay intact through AI extraction and rendering.
 */
export function convertHtmlTablesToMarkdown(html: string): string {
  if (!html || !/<table\b/i.test(html)) return html || '';

  return html.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_tableMatch, tableBody: string) => {
    const rowMatches = tableBody.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi);
    if (!rowMatches || rowMatches.length === 0) return '\n';

    const rows: string[][] = [];
    for (const rowHtml of rowMatches) {
      const cellMatches = rowHtml.match(/<(?:th|td)\b[^>]*>[\s\S]*?<\/(?:th|td)>/gi);
      if (!cellMatches || cellMatches.length === 0) continue;

      const rowCells: string[] = [];
      for (const cellHtml of cellMatches) {
        const colspanMatch = cellHtml.match(/colspan\s*=\s*["']?(\d+)["']?/i);
        const colspan = colspanMatch ? Math.min(Math.max(1, parseInt(colspanMatch[1], 10)), 12) : 1;
        const inner = cellHtml
          .replace(/^<(?:th|td)\b[^>]*>/i, '')
          .replace(/<\/(?:th|td)>$/i, '');
        const text = stripTagsKeepingUnderline(inner).replace(/\|/g, '\\|');
        rowCells.push(text || ' ');
        for (let c = 1; c < colspan; c++) {
          rowCells.push('');
        }
      }
      if (rowCells.some((c) => c.trim().length > 0)) {
        rows.push(rowCells);
      }
    }

    if (rows.length === 0) return '\n';

    const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
    if (maxCols < 2) {
      // Single-column layout table (often used in Word for boxed text/poems): preserve line breaks!
      return '\n\n' + rows.map((r) => r[0].trim()).filter(Boolean).join('\n') + '\n\n';
    }

    const paddedRows = rows.map((r) => {
      const copy = [...r];
      while (copy.length < maxCols) copy.push('');
      return copy;
    });

    const header = paddedRows[0];
    const separator = new Array(maxCols).fill('---');
    const body = paddedRows.slice(1);

    const lines = [
      `| ${header.join(' | ')} |`,
      `| ${separator.join(' | ')} |`,
      ...body.map((r) => `| ${r.join(' | ')} |`),
    ];

    return `\n\n${lines.join('\n')}\n\n`;
  });
}

/**
 * Counts distinct question headers in source exam text (e.g. "Câu 1.", "Câu 2:", "Question 15.")
 */
export function countSourceQuestions(rawText: string): number {
  if (!rawText) return 0;
  const numbers = new Set<string>();
  const regex = /(?:^|\n)\s*(?:câu|question|bài)\s*(\d{1,3})\s*[\.\:\)\-]/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawText)) !== null) {
    numbers.add(match[1]);
  }
  return numbers.size;
}

const QUESTION_START_RE = /^\s*(?:câu|question|bài)\s+\d{1,3}\s*[\.\:\)\-]/i;
const SECTION_HEADER_RE = /^\s*(?:phần\s+(?:i|ii|iii|iv|v|\d+)|part\s+\d+|chủ\s+đề\s+\d+|lĩnh\s+vực\s+\d+)/i;
const STIMULUS_START_RE =
  /^\s*(?:dựa\s+vào\s+(?:thông\s+tin|đoạn|bảng|biểu\s+đồ|dữ\s+liệu)|đọc\s+(?:đoạn|văn\s+bản|bài\s+thơ|thông\s+tin)|read\s+the\s+following|use\s+the\s+following|mark\s+the\s+letter|questions?\s+\d+\s*(?:-|–|to|đến)\s*\d+)/i;

/**
 * Splits a very long exam document into clean chunks at question boundaries so AI never truncates
 * questions on 40-120 question exams, while propagating active section/passage context into each chunk.
 */
export function splitLongExamIntoChunks(
  rawText: string,
  maxCharsPerChunk = 10000
): ExamTextChunk[] {
  const normalized = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized || normalized.length <= maxCharsPerChunk) {
    return [
      {
        text: normalized,
        activeStimulus: '',
        chunkIndex: 0,
        totalChunks: 1,
      },
    ];
  }

  const lines = normalized.split('\n');
  // Group lines into atomic blocks: section header, stimulus/passage block, or single question block
  interface TextBlock {
    kind: 'section' | 'stimulus' | 'question' | 'other';
    content: string;
  }

  const blocks: TextBlock[] = [];
  let currentKind: TextBlock['kind'] = 'other';
  let currentLines: string[] = [];

  const flushBlock = () => {
    const joined = currentLines.join('\n').trim();
    if (joined) {
      blocks.push({ kind: currentKind, content: joined });
    }
    currentLines = [];
  };

  for (const line of lines) {
    if (SECTION_HEADER_RE.test(line)) {
      flushBlock();
      currentKind = 'section';
      currentLines.push(line);
    } else if (STIMULUS_START_RE.test(line)) {
      flushBlock();
      currentKind = 'stimulus';
      currentLines.push(line);
    } else if (QUESTION_START_RE.test(line)) {
      flushBlock();
      currentKind = 'question';
      currentLines.push(line);
    } else {
      currentLines.push(line);
    }
  }
  flushBlock();

  if (blocks.length <= 1) {
    return [
      {
        text: normalized,
        activeStimulus: '',
        chunkIndex: 0,
        totalChunks: 1,
      },
    ];
  }

  const rawChunks: Array<{ text: string; activeStimulus: string }> = [];
  let currentSection = '';
  let currentStimulus = '';
  let buffer: string[] = [];
  let bufferLen = 0;
  let chunkQuestions = 0;

  const finalizeChunk = () => {
    const joined = buffer.join('\n\n').trim();
    if (joined) {
      rawChunks.push({ text: joined, activeStimulus: currentStimulus });
    }
    buffer = [];
    bufferLen = 0;
    chunkQuestions = 0;
  };

  for (const block of blocks) {
    if (block.kind === 'section') {
      currentSection = block.content;
      currentStimulus = '';
    } else if (block.kind === 'stimulus') {
      currentStimulus = block.content;
    }

    const willOverflow =
      buffer.length > 0 &&
      chunkQuestions > 0 &&
      (bufferLen + block.content.length > maxCharsPerChunk || chunkQuestions >= 18);

    if (willOverflow) {
      finalizeChunk();
      // Carry active section & stimulus context to the new chunk if next block is a question
      if (block.kind === 'question') {
        if (currentSection) {
          buffer.push(currentSection);
          bufferLen += currentSection.length;
        }
        if (currentStimulus) {
          buffer.push(currentStimulus);
          bufferLen += currentStimulus.length;
        }
      }
    }

    buffer.push(block.content);
    bufferLen += block.content.length;
    if (block.kind === 'question') {
      chunkQuestions++;
    }
  }
  finalizeChunk();

  return rawChunks.map((chunk, idx) => ({
    ...chunk,
    chunkIndex: idx,
    totalChunks: rawChunks.length,
  }));
}

// --- Rich Exam HTML Renderer (Markdown Tables + Poetry Stanzas + Safe Tags) ---

function escapeHtmlPreservingAllowlist(input: string): string {
  // Temporarily stash allowlisted inline formatting tags so they survive HTML escaping
  const tagSlots: string[] = [];
  const allowlistRe = /<\/?(?:u|b|i|strong|em|sup|sub|mark)\s*>|<br\s*\/?>/gi;
  const stashed = input.replace(allowlistRe, (tag) => {
    const idx = tagSlots.length;
    tagSlots.push(tag);
    return `@@TAGSLOT${idx}@@`;
  });

  const escaped = stashed
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return escaped.replace(/@@TAGSLOT(\d+)@@/g, (_m, idxStr) => tagSlots[Number(idxStr)] || '');
}

function applyInlineMarkdown(escapedLine: string): string {
  return escapedLine
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\*])\*([^\*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
}

function isTablePipeRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  // Require at least 2 cells separated by unescaped |
  const stripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  const parts = stripped.split(/(?<!\\)\|/);
  return parts.length >= 2;
}

function isTableSeparatorRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const stripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  const cells = stripped.split('|').map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitTableRowCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, '|').trim());
}

function parseTableAlignments(sepLine: string): Array<'left' | 'center' | 'right'> {
  return splitTableRowCells(sepLine).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

function isNumericCell(cellText: string): boolean {
  const plain = cellText.replace(/@@MATHSLOT\d+@@/g, '1').replace(/<[^>]+>/g, '').trim();
  if (!plain) return false;
  return /^[+\-−]?\d[\d\s.,/%°]*$/.test(plain);
}

function renderMarkdownTable(tableLines: string[]): string {
  const hasExplicitSeparator = tableLines.length >= 2 && isTableSeparatorRow(tableLines[1]);
  const headerCells = splitTableRowCells(tableLines[0]);
  const alignments = hasExplicitSeparator
    ? parseTableAlignments(tableLines[1])
    : headerCells.map(() => 'left' as const);
  const bodyRows = (hasExplicitSeparator ? tableLines.slice(2) : tableLines.slice(1)).map(splitTableRowCells);

  const colCount = Math.max(
    headerCells.length,
    ...bodyRows.map((r) => r.length)
  );

  const normalizeRow = (cells: string[]) => {
    const out = [...cells];
    while (out.length < colCount) out.push('');
    return out;
  };

  const headHtml = normalizeRow(headerCells)
    .map((cell, idx) => {
      const align = alignments[idx] || 'left';
      const alignClass =
        align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';
      return `<th class="exam-th ${alignClass}">${applyInlineMarkdown(escapeHtmlPreservingAllowlist(cell))}</th>`;
    })
    .join('');

  const bodyHtml = bodyRows
    .map((row) => {
      const tds = normalizeRow(row)
        .map((cell, idx) => {
          let align = alignments[idx] || 'left';
          if (!hasExplicitSeparator && idx > 0 && isNumericCell(cell)) {
            align = 'right';
          } else if (hasExplicitSeparator && alignments[idx] === 'left' && idx > 0 && isNumericCell(cell)) {
            align = 'center';
          }
          const alignClass =
            align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';
          const numClass = isNumericCell(cell) ? 'font-mono tabular-nums' : '';
          return `<td class="exam-td ${alignClass} ${numClass}">${applyInlineMarkdown(escapeHtmlPreservingAllowlist(cell))}</td>`;
        })
        .join('');
      return `<tr class="exam-tr">${tds}</tr>`;
    })
    .join('');

  return `<div class="exam-table-wrap"><table class="exam-table"><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`;
}

function renderPoemBlock(poemContent: string): string {
  const stanzas = poemContent
    .trim()
    .split(/\n\s*\n+/)
    .map((stanza) =>
      stanza
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
    )
    .filter((lines) => lines.length > 0);

  if (stanzas.length === 0) return '';

  const stanzasHtml = stanzas
    .map((stanzaLines) => {
      const linesHtml = stanzaLines
        .map((line) => {
          // Detect citation / author line at end of poem (e.g. "(Trích Việt Bắc - Tố Hữu)")
          const isCitation = /^\s*[\(\[—–\-].*(?:trích|tác giả|nhà thơ|tập thơ|\)|\])$/i.test(line);
          const safeLine = applyInlineMarkdown(escapeHtmlPreservingAllowlist(line));
          if (isCitation) {
            return `<p class="exam-poem-citation">${safeLine}</p>`;
          }
          return `<p class="exam-poem-line">${safeLine}</p>`;
        })
        .join('');
      return `<div class="exam-poem-stanza">${linesHtml}</div>`;
    })
    .join('');

  return `<div class="exam-poem-block" role="region" aria-label="Đoạn thơ">${stanzasHtml}</div>`;
}

const NON_POEM_LINE_RE =
  /^\s*(?:[A-D]\s*[\.\)]|[a-d]\s*\)|câu\s+\d+|bài\s+\d+|phần\s+|question\s+\d+|\d+\s*[\.\)]|[-*•]\s+|#{1,4}\s+|trả\s+lời|đáp\s+án|lời\s+giải|\|)/i;

/**
 * Heuristically detects whether a contiguous multi-line block is a poetry stanza
 * (e.g. Vietnamese lục bát, thất ngôn, tự do verse in V-ACT / Ngữ văn exams).
 */
export function looksLikePoetryBlock(lines: string[]): boolean {
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  if (nonEmpty.length < 3 || nonEmpty.length > 28) return false;

  // Exclude option lists, numbered lists, headings, tables, or math-heavy equation stacks
  if (nonEmpty.some((l) => NON_POEM_LINE_RE.test(l))) return false;
  const mathHeavyCount = nonEmpty.filter((l) => /@@MATHSLOT\d+@@/.test(l)).length;
  if (mathHeavyCount > 0) return false;

  // Exclude key: value specification lists (like "Tên đề: ...\nMôn: ...")
  const colonLineCount = nonEmpty.filter((l) => /^[^:]{2,30}:\s+\S+/.test(l)).length;
  if (colonLineCount >= Math.ceil(nonEmpty.length * 0.5)) return false;

  // Exclude prose lines that are very long (> 72 chars)
  const verseLengthCount = nonEmpty.filter((l) => {
    const words = l.split(/\s+/).filter(Boolean).length;
    return words >= 2 && words <= 13 && l.length <= 72;
  }).length;

  // At least 80% of lines fit poetic verse rhythm, and average length is concise (< 52 chars)
  const avgLen = nonEmpty.reduce((sum, l) => sum + l.length, 0) / nonEmpty.length;
  return verseLengthCount / nonEmpty.length >= 0.8 && avgLen <= 52;
}

const VIET_VOWEL_CLASS = 'aăâeêioôơuưyAĂÂEÊIOÔƠUƯY';
const VIET_MODIFIED_VOWEL_CLASS = 'ăâêôơưĂÂÊÔƠƯ';
const SPACING_TONE_MAP: Record<string, string> = {
  '\u00B4': '\u0301', // acute accent ´ -> combining acute
  '\u02CA': '\u0301', // modifier letter acute ˊ -> combining acute
  '\u0384': '\u0301', // greek tonos ΄ -> combining acute
  '\u02CB': '\u0300', // modifier letter grave ˋ -> combining grave
  '\u0060': '\u0300', // spacing grave ` -> combining grave (when inside Vietnamese syllable)
  '\u02DC': '\u0303', // small tilde ˜ -> combining tilde
};

/**
 * Normalizes Vietnamese text to clean precomposed Unicode NFC and repairs common PDF/Word
 * extraction defects where combining tone marks or spacing accents split a Vietnamese word apart
 * (e.g. "că ́ t" -> "cắt", "muô ́ n" -> "muốn", "lô ̀ ng" -> "lồng", "nă ́ m" -> "nắm").
 */
export function normalizeVietnameseUnicode(input: string): string {
  if (!input) return '';

  let s = input;

  // 1. Reorder inverted combining marks (tone before breve/circumflex/horn, e.g. a + \u0301 + \u0306 -> a + \u0306 + \u0301)
  s = s.replace(/([\u0300\u0301\u0303\u0309\u0323])([\u0302\u0306\u031B])/g, '$2$1');

  // 2. Remove accidental spaces before Unicode combining diacritical marks (e.g. "că \u0301t" -> "că\u0301t")
  s = s.replace(
    new RegExp(`([${VIET_VOWEL_CLASS}])[\u0020\u00A0]+([\u0300-\u036f]+)`, 'g'),
    '$1$2'
  );

  // 3. Convert PDF-extracted spacing accents (´, ˊ, ˋ, ˜) after a Vietnamese vowel into combining marks,
  //    and re-attach a detached vowel-less coda consonant (c, ch, m, n, ng, nh, p, t) split by PDF spacing.
  s = s.replace(
    new RegExp(
      `([${VIET_VOWEL_CLASS}])[\u0020\u00A0]*([\u00B4\u02CA\u0384\u02CB\u02DC])(?:[\u0020\u00A0]+((?:ch|ng|nh|[cmnpt])(?=$|[\\s,.;:!?()\\[\\]"'”’…—–\\-])))?`,
      'g'
    ),
    (_m, vowel: string, mark: string, coda?: string) => {
      const combining = SPACING_TONE_MAP[mark] || mark;
      return `${vowel}${combining}${coda || ''}`;
    }
  );

  // 4. Handle backtick (`) used as grave accent inside Vietnamese syllables (e.g. "lô ` ng" or "lô`ng")
  //    Restricted strictly to modified vowels (ăâêôơư) or vowel + detached coda so code/quotes stay safe.
  s = s.replace(
    new RegExp(
      `([${VIET_MODIFIED_VOWEL_CLASS}])[\u0020\u00A0]*\u0060(?:[\u0020\u00A0]+((?:ch|ng|nh|[cmnpt])(?=$|[\\s,.;:!?()\\[\\]"'”’…—–\\-])))?`,
      'g'
    ),
    (_m, vowel: string, coda?: string) => `${vowel}\u0300${coda || ''}`
  );
  s = s.replace(
    new RegExp(
      `([${VIET_VOWEL_CLASS}])[\u0020\u00A0]*\u0060[\u0020\u00A0]*((?:ch|ng|nh|[cmnpt])(?=$|[\\s,.;:!?()\\[\\]"'”’…—–\\-]))`,
      'g'
    ),
    (_m, vowel: string, coda: string) => `${vowel}\u0300${coda}`
  );

  // 5. Re-attach a vowel-less coda consonant split by space immediately after a combining tone mark
  //    (e.g. "că\u0301 t" -> "că\u0301t", "lô\u0300 ng" -> "lô\u0300ng"; preserves real words like "có nhà"!)
  s = s.replace(
    new RegExp(
      `([${VIET_VOWEL_CLASS}][\u0300-\u036f]+)[\u0020\u00A0]+((?:ch|ng|nh|[cmnpt])(?=$|[\\s,.;:!?()\\[\\]"'”’…—–\\-]))`,
      'g'
    ),
    '$1$2'
  );

  // 6. Final precomposed Unicode NFC normalization so every double-diacritic Vietnamese vowel is a single crisp glyph
  return s.normalize('NFC');
}

/**
 * Formats exam text (with @@MATHSLOTn@@ placeholders already extracted) into semantic,
 * real-exam HTML supporting bordered data tables, styled poetry blocks, headings, and crisp paragraphs.
 */
export function formatRichExamHtml(textWithMathSlots: string): string {
  if (!textWithMathSlots) return '';

  const normalized = normalizeVietnameseUnicode(textWithMathSlots).replace(/\r\n/g, '\n');

  // Step 1: Extract explicit [POEM]...[/POEM] blocks first so their inner lines stay pure
  const blockSlots: string[] = [];
  const withPoemSlots = normalized.replace(/\[POEM\]([\s\S]*?)\[\/POEM\]/gi, (_m, inner: string) => {
    const idx = blockSlots.length;
    blockSlots.push(renderPoemBlock(inner));
    return `\n\n@@BLOCKSLOT${idx}@@\n\n`;
  });

  // Step 2: Line-by-line block parser (tables, headings, poem stanzas, paragraphs)
  const lines = withPoemSlots.split('\n');
  const outputBlocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Blank line separator
    if (!trimmed) {
      i++;
      continue;
    }

    // Stashed explicit block slot (e.g. [POEM])
    const slotMatch = trimmed.match(/^@@BLOCKSLOT(\d+)@@$/);
    if (slotMatch) {
      outputBlocks.push(blockSlots[Number(slotMatch[1])] || '');
      i++;
      continue;
    }

    // Markdown headings (## / ###)
    const headingMatch = trimmed.match(/^(#{2,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = applyInlineMarkdown(escapeHtmlPreservingAllowlist(headingMatch[2]));
      const cls =
        level === 2
          ? 'exam-heading-2 font-bold text-base mt-3 mb-1.5'
          : 'exam-heading-3 font-bold text-sm mt-2.5 mb-1';
      outputBlocks.push(`<div class="${cls}">${content}</div>`);
      i++;
      continue;
    }

    // Markdown Pipe Table block (2+ consecutive pipe rows)
    if (isTablePipeRow(trimmed) && i + 1 < lines.length && isTablePipeRow(lines[i + 1].trim())) {
      const tableLines: string[] = [];
      while (i < lines.length && isTablePipeRow(lines[i].trim())) {
        tableLines.push(lines[i].trim());
        i++;
      }
      outputBlocks.push(renderMarkdownTable(tableLines));
      continue;
    }

    // Collect contiguous non-empty, non-table, non-heading, non-slot lines as a paragraph or poetry stanza
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^@@BLOCKSLOT\d+@@$/.test(lines[i].trim()) &&
      !/^#{2,4}\s+/.test(lines[i].trim()) &&
      !(isTablePipeRow(lines[i].trim()) && i + 1 < lines.length && isTablePipeRow(lines[i + 1].trim()))
    ) {
      paraLines.push(lines[i]);
      i++;
    }

    // Auto-detect lyrical poetry stanza blocks (and merge adjacent stanzas if consecutive blocks are also poetry)
    if (looksLikePoetryBlock(paraLines)) {
      const poemStanzas: string[] = [paraLines.join('\n')];
      // Look ahead: if separated by blank lines and next block is also poetry, merge into one unified poem block!
      while (i < lines.length) {
        let lookahead = i;
        while (lookahead < lines.length && lines[lookahead].trim() === '') {
          lookahead++;
        }
        if (lookahead >= lines.length) break;
        const nextPara: string[] = [];
        let endLook = lookahead;
        while (
          endLook < lines.length &&
          lines[endLook].trim() !== '' &&
          !/^@@BLOCKSLOT\d+@@$/.test(lines[endLook].trim()) &&
          !/^#{2,4}\s+/.test(lines[endLook].trim()) &&
          !(isTablePipeRow(lines[endLook].trim()) && endLook + 1 < lines.length && isTablePipeRow(lines[endLook + 1].trim()))
        ) {
          nextPara.push(lines[endLook]);
          endLook++;
        }
        if (looksLikePoetryBlock(nextPara)) {
          poemStanzas.push(nextPara.join('\n'));
          i = endLook;
        } else {
          break;
        }
      }
      outputBlocks.push(renderPoemBlock(poemStanzas.join('\n\n')));
      continue;
    }

    // Normal paragraph (single-line or multi-line with explicit line breaks)
    const renderedLines = paraLines.map((l) => applyInlineMarkdown(escapeHtmlPreservingAllowlist(l)));
    if (paraLines.length === 1 && outputBlocks.length === 0 && i >= lines.length) {
      // Inline single-line snippet (e.g. option text, short label) -> return clean span without block margin
      outputBlocks.push(renderedLines[0]);
    } else {
      outputBlocks.push(`<p class="exam-paragraph">${renderedLines.join('<br />')}</p>`);
    }
  }

  return outputBlocks.join('');
}
