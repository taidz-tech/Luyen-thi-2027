import type { Question } from '../types/index.ts';

export interface PassageGroupInfo {
  groupId: string;
  title: string;
  instruction: string;
  content: string;
  citation?: string;
  imageUrl?: string;
  svg?: string;
  rangeLabel: string;
  questionIndices: number[]; // 0-based indices in exam.questions
  startIndex: number;
  endIndex: number;
}

export interface DeclaredPassageRange {
  startNum: number;
  endNum: number;
}

const PASSAGE_FIELD_KEYS = [
  'passageId',
  'passageContent',
  'passageInstruction',
  'passageTitle',
  'passageRange',
  'passageCitation',
  'passageImageUrl',
  'passageSvg',
] as const;

function clearPassageFields(q: Record<string, any>): void {
  for (const key of PASSAGE_FIELD_KEYS) {
    delete q[key];
  }
}

function normalizeContentSig(content: string | undefined | null): string {
  if (!content || typeof content !== 'string') return '';
  return content.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeSectionKey(section: string | undefined | null): string {
  if (!section || typeof section !== 'string') return '';
  return section
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Extracts an explicitly declared question range from a passage instruction, range label,
 * title, or leading lines (Vietnamese V-ACT / THPTQG & English reading comprehension formats).
 *
 * Supported examples:
 * - "Dựa vào thông tin dưới đây để trả lời các câu từ 26 đến 30"
 * - "Dựa vào ngữ liệu sau trả lời câu 26 - 30" / "Câu 26 – Câu 30"
 * - "Trả lời các câu hỏi 26, 27, 28, 29 và 30" / "câu 26 và 27"
 * - "Read the following passage and mark the letter ... questions from 1 to 8"
 * - "Questions 1-6" / "Question 31 to 35" / "numbered 1 to 6"
 */
export function extractDeclaredPassageRange(
  ...sources: Array<string | undefined | null>
): DeclaredPassageRange | null {
  const combined = sources
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .join(' | ');
  if (!combined) return null;

  // 1. Explicit start-to-end range patterns (Vietnamese & English)
  const rangePatterns: RegExp[] = [
    // Vietnamese: "từ câu 26 đến câu 30", "các câu từ 26 đến 30", "câu hỏi từ 26 tới 30", "câu 26 - 30", "câu 26 -> 30"
    /(?:(?:các\s+)?câu(?:\s+hỏi)?\s+(?:từ\s+)?|từ\s+(?:câu(?:\s+hỏi)?\s+)?)(\d{1,3})\s*(?:đến(?:\s+câu(?:\s+hỏi)?)?|tới(?:\s+câu(?:\s+hỏi)?)?|->|[-–—])\s*(?:câu(?:\s+hỏi)?\s+)?(\d{1,3})\b/i,
    // English: "questions from 1 to 8", "questions 1-8", "question 31 – 35", "items 26 to 30", "numbered 1 to 6"
    /(?:questions?|items?|numbered|blanks?)\s+(?:from\s+)?(\d{1,3})\s*(?:to|through|[-–—])\s*(?:question\s+)?(\d{1,3})\b/i,
    // English: "from 1 to 6" / "from 26 to 30" (commonly in "mark the letter ... from 1 to 6")
    /\bfrom\s+(?:question\s+)?(\d{1,3})\s+to\s+(?:question\s+)?(\d{1,3})\b/i,
    // Standalone range label only (e.g. passageRange = "26 - 30" or "26–30")
    /^\s*(\d{1,3})\s*[-–—]\s*(\d{1,3})\s*(?:\||$)/,
  ];

  for (const re of rangePatterns) {
    const m = combined.match(re);
    if (m) {
      const startNum = parseInt(m[1], 10);
      const endNum = parseInt(m[2], 10);
      if (
        Number.isFinite(startNum) &&
        Number.isFinite(endNum) &&
        startNum >= 1 &&
        endNum >= startNum &&
        endNum - startNum < 25
      ) {
        return { startNum, endNum };
      }
    }
  }

  // 2. Enumerated list patterns: "câu 26, 27, 28", "các câu 26, 27 và 28", "questions 1, 2, 3 and 4"
  const listRe =
    /(?:(?:các\s+)?câu(?:\s+hỏi)?|questions?)\s+(\d{1,3}(?:\s*(?:,|;|và|and|&)\s*\d{1,3})+)\b/i;
  const listMatch = combined.match(listRe);
  if (listMatch) {
    const nums = (listMatch[1].match(/\d{1,3}/g) || [])
      .map((n) => parseInt(n, 10))
      .filter((n) => Number.isFinite(n) && n >= 1);
    if (nums.length >= 2) {
      const startNum = Math.min(...nums);
      const endNum = Math.max(...nums);
      if (endNum - startNum < 25) {
        return { startNum, endNum };
      }
    }
  }

  return null;
}

/**
 * Computes the strict 0-based end index for a passage starting at `startIdx`,
 * supporting both full exams (where question 26 is at index 25) and partial excerpt exams
 * (where question 26 is at index 0).
 */
function computeStrictEndIndex(
  declared: DeclaredPassageRange,
  startIdx: number,
  totalQuestions: number,
  explicitSourceNumber?: number
): number {
  const qNum =
    typeof explicitSourceNumber === 'number' && explicitSourceNumber >= 1
      ? explicitSourceNumber
      : startIdx + 1;

  let remainingSpan: number;
  if (qNum >= declared.startNum && qNum <= declared.endNum) {
    // Question numbering aligns with the declared range (e.g., Q26 at idx 25 for range 26-30)
    remainingSpan = declared.endNum - qNum;
  } else {
    // Partial excerpt exam (e.g., uploaded only Q26-Q30 starting at idx 0)
    remainingSpan = declared.endNum - declared.startNum;
  }

  return Math.min(totalQuestions - 1, startIdx + Math.max(0, remainingSpan));
}

function getLeadingLines(content: string | undefined | null, maxLines = 2): string {
  if (!content || typeof content !== 'string') return '';
  return content
    .split('\n')
    .slice(0, maxLines)
    .join(' ');
}

/**
 * Compute a stable key for a question's shared passage/stimulus block.
 * Supports explicit passageId or falls back to normalized content hash.
 */
export function getQuestionPassageKey(q: Question | undefined | null): string | null {
  if (!q || !q.passageContent || !q.passageContent.trim()) return null;
  if (q.passageId && q.passageId.trim()) return q.passageId.trim();
  const normalized = q.passageContent.trim().replace(/\s+/g, ' ').slice(0, 120);
  return `auto_passage_${normalized}`;
}

/**
 * Build contiguous passage groups across an exam's questions with strict declared-range enforcement.
 * Even on previously saved exams where AI leaked a passage past its declared end (e.g. Q26-30 leaking onto Q31+),
 * this strictly caps each group to its declared question range and drops leaked overflow copies.
 */
export function buildPassageGroups(questions: Question[]): PassageGroupInfo[] {
  const groups: PassageGroupInfo[] = [];
  if (!Array.isArray(questions) || questions.length === 0) return groups;

  let currentGroup: PassageGroupInfo | null = null;
  let currentContentSig = '';
  let currentStrictEndIdx: number | null = null;
  let currentSectionKey = '';
  const expiredKeys = new Set<string>();
  const expiredContentSigs = new Set<string>();

  questions.forEach((q, idx) => {
    const key = getQuestionPassageKey(q);
    if (!key) {
      if (currentGroup && currentStrictEndIdx !== null && idx > currentStrictEndIdx) {
        expiredKeys.add(currentGroup.groupId);
        if (currentContentSig) expiredContentSigs.add(currentContentSig);
      }
      currentGroup = null;
      currentContentSig = '';
      currentStrictEndIdx = null;
      currentSectionKey = '';
      return;
    }

    const contentSig = normalizeContentSig(q.passageContent);
    const qSectionKey = normalizeSectionKey(q.section);
    const sameAsCurrent =
      currentGroup !== null &&
      (currentGroup.groupId === key || (contentSig !== '' && contentSig === currentContentSig));

    if (sameAsCurrent && currentGroup) {
      // Enforce strict declared range ceiling (e.g. Câu 26-30 MUST NOT spill into Câu 31!)
      if (currentStrictEndIdx !== null && idx > currentStrictEndIdx) {
        expiredKeys.add(currentGroup.groupId);
        if (currentContentSig) expiredContentSigs.add(currentContentSig);
        currentGroup = null;
        currentContentSig = '';
        currentStrictEndIdx = null;
        currentSectionKey = '';
        return;
      }

      // Enforce section boundary when no explicit range bridges across sections
      if (
        currentStrictEndIdx === null &&
        currentSectionKey &&
        qSectionKey &&
        currentSectionKey !== qSectionKey
      ) {
        currentGroup = null;
        currentContentSig = '';
        currentStrictEndIdx = null;
        currentSectionKey = '';
      } else {
        currentGroup.questionIndices.push(idx);
        currentGroup.endIndex = idx;
        if (!currentGroup.imageUrl && q.passageImageUrl) currentGroup.imageUrl = q.passageImageUrl;
        if (!currentGroup.svg && q.passageSvg) currentGroup.svg = q.passageSvg;
        if (!currentGroup.citation && q.passageCitation) currentGroup.citation = q.passageCitation;
        return;
      }
    }

    // Reject leaked copies of a passage whose declared range ALREADY ended on an earlier question
    if (expiredKeys.has(key) || (contentSig && expiredContentSigs.has(contentSig))) {
      currentGroup = null;
      currentContentSig = '';
      currentStrictEndIdx = null;
      currentSectionKey = '';
      return;
    }

    // Start a brand-new passage group
    const declared = extractDeclaredPassageRange(
      q.passageRange,
      q.passageInstruction,
      q.passageTitle,
      getLeadingLines(q.passageContent, 2)
    );
    const strictEnd = declared
      ? computeStrictEndIndex(declared, idx, questions.length, (q as any).sourceNumber)
      : null;

    currentGroup = {
      groupId: key,
      title: q.passageTitle || 'Nội Dung / Dữ Kiện Dùng Chung',
      instruction:
        q.passageInstruction ||
        'Đọc kỹ nội dung được cho phía trên và trả lời các câu hỏi liên quan bên dưới:',
      content: q.passageContent!.trim(),
      citation: q.passageCitation,
      imageUrl: q.passageImageUrl,
      svg: q.passageSvg,
      rangeLabel: q.passageRange || `Câu ${idx + 1}`,
      questionIndices: [idx],
      startIndex: idx,
      endIndex: idx,
    };
    currentContentSig = contentSig;
    currentStrictEndIdx = strictEnd;
    currentSectionKey = qSectionKey;
    groups.push(currentGroup);
  });

  // Finalize range labels for single-question vs multi-question groups
  for (const g of groups) {
    if (g.questionIndices.length > 1) {
      g.rangeLabel = `Câu ${g.startIndex + 1} – Câu ${g.endIndex + 1}`;
    } else {
      g.rangeLabel = `Câu ${g.startIndex + 1}`;
    }
  }

  return groups;
}

/**
 * Find the active PassageGroupInfo for a given 0-based question index, plus relative position metadata.
 */
export function getActivePassageForIndex(
  questions: Question[],
  currentIndex: number
): {
  group: PassageGroupInfo;
  positionInGroup: number; // 1-based
  totalInGroup: number;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  nextIndexAfterGroup: number | null;
} | null {
  if (!Array.isArray(questions) || currentIndex < 0 || currentIndex >= questions.length) {
    return null;
  }

  const groups = buildPassageGroups(questions);
  const group = groups.find(
    (g) => currentIndex >= g.startIndex && currentIndex <= g.endIndex
  );
  if (!group) return null;

  const posIdx = group.questionIndices.indexOf(currentIndex);
  const positionInGroup = posIdx >= 0 ? posIdx + 1 : 1;
  const totalInGroup = group.questionIndices.length;

  return {
    group,
    positionInGroup,
    totalInGroup,
    isFirstInGroup: currentIndex === group.startIndex,
    isLastInGroup: currentIndex === group.endIndex,
    nextIndexAfterGroup:
      group.endIndex + 1 < questions.length ? group.endIndex + 1 : null,
  };
}

/**
 * Normalize & propagate shared passage metadata strictly within declared question ranges
 * (e.g. "Dựa vào thông tin... trả lời câu 26 đến 30" or "questions from 1 to 8").
 *
 * Guarantees:
 * 1. Every question inside the declared range receives the shared passage.
 * 2. Any leaked passageContent / passageId accidentally copied by AI onto questions AFTER the declared end
 *    is actively stripped so standalone questions never inherit the previous passage.
 * 3. When a new distinct passage begins, the active passage cleanly switches to the new stimulus.
 * 4. Crossing into a different exam section terminates any prior unbounded passage.
 */
export function normalizeAndPropagatePassages<T extends Record<string, any>>(
  questions: T[]
): (T & Record<string, any>)[] {
  if (!Array.isArray(questions) || questions.length === 0) return [];

  interface ActivePassageState {
    id: string;
    instruction?: string;
    content: string;
    contentSig: string;
    title?: string;
    range?: string;
    citation?: string;
    imageUrl?: string;
    svg?: string;
    startIdx: number;
    endIdx: number;
    strictEndIdx: number | null;
    sectionKey: string;
  }

  let activePassage: ActivePassageState | null = null;
  const expiredPassageIds = new Set<string>();
  const expiredContentSigs = new Set<string>();

  // Map existing explicit passageId -> canonical passage content (in case AI omitted passageContent on Q2..Q8)
  const passageById = new Map<
    string,
    {
      passageId: string;
      passageInstruction?: string;
      passageContent: string;
      passageTitle?: string;
      passageRange?: string;
      passageCitation?: string;
      passageImageUrl?: string;
      passageSvg?: string;
      declaredRange: DeclaredPassageRange | null;
      firstIdx: number;
    }
  >();

  questions.forEach((q, idx) => {
    if (q.passageId && q.passageContent && typeof q.passageContent === 'string' && q.passageContent.trim()) {
      if (!passageById.has(q.passageId)) {
        const trimmedContent = q.passageContent.trim();
        passageById.set(q.passageId, {
          passageId: q.passageId,
          passageInstruction: q.passageInstruction,
          passageContent: trimmedContent,
          passageTitle: q.passageTitle,
          passageRange: q.passageRange,
          passageCitation: q.passageCitation,
          passageImageUrl: q.passageImageUrl,
          passageSvg: q.passageSvg,
          declaredRange: extractDeclaredPassageRange(
            q.passageRange,
            q.passageInstruction,
            q.passageTitle,
            getLeadingLines(trimmedContent, 2)
          ),
          firstIdx: idx,
        });
      }
    }
  });

  const expireActivePassage = () => {
    if (!activePassage) return;
    expiredPassageIds.add(activePassage.id);
    if (activePassage.contentSig) expiredContentSigs.add(activePassage.contentSig);
    activePassage = null;
  };

  return questions.map((rawQ, idx) => {
    const q: Record<string, any> = { ...rawQ };
    const qSectionKey = normalizeSectionKey(q.section);

    // 0. Expire activePassage immediately if we moved past its strictEndIdx or switched sections
    if (activePassage) {
      if (activePassage.strictEndIdx !== null && idx > activePassage.strictEndIdx) {
        expireActivePassage();
      } else if (
        activePassage.strictEndIdx === null &&
        activePassage.sectionKey &&
        qSectionKey &&
        activePassage.sectionKey !== qSectionKey
      ) {
        activePassage = null;
      }
    }

    // 1. If AI assigned passageId on Q2..Q8 without passageContent, hydrate ONLY if within declared bounds
    if (q.passageId && (!q.passageContent || !String(q.passageContent).trim()) && passageById.has(q.passageId)) {
      const ref = passageById.get(q.passageId)!;
      const refStrictEnd = ref.declaredRange
        ? computeStrictEndIndex(ref.declaredRange, ref.firstIdx, questions.length, (questions[ref.firstIdx] as any)?.sourceNumber)
        : null;
      const isExpiredRef =
        expiredPassageIds.has(q.passageId) ||
        (refStrictEnd !== null && idx > refStrictEnd);

      if (isExpiredRef) {
        clearPassageFields(q);
      } else {
        q.passageContent = ref.passageContent;
        q.passageInstruction = q.passageInstruction || ref.passageInstruction;
        q.passageTitle = q.passageTitle || ref.passageTitle;
        q.passageRange = q.passageRange || ref.passageRange;
        q.passageCitation = q.passageCitation || ref.passageCitation;
        if (!q.passageImageUrl && ref.passageImageUrl) q.passageImageUrl = ref.passageImageUrl;
        if (!q.passageSvg && ref.passageSvg) q.passageSvg = ref.passageSvg;
      }
    }

    // 2. Detect reading instruction embedded inside prompt if passageContent wasn't split yet
    const readingHeaderMatch =
      typeof q.prompt === 'string'
        ? q.prompt.match(
            /^(?:Read the following (?:passage|advertisement|announcement|leaflet|text)[^\n.:]*[\n.:]+|Dựa vào (?:thông tin|đoạn trích|đoạn văn|dữ liệu|bảng số liệu|ngữ liệu)[^\n.:]*[\n.:]+)/i
          )
        : null;

    if (!q.passageContent && readingHeaderMatch) {
      const headerText = readingHeaderMatch[0].trim();
      const remainingPrompt = q.prompt.replace(readingHeaderMatch[0], '').trim();
      const splitByQuestion = remainingPrompt.split(/\n(?=(?:Question|Câu|\d+[.:]))/i);
      if (splitByQuestion.length > 1) {
        q.passageInstruction = headerText;
        q.passageContent = splitByQuestion[0].trim();
        q.prompt = splitByQuestion.slice(1).join('\n').trim();
        q.passageId = q.passageId || `passage_group_${idx + 1}`;
      }
    }

    // 3. Declare, continue, switch, or strip leaked passage
    if (q.passageContent && typeof q.passageContent === 'string' && q.passageContent.trim().length > 0) {
      const normalizedContent = q.passageContent.trim();
      const contentSig = normalizeContentSig(normalizedContent);

      const isSameAsActive =
        activePassage !== null &&
        (activePassage.contentSig === contentSig ||
          (q.passageId && activePassage.id === q.passageId));

      // Check if AI leaked an already-expired passage onto a question outside its declared range
      const isLeakedExpired =
        !isSameAsActive &&
        ((q.passageId && expiredPassageIds.has(q.passageId)) ||
          (contentSig !== '' && expiredContentSigs.has(contentSig)));

      if (isLeakedExpired) {
        clearPassageFields(q);
      } else if (isSameAsActive && activePassage) {
        // Still inside active passage bounds
        q.passageId = activePassage.id;
        q.passageInstruction = q.passageInstruction || activePassage.instruction;
        q.passageTitle = q.passageTitle || activePassage.title;
        q.passageRange = activePassage.range || q.passageRange;
        q.passageCitation = q.passageCitation || activePassage.citation;
        if (!q.passageImageUrl && activePassage.imageUrl) q.passageImageUrl = activePassage.imageUrl;
        if (!q.passageSvg && activePassage.svg) q.passageSvg = activePassage.svg;

        // Only extend endIdx when the passage has NO strict declared end!
        if (activePassage.strictEndIdx === null && idx > activePassage.endIdx) {
          activePassage.endIdx = idx;
        }
      } else {
        // Brand-new distinct shared passage!
        const declared = extractDeclaredPassageRange(
          q.passageRange,
          q.passageInstruction,
          q.passageTitle,
          getLeadingLines(normalizedContent, 2)
        );
        const strictEndIdx = declared
          ? computeStrictEndIndex(declared, idx, questions.length, q.sourceNumber)
          : null;
        const rangeEnd = strictEndIdx !== null ? strictEndIdx : idx;

        activePassage = {
          id: q.passageId || `passage_group_${idx + 1}`,
          instruction:
            q.passageInstruction || 'Đọc đoạn văn / dữ kiện sau và trả lời các câu hỏi liên quan:',
          content: normalizedContent,
          contentSig,
          title: q.passageTitle,
          range:
            rangeEnd > idx
              ? `Câu ${idx + 1} – Câu ${rangeEnd + 1}`
              : q.passageRange || undefined,
          citation: q.passageCitation,
          imageUrl: q.passageImageUrl,
          svg: q.passageSvg,
          startIdx: idx,
          endIdx: rangeEnd,
          strictEndIdx,
          sectionKey: qSectionKey,
        };

        q.passageId = activePassage.id;
        q.passageInstruction = activePassage.instruction;
        q.passageRange = activePassage.range;
      }
    } else if (activePassage && idx <= activePassage.endIdx) {
      // Question sits inside the declared range of the active passage -> propagate cleanly
      q.passageId = activePassage.id;
      q.passageInstruction = activePassage.instruction;
      q.passageContent = activePassage.content;
      q.passageTitle = activePassage.title;
      q.passageRange = activePassage.range;
      q.passageCitation = activePassage.citation;
      if (!q.passageImageUrl && activePassage.imageUrl) q.passageImageUrl = activePassage.imageUrl;
      if (!q.passageSvg && activePassage.svg) q.passageSvg = activePassage.svg;
    } else {
      // Standalone question outside any passage range -> ensure no stray passage metadata remains
      if (activePassage && idx > activePassage.endIdx) {
        expireActivePassage();
      }
      if (q.passageId || q.passageInstruction || q.passageRange || q.passageTitle) {
        clearPassageFields(q);
      }
    }

    return q as T & Record<string, any>;
  });
}
