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
 * Build contiguous passage groups across an exam's questions.
 * Each group contains all consecutive questions sharing the same reading passage / V-ACT stimulus.
 */
export function buildPassageGroups(questions: Question[]): PassageGroupInfo[] {
  const groups: PassageGroupInfo[] = [];
  if (!Array.isArray(questions) || questions.length === 0) return groups;

  let currentGroup: PassageGroupInfo | null = null;

  questions.forEach((q, idx) => {
    const key = getQuestionPassageKey(q);
    if (!key) {
      currentGroup = null;
      return;
    }

    if (currentGroup && currentGroup.groupId === key) {
      currentGroup.questionIndices.push(idx);
      currentGroup.endIndex = idx;
      currentGroup.rangeLabel =
        q.passageRange ||
        `Câu ${currentGroup.startIndex + 1} - Câu ${currentGroup.endIndex + 1}`;
      if (!currentGroup.imageUrl && q.passageImageUrl) currentGroup.imageUrl = q.passageImageUrl;
      if (!currentGroup.svg && q.passageSvg) currentGroup.svg = q.passageSvg;
      if (!currentGroup.citation && q.passageCitation) currentGroup.citation = q.passageCitation;
    } else {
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
      groups.push(currentGroup);
    }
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
 * Propagate shared passage metadata across questions that belong to a declared range
 * (e.g. "questions from 1 to 8", "từ câu 9 đến câu 12", or shared passageId).
 */
export function normalizeAndPropagatePassages<T extends Record<string, any>>(questions: T[]): (T & Record<string, any>)[] {
  if (!Array.isArray(questions) || questions.length === 0) return [];

  let activePassage: {
    id: string;
    instruction?: string;
    content: string;
    title?: string;
    range?: string;
    citation?: string;
    imageUrl?: string;
    svg?: string;
    startIdx: number;
    endIdx: number;
  } | null = null;

  // Map existing explicit passageId -> canonical passage content (in case AI omitted passageContent on Q2..Q8)
  const passageById = new Map<string, any>();
  for (const q of questions) {
    if (q.passageId && q.passageContent && typeof q.passageContent === 'string' && q.passageContent.trim()) {
      if (!passageById.has(q.passageId)) {
        passageById.set(q.passageId, {
          passageId: q.passageId,
          passageInstruction: q.passageInstruction,
          passageContent: q.passageContent.trim(),
          passageTitle: q.passageTitle,
          passageRange: q.passageRange,
          passageCitation: q.passageCitation,
          passageImageUrl: q.passageImageUrl,
          passageSvg: q.passageSvg,
        });
      }
    }
  }

  return questions.map((rawQ, idx) => {
    const q: Record<string, any> = { ...rawQ };

    // If AI assigned passageId on Q2..Q8 but omitted passageContent, hydrate it immediately
    if (q.passageId && (!q.passageContent || !String(q.passageContent).trim()) && passageById.has(q.passageId)) {
      const ref = passageById.get(q.passageId);
      q.passageContent = ref.passageContent;
      q.passageInstruction = q.passageInstruction || ref.passageInstruction;
      q.passageTitle = q.passageTitle || ref.passageTitle;
      q.passageRange = q.passageRange || ref.passageRange;
      q.passageCitation = q.passageCitation || ref.passageCitation;
      if (!q.passageImageUrl && ref.passageImageUrl) q.passageImageUrl = ref.passageImageUrl;
      if (!q.passageSvg && ref.passageSvg) q.passageSvg = ref.passageSvg;
    }

    // Detect reading instruction embedded inside prompt if passageContent wasn't split yet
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

    // Declare or update active passage
    if (q.passageContent && typeof q.passageContent === 'string' && q.passageContent.trim().length > 0) {
      const normalizedContent = q.passageContent.trim();
      // If same content as activePassage, keep same ID
      if (activePassage && activePassage.content === normalizedContent) {
        q.passageId = activePassage.id;
        q.passageInstruction = q.passageInstruction || activePassage.instruction;
        q.passageTitle = q.passageTitle || activePassage.title;
        q.passageCitation = q.passageCitation || activePassage.citation;
        if (idx > activePassage.endIdx) activePassage.endIdx = idx;
      } else {
        let rangeEnd = idx;
        const rangeSource = `${q.passageInstruction || ''} ${q.passageRange || ''}`;
        const rangeMatch = rangeSource.match(
          /(?:từ\s+(?:câu\s+)?|questions?\s+(?:from\s+)?|câu\s+)(\d+)\s*(?:đến(?:\s+câu)?|tới(?:\s+câu)?|to|[-–—])\s*(\d+)/i
        );
        if (rangeMatch) {
          const startNum = parseInt(rangeMatch[1], 10);
          const endNum = parseInt(rangeMatch[2], 10);
          const diff = endNum - startNum;
          if (diff > 0 && diff < 25) {
            rangeEnd = Math.min(questions.length - 1, idx + diff);
          }
        }

        activePassage = {
          id: q.passageId || `passage_group_${idx + 1}`,
          instruction:
            q.passageInstruction || 'Đọc đoạn văn / dữ kiện sau và trả lời các câu hỏi liên quan:',
          content: normalizedContent,
          title: q.passageTitle,
          range: q.passageRange || (rangeEnd > idx ? `Câu ${idx + 1} - Câu ${rangeEnd + 1}` : undefined),
          citation: q.passageCitation,
          imageUrl: q.passageImageUrl,
          svg: q.passageSvg,
          startIdx: idx,
          endIdx: rangeEnd,
        };

        q.passageId = activePassage.id;
        q.passageInstruction = activePassage.instruction;
        q.passageRange = activePassage.range;
      }
    } else if (activePassage && idx <= activePassage.endIdx) {
      q.passageId = activePassage.id;
      q.passageInstruction = activePassage.instruction;
      q.passageContent = activePassage.content;
      q.passageTitle = activePassage.title;
      q.passageRange = activePassage.range;
      q.passageCitation = activePassage.citation;
      if (!q.passageImageUrl && activePassage.imageUrl) q.passageImageUrl = activePassage.imageUrl;
      if (!q.passageSvg && activePassage.svg) q.passageSvg = activePassage.svg;
    } else if (activePassage && idx > activePassage.endIdx) {
      activePassage = null;
    }

    return q as T & Record<string, any>;
  });
}
