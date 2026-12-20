/**
 * Deterministic inline image token extraction & attachment for DOCX / parsed exams.
 * Prevents off-by-one or blind index shifting when attaching extracted images to questions or passages.
 */

export const IMG_TOKEN_REGEX = /\[\[IMG_TOKEN_(\d+)\]\]/g;

export function stripImageTokens(text?: string): string {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/\[\[IMG_TOKEN_\d+\]\]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractImageTokensFromText(text?: string): string[] {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/\[\[IMG_TOKEN_\d+\]\]/g) || [];
  return Array.from(new Set(matches));
}

export interface SlotImageAttachmentResult {
  attachedQuestionImages: number;
  attachedPassageImages: number;
}

/**
 * Resolve image tokens deterministically across parsed questions & shared passages:
 * 1. Honor explicit `q.imageToken` / `q.passageImageToken` returned by AI.
 * 2. Fallback to image tokens found inside the exact matching `sourceSlot` text or inside `q.prompt` / `q.passageContent`.
 * 3. Never blindly attach `extractedImages[idx]` by array index unless there's an exact single slot match.
 */
export function attachImagesByTokenDeterministically(
  questions: any[],
  tokenToDataUrl: Record<string, string>,
  slotTextBySlotIndex?: Record<number, string>
): SlotImageAttachmentResult {
  let attachedQuestionImages = 0;
  let attachedPassageImages = 0;

  if (!Array.isArray(questions) || Object.keys(tokenToDataUrl).length === 0) {
    return { attachedQuestionImages, attachedPassageImages };
  }

  for (const q of questions) {
    if (!q || typeof q !== 'object') continue;

    // 1. Resolve passage image first (so passage figures don't accidentally attach to just one question)
    const passageInlineTokens = extractImageTokensFromText(q.passageContent);
    const passageToken =
      (typeof q.passageImageToken === 'string' && tokenToDataUrl[q.passageImageToken]
        ? q.passageImageToken
        : '') || passageInlineTokens.find((t) => Boolean(tokenToDataUrl[t])) || '';

    if (passageToken && !q.passageImageUrl) {
      q.passageImageUrl = tokenToDataUrl[passageToken];
      attachedPassageImages++;
    }

    // 2. Resolve question-level image
    const promptTokens = extractImageTokensFromText(q.prompt);
    const optionTokens: string[] = Array.isArray(q.options)
      ? q.options.flatMap((o: string) => extractImageTokensFromText(o))
      : [];
    const slotNum = typeof q.sourceSlot === 'number' ? q.sourceSlot : Number(q.sourceNumber);
    const rawSlotText = Number.isFinite(slotNum) && slotTextBySlotIndex ? slotTextBySlotIndex[slotNum] : '';
    const slotTokens = extractImageTokensFromText(rawSlotText).filter((t) => t !== passageToken);

    const explicitQToken =
      typeof q.imageToken === 'string' && tokenToDataUrl[q.imageToken] ? q.imageToken : '';

    const chosenQToken =
      explicitQToken ||
      promptTokens.find((t) => Boolean(tokenToDataUrl[t])) ||
      optionTokens.find((t) => Boolean(tokenToDataUrl[t])) ||
      slotTokens.find((t) => Boolean(tokenToDataUrl[t])) ||
      '';

    if (chosenQToken && !q.imageUrl) {
      q.imageUrl = tokenToDataUrl[chosenQToken];
      attachedQuestionImages++;
    }

    // Clean tokens & internal token fields
    delete q.imageToken;
    delete q.passageImageToken;
    if (typeof q.prompt === 'string') q.prompt = stripImageTokens(q.prompt);
    if (typeof q.passageContent === 'string') q.passageContent = stripImageTokens(q.passageContent);
    if (typeof q.passageInstruction === 'string') {
      q.passageInstruction = stripImageTokens(q.passageInstruction);
    }
    if (typeof q.explanation === 'string') q.explanation = stripImageTokens(q.explanation);
    if (Array.isArray(q.options)) {
      q.options = q.options.map((o: any) => (typeof o === 'string' ? stripImageTokens(o) : o));
    }
    if (Array.isArray(q.subQuestions)) {
      q.subQuestions = q.subQuestions.map((s: any) =>
        s && typeof s === 'object' && typeof s.text === 'string'
          ? { ...s, text: stripImageTokens(s.text) }
          : s
      );
    }
  }

  return { attachedQuestionImages, attachedPassageImages };
}
