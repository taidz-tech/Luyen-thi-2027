import { extractDeclaredPassageRange } from './passageGroups.ts';

/**
 * Pure utilities for high-fidelity exam document extraction & real-exam visual formatting:
 * 1. DOCX HTML <table> -> Markdown pipe table conversion (preserves multi-column V-ACT/THPTQG data tables)
 * 2. Exact 1:1 source question cataloging (separates trailing answer keys, handles per-section numbering resets)
 * 3. Smart long-exam chunking at exact question boundaries with stimulus range expiry (prevents bleeding & truncation)
 * 4. Deterministic reconciliation & missing-slot recovery helpers so AI outputs match source count 1:1
 * 5. Rich exam HTML renderer supporting bordered numeric tables, lyrical poetry blocks ([POEM] & auto-detected stanzas),
 *    and safe formatting tags while leaving @@MATHSLOTn@@ KaTeX placeholders untouched.
 */

export interface SourceQuestionSlot {
  slotIndex: number; // 1-based global slot index across the entire exam (1..N)
  displayNumber: number; // Number written in file (e.g. 1..12, then 1..4 in Part II, or 1..120 in V-ACT)
  sectionHeader: string; // Active section header immediately preceding this question
  stimulusBlock: string; // Active non-expired shared stimulus block (empty if standalone or expired)
  stimulusEndNum: number | null; // Declared end number of the active stimulus, if any
  rawText: string; // Exact source text of this question
}

export interface SourceQuestionCatalog {
  examBodyText: string; // Exam body only (trailing answer key / solution section removed)
  answerKeyText: string; // Separated trailing answer key / detailed solution section (for AI grading reference only)
  slots: SourceQuestionSlot[];
  expectedCount: number;
  isOverleafLatex: boolean;
}

export interface ExamTextChunk {
  text: string;
  activeStimulus: string;
  chunkIndex: number;
  totalChunks: number;
  slotIndices: number[];
  slotLabels: string[];
}

export interface ReconcileResult {
  orderedQuestions: any[];
  missingSlots: SourceQuestionSlot[];
  duplicatesRemoved: number;
  extrasRemoved: number;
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

// Match explicit question headers at line start (excluding range headers like "Câu 26-30:" or "Câu 26 đến 30")
const EXPLICIT_QUESTION_LINE_RE =
  /^\s*(?:\*\*|__)?(?:câu(?:\s+hỏi)?|question|bài)\s+(\d{1,3})(?:\*\*|__)?\s*[\.\:\)\-–—](?!\s*\d{1,3}\b)/i;
const EXPLICIT_QUESTION_SPACE_RE =
  /^\s*(?:câu|question)\s+(\d{1,3})\s+(?!(?:đến|tới|to|[-–—]|và|and|,|\d))/i;
const QUESTION_RANGE_HEADER_RE =
  /^\s*(?:(?:các\s+)?câu(?:\s+hỏi)?|questions?|items?)\s+(?:từ\s+|from\s+)?\d{1,3}\s*(?:đến(?:\s+câu)?|tới(?:\s+câu)?|to|[-–—]|,\s*\d{1,3})/i;
const SECTION_HEADER_RE =
  /^\s*(?:\*\*|__)?(?:phần\s+(?:i|ii|iii|iv|v|\d+)|part\s+(?:i|ii|iii|iv|v|\d+)|chủ\s+đề\s+\d+|lĩnh\s+vực\s+\d+|(?:i|ii|iii|iv)\.\s*(?:câu\s+hỏi|trắc\s+nghiệm|đúng\s*[\/-]\s*sai|trả\s+lời\s+ngắn|tự\s+luận|tiếng\s+việt|tiếng\s+anh|toán\s+học|tư\s+duy|khoa\s+học))/i;
const STIMULUS_START_RE =
  /^\s*(?:\*\*|__)?(?:dựa\s+vào\s+(?:thông\s+tin|đoạn|bảng|biểu\s+đồ|dữ\s+liệu|ngữ\s+liệu)|đọc\s+(?:đoạn|văn\s+bản|bài\s+thơ|thông\s+tin|kỹ\s+đoạn)|read\s+the\s+following|use\s+the\s+following|mark\s+the\s+letter|questions?\s+(?:from\s+)?\d{1,3}\s*(?:-|–|—|to|đến)\s*\d{1,3})/i;
const TRAILING_ANSWER_SECTION_RE =
  /^\s*(?:#{1,4}\s*)?(?:\*\*|__)?(?:bảng\s+đáp\s+án|đáp\s+án\s+chi\s+tiết|đáp\s+án\s*[-–—:&]\s*hướng\s+dẫn\s+(?:chấm|giải)|hướng\s+dẫn\s+(?:chấm|giải\s+chi\s+tiết)|lời\s+giải\s+chi\s+tiết|đáp\s+án\s+tham\s+khảo|đáp\s+án\s+đề\s+thi|answer\s+key|đáp\s+án\s*[:.]?\s*$)/i;
const EXAM_END_MARKER_RE = /^\s*[-=*_~]{2,}\s*hết\s*[-=*_~]{2,}\s*$|^\s*hết\s*$/i;

function matchQuestionLineNumber(line: string, allowBareNumbers: boolean): number | null {
  if (QUESTION_RANGE_HEADER_RE.test(line)) return null;
  if (STIMULUS_START_RE.test(line)) return null;

  const m1 = line.match(EXPLICIT_QUESTION_LINE_RE);
  if (m1) {
    const n = parseInt(m1[1], 10);
    return Number.isFinite(n) && n >= 1 && n <= 300 ? n : null;
  }

  const m2 = line.match(EXPLICIT_QUESTION_SPACE_RE);
  if (m2) {
    // Ensure there's actual question content after "Câu N " (at least 6 non-space chars)
    const rest = line.slice(m2[0].length).trim();
    if (rest.length >= 6) {
      const n = parseInt(m2[1], 10);
      return Number.isFinite(n) && n >= 1 && n <= 300 ? n : null;
    }
  }

  if (allowBareNumbers) {
    const m3 = line.match(/^\s*(\d{1,3})\s*[\.\)]\s+(\S.*)$/);
    if (m3) {
      const n = parseInt(m3[1], 10);
      const rest = m3[2].trim();
      // Avoid short list items like "1. A" or years like "2025."
      if (Number.isFinite(n) && n >= 1 && n <= 200 && rest.length >= 8) {
        return n;
      }
    }
  }

  return null;
}

/**
 * Separates trailing Answer Key / Solution section from the exam body so answer tables
 * are NEVER mistakenly parsed as extra exam questions, while still kept for AI grading reference.
 */
function splitExamBodyAndAnswerKey(normalizedText: string): {
  examBodyText: string;
  answerKeyText: string;
} {
  const lines = normalizedText.split('\n');
  let seenQuestions = 0;
  let splitLineIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (matchQuestionLineNumber(line, false) !== null) {
      seenQuestions++;
    }

    // Only split after at least 2 real exam questions have already been encountered
    if (seenQuestions >= 2) {
      if (TRAILING_ANSWER_SECTION_RE.test(line.trim())) {
        splitLineIdx = i;
        break;
      }

      if (EXAM_END_MARKER_RE.test(line.trim())) {
        // Look ahead to see if remaining text contains an answer key or solution block
        const tail = lines.slice(i + 1).join('\n').trim();
        if (
          tail.length > 8 &&
          /(?:đáp\s*án|lời\s*giải|hướng\s*dẫn|\b\d{1,3}\s*[\.\:\-\)]\s*[A-D]\b)/i.test(tail)
        ) {
          splitLineIdx = i + 1;
          break;
        }
      }
    }
  }

  if (splitLineIdx === -1) {
    return { examBodyText: normalizedText, answerKeyText: '' };
  }

  return {
    examBodyText: lines.slice(0, splitLineIdx).join('\n').trim(),
    answerKeyText: lines.slice(splitLineIdx).join('\n').trim(),
  };
}

/**
 * Extracts a complete, ordered catalog of every real source question in an uploaded exam document.
 * Handles:
 * - Trailing Answer Key / Solution separation (prevents double-counting / phantom extra questions)
 * - Continuous numbering (V-ACT 1..120, THPTQG English 1..40, Practice Quiz 1..50)
 * - Per-section numbering resets (THPTQG Toán/Lý/Hóa/Sinh: Phần I Câu 1..12, Phần II Câu 1..4, Phần III Câu 1..6)
 * - Overleaf LaTeX `\begin{ex}...\end{ex}` blocks
 * - Strict stimulus range expiry (e.g. "Câu 26 đến 30" expires cleanly before Câu 31)
 */
export function extractSourceQuestionCatalog(rawText: string): SourceQuestionCatalog {
  const normalized = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return {
      examBodyText: '',
      answerKeyText: '',
      slots: [],
      expectedCount: 0,
      isOverleafLatex: false,
    };
  }

  const { examBodyText, answerKeyText } = splitExamBodyAndAnswerKey(normalized);

  // Special case 1: Overleaf LaTeX ex_test files (`\begin{ex}...\end{ex}`)
  const overleafBlocks = examBodyText.match(/\\begin\{ex\}[\s\S]*?\\end\{ex\}/g);
  if (overleafBlocks && overleafBlocks.length >= 2) {
    const slots: SourceQuestionSlot[] = overleafBlocks.map((block, idx) => ({
      slotIndex: idx + 1,
      displayNumber: idx + 1,
      sectionHeader: '',
      stimulusBlock: '',
      stimulusEndNum: null,
      rawText: block.trim(),
    }));
    return {
      examBodyText,
      answerKeyText,
      slots,
      expectedCount: slots.length,
      isOverleafLatex: true,
    };
  }

  const lines = examBodyText.split('\n');

  // Check if the document uses explicit "Câu N" / "Question N" headers; only enable bare "1." matching if not
  let explicitHeaderCount = 0;
  for (const line of lines) {
    if (matchQuestionLineNumber(line, false) !== null) {
      explicitHeaderCount++;
    }
  }
  const allowBareNumbers = explicitHeaderCount < 2;

  interface ParsedBlock {
    kind: 'section' | 'stimulus' | 'question' | 'other';
    content: string;
    questionNum?: number;
  }

  const blocks: ParsedBlock[] = [];
  let currentKind: ParsedBlock['kind'] = 'other';
  let currentLines: string[] = [];
  let currentQNum: number | undefined;

  const flushBlock = () => {
    const joined = currentLines.join('\n').trim();
    if (joined) {
      blocks.push({ kind: currentKind, content: joined, questionNum: currentQNum });
    }
    currentLines = [];
    currentQNum = undefined;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (SECTION_HEADER_RE.test(trimmed)) {
      flushBlock();
      currentKind = 'section';
      currentLines.push(line);
      continue;
    }

    if (QUESTION_RANGE_HEADER_RE.test(trimmed) || STIMULUS_START_RE.test(trimmed)) {
      flushBlock();
      currentKind = 'stimulus';
      currentLines.push(line);
      continue;
    }

    const qNum = matchQuestionLineNumber(line, allowBareNumbers);
    if (qNum !== null) {
      flushBlock();
      currentKind = 'question';
      currentQNum = qNum;
      currentLines.push(line);
      continue;
    }

    currentLines.push(line);
  }
  flushBlock();

  const slots: SourceQuestionSlot[] = [];
  let currentSection = '';
  let currentStimulus = '';
  let currentStimulusEndNum: number | null = null;
  let questionsConsumedUnderUnboundedStimulus = 0;

  for (const block of blocks) {
    if (block.kind === 'section') {
      currentSection = block.content;
      currentStimulus = '';
      currentStimulusEndNum = null;
      questionsConsumedUnderUnboundedStimulus = 0;
      continue;
    }

    if (block.kind === 'stimulus') {
      currentStimulus = block.content;
      const declared = extractDeclaredPassageRange(block.content.split('\n').slice(0, 3).join(' '));
      currentStimulusEndNum = declared ? declared.endNum : null;
      questionsConsumedUnderUnboundedStimulus = 0;
      continue;
    }

    if (block.kind === 'question') {
      const qNum = block.questionNum ?? slots.length + 1;

      // CRITICAL: Expire shared stimulus as soon as question number exceeds declared end (e.g. Q31 > 30)!
      if (currentStimulus && currentStimulusEndNum !== null && qNum > currentStimulusEndNum) {
        currentStimulus = '';
        currentStimulusEndNum = null;
        questionsConsumedUnderUnboundedStimulus = 0;
      }

      slots.push({
        slotIndex: slots.length + 1,
        displayNumber: qNum,
        sectionHeader: currentSection,
        stimulusBlock: currentStimulus,
        stimulusEndNum: currentStimulusEndNum,
        rawText: block.content,
      });

      if (currentStimulus && currentStimulusEndNum === null) {
        questionsConsumedUnderUnboundedStimulus++;
        // An unbounded stimulus without an explicit range should not blindly carry forever
        if (questionsConsumedUnderUnboundedStimulus >= 10) {
          currentStimulus = '';
        }
      }
    }
  }

  return {
    examBodyText,
    answerKeyText,
    slots,
    expectedCount: slots.length,
    isOverleafLatex: false,
  };
}

/**
 * Counts real exam questions in source text (properly ignores trailing Answer Key sections,
 * range headers like "từ câu 26 đến 30", and handles multi-part numbering resets in THPTQG exams).
 */
export function countSourceQuestions(rawText: string): number {
  if (!rawText) return 0;
  const catalog = extractSourceQuestionCatalog(rawText);
  if (catalog.expectedCount > 0) return catalog.expectedCount;

  // Ultimate fallback for unconventional formats
  const numbers = new Set<string>();
  const regex = /(?:^|\n)\s*(?:câu|question|bài)\s*(\d{1,3})\s*[\.\:\)\-]/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawText)) !== null) {
    numbers.add(match[1]);
  }
  return numbers.size;
}

/**
 * Splits an exam document into clean chunks at exact question boundaries so AI never truncates,
 * drops, or duplicates questions on 15-120 question exams.
 *
 * Key guarantees:
 * 1. Trailing Answer Key / Solution sections are excluded from chunked exam body (never parsed as extra questions).
 * 2. Each question is annotated with `<<<SLOT_k>>>` so AI returns 1:1 exact slot mappings.
 * 3. Shared stimuli are carried into a new chunk ONLY while the next question is still within the stimulus's
 *    declared range (e.g. Q26-30 stimulus is NEVER injected above Q31!).
 */
export function splitLongExamIntoChunks(
  rawText: string,
  maxCharsPerChunk = 7500,
  maxQuestionsPerChunk = 12
): ExamTextChunk[] {
  const catalog = extractSourceQuestionCatalog(rawText);
  const body = catalog.examBodyText;

  if (!body) {
    return [
      {
        text: '',
        activeStimulus: '',
        chunkIndex: 0,
        totalChunks: 1,
        slotIndices: [],
        slotLabels: [],
      },
    ];
  }

  // If no structured slots were detected, return clean single chunk
  if (catalog.slots.length === 0) {
    return [
      {
        text: body,
        activeStimulus: '',
        chunkIndex: 0,
        totalChunks: 1,
        slotIndices: [],
        slotLabels: [],
      },
    ];
  }

  // If short enough to fit comfortably in one chunk, still annotate slots cleanly for 1:1 reconciliation!
  const needsMultipleChunks =
    body.length > maxCharsPerChunk || catalog.slots.length > maxQuestionsPerChunk;

  const rawChunks: Array<{
    parts: string[];
    activeStimulus: string;
    slotIndices: number[];
    slotLabels: string[];
  }> = [];

  let currentParts: string[] = [];
  let currentLen = 0;
  let currentSlotIndices: number[] = [];
  let currentSlotLabels: string[] = [];
  let lastEmittedSection = '';
  let lastEmittedStimulus = '';
  let chunkActiveStimulus = '';

  const flushChunk = () => {
    if (currentParts.length > 0 && currentSlotIndices.length > 0) {
      rawChunks.push({
        parts: currentParts,
        activeStimulus: chunkActiveStimulus,
        slotIndices: currentSlotIndices,
        slotLabels: currentSlotLabels,
      });
    }
    currentParts = [];
    currentLen = 0;
    currentSlotIndices = [];
    currentSlotLabels = [];
    lastEmittedSection = '';
    lastEmittedStimulus = '';
    chunkActiveStimulus = '';
  };

  for (const slot of catalog.slots) {
    const annotatedQuestion = `<<<SLOT_${slot.slotIndex}>>>\n${slot.rawText}`;
    const sectionCost =
      slot.sectionHeader && slot.sectionHeader !== lastEmittedSection
        ? slot.sectionHeader.length + 2
        : 0;
    const stimulusCost =
      slot.stimulusBlock && slot.stimulusBlock !== lastEmittedStimulus
        ? slot.stimulusBlock.length + 2
        : 0;
    const addedCost = sectionCost + stimulusCost + annotatedQuestion.length + 2;

    const willOverflow =
      needsMultipleChunks &&
      currentSlotIndices.length > 0 &&
      (currentLen + addedCost > maxCharsPerChunk ||
        currentSlotIndices.length >= maxQuestionsPerChunk);

    if (willOverflow) {
      flushChunk();
    }

    if (slot.sectionHeader && slot.sectionHeader !== lastEmittedSection) {
      currentParts.push(slot.sectionHeader);
      currentLen += slot.sectionHeader.length + 2;
      lastEmittedSection = slot.sectionHeader;
    }

    // Carry ONLY the active, non-expired stimulus for this slot!
    if (slot.stimulusBlock && slot.stimulusBlock !== lastEmittedStimulus) {
      currentParts.push(slot.stimulusBlock);
      currentLen += slot.stimulusBlock.length + 2;
      lastEmittedStimulus = slot.stimulusBlock;
      chunkActiveStimulus = slot.stimulusBlock;
    } else if (!slot.stimulusBlock && lastEmittedStimulus) {
      // Explicit clean boundary marker so AI knows previous stimulus has ENDED for this standalone question!
      currentParts.push('--- [HẾT NỘI DUNG DÙNG CHUNG — CÂU HỎI ĐỘC LẬP] ---');
      currentLen += 52;
      lastEmittedStimulus = '';
    }

    currentParts.push(annotatedQuestion);
    currentLen += annotatedQuestion.length + 2;
    currentSlotIndices.push(slot.slotIndex);
    currentSlotLabels.push(`Câu ${slot.displayNumber}`);
  }

  flushChunk();

  if (rawChunks.length === 0) {
    return [
      {
        text: body,
        activeStimulus: '',
        chunkIndex: 0,
        totalChunks: 1,
        slotIndices: [],
        slotLabels: [],
      },
    ];
  }

  return rawChunks.map((chunk, idx) => ({
    text: chunk.parts.join('\n\n').trim(),
    activeStimulus: chunk.activeStimulus,
    chunkIndex: idx,
    totalChunks: rawChunks.length,
    slotIndices: chunk.slotIndices,
    slotLabels: chunk.slotLabels,
  }));
}

/**
 * Strips any internal `<<<SLOT_k>>>` annotation markers accidentally echoed by the LLM.
 */
export function stripSlotMarkers(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/<<<\s*SLOT_\d+\s*>>>\s*/gi, '')
    .replace(/---\s*\[HẾT NỘI DUNG DÙNG CHUNG[^\]]*\]\s*---\s*/gi, '')
    .trim();
}

function questionCompletenessScore(q: Record<string, any>): number {
  let score = 0;
  if (typeof q?.prompt === 'string') score += Math.min(q.prompt.trim().length, 400);
  if (Array.isArray(q?.options)) score += q.options.length * 40;
  if (Array.isArray(q?.subQuestions)) score += q.subQuestions.length * 40;
  if (typeof q?.explanation === 'string') score += Math.min(q.explanation.trim().length, 150);
  if (typeof q?.passageContent === 'string' && q.passageContent.trim()) score += 80;
  return score;
}

/**
 * Reconciles AI-extracted question objects 1:1 against the cataloged source slots:
 * - Aligns each question to its exact sourceSlot (with sequential fallback when sourceSlot is omitted)
 * - Deduplicates repeated slots (keeping the richer parsed version)
 * - Removes hallucinated extra questions beyond the catalog's real source slots
 * - Strips internal slot markers from text fields
 * - Returns exact `missingSlots` so the server can run an automatic targeted recovery pass
 */
export function reconcileParsedQuestionsWithSource(
  parsedQuestions: any[],
  catalogSlots: SourceQuestionSlot[]
): ReconcileResult {
  const cleanedInput = (Array.isArray(parsedQuestions) ? parsedQuestions : [])
    .filter((q) => q && typeof q === 'object' && typeof q.prompt === 'string' && q.prompt.trim().length > 0)
    .map((q) => {
      const copy = { ...q };
      copy.prompt = stripSlotMarkers(copy.prompt);
      if (typeof copy.passageContent === 'string') copy.passageContent = stripSlotMarkers(copy.passageContent);
      if (typeof copy.passageInstruction === 'string') {
        copy.passageInstruction = stripSlotMarkers(copy.passageInstruction);
      }
      if (typeof copy.explanation === 'string') copy.explanation = stripSlotMarkers(copy.explanation);
      return copy;
    });

  // If no source slots were detected (e.g. image-only scan), just deduplicate by prompt signature
  if (!Array.isArray(catalogSlots) || catalogSlots.length === 0) {
    const seen = new Set<string>();
    const deduped: any[] = [];
    let duplicatesRemoved = 0;
    for (const q of cleanedInput) {
      const sig = String(q.prompt || '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
        .slice(0, 140);
      if (sig && seen.has(sig)) {
        duplicatesRemoved++;
        continue;
      }
      if (sig) seen.add(sig);
      deduped.push(q);
    }
    return {
      orderedQuestions: deduped,
      missingSlots: [],
      duplicatesRemoved,
      extrasRemoved: 0,
    };
  }

  const validSlotSet = new Set(catalogSlots.map((s) => s.slotIndex));
  const bySlot = new Map<number, any>();
  const unassigned: any[] = [];
  let duplicatesRemoved = 0;
  let extrasRemoved = 0;

  // Pass 1: Place questions that carry a valid explicit `sourceSlot`
  for (const q of cleanedInput) {
    const rawSlot =
      typeof q.sourceSlot === 'number'
        ? q.sourceSlot
        : typeof q.sourceSlot === 'string' && /^\d+$/.test(q.sourceSlot.trim())
        ? parseInt(q.sourceSlot.trim(), 10)
        : null;

    if (rawSlot !== null) {
      if (!validSlotSet.has(rawSlot)) {
        // Out-of-range hallucinated question number
        extrasRemoved++;
        continue;
      }
      const existing = bySlot.get(rawSlot);
      if (existing) {
        duplicatesRemoved++;
        if (questionCompletenessScore(q) > questionCompletenessScore(existing)) {
          bySlot.set(rawSlot, q);
        }
      } else {
        bySlot.set(rawSlot, q);
      }
    } else {
      unassigned.push(q);
    }
  }

  // Pass 2: Sequentially assign any untagged questions (deduplicating against already-placed prompts)
  const placedPromptSigs = new Set<string>();
  for (const placed of bySlot.values()) {
    const sig = String(placed.prompt || '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      .slice(0, 140);
    if (sig) placedPromptSigs.add(sig);
  }

  const remainingSlots = catalogSlots.filter((s) => !bySlot.has(s.slotIndex));
  let remPtr = 0;
  for (const q of unassigned) {
    const sig = String(q.prompt || '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      .slice(0, 140);
    if (sig && placedPromptSigs.has(sig)) {
      duplicatesRemoved++;
      continue;
    }
    if (remPtr < remainingSlots.length) {
      const targetSlot = remainingSlots[remPtr++];
      bySlot.set(targetSlot.slotIndex, { ...q, sourceSlot: targetSlot.slotIndex });
      if (sig) placedPromptSigs.add(sig);
    } else {
      // Every real source slot is already filled -> this is an extra hallucinated question!
      extrasRemoved++;
    }
  }

  const orderedQuestions: any[] = [];
  const missingSlots: SourceQuestionSlot[] = [];

  for (const slot of catalogSlots) {
    const matched = bySlot.get(slot.slotIndex);
    if (matched) {
      orderedQuestions.push({
        ...matched,
        sourceNumber: slot.displayNumber,
        sourceSlot: slot.slotIndex,
      });
    } else {
      missingSlots.push(slot);
    }
  }

  return {
    orderedQuestions,
    missingSlots,
    duplicatesRemoved,
    extrasRemoved,
  };
}

/**
 * Builds a clean, laser-focused source text payload containing ONLY the exact missing slots
 * (plus their non-expired active stimuli and section headers) for automatic AI recovery.
 */
export function buildRecoveryChunkText(missingSlots: SourceQuestionSlot[]): string {
  const parts: string[] = [];
  let lastSection = '';
  let lastStimulus = '';

  for (const slot of missingSlots) {
    if (slot.sectionHeader && slot.sectionHeader !== lastSection) {
      parts.push(slot.sectionHeader);
      lastSection = slot.sectionHeader;
    }
    if (slot.stimulusBlock && slot.stimulusBlock !== lastStimulus) {
      parts.push(slot.stimulusBlock);
      lastStimulus = slot.stimulusBlock;
    } else if (!slot.stimulusBlock && lastStimulus) {
      parts.push('--- [HẾT NỘI DUNG DÙNG CHUNG — CÂU HỎI ĐỘC LẬP] ---');
      lastStimulus = '';
    }
    parts.push(`<<<SLOT_${slot.slotIndex}>>>\n${slot.rawText}`);
  }

  return parts.join('\n\n').trim();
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
