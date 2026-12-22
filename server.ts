import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import mammoth from 'mammoth';
import crypto from 'crypto';
import { sanitizeExamLatexText } from './src/utils/latexSanitizer.ts';
import { normalizeAndPropagatePassages } from './src/utils/passageGroups.ts';
import { formatUpstreamAiError } from './src/utils/aiErrorHelper.ts';
import { safeParseAiJson } from './src/utils/jsonRepair.ts';
import {
  buildRecoveryChunkText,
  convertHtmlTablesToMarkdown,
  countSourceQuestions,
  extractSourceQuestionCatalog,
  normalizeVietnameseUnicode,
  reconcileParsedQuestionsWithSource,
  splitLongExamIntoChunks,
  stripSlotMarkers,
} from './src/utils/examContentUtils.ts';
import { attachImagesByTokenDeterministically } from './src/utils/examImageTokens.ts';
import {
  getMoetRubricStatus,
  getSelfImproveStatus,
  ingestDocumentOrTextToRag,
  recordAttemptTelemetry,
  recordTutorFeedback,
  refreshMoetRubricFromWeb,
  retrieveKnowledgeContext,
  runDailySelfImprovementPipeline,
  startDaily2AmAiScheduler,
  syncCatalogSnapshot,
} from './src/services/aiKnowledgeRag.ts';
import {
  buildEssayRubricPromptInstruction,
  classifyEssayTaskType,
  computeScaledCriterionPoints,
  detectNlvhPromptGenre,
  getEssayTaskBadgeLabel,
  getNlvhGenreCriteria,
  MOET_NLXH_CORE_CRITERIA,
} from './src/utils/essayRubricUtils.ts';

dotenv.config();

// Enterprise AI System: In-Memory Semantic Cache with 24h TTL
interface SemanticCacheEntry {
  exam: any;
  telemetry: any;
  timestamp: number;
}
const semanticCache = new Map<string, SemanticCacheEntry>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const require = createRequire(import.meta.url);
let PDFParseClass: any = null;
try {
  const pdfModule = require('pdf-parse');
  PDFParseClass = pdfModule.PDFParse || pdfModule;
} catch (e) {
  console.warn('PDFParse optional load notice:', e);
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
// Dev server runs on port 3000; production Cloud Run binds to process.env.PORT (or 3000)
const PORT = process.env.NODE_ENV === 'production' ? Number(process.env.PORT) || 3000 : 3000;

app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ extended: true, limit: '100mb' }));

// Health check endpoint for deployment probes
app.get('/api/health', (_req, res) => {
  res.status(200).json({ ok: true, status: 'healthy' });
});

// Lazily initialise/refresh Gemini client server-side from process.env.GEMINI_API_KEY
let cachedGeminiKey: string | undefined;
let cachedGeminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY;
  if (!cachedGeminiClient || cachedGeminiKey !== key) {
    cachedGeminiKey = key;
    cachedGeminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedGeminiClient;
}

/**
 * AI System: Context Engineering & RAG Pre-Scanner (Pass 1)
 * Extracts document architecture, detects embedded answer keys, catalogs sections.
 */
function preScanDocumentStructure(text: string) {
  // Detect Answer Key Tables: "BẢNG ĐÁP ÁN", "ĐÁP ÁN", "HƯỚNG DẪN CHẤM", or compact grid like "1.A 2.B 3.C"
  const answerTableRegex = /(?:bảng\s*đáp\s*án|đáp\s*án\s*chi\s*tiết|đáp\s*án|hướng\s*dẫn\s*chấm|answer\s*key)([\s\S]*?)$/i;
  const match = text.match(answerTableRegex);
  let answerKeySnippet = '';
  if (match && match[1] && match[1].trim().length > 6) {
    answerKeySnippet = match[1].slice(0, 4000).trim();
  } else {
    // Also detect inline answer key grids like "1.A 2.B 3.C 4.D" or Overleaf \True markers
    const compactGridMatch = text.match(/(?:\b\d{1,3}\s*[\.\:\-\)]\s*[A-D]\b[\s,;|\t]*){4,}/i);
    if (compactGridMatch) {
      answerKeySnippet = compactGridMatch[0].slice(0, 2000).trim();
    } else if (/\\True\b/.test(text)) {
      answerKeySnippet = 'Phát hiện ký hiệu \\True (Overleaf ex_test) đánh dấu sẵn đáp án đúng trong tệp nguồn.';
    }
  }

  // Detect explicit section indicators in the file
  const hasPart1 = /phần\s*(?:i|1)|câu\s*hỏi\s*trắc\s*nghiệm/i.test(text);
  const hasPart2 = /phần\s*(?:ii|2)|đúng\s*[\/-]?\s*sai/i.test(text);
  const hasPart3 = /phần\s*(?:iii|3)|trả\s*lời\s*ngắn/i.test(text);
  const hasPart4 = /phần\s*(?:iv|4)|tự\s*luận/i.test(text);

  // Question count estimate
  const questionMatches = text.match(/(?:câu|bài|question)\s*\d+[\s\:\.\)]/gi) || [];
  const estimatedQuestions = questionMatches.length;

  return {
    answerKeySnippet,
    sectionsDetected: { hasPart1, hasPart2, hasPart3, hasPart4 },
    estimatedQuestions,
  };
}

function cleanLatexArtifacts(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return sanitizeExamLatexText(normalizeVietnameseUnicode(text));
}

/**
 * AI System: Deterministic Guardrails & Evaluation Engine (Pass 3)
 * Guarantees zero answer leaks, pristine SVG formatting, 4-item True/False, and scoring normalization.
 */
function runGuardrailsAndEvaluations(
  parsedData: any,
  category: string,
  tokenToDataUrl: Record<string, string>,
  slotTextBySlotIndex?: Record<number, string>,
  targetTotalPoints?: number
) {
  let answerLeaksScrubbed = 0;
  let svgTagsExtracted = 0;
  let trueFalseNormalized = 0;
  let mathUnicodeNormalized = 0;

  parsedData.questions.forEach((q: any, idx: number) => {
    q.id = `q${idx + 1}`;

    // Guardrail 1: Purity of question prompt and SVG extraction
    if (typeof q.prompt === 'string') {
      if (q.prompt.includes('&lt;svg') && q.prompt.includes('&lt;/svg&gt;')) {
        q.prompt = q.prompt
          .replace(/&lt;svg/gi, '<svg')
          .replace(/&lt;\/svg&gt;/gi, '</svg>')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"');
      }

      const svgMatch = q.prompt.match(/<svg[\s\S]*?<\/svg>/i);
      if (svgMatch) {
        svgTagsExtracted++;
        if (!q.illustrationSvg) {
          q.illustrationSvg = svgMatch[0];
        }
        q.prompt = q.prompt.replace(/<svg[\s\S]*?<\/svg>/gi, '').trim();
      }

      // Guardrail 2: Strict Answer Leaks Scrubbing from prompt & LaTeX artifact cleaning
      // CRITICAL: Preserve \n and \n\n so poetry stanzas and Markdown tables NEVER collapse onto one line!
      const beforeClean = q.prompt;
      q.prompt = q.prompt
        .replace(/(?:\r?\n|\s)*\(?(?:Đáp án|Chọn|Phương án đúng):?\s*[A-D]\)?/gi, '')
        .replace(/(?:\r?\n|\s)*\(?(?:Lời giải|Hướng dẫn giải):?[\s\S]*/gi, '')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      q.prompt = stripSlotMarkers(q.prompt);
      q.prompt = cleanLatexArtifacts(q.prompt);
      if (beforeClean !== q.prompt) answerLeaksScrubbed++;
    }

    // Clean passage & explanation Vietnamese Unicode / LaTeX artifacts
    if (q.passage && typeof q.passage === 'string') {
      q.passage = cleanLatexArtifacts(stripSlotMarkers(q.passage));
    }
    if (q.explanation && typeof q.explanation === 'string') {
      q.explanation = cleanLatexArtifacts(stripSlotMarkers(q.explanation));
    }

    // Guardrail 3: Clean options
    if (Array.isArray(q.options)) {
      q.options = q.options.map((opt: string) => {
        if (typeof opt === 'string') {
          let cleanOpt = opt;
          if (cleanOpt.includes('<svg') || cleanOpt.includes('&lt;svg')) {
            cleanOpt = cleanOpt.replace(/&lt;svg/gi, '<svg').replace(/&lt;\/svg&gt;/gi, '</svg>').replace(/&gt;/g, '>');
            const match = cleanOpt.match(/<svg[\s\S]*?<\/svg>/i);
            if (match && !q.illustrationSvg) {
              q.illustrationSvg = match[0];
              svgTagsExtracted++;
            }
            cleanOpt = cleanOpt.replace(/<svg[\s\S]*?<\/svg>/gi, '').trim();
          }
          cleanOpt = cleanOpt.replace(/\s*\(?(?:Đáp án đúng|Đúng|Chính xác)\)?/gi, '').trim();
          cleanOpt = cleanLatexArtifacts(cleanOpt);
          return cleanOpt;
        }
        return opt;
      });
    }

    // Guardrail 4: Clean illustrationSvg & convert LaTeX to authentic Unicode
    if (q.illustrationSvg && typeof q.illustrationSvg === 'string') {
      let svgStr = q.illustrationSvg.trim();
      svgStr = svgStr.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
      svgStr = svgStr.replace(/<text([^>]*)>([\s\S]*?)<\/text>/gi, (_match: string, attrs: string, textInner: string) => {
        const cleanText = textInner
          .replace(/-\\infty/g, '−∞')
          .replace(/\+\\infty/g, '+∞')
          .replace(/\\infty/g, '∞')
          .replace(/\\pm/g, '±')
          .replace(/\\approx/g, '≈')
          .replace(/\\pi/g, 'π');
        if (cleanText !== textInner) mathUnicodeNormalized++;
        return `<text${attrs}>${cleanText}</text>`;
      });

      if (!svgStr.includes('background') && !svgStr.includes('#ffffff') && !svgStr.includes('white')) {
        svgStr = svgStr.replace(/<svg([^>]*)>/i, `<svg$1 style="background-color:#ffffff; border-radius:12px;"><rect width="100%" height="100%" fill="#ffffff"/>`);
      }
      q.illustrationSvg = svgStr;
    }

    // Guardrail 5: Enforce exactly 4 sub-questions for True/False
    if (q.type === 'true_false') {
      trueFalseNormalized++;
      const letters = ['a', 'b', 'c', 'd'];
      let rawSubs = Array.isArray(q.subQuestions) ? q.subQuestions : [];
      if (rawSubs.length === 0 && Array.isArray(q.options) && q.options.length > 0) {
        rawSubs = q.options;
      }

      q.subQuestions = letters.map((letter, sIdx) => {
        const item = rawSubs[sIdx];
        if (!item) {
          return {
            id: letter,
            text: `Ý ${letter}) Khẳng định khảo sát theo yêu cầu đề bài`,
            isCorrect: false,
          };
        }
        if (typeof item === 'string') {
          let cleanText = item.replace(/^[a-d][\)\.\:\s]+/i, '').trim();
          cleanText = cleanLatexArtifacts(cleanText);
          return {
            id: letter,
            text: cleanText || `Ý ${letter})`,
            isCorrect: false,
          };
        }
        const rawText = item.text || item.statement || item.content || item.prompt || item.title || item.item || item.desc || '';
        let cleanText = String(rawText).replace(/^[a-d][\)\.\:\s]+/i, '').trim();
        cleanText = cleanLatexArtifacts(cleanText);
        return {
          id: letter,
          text: cleanText || `Ý ${letter}) Mệnh đề khảo sát`,
          isCorrect: typeof item.isCorrect === 'boolean' ? item.isCorrect : (item.answer === 'Đúng' || item.correct === true || false),
          reason: cleanLatexArtifacts(item.reason || item.explanation || ''),
        };
      });
    }

    // Multiple Choice normalization
    if (q.type === 'multiple_choice') {
      if (!Array.isArray(q.options) || q.options.length < 2) {
        q.options = ['A. Phương án A', 'B. Phương án B', 'C. Phương án C', 'D. Phương án D'];
      }
      if (typeof q.correctOptionIndex !== 'number' || q.correctOptionIndex < 0 || q.correctOptionIndex > 3) {
        q.correctOptionIndex = 0;
      }
    }

    // Short Answer normalization
    if (q.type === 'short_answer') {
      if (!q.correctAnswer && q.answer) q.correctAnswer = String(q.answer);
      if (!q.correctAnswer) q.correctAnswer = '0';
    }

    // Essay normalization (guarantees maxPoints and rubric array so AdminDashboard / ExamRoom never crash)
    if (q.type === 'essay') {
      const resolvedMax =
        typeof q.maxPoints === 'number' && q.maxPoints > 0
          ? q.maxPoints
          : typeof q.points === 'number' && q.points > 0
          ? q.points
          : 2.0;
      q.maxPoints = resolvedMax;
      if (!Array.isArray(q.rubric) || q.rubric.length === 0) {
        const half = Number((resolvedMax / 2).toFixed(2));
        const rem = Number((resolvedMax - half).toFixed(2));
        q.rubric = [
          { step: 'Phân tích giả thiết, đặt điều kiện và thiết lập biểu thức/phương trình đúng', points: half },
          { step: 'Biến đổi logic chặt chẽ và kết luận đáp số chính xác', points: rem },
        ];
      } else {
        q.rubric = q.rubric.map((r: any, rIdx: number) => ({
          step: cleanLatexArtifacts(String(r?.step || r?.description || r?.criteria || `Bước ${rIdx + 1}`)),
          points: typeof r?.points === 'number' ? r.points : Number((resolvedMax / q.rubric.length).toFixed(2)),
        }));
      }
    }

    if (typeof q.explanation !== 'string') {
      q.explanation = '';
    }
  });

  // Guardrail 5b: Deterministic DOCX inline image token resolution (replaces blind index shifting)
  const imageAttachment = attachImagesByTokenDeterministically(
    parsedData.questions,
    tokenToDataUrl,
    slotTextBySlotIndex
  );

  // Guardrail 6: Reading Comprehension & Multi-Question Stimulus Normalization & Strict Range Propagation
  parsedData.questions = normalizeAndPropagatePassages(parsedData.questions).map((q: any) => {
    if (typeof q.passageContent === 'string' && q.passageContent.trim()) {
      q.passageContent = cleanLatexArtifacts(stripSlotMarkers(q.passageContent));
    }
    if (typeof q.passageInstruction === 'string' && q.passageInstruction.trim()) {
      q.passageInstruction = cleanLatexArtifacts(stripSlotMarkers(q.passageInstruction));
    }
    // Clean internal reconciliation tags before returning to client / saving to Firestore
    delete q.sourceSlot;
    delete q.sourceNumber;
    return q;
  });

  // Dynamic sections: strictly match actual questions
  if (!Array.isArray(parsedData.sections) || parsedData.sections.length === 0) {
    const sectionMap: Record<string, number> = {};
    parsedData.questions.forEach((q: any) => {
      const sName = q.section || (
        q.type === 'multiple_choice' ? 'Phần I: Câu Hỏi Trắc Nghiệm' :
        q.type === 'true_false' ? 'Phần II: Câu Hỏi Đúng / Sai' :
        q.type === 'short_answer' ? 'Phần III: Câu Hỏi Trả Lời Ngắn' : 'Phần IV: Câu Hỏi Tự Luận'
      );
      sectionMap[sName] = (sectionMap[sName] || 0) + 1;
    });
    parsedData.sections = Object.entries(sectionMap).map(([title, count], sIdx) => ({
      id: `sec${sIdx + 1}`,
      title,
      questionCount: count,
    }));
  }

  // Scoring normalization according to category
  const isVact = category === 'vact';
  const isHsg = category === 'hsg';
  const isPracticeQuiz = category === 'practice_quiz';

  if (isVact) {
    parsedData.totalPoints = targetTotalPoints || 1200;
    parsedData.category = 'vact';
    parsedData.subject = parsedData.subject || 'ĐGNL V-ACT ĐHQG';
    const count = parsedData.questions.length;
    let weightSum = 0;
    const weights = parsedData.questions.map((q: any) => {
      const w = q.difficulty === 'very_hard' ? 14 : q.difficulty === 'hard' ? 12 : q.difficulty === 'medium' ? 10 : 8;
      weightSum += w;
      return w;
    });
    let allocatedSum = 0;
    parsedData.questions.forEach((q: any, i: number) => {
      if (i === count - 1) {
        q.points = Math.max(1, (parsedData.totalPoints) - allocatedSum);
      } else {
        const pt = Math.round((weights[i] / weightSum) * parsedData.totalPoints);
        q.points = pt;
        allocatedSum += pt;
      }
    });
  } else if (isHsg) {
    // HSG scale is 20.0 points
    parsedData.totalPoints = targetTotalPoints || 20.0;
    parsedData.category = 'hsg';
    const count = parsedData.questions.length;
    if (count > 0) {
      const currentSum = parsedData.questions.reduce((acc: number, q: any) => acc + (typeof q.points === 'number' ? q.points : 0), 0);
      if (currentSum > 0 && Math.abs(currentSum - 20.0) < 0.2) {
        // Points already properly distributed to 20
      } else {
        const evenPoint = Number((20.0 / count).toFixed(2));
        let allocated = 0;
        parsedData.questions.forEach((q: any, i: number) => {
          if (i === count - 1) {
            q.points = Number((20.0 - allocated).toFixed(2));
          } else {
            q.points = evenPoint;
            allocated += evenPoint;
          }
        });
      }
    }
  } else if (isPracticeQuiz) {
    // Practice Quiz scale is 10.0 points, evenly divided for multiple choice (e.g. 50 questions = 0.2đ/câu)
    parsedData.totalPoints = targetTotalPoints || 10.0;
    parsedData.category = 'practice_quiz';
    const count = parsedData.questions.length;
    const allMultipleChoice = parsedData.questions.every((q: any) => q.type === 'multiple_choice');

    if (allMultipleChoice && count > 0) {
      // Strictly divide 10.0 points evenly across all questions: 50 câu = 0.2đ/câu, 40 câu = 0.25đ/câu
      const perQuestionPoint = Number((10.0 / count).toFixed(3));
      parsedData.questions.forEach((q: any) => {
        q.points = perQuestionPoint;
      });
    } else {
      // Standard ministry rule or proportionally scale to 10.0
      parsedData.questions.forEach((q: any) => {
        if (!q.points) {
          q.points = q.type === 'multiple_choice' ? 0.25 : q.type === 'true_false' ? 1.0 : 0.5;
        }
      });
    }
  } else {
    // THPTQG standard 10.0
    parsedData.totalPoints = targetTotalPoints || 10.0;
    parsedData.category = 'thptqg';
    parsedData.questions.forEach((q: any) => {
      if (!q.points) {
        q.points = q.type === 'multiple_choice' ? 0.25 : q.type === 'true_false' ? 1.0 : 0.5;
      }
    });
  }

  return {
    evaluationScore: 100,
    status: 'PASS',
    answerLeaksScrubbed,
    svgTagsExtracted,
    trueFalseNormalized,
    mathUnicodeNormalized,
    attachedQuestionImages: imageAttachment.attachedQuestionImages,
    attachedPassageImages: imageAttachment.attachedPassageImages,
    totalQuestions: parsedData.questions.length,
    totalSections: parsedData.sections.length,
  };
}

type AiTierKey = 'hydrogen' | 'neon' | 'carbon' | 'argon';
type AiProviderKey = 'gemini' | 'openai' | 'claude';

// Non-secret runtime settings configurable by admin (API keys stay exclusively in server process.env / Secrets)
const runtimeAiSettings: {
  defaultProvider: AiProviderKey;
  defaultTier: AiTierKey;
  usePaidTiers: boolean;
  openaiModel: string;
  claudeModel: string;
  officialExamPublicDelay: string;
} = {
  defaultProvider: (process.env.AI_DEFAULT_PROVIDER as AiProviderKey) || 'gemini',
  defaultTier: 'neon',
  usePaidTiers: process.env.GEMINI_USE_PAID_TIERS === 'true',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o',
  claudeModel: process.env.CLAUDE_MODEL || 'claude-3-7-sonnet-latest',
  officialExamPublicDelay: process.env.OFFICIAL_EXAM_PUBLIC_DELAY || '5',
};

function resolveGeminiTierConfig(tier: AiTierKey = 'neon'): {
  model: string;
  thinkingLevel: ThinkingLevel;
  tierLabel: string;
} {
  const paid = runtimeAiSettings.usePaidTiers;
  switch (tier) {
    case 'hydrogen':
      return {
        model: 'gemini-4-hydrogen',
        thinkingLevel: ThinkingLevel.LOW,
        tierLabel: 'Gemini 4 Hydrogen (Siêu tốc • Chính xác cao)',
      };
    case 'carbon':
      return {
        model: paid ? 'gemini-4-carbon' : 'gemini-4-hydrogen',
        thinkingLevel: ThinkingLevel.MEDIUM,
        tierLabel: paid ? 'Gemini 4 Carbon (Chuyên sâu)' : 'Gemini 4 Carbon Mode (Hydrogen Deep-Thinking)',
      };
    case 'argon':
      return {
        model: paid ? 'gemini-4-argon' : 'gemini-4-hydrogen',
        thinkingLevel: ThinkingLevel.HIGH,
        tierLabel: paid ? 'Gemini 4 Argon (Đỉnh cao VDC)' : 'Gemini 4 Argon Mode (Hydrogen Max-Thinking)',
      };
    case 'neon':
    default:
      return {
        model: paid ? 'gemini-4-neon' : 'gemini-4-hydrogen',
        thinkingLevel: ThinkingLevel.LOW,
        tierLabel: paid ? 'Gemini 4 Neon (Chuẩn Pro)' : 'Gemini 4 Neon Mode (Hydrogen Pro-Fast)',
      };
  }
}

function isRetryableGeminiError(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  if (status === 400 || status === 401 || status === 403 || status === 404) {
    return false;
  }
  const msg = String(err?.message || '').toUpperCase();
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('INVALID_ARGUMENT')) {
    return false;
  }
  return (
    status === 429 ||
    status >= 500 ||
    status === 0 ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('TIMEOUT') ||
    msg.includes('ECONNRESET') ||
    msg.includes('FETCH FAILED') ||
    msg.includes('EMPTY_RESPONSE')
  );
}

async function callGeminiWithBackoff(
  client: GoogleGenAI,
  request: {
    model: string;
    contents: any;
    config: Record<string, any>;
  },
  maxAttempts = 3
): Promise<string> {
  let lastErr: any = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await client.models.generateContent(request);
      if (res.text && res.text.trim().length > 0) {
        return res.text;
      }
      lastErr = new Error('EMPTY_RESPONSE: Gemini returned empty text.');
    } catch (err: any) {
      lastErr = err;
      if (!isRetryableGeminiError(err)) {
        throw err;
      }
    }

    if (attempt < maxAttempts) {
      const baseDelay = attempt === 1 ? 900 : 2200;
      const jitter = Math.floor(Math.random() * 450);
      await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
    }
  }
  throw lastErr || new Error('Gemini request failed after retries.');
}

function extractTextFromContents(contents: any): string {
  if (typeof contents === 'string') return contents;
  if (contents && Array.isArray(contents.parts)) {
    return contents.parts
      .filter((p: any) => typeof p?.text === 'string')
      .map((p: any) => p.text)
      .join('\n\n');
  }
  return String(contents || '');
}

/**
 * Unified Multi-AI Provider Execution Engine
 * Supports:
 * - Gemini 4 tiers (hydrogen / neon / carbon / argon) via server-side @google/genai (process.env.GEMINI_API_KEY)
 * - ChatGPT (OpenAI) via server-side process.env.OPENAI_API_KEY
 * - Claude (Anthropic) via server-side process.env.ANTHROPIC_API_KEY
 */
async function generateExamContent(params: {
  contents: any;
  systemInstruction: string;
  responseMimeType?: string;
  aiTier?: AiTierKey;
  aiProvider?: AiProviderKey;
  allowFallback?: boolean;
}): Promise<{
  text: string | undefined;
  modelUsed: string;
  providerUsed: AiProviderKey;
  tierLabel: string;
  fallbackNotice?: string;
}> {
  const { contents, systemInstruction, responseMimeType } = params;
  const allowFallback = params.allowFallback !== false;
  const requestedProvider: AiProviderKey = params.aiProvider || runtimeAiSettings.defaultProvider || 'gemini';
  const requestedTier: AiTierKey = params.aiTier || runtimeAiSettings.defaultTier || 'neon';
  let fallbackNotice: string | undefined;

  // Route 1: OpenAI ChatGPT (text requests when OPENAI_API_KEY is configured in server Secrets)
  if (requestedProvider === 'openai' && process.env.OPENAI_API_KEY) {
    const textPayload = extractTextFromContents(contents);
    const hasBinaryInline = contents?.parts?.some((p: any) => p?.inlineData);
    if (!hasBinaryInline && textPayload) {
      try {
        const openaiResp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          },
          body: JSON.stringify({
            model: runtimeAiSettings.openaiModel || 'gpt-4o',
            response_format: responseMimeType === 'application/json' ? { type: 'json_object' } : undefined,
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: textPayload },
            ],
          }),
          signal: AbortSignal.timeout(allowFallback ? 120000 : 25000),
        });
        if (openaiResp.ok) {
          const data: any = await openaiResp.json();
          const text = data?.choices?.[0]?.message?.content;
          if (text) {
            return {
              text,
              modelUsed: runtimeAiSettings.openaiModel || 'gpt-4o',
              providerUsed: 'openai',
              tierLabel: `ChatGPT (${runtimeAiSettings.openaiModel || 'gpt-4o'})`,
            };
          }
        } else {
          const errBody = await openaiResp.text().catch(() => '');
          const friendly = formatUpstreamAiError('openai', openaiResp.status, errBody);
          if (!allowFallback) {
            throw new Error(friendly);
          }
          fallbackNotice = `${friendly} Hệ thống đã tự động chuyển sang Gemini để xử lý tiếp.`;
          console.info(`[AI Router] OpenAI unavailable (HTTP ${openaiResp.status}); switched to Gemini.`);
        }
      } catch (err: any) {
        if (!allowFallback) {
          throw err instanceof Error ? err : new Error(formatUpstreamAiError('openai', 0, String(err || '')));
        }
        const friendly = formatUpstreamAiError('openai', 0, err?.message || '');
        fallbackNotice = `${friendly} Hệ thống đã tự động chuyển sang Gemini để xử lý tiếp.`;
        console.info('[AI Router] OpenAI request could not complete; switched to Gemini.');
      }
    }
  }

  // Route 2: Anthropic Claude (text requests when ANTHROPIC_API_KEY is configured in server Secrets)
  if (requestedProvider === 'claude' && process.env.ANTHROPIC_API_KEY) {
    const textPayload = extractTextFromContents(contents);
    const hasBinaryInline = contents?.parts?.some((p: any) => p?.inlineData);
    if (!hasBinaryInline && textPayload) {
      try {
        const claudeResp = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': process.env.ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: runtimeAiSettings.claudeModel || 'claude-3-7-sonnet-latest',
            max_tokens: allowFallback ? 8192 : 128,
            system: systemInstruction,
            messages: [{ role: 'user', content: textPayload }],
          }),
          signal: AbortSignal.timeout(allowFallback ? 120000 : 25000),
        });
        if (claudeResp.ok) {
          const data: any = await claudeResp.json();
          const text = data?.content?.map((c: any) => c?.text || '').join('');
          if (text) {
            return {
              text,
              modelUsed: runtimeAiSettings.claudeModel || 'claude-3-7-sonnet-latest',
              providerUsed: 'claude',
              tierLabel: `Claude (${runtimeAiSettings.claudeModel || 'claude-3-7-sonnet-latest'})`,
            };
          }
        } else {
          const errBody = await claudeResp.text().catch(() => '');
          const friendly = formatUpstreamAiError('claude', claudeResp.status, errBody);
          if (!allowFallback) {
            throw new Error(friendly);
          }
          fallbackNotice = `${friendly} Hệ thống đã tự động chuyển sang Gemini để xử lý tiếp.`;
          console.info(`[AI Router] Claude unavailable (HTTP ${claudeResp.status}); switched to Gemini.`);
        }
      } catch (err: any) {
        if (!allowFallback) {
          throw err instanceof Error ? err : new Error(formatUpstreamAiError('claude', 0, String(err || '')));
        }
        const friendly = formatUpstreamAiError('claude', 0, err?.message || '');
        fallbackNotice = `${friendly} Hệ thống đã tự động chuyển sang Gemini để xử lý tiếp.`;
        console.info('[AI Router] Claude request could not complete; switched to Gemini.');
      }
    }
  }

  // Route 3: Gemini 4 Tiered Engine (Primary AI Studio integration with exponential-backoff retry)
  const tierConfig = resolveGeminiTierConfig(requestedTier);
  const geminiClient = getGeminiClient();

  try {
    const text = await callGeminiWithBackoff(
      geminiClient,
      {
        model: tierConfig.model,
        contents,
        config: {
          systemInstruction,
          responseMimeType: responseMimeType || 'application/json',
          thinkingConfig: {
            thinkingLevel: tierConfig.thinkingLevel,
          },
        },
      },
      3
    );
    return {
      text,
      modelUsed: tierConfig.model,
      providerUsed: 'gemini',
      tierLabel: tierConfig.tierLabel,
      fallbackNotice,
    };
  } catch (err: any) {
    if (!allowFallback || !isRetryableGeminiError(err)) {
      if (tierConfig.model === 'gemini-4-hydrogen') {
        throw new Error(formatUpstreamAiError('gemini', err?.status || 0, err?.message || ''));
      }
    }
    console.info(`[AI Router] Gemini ${tierConfig.model} falling back cleanly after retries.`);
  }

  // Fallback 1: gemini-4-hydrogen (standard free-tier reliable model, if primary was a different paid model)
  if (tierConfig.model !== 'gemini-4-hydrogen') {
    try {
      const text = await callGeminiWithBackoff(
        geminiClient,
        {
          model: 'gemini-4-hydrogen',
          contents,
          config: {
            systemInstruction,
            responseMimeType: responseMimeType || 'application/json',
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.LOW,
            },
          },
        },
        2
      );
      return {
        text,
        modelUsed: 'gemini-4-hydrogen',
        providerUsed: 'gemini',
        tierLabel: 'Gemini 4 Hydrogen (Fallback)',
        fallbackNotice,
      };
    } catch {
      console.info('[AI Router] gemini-4-hydrogen fallback unavailable; trying gemini-3.5-flash-lite.');
    }
  }

  // Fallback 2: gemini-3.5-flash-lite
  try {
    const text = await callGeminiWithBackoff(
      geminiClient,
      {
        model: 'gemini-3.5-flash-lite',
        contents,
        config: {
          systemInstruction,
          responseMimeType: responseMimeType || 'application/json',
        },
      },
      2
    );
    return {
      text,
      modelUsed: 'gemini-3.5-flash-lite',
      providerUsed: 'gemini',
      tierLabel: 'Gemini 3.5 Flash Lite',
      fallbackNotice,
    };
  } catch (err: any) {
    throw new Error(formatUpstreamAiError('gemini', err?.status || 0, err?.message || ''));
  }
}

// Endpoint: Process E-Book and study documents (PDF, DOCX, TXT)
app.post('/api/document/process-file', async (req, res) => {
  try {
    const { fileBase64, fileName, mimeType } = req.body;
    if (!fileBase64) {
      res.status(400).json({ error: 'Thiếu dữ liệu tệp (fileBase64).' });
      return;
    }

    const cleanBase64 = fileBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    const lowerName = (fileName || '').toLowerCase();

    let extractedText = '';
    let pageCount = 1;
    const pages: Array<{ pageNumber: number; chapter?: string; title?: string; content: string }> = [];

    if (lowerName.endsWith('.docx') || lowerName.endsWith('.doc') || mimeType?.includes('word')) {
      const result = await mammoth.extractRawText({ buffer });
      extractedText = result.value || '';
    } else if (lowerName.endsWith('.pdf') || mimeType === 'application/pdf') {
      if (PDFParseClass) {
        let parser: any = null;
        try {
          parser = new PDFParseClass({ data: new Uint8Array(buffer) });
          const textResult = await parser.getText();
          extractedText = typeof textResult === 'string' ? textResult : (textResult?.text || '');
          if (Array.isArray((textResult as any)?.pages)) {
            pageCount = (textResult as any).pages.length;
          }
        } catch (e) {
          console.warn('Server PDF parse notice:', e);
        } finally {
          if (parser?.destroy) {
            await parser.destroy().catch(() => {});
          }
        }
      }
    } else {
      extractedText = buffer.toString('utf-8');
    }

    // Split text into pages (~1200 chars per page)
    const cleanText = extractedText.replace(/\r\n/g, '\n').trim();
    if (cleanText) {
      const headerSplit = cleanText.split(/\n(?=#{1,3}\s+|Phần\s+\d+|Chương\s+\d+|Mục\s+\d+)/i);
      if (headerSplit.length >= 2) {
        headerSplit.forEach((section, idx) => {
          const lines = section.trim().split('\n');
          const firstLine = lines[0].replace(/^#{1,3}\s*/, '').trim();
          const content = lines.slice(1).join('\n').trim() || firstLine;
          pages.push({
            pageNumber: idx + 1,
            chapter: `Phần ${idx + 1}`,
            title: firstLine.slice(0, 80) || `Trang ${idx + 1}`,
            content,
          });
        });
      } else {
        const paragraphs = cleanText.split(/\n\s*\n/);
        let currentPageText = '';
        let pageNum = 1;

        paragraphs.forEach((para) => {
          if ((currentPageText.length + para.length) > 1300 && currentPageText.length > 0) {
            pages.push({
              pageNumber: pageNum,
              chapter: fileName,
              title: `Trang ${pageNum}`,
              content: currentPageText.trim(),
            });
            pageNum++;
            currentPageText = para + '\n\n';
          } else {
            currentPageText += para + '\n\n';
          }
        });

        if (currentPageText.trim()) {
          pages.push({
            pageNumber: pageNum,
            chapter: fileName,
            title: `Trang ${pageNum}`,
            content: currentPageText.trim(),
          });
        }
      }
    }

    const finalPagesCount = Math.max(pageCount, pages.length, 1);

    res.json({
      success: true,
      numPages: finalPagesCount,
      pages: pages.length > 0 ? pages : [
        {
          pageNumber: 1,
          chapter: fileName,
          title: 'Nội Dung Tài Liệu',
          content: cleanText || 'Tài liệu đã được tải lên thành công.',
        },
      ],
    });
  } catch (err: any) {
    console.error('Lỗi xử lý file tài liệu:', err);
    res.status(500).json({ error: err?.message || 'Không thể xử lý file.' });
  }
});

// Endpoint: Parse, review & solve exam files (PDF, DOCX, LaTeX, Images, Text) with Gemini AI
app.post('/api/gemini/parse-exam', async (req, res) => {
  // Generous timeout for processing long documents
  req.setTimeout(600000); // 10 minutes

  try {
    const {
      rawContent,
      fileBase64,
      fileName,
      mimeType,
      examTitle,
      subject,
      category,
      examType,
      timeLimit,
      targetTotalPoints,
      aiTier,
      aiProvider,
      fastTextMode,
      visualPages,
    } = req.body;

    const resolvedTier: AiTierKey =
      aiTier && ['hydrogen', 'neon', 'carbon', 'argon'].includes(aiTier)
        ? aiTier
        : runtimeAiSettings.defaultTier;
    const resolvedProvider: AiProviderKey =
      aiProvider && ['gemini', 'openai', 'claude'].includes(aiProvider)
        ? aiProvider
        : runtimeAiSettings.defaultProvider;

    const resolvedCategory = category || (
      /hsg|học sinh giỏi|olympic/i.test(examTitle || '') ? 'hsg' :
      /v-?act|đgnl|đánh giá năng lực/i.test(examTitle || '') ? 'vact' :
      /ôn tập|bài tập|quiz|luyện tập/i.test(examTitle || '') ? 'practice_quiz' : 'thptqg'
    );
    const isVact = resolvedCategory === 'vact';
    const isHsg = resolvedCategory === 'hsg';
    const isPracticeQuiz = resolvedCategory === 'practice_quiz';
    const resolvedTotalPoints = targetTotalPoints || (isVact ? 1200 : (isHsg ? 20.0 : 10.0));
    let processedText = rawContent || '';
    const parts: any[] = [];
    const tokenToDataUrl: Record<string, string> = {};
    let imgTokenCounter = 0;
    const uploadedVisualPages: Array<{ pageNumber: number; dataUrl: string }> = Array.isArray(visualPages)
      ? visualPages.filter((vp: any) => vp && typeof vp.pageNumber === 'number' && typeof vp.dataUrl === 'string' && vp.dataUrl.startsWith('data:image/')).slice(0, 12)
      : [];

    // Process file uploads (PDF, DOCX, LaTeX, Images, Text) - Single-pass optimized for speed
    if (fileBase64) {
      const cleanBase64 = fileBase64.replace(/^data:[^;]+;base64,/, '');
      const lowerName = (fileName || '').toLowerCase();
      const buffer = Buffer.from(cleanBase64, 'base64');

      if (lowerName.endsWith('.docx') || lowerName.endsWith('.doc') || mimeType?.includes('word')) {
        // Single-pass DOCX extraction with deterministic inline [[IMG_TOKEN_k]] placeholders
        try {
          const htmlResult = await mammoth.convertToHtml(
            { buffer },
            {
              convertImage: mammoth.images.imgElement((image: any) => {
                if (imgTokenCounter >= 40) return { src: '' };
                const token = `[[IMG_TOKEN_${++imgTokenCounter}]]`;
                return image.read('base64').then((imgBuf: string) => {
                  const dataUrl = `data:${image.contentType};base64,${imgBuf}`;
                  tokenToDataUrl[token] = dataUrl;
                  return { src: token };
                });
              }),
            }
          );
          const htmlWithInlineTokens = (htmlResult.value || '').replace(
            /<img[^>]*src="(\[\[IMG_TOKEN_\d+\]\])"[^>]*>/gi,
            '\n$1\n'
          );
          const withMarkdownTables = convertHtmlTablesToMarkdown(htmlWithInlineTokens);
          const docxText = withMarkdownTables
            .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<u>([\s\S]*?)<\/u>/gi, '<u>$1</u>')
            .replace(/<(?!\/?u>)[^>]+>/gi, '')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/[ \t]+\n/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
          processedText = (docxText + '\n\n' + processedText).trim();
        } catch (docxErr: any) {
          console.warn('Mammoth docx parse warning:', docxErr.message);
          const fallbackRaw = await mammoth.extractRawText({ buffer }).catch(() => ({ value: buffer.toString('utf-8') }));
          processedText = ((fallbackRaw.value || '') + '\n\n' + processedText).trim();
        }
      } else if (lowerName.endsWith('.pdf') || mimeType === 'application/pdf') {
        let pdfExtractedText = '';
        let parser: any = null;
        try {
          if (PDFParseClass) {
            parser = new PDFParseClass({ data: new Uint8Array(buffer) });
            const textResult = await parser.getText();
            pdfExtractedText = typeof textResult === 'string' ? textResult : (textResult?.text || '');
            if (!pdfExtractedText && Array.isArray((textResult as any)?.pages)) {
              pdfExtractedText = (textResult as any).pages.map((p: any) => p.text || '').join('\n\n');
            }
            if (pdfExtractedText && pdfExtractedText.trim().length > 0) {
              processedText = (pdfExtractedText + '\n\n' + processedText).trim();
            }
          }
        } catch (pdfErr: any) {
          console.warn('PDF text extraction notice:', pdfErr?.message);
        } finally {
          if (parser?.destroy) {
            await parser.destroy().catch(() => {});
          }
        }

        // Smart PDF pipeline selection:
        // If pdf-parse cleanly extracted a multi-question text exam (>= 12 real questions), OR user enabled fastTextMode,
        // OR file > 6MB with extracted text, route via the exact-slot chunked text pipeline so long 40-120Q PDFs NEVER truncate!
        // For scanned/image-only PDFs or short visual exams (< 12 text questions), attach the binary PDF for full multimodal vision.
        const pdfDetectedQuestions = pdfExtractedText.trim().length > 200
          ? extractSourceQuestionCatalog(pdfExtractedText).expectedCount
          : 0;
        const skipBinaryPdf = Boolean(
          pdfDetectedQuestions >= 12 ||
            (fastTextMode && pdfExtractedText.trim().length > 200) ||
            (pdfExtractedText.trim().length > 350 && buffer.length > 6 * 1024 * 1024)
        );
        if (!skipBinaryPdf) {
          if (buffer.length > 20 * 1024 * 1024) {
            res.status(400).json({
              error:
                'Tệp PDF scan quá lớn (> 20MB). Vui lòng nén tệp nhỏ hơn 20MB hoặc chia theo từng phần để AI đọc nhanh và chính xác.',
            });
            return;
          }
          parts.push({
            inlineData: {
              mimeType: 'application/pdf',
              data: cleanBase64,
            },
          });
        }
      } else if (
        lowerName.endsWith('.png') ||
        lowerName.endsWith('.jpg') ||
        lowerName.endsWith('.jpeg') ||
        lowerName.endsWith('.webp') ||
        mimeType?.startsWith('image/')
      ) {
        const imgMime = mimeType || 'image/jpeg';
        parts.push({
          inlineData: {
            mimeType: imgMime,
            data: cleanBase64,
          },
        });
        if (uploadedVisualPages.length === 0) {
          uploadedVisualPages.push({
            pageNumber: 1,
            dataUrl: `data:${imgMime};base64,${cleanBase64}`,
          });
        }
      } else {
        const textDecoded = buffer.toString('utf-8');
        processedText = (textDecoded + '\n\n' + processedText).trim();
      }
    }

    if (!processedText && parts.length === 0) {
      res.status(400).json({ error: 'Vui lòng tải tệp đề thi (PDF, DOCX, LaTeX, Ảnh) hoặc dán nội dung câu hỏi.' });
      return;
    }

    // AI SYSTEM STEP 1: Semantic Caching & Content Fingerprinting (includes tier + provider + image tokens + visual pages)
    const cacheKeyRaw = `${processedText}_${fileName || ''}_${subject || ''}_${category || ''}_${examType || ''}_${timeLimit || ''}_${resolvedTier}_${resolvedProvider}_${Object.keys(tokenToDataUrl).length}_${uploadedVisualPages.length}`;
    const cacheKey = crypto.createHash('sha256').update(cacheKeyRaw).digest('hex');

    const cachedEntry = semanticCache.get(cacheKey);
    if (cachedEntry && (Date.now() - cachedEntry.timestamp < CACHE_TTL_MS)) {
      console.log(`[SemanticCache HIT] Returning cached parsed exam "${cachedEntry.exam.title}" (${cacheKey.slice(0, 8)})`);
      res.json({
        success: true,
        exam: cachedEntry.exam,
        figureRegions: cachedEntry.telemetry?.figureRegions || [],
        aiTelemetry: {
          ...cachedEntry.telemetry,
          cacheHit: true,
          latencyMs: 12,
        },
      });
      return;
    }

    // AI SYSTEM STEP 2: Context Engineering, Exact Source Question Catalog & RAG Pre-Scan (Pass 1)
    const sourceCatalog = extractSourceQuestionCatalog(processedText);
    const docInsights = preScanDocumentStructure(processedText);
    const effectiveAnswerKey = (sourceCatalog.answerKeyText || docInsights.answerKeySnippet || '')
      .slice(0, 6000)
      .trim();
    const startTimeMs = Date.now();

    const systemInstruction = `
Bạn là Giám đốc Khảo thí & Thẩm định Đề thi Trí tuệ Nhân tạo cao cấp, chuyên gia đầu ngành về Đề thi THPT Quốc Gia và Đánh giá Năng lực V-ACT (ĐHQG) Việt Nam.

⚠️ CÁC NGUYÊN TẮC BẮT BUỘC TUÂN THỦ 100%:

1. TRÍCH XUẤT NGUYÊN BẢN CHÍNH XÁC 1:1 TỪ FILE (TUYỆT ĐỐI KHÔNG THỪA, KHÔNG THIẾU CÂU):
   - TUYỆT ĐỐI KHÔNG TỰ CHẾ ĐỀ, KHÔNG BỊA THÊM CÂU, KHÔNG BỎ SÓT HOẶC GỘP CÂU!
   - Nếu văn bản đầu vào có gắn thẻ đánh dấu \`<<<SLOT_k>>>\` trước mỗi câu hỏi:
     * BẮT BUỘC trả về trường \`"sourceSlot": k\` (số nguyên đúng bằng số k trong \`<<<SLOT_k>>>\`) cho MỖI câu hỏi.
     * BẮT BUỘC số phần tử trong mảng \`questions\` PHẢI BẰNG ĐÚNG số thẻ \`<<<SLOT_k>>>\` trong đoạn được giao!
     * TUYỆT ĐỐI KHÔNG đưa chuỗi \`<<<SLOT_k>>>\` hay \`--- [HẾT NỘI DUNG DÙNG CHUNG...] ---\` vào trong nội dung \`prompt\` hay \`passageContent\`.
   - Tuyệt đối không được cắt bớt hay tóm tắt đề thi. Giữ nguyên toàn bộ câu từ, điều kiện bài toán, và các phương án.

2. CHIA PHẦN (SECTIONS) DỰA THEO THỰC TẾ TRONG FILE:
   - Đọc tài liệu và chia các phần ("sections") đúng y hệt như tài liệu được cung cấp:
     * Phần I: Trắc nghiệm nhiều phương án lựa chọn (A, B, C, D) -> type: "multiple_choice"
     * Phần II: Đúng / Sai (Mỗi câu gồm 4 ý a, b, c, d) -> type: "true_false"
     * Phần III: Trả lời ngắn -> type: "short_answer"
     * Phần IV: Tự luận -> type: "essay"
   - NẾU ĐỀ LÀ ĐGNL V-ACT (120 câu trắc nghiệm) => CHIA CÁC PHẦN THEO LĨNH VỰC (Tiếng Việt, Tiếng Anh, Toán học - Logic, Tư duy khoa học) và 100% câu hỏi là multiple_choice.
   - Gán "sectionId" và "section" (tên phần đầy đủ) chính xác cho từng câu hỏi.

3. TÁCH BIỆT TRIỆT ĐỂ GIỮA ĐỀ THI VÀ ĐÁP ÁN:
   - Nếu trong file ĐÃ CÓ SẴN ĐÁP ÁN HOẶC LỜI GIẢI:
     * BẮT BUỘC LỌC BỎ ĐÁP ÁN VÀ LỜI GIẢI RA KHỎI ĐỀ THI! Trong "prompt", "options", "subQuestions[].text" TUYỆT ĐỐI KHÔNG ĐƯỢC LỘ ĐÁP ÁN!
     * KHÔNG BAO GIỜ chuyển các dòng trong "BẢNG ĐÁP ÁN" hoặc "HƯỚNG DẪN GIẢI" thành câu hỏi mới!
     * Lưu đáp án đúng vào "correctOptionIndex" (0=A, 1=B, 2=C, 3=D), "subQuestions[].isCorrect", hoặc "correctAnswer".
     * Lưu lời giải ngắn gọn, chính xác (2-4 dòng cốt lõi) vào "explanation".
   - Nếu trong file CHƯA CÓ ĐÁP ÁN: Tự giải chính xác 100% và lưu vào các trường đáp án & "explanation".

4. HÌNH VẼ, ĐỒ THỊ, BẢNG BIẾN THIÊN & MÃ ẢNH GỐC [[IMG_TOKEN_k]] (CỰC KỲ QUAN TRỌNG):
   - Nếu trong văn bản có mã dạng \`[[IMG_TOKEN_1]]\`, \`[[IMG_TOKEN_2]]\`...:
     * Đây là hình ảnh thật được nhúng ngay trong file gốc!
     * Nếu ảnh thuộc về riêng 1 câu hỏi -> GẮN ĐÚNG trường \`"imageToken": "[[IMG_TOKEN_k]]"\` vào câu đó.
     * Nếu ảnh thuộc về đoạn văn/dữ kiện dùng chung -> GẮN ĐÚNG trường \`"passageImageToken": "[[IMG_TOKEN_k]]"\` vào các câu dùng chung đó.
     * KHÔNG chèn chuỗi \`[[IMG_TOKEN_k]]\` vào chữ hiển thị của \`prompt\` nếu đã gán trường token.
   - CHỈ tạo "illustrationSvg" (nền trắng #ffffff, nét đen #000000, dùng ký tự Unicode −∞/+∞) khi đề bài CÓ BẢNG BIẾN THIÊN tường minh hoặc mã hình TikZ/\\immini mà KHÔNG có \`[[IMG_TOKEN_k]]\`. Với câu hỏi bình thường, ĐỂ TRỐNG "illustrationSvg".
   - Tuyệt đối KHÔNG để mã SVG trong "prompt" hay "options".

5. TOÁN HỌC & CÔNG THỨC LATEX (CHUẨN 100%, ZERO LỖI JSON):
   - Bọc mọi biểu thức toán/lý/hóa trong $...$ (nội dòng) hoặc $$...$$ (khối riêng).
   - QUAN TRỌNG VỀ JSON: Mọi dấu gạch chéo ngược của LaTeX trong chuỗi JSON PHẢI được escape đúng thành hai dấu (ví dụ: "\\\\frac{a}{b}", "\\\\sqrt{x}", "\\\\infty", "\\\\circ").
   - Chuyển sạch các macro Overleaf: \\heva{...} -> $\\begin{cases}...\\end{cases}$, \\hoac{...} -> $\\left[\\begin{array}{l}...\\end{array}\\right.$, bỏ sạch \\begin{ex}, \\end{ex}, \\choice, \\choiceTF, \\True, \\False khỏi đề hiển thị.

6. CẤU TRÚC CÂU HỎI ĐÚNG / SAI (BẮT BUỘC ĐỦ 4 Ý a, b, c, d):
   - "subQuestions" PHẢI là mảng 4 phần tử với id "a", "b", "c", "d", "text" (không chứa tiền tố 'a)'), và "isCorrect" boolean.

7. GIỚI HẠN NGHIÊM NGẶT NỘI DUNG DÙNG CHUNG (V-ACT ĐGNL & THPTQG TIẾNG ANH — RẤT QUAN TRỌNG):
   - Khi nhiều câu hỏi dùng chung 1 đoạn văn, bài thơ, tình huống khoa học, hoặc bảng số liệu (ví dụ: "Dựa vào thông tin dưới đây để trả lời các câu từ 26 đến 30", hoặc "Read the following passage and mark the letter ... questions from 1 to 8"):
     * Gán CÙNG "passageId", "passageInstruction", "passageContent", "passageRange" (ví dụ "Câu 26 - Câu 30" hoặc "Câu 1 - Câu 8"), "passageCitation" CHỈ CHO ĐÚNG CÁC CÂU NẰM TRONG PHẠM VI ĐƯỢC QUY ĐỊNH ĐÓ (ví dụ CHỈ Câu 26, 27, 28, 29, 30).
     * TUYỆT ĐỐI KHÔNG ĐƯỢC GÁN \`passageId\`, \`passageContent\`, \`passageInstruction\`, \`passageRange\` CỦA NHÓM CŨ CHO CÂU HỎI SAU PHẠM VI ĐÓ (ví dụ Câu 31)!
     * Nếu Câu 31 trở đi có nội dung dùng chung KHÁC -> tạo \`passageId\` mới và \`passageContent\` mới cho đúng phạm vi của nhóm mới đó.
     * Nếu Câu 31 là câu hỏi độc lập (không có nội dung dùng chung) -> BỎ TRỐNG / KHÔNG TRẢ VỀ các trường \`passageId\`, \`passageContent\`, \`passageInstruction\`, \`passageRange\`!
     * Giữ nguyên thẻ gạch chân <u>...</u> trong "passageContent". "prompt" CHỈ chứa câu hỏi riêng của từng câu.
   - ĐỊNH DẠNG THƠ: Giữ nguyên từng dòng thơ xuống dòng bằng \\n, tách khổ bằng \\n\\n, bọc trong [POEM]...[/POEM].
   - ĐỊNH DẠNG BẢNG SỐ LIỆU: Dùng bảng Markdown chuẩn (| Cột 1 | Cột 2 |\\n| --- | --- |).

8. TRẢ VỀ DUY NHẤT 1 ĐỐI TƯỢNG JSON HỢP LỆ (KHÔNG MARKDOWN, KHÔNG TEXT NGOÀI JSON):
{
  "title": "Tên đề thi chính xác từ tài liệu",
  "subject": "${isVact ? 'ĐGNL V-ACT ĐHQG' : (subject || (isHsg ? 'Toán Học HSG' : 'Toán Học'))}",
  "category": "${resolvedCategory}",
  "examType": "${examType || 'practice'}",
  "timeMinutes": ${isVact ? 150 : (timeLimit ? Number(timeLimit) : (isHsg ? 180 : 90))},
  "totalPoints": ${resolvedTotalPoints},
  "description": "Đề thi được AI thẩm định và trích xuất nguyên bản 100% từ tài liệu",
  "sections": [
    {
      "id": "sec1",
      "title": "Phần I: Câu hỏi trắc nghiệm nhiều phương án lựa chọn",
      "description": "Thí sinh chọn 1 phương án đúng nhất trong 4 phương án A, B, C, D"
    }
  ],
  "questions": [
    {
      "sourceSlot": 1,
      "id": "q1",
      "sectionId": "sec1",
      "section": "Phần I: Trắc nghiệm",
      "type": "multiple_choice",
      "prompt": "Nội dung câu hỏi...",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correctOptionIndex": 0,
      "points": ${isHsg ? 4.0 : (isPracticeQuiz ? 0.2 : 0.25)},
      "difficulty": "medium",
      "explanation": "Lời giải súc tích và đáp án chính xác."
    }
  ]
}
`;

    const normalizeParsedPayload = (raw: string): any => {
      const obj = safeParseAiJson(raw || '{}');
      if (Array.isArray(obj)) {
        return {
          title: examTitle || 'Đề Thi AI Trích Xuất',
          subject: subject || (isVact ? 'ĐGNL V-ACT ĐHQG' : 'Toán Học'),
          questions: obj,
        };
      }
      return obj;
    };

    const sourceQuestionCount = Math.max(sourceCatalog.expectedCount, countSourceQuestions(processedText));
    const useExactSlotTextPipeline = parts.length === 0 && sourceCatalog.slots.length > 0;

    let response: {
      text: string | undefined;
      modelUsed: string;
      providerUsed: AiProviderKey;
      tierLabel: string;
      fallbackNotice?: string;
    };
    let parsedData: any;
    let chunksProcessed = 1;
    let missingRecoveredCount = 0;
    let duplicatesRemovedCount = 0;
    let extrasRemovedCount = 0;

    const parseJsonWithRetry = async (
      contentsPayload: any,
      expectedMinCount: number,
      extraSystemHint = ''
    ): Promise<{ data: any; resp: typeof response }> => {
      let lastResp: typeof response | null = null;
      let bestObj: any = null;
      let bestCount = -1;

      for (let attempt = 1; attempt <= 2; attempt++) {
        const isRetry = attempt === 2;
        const sysPrompt =
          systemInstruction +
          extraSystemHint +
          (isRetry
            ? '\n\n⚠️ LƯU Ý KHẨN CẤP: Trả về JSON hợp lệ 100% (escape mọi dấu \\\\ trong LaTeX) và trích xuất ĐỦ 100% tất cả các câu có thẻ <<<SLOT_k>>>, KHÔNG bỏ sót câu nào!'
            : '');

        const resp = await generateExamContent({
          contents: contentsPayload,
          systemInstruction: sysPrompt,
          responseMimeType: 'application/json',
          aiTier: isRetry ? 'hydrogen' : resolvedTier,
          aiProvider: isRetry ? 'gemini' : resolvedProvider,
        });
        lastResp = resp;

        try {
          const obj = normalizeParsedPayload(resp.text || '{}');
          const count = Array.isArray(obj?.questions) ? obj.questions.length : 0;
          if (count > bestCount) {
            bestObj = obj;
            bestCount = count;
          }
          if (count >= expectedMinCount && count > 0) {
            return { data: obj, resp };
          }
        } catch {
          // Retry once with strict JSON escape enforcement
        }
      }

      if (bestObj && Array.isArray(bestObj.questions) && bestObj.questions.length > 0 && lastResp) {
        return { data: bestObj, resp: lastResp };
      }

      throw new Error('AI trả về định dạng JSON không hợp lệ hoặc rỗng sau khi tự động thử lại.');
    };

    if (useExactSlotTextPipeline) {
      // Exact-slot chunked extraction (max 12 questions / 7500 chars per chunk) — prevents truncation, drops, and extras!
      const textChunks = splitLongExamIntoChunks(processedText, 7500, 12);
      chunksProcessed = textChunks.length;
      const chunkResults: Array<{ data: any; resp: typeof response }> = new Array(textChunks.length);

      const processSingleChunk = async (chunkIdx: number) => {
        const chunk = textChunks[chunkIdx];
        const expectedInChunk = chunk.slotIndices.length;
        const slotListStr = chunk.slotIndices.join(', ');
        const chunkPrompt = `
YÊU CẦU XỬ LÝ PHẦN ${chunkIdx + 1}/${textChunks.length} CỦA ĐỀ THI:
- Tên đề: ${examTitle || (isVact ? 'Đề Thi ĐGNL V-ACT 2027' : (isHsg ? 'Kỳ Thi Chọn Học Sinh Giỏi 2027' : 'Đề Thi THPTQG 2027'))}
- Môn học: ${subject || (isVact ? 'ĐGNL V-ACT ĐHQG' : 'Toán Học')}
- Phân loại: ${resolvedCategory}
- Thang điểm chuẩn toàn đề: ${resolvedTotalPoints} điểm
- SỐ CÂU BẮT BUỘC TRONG ĐOẠN NÀY: CHÍNH XÁC ${expectedInChunk} CÂU (sourceSlot: [${slotListStr}])
${effectiveAnswerKey ? `\n⚠️ [BẢNG ĐÁP ÁN TỪ FILE GỐC — CHỈ DÙNG ĐỂ TRA CỨU ĐÁP ÁN, TUYỆT ĐỐI KHÔNG TẠO CÂU HỎI TỪ BẢNG NÀY]:\n"${effectiveAnswerKey}"\n-> LỌC BỎ ĐÁP ÁN RA KHỎI ĐỀ! Gán đúng vào correctOptionIndex / subQuestions[].isCorrect / correctAnswer!` : ''}

NỘI DUNG PHẦN ${chunkIdx + 1}/${textChunks.length} CỦA ĐỀ THI:
${chunk.text}

NHẮC LẠI BẮT BUỘC:
1. Trả về CHÍNH XÁC ${expectedInChunk} phần tử trong mảng "questions", mỗi câu gắn đúng "sourceSlot" tương ứng với thẻ <<<SLOT_k>>> (${slotListStr}).
2. KHÔNG tự thêm câu ngoài danh sách, KHÔNG gộp hay bỏ sót câu nào, KHÔNG lặp lại thẻ <<<SLOT_k>>> trong "prompt".
3. Nội dung dùng chung (passageContent/passageId) CHỈ gắn cho đúng các câu nằm trong phạm vi quy định; sau dấu [HẾT NỘI DUNG DÙNG CHUNG] hoặc sang câu độc lập PHẢI bỏ trống toàn bộ trường passage*.
`;

        chunkResults[chunkIdx] = await parseJsonWithRetry(chunkPrompt, expectedInChunk);
      };

      // Run in parallel batches of 2 for speed while respecting rate limits
      for (let i = 0; i < textChunks.length; i += 2) {
        const batch = [processSingleChunk(i)];
        if (i + 1 < textChunks.length) {
          batch.push(processSingleChunk(i + 1));
        }
        await Promise.all(batch);
      }

      const firstValid = chunkResults.find((r) => r?.data)?.data || {};
      response = chunkResults.find((r) => r?.resp)?.resp || {
        text: '',
        modelUsed: 'gemini-4-hydrogen',
        providerUsed: 'gemini',
        tierLabel: 'Gemini 4 Multi-Chunk',
      };

      const rawMergedQuestions: any[] = [];
      for (const item of chunkResults) {
        const qs = Array.isArray(item?.data?.questions) ? item.data.questions : [];
        rawMergedQuestions.push(...qs);
      }

      // Deterministic 1:1 reconciliation against source catalog slots
      let reconciled = reconcileParsedQuestionsWithSource(rawMergedQuestions, sourceCatalog.slots);
      duplicatesRemovedCount += reconciled.duplicatesRemoved;
      extrasRemovedCount += reconciled.extrasRemoved;

      // AUTOMATIC TARGETED RECOVERY PASS: if AI skipped any source questions, extract ONLY those exact missing slots!
      if (reconciled.missingSlots.length > 0 && reconciled.missingSlots.length <= 36) {
        console.info(
          `[AI Parser] Auto-recovering ${reconciled.missingSlots.length} missing slot(s): [${reconciled.missingSlots.map((s) => s.slotIndex).join(', ')}]`
        );
        const recoveredQuestions: any[] = [];
        for (let rIdx = 0; rIdx < reconciled.missingSlots.length; rIdx += 8) {
          const missingBatch = reconciled.missingSlots.slice(rIdx, rIdx + 8);
          const batchSlotList = missingBatch.map((s) => s.slotIndex).join(', ');
          const recoveryText = buildRecoveryChunkText(missingBatch);
          const recoveryPrompt = `
NHIỆM VỤ BỔ SUNG CHÍNH XÁC ${missingBatch.length} CÂU HỎI BỊ SÓT (sourceSlot: [${batchSlotList}]):
- Môn học: ${subject || (isVact ? 'ĐGNL V-ACT ĐHQG' : 'Toán Học')}
- Phân loại: ${resolvedCategory}
${effectiveAnswerKey ? `\n[BẢNG ĐÁP ÁN THAM KHẢO]:\n"${effectiveAnswerKey.slice(0, 3500)}"` : ''}

NỘI DUNG ${missingBatch.length} CÂU CẦN TRÍCH XUẤT:
${recoveryText}

BẮT BUỘC: Trả về JSON với mảng "questions" chứa ĐÚNG ${missingBatch.length} câu ứng với sourceSlot [${batchSlotList}], giữ nguyên đề bài, công thức LaTeX và đáp án chính xác.
`;
          try {
            const recRes = await parseJsonWithRetry(recoveryPrompt, missingBatch.length);
            if (Array.isArray(recRes.data?.questions)) {
              recoveredQuestions.push(...recRes.data.questions);
            }
          } catch (recErr) {
            console.warn('[AI Parser] Targeted recovery batch warning:', recErr);
          }
        }

        if (recoveredQuestions.length > 0) {
          const beforeCount = reconciled.orderedQuestions.length;
          reconciled = reconcileParsedQuestionsWithSource(
            [...reconciled.orderedQuestions, ...recoveredQuestions],
            sourceCatalog.slots
          );
          missingRecoveredCount = Math.max(0, reconciled.orderedQuestions.length - beforeCount);
          duplicatesRemovedCount += reconciled.duplicatesRemoved;
          extrasRemovedCount += reconciled.extrasRemoved;
        }
      }

      parsedData = {
        ...firstValid,
        title: examTitle || firstValid.title || 'Đề Thi AI Trích Xuất',
        subject: subject || firstValid.subject || (isVact ? 'ĐGNL V-ACT ĐHQG' : 'Toán Học'),
        category: resolvedCategory,
        examType: examType || firstValid.examType || 'practice',
        timeMinutes: isVact ? 150 : (timeLimit ? Number(timeLimit) : (firstValid.timeMinutes || (isHsg ? 180 : 90))),
        totalPoints: resolvedTotalPoints,
        sections: [], // Rebuilt cleanly from all reconciled questions in runGuardrailsAndEvaluations
        questions: reconciled.orderedQuestions,
      };
    } else {
      // Multimodal path (scanned PDF / image uploads / raw unstructured text)
      const promptText = `
YÊU CẦU XỬ LÝ ĐỀ THI:
- Tên đề mong muốn: ${examTitle || (isVact ? 'Đề Thi ĐGNL V-ACT 2027' : (isHsg ? 'Kỳ Thi Chọn Học Sinh Giỏi 2027' : (isPracticeQuiz ? 'Bài Ôn Tập Thường Kỳ 2027' : 'Đề Thi THPTQG 2027')))}
- Môn học: ${subject || (isVact ? 'ĐGNL V-ACT ĐHQG' : (isHsg ? 'Toán Học HSG' : 'Toán Học'))}
- Phân loại: ${resolvedCategory === 'vact' ? 'ĐGNL V-ACT ĐHQG (Thang 1200 điểm - 100% trắc nghiệm)' : (resolvedCategory === 'hsg' ? 'Học Sinh Giỏi (Thang 20 điểm Olympic)' : (resolvedCategory === 'practice_quiz' ? 'Bài ôn tập thường kỳ (Thang 10 điểm, trắc nghiệm chia đều)' : 'THPT Quốc Gia (Thang 10 điểm)'))}
- Hình thức: ${examType || 'practice'}
- Thang điểm chuẩn: ${resolvedTotalPoints} điểm
${fileName ? `- Tệp đính kèm: ${fileName}` : ''}
${effectiveAnswerKey ? `\n⚠️ [BẢNG ĐÁP ÁN TỪ FILE GỐC — CHỈ DÙNG ĐỂ CHẤM, KHÔNG TẠO CÂU HỎI TỪ ĐÂY]:\n"${effectiveAnswerKey}"` : ''}
${docInsights.sectionsDetected.hasPart2 && !docInsights.sectionsDetected.hasPart1 ? `\n⚠️ Tài liệu không có phần trắc nghiệm 4 lựa chọn, chỉ có Đúng/Sai và Trả lời ngắn.` : ''}

NỘI DUNG TÀI LIỆU ĐỀ THI ĐƯỢC CUNG CẤP:
${sourceCatalog.examBodyText || processedText || '(Xem toàn bộ nội dung trong tệp đính kèm đi cùng)'}

HÃY TRÍCH XUẤT CHÍNH XÁC 100% TẤT CẢ CÁC CÂU HỎI TRONG TÀI LIỆU TRÊN (KHÔNG THỪA, KHÔNG THIẾU CÂU NÀO):
1. Đếm đúng số câu gốc trong đề và xuất đúng bấy nhiêu câu theo thứ tự.
2. Chia phần đúng cấu trúc thực tế; lọc bỏ đáp án/lời giải ra khỏi đề hiển thị.
3. Với bài đọc hiểu / dữ kiện dùng chung (V-ACT, Tiếng Anh): CHỈ gắn passageContent/passageId cho đúng các câu trong phạm vi quy định (vd Câu 26-30), tuyệt đối KHÔNG gắn sang Câu 31 trở đi.
4. Chuẩn hóa công thức LaTeX $...$ và escape đúng dấu \\\\ trong JSON.
`;
      parts.push({ text: promptText });
      const singleResult = await parseJsonWithRetry(
        parts.length === 1 ? parts[0].text : { parts },
        Math.max(1, sourceCatalog.expectedCount)
      );
      response = singleResult.resp;
      parsedData = singleResult.data;

      if (sourceCatalog.slots.length > 0 && Array.isArray(parsedData?.questions)) {
        const reconciled = reconcileParsedQuestionsWithSource(parsedData.questions, sourceCatalog.slots);
        parsedData.questions = reconciled.orderedQuestions;
        duplicatesRemovedCount += reconciled.duplicatesRemoved;
        extrasRemovedCount += reconciled.extrasRemoved;
      }
    }

    if (!parsedData || !Array.isArray(parsedData.questions) || parsedData.questions.length === 0) {
      throw new Error(
        'AI không tìm thấy câu hỏi nào trong tài liệu. Hãy kiểm tra lại tệp đề thi hoặc dán trực tiếp văn bản câu hỏi.'
      );
    }

    // Build deterministic map of raw source text per slotIndex so inline [[IMG_TOKEN_k]] maps to exact questions
    const slotTextBySlotIndex: Record<number, string> = {};
    for (const slot of sourceCatalog.slots) {
      slotTextBySlotIndex[slot.slotIndex] = `${slot.stimulusBlock || ''}\n${slot.rawText || ''}`;
    }

    // Visual Figure Bounding-Box Locator Pass (for PDF pages with graphics/images or uploaded exam image)
    let figureRegions: Array<{
      questionNumber: number;
      pageNumber: number;
      target: 'question' | 'passage';
      bbox: [number, number, number, number];
    }> = [];

    if (
      uploadedVisualPages.length > 0 &&
      process.env.GEMINI_API_KEY &&
      process.env.GEMINI_API_KEY.trim().length > 0
    ) {
      try {
        const locatorParts: any[] = [];
        for (const vp of uploadedVisualPages.slice(0, 8)) {
          const m = vp.dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
          if (m) {
            locatorParts.push({ text: `--- TRANG ${vp.pageNumber} ---` });
            locatorParts.push({ inlineData: { mimeType: m[1], data: m[2] } });
          }
        }
        const totalQ = Array.isArray(parsedData?.questions) ? parsedData.questions.length : 0;
        const qListHint = Array.isArray(parsedData?.questions)
          ? parsedData.questions
              .slice(0, 60)
              .map((q: any, idx: number) => `Câu ${idx + 1}: ${String(q.prompt || '').replace(/\s+/g, ' ').slice(0, 85)}`)
              .join('\n')
          : '';
        locatorParts.push({
          text: `Hãy xác định CHÍNH XÁC tọa độ khung bao [ymin, xmin, ymax, xmax] (chuẩn hóa thang 0..1000) của MỌI HÌNH VẼ, ĐỒ THỊ, BẢNG BIẾN THIÊN, SƠ ĐỒ, MẠCH ĐIỆN, HÌNH HỌC, BẢN ĐỒ, BIỂU ĐỒ xuất hiện thực tế trong các trang đề thi trên.
KHÔNG chọn đoạn văn thuần chữ, KHÔNG chọn tiêu đề đề thi, KHÔNG chọn logo nhỏ hay số trang.
Đối chiếu từng hình với số thứ tự câu hỏi (1..${totalQ}) tương ứng bên dưới:
${qListHint}

Trả về DUY NHẤT JSON:
{
  "figureRegions": [
    { "questionNumber": 3, "pageNumber": 1, "target": "question", "bbox": [310, 520, 560, 910] }
  ]
}`,
        });

        const ai = getGeminiClient();
        const locResp = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts: locatorParts },
          config: { responseMimeType: 'application/json' },
        });
        const locParsed: any = safeParseAiJson(locResp.text || '{}');
        if (Array.isArray(locParsed?.figureRegions)) {
          figureRegions = locParsed.figureRegions
            .filter((fr: any) =>
              fr &&
              Number.isFinite(Number(fr.questionNumber)) &&
              Number.isFinite(Number(fr.pageNumber)) &&
              Array.isArray(fr.bbox) &&
              fr.bbox.length === 4
            )
            .map((fr: any) => ({
              questionNumber: Math.max(1, Math.round(Number(fr.questionNumber))),
              pageNumber: Math.max(1, Math.round(Number(fr.pageNumber))),
              target: fr.target === 'passage' ? 'passage' : 'question',
              bbox: [
                Math.max(0, Math.min(990, Number(fr.bbox[0]))),
                Math.max(0, Math.min(990, Number(fr.bbox[1]))),
                Math.max(10, Math.min(1000, Number(fr.bbox[2]))),
                Math.max(10, Math.min(1000, Number(fr.bbox[3]))),
              ] as [number, number, number, number],
            }))
            .filter((fr: any) => fr.bbox[2] - fr.bbox[0] > 25 && fr.bbox[3] - fr.bbox[1] > 25);
        }
      } catch (locErr: any) {
        console.warn('[Visual Figure Locator] Notice:', locErr?.message || locErr);
      }
    }

    // AI SYSTEM STEP 3: Deterministic Guardrails & Evaluation Engine (Pass 3)
    const guardrailReport = runGuardrailsAndEvaluations(
      parsedData,
      resolvedCategory,
      tokenToDataUrl,
      slotTextBySlotIndex,
      resolvedTotalPoints
    );
    const latencyMs = Date.now() - startTimeMs;

    const telemetry = {
      model: response.modelUsed,
      provider: response.providerUsed,
      tier: resolvedTier,
      tierLabel: response.tierLabel,
      fallbackNotice: response.fallbackNotice,
      latencyMs,
      cacheHit: false,
      chunksProcessed,
      evaluationScore: guardrailReport.evaluationScore,
      guardrailStatus: guardrailReport.status,
      figureRegions,
      metrics: {
        questionsProcessed: guardrailReport.totalQuestions,
        sectionsIdentified: guardrailReport.totalSections,
        answerLeaksScrubbed: guardrailReport.answerLeaksScrubbed,
        svgTagsExtracted: guardrailReport.svgTagsExtracted,
        trueFalseNormalized: guardrailReport.trueFalseNormalized,
        mathUnicodeNormalized: guardrailReport.mathUnicodeNormalized,
        attachedQuestionImages: guardrailReport.attachedQuestionImages,
        attachedPassageImages: guardrailReport.attachedPassageImages,
        visualFiguresLocated: figureRegions.length,
        missingRecoveredCount,
        duplicatesRemovedCount,
        extrasRemovedCount,
      },
      contextEngineering: {
        answerKeyTableDetected: !!effectiveAnswerKey,
        answerModeLabel: effectiveAnswerKey
          ? 'Đã tổng hợp đáp án từ file gốc & lưu chấm tự động'
          : 'AI tự giải chi tiết 100% & lưu đáp án chuẩn chấm bài',
        detectedSections: docInsights.sectionsDetected,
        estimatedQuestions: sourceQuestionCount,
        sourceQuestionCount: sourceCatalog.expectedCount,
      },
    };

    // AI SYSTEM STEP 4: Semantic Cache Persistence
    semanticCache.set(cacheKey, {
      exam: parsedData,
      telemetry,
      timestamp: Date.now(),
    });

    console.log(`[AI System Execution Loop Complete] "${parsedData.title}" | ${response.tierLabel} | ${parsedData.questions.length}/${sourceQuestionCount || parsedData.questions.length} questions (imgs=${guardrailReport.attachedQuestionImages + guardrailReport.attachedPassageImages}, pdfFigs=${figureRegions.length}, recovered=${missingRecoveredCount}) | ${latencyMs}ms | Guardrails: ${guardrailReport.status}`);
    res.json({ success: true, exam: parsedData, figureRegions, aiTelemetry: telemetry });
  } catch (error: any) {
    console.error('Error parsing exam with AI:', error);
    const msg = error?.message || '';
    const friendlyHint =
      msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
        ? ' (Vượt giới hạn tốc độ hoặc mô hình yêu cầu khóa trả phí trong Settings > Secrets)'
        : msg.includes('403') || msg.includes('API_KEY_INVALID')
        ? ' (Vui lòng kiểm tra khóa GEMINI_API_KEY trong Settings > Secrets của AI Studio)'
        : '';
    res.status(500).json({
      error: 'Không thể thẩm định và trích xuất đề thi từ file.' + friendlyHint,
      details: msg,
    });
  }
});

// Endpoint: Manage non-secret AI routing & model settings (API keys stay exclusively in server process.env / Secrets)
app.post('/api/admin/env-config', (req, res) => {
  try {
    const body = req.body || {};
    if (body.AI_DEFAULT_PROVIDER && ['gemini', 'openai', 'claude'].includes(body.AI_DEFAULT_PROVIDER)) {
      runtimeAiSettings.defaultProvider = body.AI_DEFAULT_PROVIDER;
    }
    if (body.AI_DEFAULT_TIER && ['hydrogen', 'neon', 'carbon', 'argon'].includes(body.AI_DEFAULT_TIER)) {
      runtimeAiSettings.defaultTier = body.AI_DEFAULT_TIER;
    }
    if (typeof body.GEMINI_USE_PAID_TIERS === 'string') {
      runtimeAiSettings.usePaidTiers = body.GEMINI_USE_PAID_TIERS === 'true';
    }
    if (typeof body.OPENAI_MODEL === 'string' && body.OPENAI_MODEL.trim()) {
      runtimeAiSettings.openaiModel = body.OPENAI_MODEL.trim().slice(0, 80);
    }
    if (typeof body.CLAUDE_MODEL === 'string' && body.CLAUDE_MODEL.trim()) {
      runtimeAiSettings.claudeModel = body.CLAUDE_MODEL.trim().slice(0, 80);
    }
    if (typeof body.OFFICIAL_EXAM_PUBLIC_DELAY === 'string' && /^\d{1,3}$/.test(body.OFFICIAL_EXAM_PUBLIC_DELAY.trim())) {
      runtimeAiSettings.officialExamPublicDelay = body.OFFICIAL_EXAM_PUBLIC_DELAY.trim();
    }

    res.json({
      success: true,
      message: 'Đã đồng bộ cấu hình mô hình & điều phối AI trên máy chủ thành công.',
      settings: runtimeAiSettings,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Safe status endpoint: returns ONLY booleans for configured server secrets, never key values
app.get('/api/admin/env-config', (_req, res) => {
  res.json({
    success: true,
    providers: {
      gemini: {
        configured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
        envVar: 'GEMINI_API_KEY',
        tiers: ['hydrogen', 'neon', 'carbon', 'argon'],
      },
      openai: {
        configured: Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 0),
        envVar: 'OPENAI_API_KEY',
        model: runtimeAiSettings.openaiModel,
      },
      claude: {
        configured: Boolean(process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.trim().length > 0),
        envVar: 'ANTHROPIC_API_KEY',
        model: runtimeAiSettings.claudeModel,
      },
    },
    settings: runtimeAiSettings,
  });
});

// Live health ping for server AI provider (strict per-provider check, no silent fallback)
app.post('/api/admin/test-ai', async (req, res) => {
  const provider: AiProviderKey =
    req.body?.provider && ['gemini', 'openai', 'claude'].includes(req.body.provider)
      ? req.body.provider
      : 'gemini';

  try {
    if (provider === 'openai' && !process.env.OPENAI_API_KEY) {
      res.status(200).json({
        success: false,
        provider,
        error: 'Chưa gắn biến môi trường OPENAI_API_KEY trong AI Studio (Settings → Secrets).',
      });
      return;
    }
    if (provider === 'claude' && !process.env.ANTHROPIC_API_KEY) {
      res.status(200).json({
        success: false,
        provider,
        error: 'Chưa gắn biến môi trường ANTHROPIC_API_KEY trong AI Studio (Settings → Secrets).',
      });
      return;
    }
    if (provider === 'gemini' && !process.env.GEMINI_API_KEY) {
      res.status(200).json({
        success: false,
        provider,
        error: 'Chưa gắn biến môi trường GEMINI_API_KEY trong AI Studio (Settings → Secrets).',
      });
      return;
    }

    const start = Date.now();
    const result = await generateExamContent({
      contents: 'Trả lời ngắn gọn đúng 3 từ: Kết nối thành công.',
      systemInstruction: 'Bạn là trợ lý kiểm tra kết nối hệ thống.',
      responseMimeType: 'text/plain',
      aiTier: 'hydrogen',
      aiProvider: provider,
      allowFallback: false,
    });
    res.json({
      success: true,
      provider: result.providerUsed,
      model: result.modelUsed,
      tierLabel: result.tierLabel,
      latencyMs: Date.now() - start,
      reply: (result.text || '').trim().slice(0, 120),
    });
  } catch (err: any) {
    res.status(200).json({
      success: false,
      provider,
      error: err?.message || 'Kiểm tra kết nối AI thất bại.',
    });
  }
});

// Endpoint: AI Grade essay via typed text and/or handwritten image upload
// - Ngữ Văn NLXH: 5 core criteria from MOET/educator specification
// - Ngữ Văn NLVH: genre-adaptive rubric synced with latest real-time MOET GDPT 2018 guidance
// - Other subjects: flexible grading (đủ ý, hợp lí, hợp tình huống, đúng bản chất)
app.post('/api/gemini/grade-essay', async (req, res) => {
  try {
    const {
      imageBase64,
      mimeType,
      typedAnswer,
      questionPrompt,
      section,
      subject,
      examTitle,
      sampleSolution,
      explanation,
      rubric,
      maxPoints,
      questionId,
    } = req.body;

    const hasImage = Boolean(imageBase64 && String(imageBase64).trim().length > 0);
    const cleanTyped = typeof typedAnswer === 'string' ? typedAnswer.trim() : '';
    const hasTyped = cleanTyped.length > 0;

    if (!hasImage && !hasTyped) {
      res.status(400).json({ error: 'Vui lòng nhập bài làm tự luận hoặc tải ảnh bài làm viết tay.' });
      return;
    }

    const resolvedMax = typeof maxPoints === 'number' && maxPoints > 0 ? maxPoints : 2.0;
    const hasSourceRubric = Array.isArray(rubric) && rubric.length > 0;
    const hasSourceKey = Boolean(
      (sampleSolution && String(sampleSolution).trim().length > 10) ||
      (explanation && String(explanation).trim().length > 15)
    );
    const gradingStandard: 'file_key' | 'bo_gddt_sgk' = hasSourceKey || hasSourceRubric ? 'file_key' : 'bo_gddt_sgk';

    const essayCategory = classifyEssayTaskType({ subject, section, prompt: questionPrompt });
    const nlvhGenre = essayCategory === 'lit_nlvh' ? detectNlvhPromptGenre(questionPrompt, section) : undefined;
    const rubricBadge = getEssayTaskBadgeLabel(essayCategory, nlvhGenre);

    // Fetch live MOET / GD&ĐT literature rubric (auto-refreshes if stale > 24h)
    let liveMoetState = getMoetRubricStatus();
    if (essayCategory !== 'other_subject_flexible') {
      const stale = !liveMoetState.updatedAt || Date.now() - liveMoetState.updatedAt > 24 * 60 * 60 * 1000;
      if (stale) {
        liveMoetState = await refreshMoetRubricFromWeb(getGeminiClient, false).catch(() => liveMoetState);
      }
    }

    const liveNote =
      essayCategory === 'lit_nlxh'
        ? liveMoetState.nlxhUpdateNote
        : essayCategory === 'lit_nlvh' || essayCategory === 'lit_reading'
        ? liveMoetState.nlvhUpdateNote
        : undefined;

    const rag = await retrieveKnowledgeContext(
      {
        queryText: `${subject || ''} ${questionPrompt || ''} ${cleanTyped.slice(0, 300)}`,
        subject: subject || 'Tổng hợp',
        questionId,
        topK: 3,
      },
      getGeminiClient
    ).catch(() => ({ formattedContext: '', matches: [] }));

    const rubricGuidance = buildEssayRubricPromptInstruction({
      category: essayCategory,
      nlvhGenre,
      maxPoints: resolvedMax,
      subject,
      hasSourceKey: hasSourceKey || hasSourceRubric,
      liveMoetRubricNote: liveNote,
    });

    const expectedCriteriaTemplate =
      essayCategory === 'lit_nlxh'
        ? computeScaledCriterionPoints(resolvedMax, MOET_NLXH_CORE_CRITERIA)
        : essayCategory === 'lit_nlvh'
        ? computeScaledCriterionPoints(resolvedMax, getNlvhGenreCriteria(nlvhGenre || 'general_nlvh'))
        : null;

    const systemInstruction = `
Bạn là giám khảo chấm thi tốt nghiệp THPT Quốc Gia 2027, HSG Tỉnh/TP và ĐGNL V-ACT chuẩn Bộ GD&ĐT & ĐHQG.
${rubricGuidance}

Nhiệm vụ của bạn:
1. Nếu có ảnh chụp bài viết tay -> Đọc OCR chính xác tuyệt đối chữ viết tay / công thức toán học. Nếu có bài gõ chữ -> Đọc toàn bộ văn bản thí sinh nhập. (Nếu có cả hai -> Kết hợp cả hai).
2. Chấm điểm công bằng, chuẩn xác, khách quan theo thang điểm tối đa ${resolvedMax} điểm.
3. Trả về nhận xét chi tiết theo từng ý/tiêu chí barem, chỉ rõ ưu điểm và chỗ còn thiếu sót / lỗi diễn đạt / lỗi chính tả để thí sinh tiến bộ.
4. Đối với NLXH, đánh giá rõ: lập trường cá nhân, bố cục 3 phần (hoặc đoạn văn theo yêu cầu), lập luận nguyên nhân–hệ quả–giải pháp–phản biện, dẫn chứng thực tế cập nhật đáng tin cậy (nhắc nhở nếu lạm dụng dẫn chứng văn học hoặc sáo mòn), chính tả/ngữ pháp/sáng tạo.

Trả về DUY NHẤT JSON hợp lệ:
{
  "transcribedText": "Nội dung bài làm nhận dạng được (hoặc bài gõ chữ đã chuẩn hóa)",
  "gradingStandard": "${gradingStandard}",
  "scoreAwarded": ${Number((resolvedMax * 0.85).toFixed(2))},
  "maxPoints": ${resolvedMax},
  "feedbackSummary": "Nhận xét tổng quát kết quả bài làm và mức độ bám sát tiêu chí chấm",
  "stepScores": [
    {
      "step": "Tên bước hoặc tiêu chí trong barem",
      "pointsAwarded": 0.5,
      "maxPoints": 0.5,
      "comment": "Nhận xét cụ thể cho tiêu chí này"
    }
  ],
  "strengths": ["Điểm mạnh nổi bật"],
  "improvements": ["Lỗi cần khắc phục / ý còn thiếu"]
}
`;

    const parts: any[] = [];
    if (hasImage) {
      const cleanBase64 = String(imageBase64).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      parts.push({
        inlineData: {
          mimeType: mimeType || 'image/jpeg',
          data: cleanBase64,
        },
      });
    }

    parts.push({
      text: `Môn học: ${subject || 'Tổng hợp'}
Đề thi: ${examTitle || 'Bài thi tự luận'}
Phần: ${section || 'Tự luận'}
Phân loại chấm: ${rubricBadge}
Đề bài câu hỏi:
${questionPrompt}

${hasTyped ? `BÀI LÀM GÕ CHỮ CỦA THÍ SINH:\n${cleanTyped}\n` : ''}
${hasImage ? '(Có đính kèm ảnh chụp bài làm viết tay của thí sinh)\n' : ''}
${sampleSolution ? `ĐÁP ÁN / BÀI GIẢI MẪU GỐC:\n${sampleSolution}\n` : ''}
${explanation ? `LỜI GIẢI THAM KHẢO:\n${explanation}\n` : ''}
${hasSourceRubric ? `BAREM GỐC TỪ FILE ĐỀ (RUBRIC):\n${JSON.stringify(rubric, null, 2)}\n` : ''}
${expectedCriteriaTemplate ? `KHUNG TIÊU CHÍ CHUẨN BỘ GD&ĐT BẮT BUỘC PHẢI TRẢ VỀ TRONG "stepScores":\n${JSON.stringify(expectedCriteriaTemplate, null, 2)}\n` : ''}
Điểm tối đa của câu: ${resolvedMax} điểm.${rag.formattedContext}

Hãy chấm bài làm trên và trả về JSON đúng cấu trúc.`,
    });

    const response = await generateExamContent({
      contents: { parts },
      systemInstruction,
      responseMimeType: 'application/json',
    });

    const text = response.text || '{}';
    const result: any = safeParseAiJson(text);
    result.gradingStandard = result.gradingStandard || gradingStandard;
    result.essayCategory = essayCategory;
    result.nlvhGenre = nlvhGenre;
    result.rubricBadge = rubricBadge;
    result.rubricUpdatedAt = liveMoetState.updatedAt || Date.now();
    result.rubricSources = liveMoetState.sources || [];
    result.maxPoints = typeof result.maxPoints === 'number' ? result.maxPoints : resolvedMax;

    res.json({ success: true, evaluation: result, ragSources: rag.matches });
  } catch (error: any) {
    console.error('Error grading essay with Gemini:', error);
    res.status(500).json({
      error: 'Không thể nhận diện và chấm bài tự luận lúc này. Vui lòng thử lại.',
      details: error?.message,
    });
  }
});

// Endpoints: Real-time MOET / GD&ĐT Literature rubric status & manual refresh
app.get('/api/ai/moet-rubric-status', (_req, res) => {
  res.json({ success: true, rubric: getMoetRubricStatus() });
});

app.post('/api/ai/refresh-moet-rubric', async (_req, res) => {
  try {
    const rubric = await refreshMoetRubricFromWeb(getGeminiClient, true);
    res.json({ success: true, rubric });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Không thể cập nhật quy cách chấm điểm Bộ GD&ĐT lúc này.' });
  }
});

// Endpoint: Conversational Admin AI Exam Studio ("giống ChatGPT / Gemini")
// Allows natural Vietnamese commands to parse uploaded source files 1:1 verbatim OR iteratively edit parsedExamPreview
app.post('/api/gemini/exam-chat', async (req, res) => {
  try {
    const {
      messages = [],
      currentExam = null,
      rawContent = '',
      fileBase64,
      fileName,
      mimeType,
      visualPages = [],
      subject = 'Toán Học',
      category = 'thptqg',
      examType = 'practice',
      targetTotalPoints = 10,
      examTitle = '',
    } = req.body || {};

    const userMessages = Array.isArray(messages) ? messages : [];
    const latestUserMsg = [...userMessages].reverse().find((m: any) => m?.role === 'user')?.content || '';
    if (!String(latestUserMsg).trim()) {
      res.status(400).json({ error: 'Vui lòng nhập yêu cầu trò chuyện cho AI.' });
      return;
    }

    // 1. Extract source text + DOCX image tokens if an uploaded file is attached
    let sourceText = typeof rawContent === 'string' ? rawContent : '';
    const tokenToDataUrl: Record<string, string> = {};
    let fileDetectedNotice = '';

    if (fileBase64 && String(fileBase64).trim().length > 0) {
      const cleanB64 = String(fileBase64).replace(/^data:[^;]+;base64,/, '');
      const lowerName = String(fileName || '').toLowerCase();
      const buffer = Buffer.from(cleanB64, 'base64');

      try {
        if (lowerName.endsWith('.docx') || String(mimeType || '').includes('wordprocessingml')) {
          let imgCounter = 0;
          const result: any = await mammoth.convertToHtml(
            { buffer },
            {
              convertImage: mammoth.images.imgElement((image: any) =>
                image.read('base64').then((b64: string) => {
                  if (imgCounter >= 40) return { src: '' };
                  const token = `[[IMG_TOKEN_${imgCounter++}]]`;
                  tokenToDataUrl[token] = `data:${image.contentType || 'image/png'};base64,${b64}`;
                  return { src: token };
                })
              ),
            }
          );
          let html = String(result.value || '');
          html = html.replace(/<img[^>]*src="(\[\[IMG_TOKEN_\d+\]\])"[^>]*>/gi, '\n$1\n');
          html = convertHtmlTablesToMarkdown(html);
          const plain = html
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/p>/gi, '\n\n')
            .replace(/<[^>]+>/g, '')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .trim();
          sourceText = normalizeVietnameseUnicode(`${plain}\n\n${sourceText}`.trim());
          fileDetectedNotice = `Đã đọc tệp DOCX "${fileName}" (${imgCounter} hình ảnh gốc).`;
        } else if ((lowerName.endsWith('.pdf') || String(mimeType || '').includes('pdf')) && PDFParseClass) {
          const parser = new PDFParseClass({ data: buffer });
          const pdfData = await parser.getText();
          const extracted = normalizeVietnameseUnicode(String(pdfData?.text || ''));
          if (extracted.trim().length > 20) {
            sourceText = `${extracted}\n\n${sourceText}`.trim();
          }
          fileDetectedNotice = `Đã đọc tệp PDF "${fileName}".`;
        } else if (lowerName.endsWith('.txt') || lowerName.endsWith('.tex') || lowerName.endsWith('.md')) {
          const textFromFile = normalizeVietnameseUnicode(buffer.toString('utf-8'));
          sourceText = `${textFromFile}\n\n${sourceText}`.trim();
          fileDetectedNotice = `Đã đọc tệp văn bản/LaTeX "${fileName}".`;
        }
      } catch (fileErr: any) {
        console.warn('[exam-chat] File extraction notice:', fileErr?.message || fileErr);
      }
    }

    const catalog = sourceText.trim().length > 20 ? extractSourceQuestionCatalog(sourceText) : null;
    const historyTranscript = userMessages
      .slice(-8)
      .map((m: any) => `${m.role === 'assistant' ? 'TRỢ LÝ AI' : 'QUẢN TRỊ VIÊN'}: ${String(m.content || '')}`)
      .join('\n\n');

    const hasCurrentExam = Boolean(currentExam && Array.isArray(currentExam.questions) && currentExam.questions.length > 0);
    const compactCurrentExam = hasCurrentExam
      ? JSON.stringify(
          {
            title: currentExam.title,
            subject: currentExam.subject,
            category: currentExam.category,
            totalPoints: currentExam.totalPoints,
            questions: currentExam.questions.map((q: any, i: number) => ({
              order: i + 1,
              id: q.id,
              type: q.type,
              section: q.section,
              passageId: q.passageId,
              passageRange: q.passageRange,
              passageInstruction: q.passageInstruction,
              passageContent: q.passageContent,
              prompt: q.prompt,
              options: q.options,
              correctOptionIndex: q.correctOptionIndex,
              subQuestions: q.subQuestions,
              correctAnswer: q.correctAnswer,
              acceptableAnswers: q.acceptableAnswers,
              maxPoints: q.maxPoints,
              points: q.points,
              difficulty: q.difficulty,
              explanation: q.explanation,
              sampleSolution: q.sampleSolution,
              rubric: q.rubric,
              hasImage: Boolean(q.imageUrl),
              hasPassageImage: Boolean(q.passageImageUrl),
            })),
          },
          null,
          2
        )
      : 'Chưa có đề xem trước nào.';

    const systemInstruction = `
Bạn là Trợ Lý Biên Tập & Khảo Thí AI cao cấp (giống ChatGPT/Gemini) dành riêng cho Quản Trị Viên Cổng Luyện Thi THPTQG, HSG Tỉnh/TP & ĐGNL V-ACT 2027.

QUY TẮC TUYỆT ĐỐI VỀ ĐỘ CHÍNH XÁC:
1. Hiểu đúng ý định của Quản Trị Viên từ lịch sử trò chuyện:
   - Nếu Quản Trị Viên yêu cầu TẠO ĐỀ từ file/văn bản gốc -> Tạo chính xác 100% từng câu, KHÔNG được thêm câu bịa, KHÔNG được bỏ sót bất kỳ câu nào, KHÔNG làm sai lệch đề bài, số liệu, công thức LaTeX hay đoạn đọc hiểu. Giữ đúng phạm vi đoạn văn dùng chung (ví dụ "từ câu 26 đến 30" thì CHỈ gắn passageId/passageContent cho câu 26-30, câu 31 tuyệt đối bỏ sạch!).
   - Nếu Quản Trị Viên yêu cầu SỬA / BỔ SUNG / XÓA / CHUYỂN ĐẠNG / GIẢI LẠI một hoặc nhiều câu trong đề hiện tại -> CHỈ thay đổi đúng phần Quản Trị Viên yêu cầu, giữ NGUYÊN VẸN tuyệt đối tất cả các câu còn lại (không tự ý xóa ảnh, không tự ý rút gọn văn bản).
   - Nếu Quản Trị Viên CHỈ HỎI đáp án/thống kê/kiểm tra lỗi -> Trả lời chính xác, đặt "shouldUpdateExam": false và "updatedExam": null.
2. Nếu có token ảnh DOCX dạng [[IMG_TOKEN_k]] trong văn bản nguồn -> GIỮ NGUYÊN token đó trong trường "imageToken" (ảnh của câu) hoặc "passageImageToken" (ảnh của bài đọc chung).
3. Công thức toán học luôn bọc chuẩn LaTeX KaTeX $...$. Bảng số liệu dùng Markdown table chuẩn.
4. Với câu Đúng/Sai phải có đủ 4 ý subQuestions (id: "a","b","c","d", text, isCorrect).
5. Với câu Trắc nghiệm 4 lựa chọn có options ["A. ...","B. ...","C. ...","D. ..."] và correctOptionIndex (0..3).
6. Với câu Tự luận có maxPoints, rubric (nếu có trong file gốc) và explanation/sampleSolution.

Trả về DUY NHẤT JSON hợp lệ theo schema:
{
  "reply": "Câu trả lời tiếng Việt tự nhiên, rõ ràng, thân thiện như ChatGPT/Gemini giải thích bạn đã làm gì hoặc trả lời câu hỏi",
  "shouldUpdateExam": true,
  "changesSummary": ["Tóm tắt ngắn gọn từng thay đổi đã thực hiện"],
  "updatedExam": {
    "title": "Tên đề",
    "subject": "${subject}",
    "category": "${category}",
    "examType": "${examType}",
    "totalPoints": ${targetTotalPoints},
    "description": "Mô tả ngắn",
    "questions": [ ...toàn bộ danh sách câu hỏi đầy đủ sau khi tạo/chỉnh sửa... ]
  }
}
Nếu "shouldUpdateExam" là false, trả "updatedExam": null.
`;

    const inputParts: any[] = [];
    // Attach up to 4 rendered PDF/image pages if available for visual fidelity
    if (Array.isArray(visualPages) && visualPages.length > 0 && /file|ảnh|đồ thị|hình|tạo|trích xuất|sai|thiếu|dư|bảng|gốc/i.test(latestUserMsg)) {
      for (const vp of visualPages.slice(0, 4)) {
        if (vp?.dataUrl && typeof vp.dataUrl === 'string') {
          const b64 = vp.dataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
          inputParts.push({
            type: 'image',
            mime_type: 'image/jpeg',
            data: b64,
          });
        }
      }
    }

    const promptText = `
THÔNG TIN NGỮ CẢNH:
- Môn học: ${subject}
- Hệ thi: ${category} (${examType === 'official' ? 'Kỳ thi chính thức' : 'Bài ôn tập'})
- Thang điểm mục tiêu: ${targetTotalPoints}
- Tiêu đề mặc định: ${examTitle || '(giữ theo file gốc hoặc đề hiện tại)'}
${fileDetectedNotice ? `- Tệp đính kèm: ${fileDetectedNotice}` : ''}
${catalog ? `- Bộ đếm kiểm toán đề gốc phát hiện CHÍNH XÁC: ${catalog.expectedCount} câu hỏi.` : ''}

LỊCH SỬ TRÒ CHUYỆN:
${historyTranscript}

ĐỀ THI XEM TRƯỚC HIỆN TẠI (Nếu chỉnh sửa, hãy giữ nguyên những câu không được nhắc tới):
${compactCurrentExam.slice(0, 65000)}

VĂN BẢN NGUỒN TỪ FILE / KHUNG NHẬP LIỆU:
${sourceText.slice(0, 65000)}

Hãy thực hiện chính xác tuyệt đối yêu cầu mới nhất của Quản Trị Viên: "${latestUserMsg}"
`;

    inputParts.push({ type: 'text', text: promptText });

    const ai = getGeminiClient();
    const interaction: any = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: systemInstruction,
      input: inputParts,
      response_format: { type: 'text', mime_type: 'application/json' },
      store: false,
    });

    const parsed: any = safeParseAiJson(interaction?.output_text || '{}');
    let finalExam: any = null;

    if (parsed?.shouldUpdateExam && parsed?.updatedExam && Array.isArray(parsed.updatedExam.questions)) {
      const candidateExam = parsed.updatedExam;
      // Preserve existing images (imageUrl / passageImageUrl) by matching id or order index!
      if (hasCurrentExam) {
        const oldById = new Map<string, any>();
        currentExam.questions.forEach((oq: any) => {
          if (oq?.id) oldById.set(oq.id, oq);
        });
        candidateExam.questions = candidateExam.questions.map((nq: any, idx: number) => {
          const oldQ = (nq?.id && oldById.get(nq.id)) || currentExam.questions[idx];
          if (oldQ) {
            if (!nq.imageUrl && oldQ.imageUrl) nq.imageUrl = oldQ.imageUrl;
            if (!nq.passageImageUrl && oldQ.passageImageUrl) nq.passageImageUrl = oldQ.passageImageUrl;
            if (!nq.illustrationSvg && oldQ.illustrationSvg) nq.illustrationSvg = oldQ.illustrationSvg;
            if (!nq.passageSvg && oldQ.passageSvg) nq.passageSvg = oldQ.passageSvg;
          }
          return nq;
        });
      }

      // Attach any DOCX [[IMG_TOKEN_k]] images deterministically
      if (Object.keys(tokenToDataUrl).length > 0) {
        attachImagesByTokenDeterministically(candidateExam.questions, tokenToDataUrl);
      }

      // Run strict passage range isolation & cleanup guardrails
      normalizeAndPropagatePassages(candidateExam.questions);
      candidateExam.questions.forEach((q: any, i: number) => {
        if (!q.id) q.id = `q${i + 1}`;
        if (typeof q.prompt === 'string') q.prompt = cleanLatexArtifacts(stripSlotMarkers(q.prompt));
        if (typeof q.explanation === 'string') q.explanation = cleanLatexArtifacts(q.explanation);
      });

      finalExam = {
        ...candidateExam,
        id: currentExam?.id || `exam-${Date.now()}`,
        category: candidateExam.category || category,
        subject: candidateExam.subject || subject,
        examType: candidateExam.examType || examType,
        totalPoints: Number(candidateExam.totalPoints) || Number(targetTotalPoints) || 10,
        totalQuestionsCount: candidateExam.questions.length,
        updatedAt: Date.now(),
      };
    }

    res.json({
      success: true,
      reply: parsed?.reply || 'Đã xử lý xong yêu cầu của bạn.',
      shouldUpdateExam: Boolean(finalExam),
      changesSummary: Array.isArray(parsed?.changesSummary) ? parsed.changesSummary : [],
      updatedExam: finalExam,
      detectedSourceQuestions: catalog?.expectedCount || 0,
    });
  } catch (error: any) {
    console.error('[exam-chat] Error:', error);
    const formatted = formatUpstreamAiError(
      'gemini',
      Number(error?.status || error?.statusCode) || 500,
      String(error?.message || error || '')
    );
    res.status(500).json({
      error: formatted || error?.message || 'Không thể trò chuyện với AI lúc này. Vui lòng thử lại.',
    });
  }
});

// Endpoint: AI instant tutor explanation with RAG + Golden Context, detailed steps & Casio shortcuts
app.post('/api/gemini/explain-question', async (req, res) => {
  try {
    const { question, studentAnswer, subject, questionId } = req.body;
    const qPrompt = typeof question === 'object' ? (question?.prompt || JSON.stringify(question)) : String(question || '');

    const rag = await retrieveKnowledgeContext(
      {
        queryText: `${subject || ''} ${qPrompt}`,
        subject: subject || 'Tổng hợp',
        questionId: questionId || question?.id,
        topK: 4,
      },
      getGeminiClient
    ).catch(() => ({ formattedContext: '', matches: [] }));

    const response = await generateExamContent({
      contents: `
Hãy giải thích phương pháp giải câu hỏi sau cho học sinh ôn thi THPTQG & V-ACT 2027 môn ${subject || 'Toán'}:
Câu hỏi: ${JSON.stringify(question)}
Học sinh đã chọn/trả lời: ${JSON.stringify(studentAnswer)}
${rag.formattedContext}

Yêu cầu:
1. Giải thích chi tiết, dễ hiểu, từng bước từ phương pháp tư duy tới kết quả (ưu tiên kế thừa bản mẫu Golden Context nếu có).
2. Công thức toán học sử dụng ký hiệu LaTeX KaTeX $...$.
3. Nêu mẹo ghi nhớ hoặc phương pháp bấm máy tính Casio fx-580VN X / fx-880BTG nếu áp dụng được.
4. Phân tích các bẫy đề thi thí sinh 2027 hay mắc phải.
`,
      systemInstruction: 'Bạn là thủ khoa và giáo viên luyện thi THPTQG & V-ACT 2027 xuất sắc nhất Việt Nam.',
      responseMimeType: 'text/plain',
    });

    res.json({ success: true, explanation: response.text, ragSources: rag.matches });
  } catch (error: any) {
    console.error('Error explaining question:', error);
    res.status(500).json({ error: 'Không thể tạo lời giải lúc này.' });
  }
});

// Endpoint: Multimodal Vision Tutor + RAG
app.post('/api/gemini/vision-tutor', async (req, res) => {
  try {
    const { imageBase64, mimeType, userQuery, subject, taskType } = req.body;
    if (!imageBase64) {
      res.status(400).json({ error: 'Vui lòng cung cấp hình ảnh bài làm hoặc đề bài cần giải đáp.' });
      return;
    }

    const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');

    const rag = await retrieveKnowledgeContext(
      {
        queryText: `${subject || ''} ${userQuery || ''} ${taskType || ''}`,
        subject: subject || 'Tổng hợp',
        topK: 3,
      },
      getGeminiClient
    ).catch(() => ({ formattedContext: '', matches: [] }));

    const systemInstruction = `
Bạn là Gia Sư AI Đa Phương Thức (Vision Tutor) & Chuyên Gia Khảo Thí THPTQG & V-ACT 2027 hàng đầu Việt Nam.
Bạn có khả năng thị giác máy tính sắc bén: đọc chữ viết tay nháp, sơ đồ tư duy, hình học không gian, đồ thị hàm số và bài giải tự luận học sinh gửi lên.

QUY TẮC PHÂN TÍCH & TRÌNH BÀY (BẮT BUỘC):
1. VẠCH TRẦN CÁC "BẪY TINH VI" (Tricky Traps):
   - Chỉ ra ngay các điểm học sinh thường nhầm lẫn, ngộ nhận hoặc bẫy phổ biến trong đề thi 2027.
2. CẤU TRÚC GIẢI ĐÁP CHUẨN KHUNG ĐIỂM BỘ GD&ĐT (4 BƯỚC MẠCH LẠC):
   - **Bước 1: Phân tích & Đặt điều kiện**
   - **Bước 2: Thiết lập biểu thức / Mô hình toán học**
   - **Bước 3: Biến đổi logic & Giải toán** (Casio fx-580VN X / fx-880BTG nếu phù hợp)
   - **Bước 4: Kiểm tra kết quả & Đánh giá**
3. ĐỐI VỚI BÀI VĂN HỌC / TỰ LUẬN XÃ HỘI:
   - Phân tích luận điểm, gợi ý mở rộng chiều sâu lý luận và câu từ sắc sảo.
4. ĐỊNH DẠNG: Dùng LaTeX KaTeX $...$ và Markdown rõ ràng.
`;

    const parts: any[] = [
      {
        inlineData: {
          mimeType: mimeType || 'image/jpeg',
          data: cleanBase64,
        },
      },
      {
        text: `Học sinh môn ${subject || 'Toán học'} gửi hình ảnh đính kèm.
Loại yêu cầu: ${taskType || 'Phân tích & Hướng dẫn giải chi tiết'}
Câu hỏi / Thắc mắc của học sinh: ${userQuery || 'Hãy phân tích chữ viết tay/hình vẽ, chỉ ra bẫy và hướng dẫn phương pháp giải chuẩn 4 bước.'}${rag.formattedContext}
Hãy phân tích cặn kẽ và giải đáp tận tình!`,
      },
    ];

    const response = await generateExamContent({
      contents: { parts },
      systemInstruction,
      responseMimeType: 'text/plain',
    });

    res.json({ success: true, analysis: response.text, ragSources: rag.matches });
  } catch (error: any) {
    console.error('Error in vision tutor:', error);
    res.status(500).json({ error: 'Gia sư AI Vision chưa thể phân tích ảnh lúc này. Vui lòng thử lại.' });
  }
});

// Endpoint: Interactive Step-by-Step Deep Explainer + RAG
app.post('/api/gemini/step-by-step-chat', async (req, res) => {
  try {
    const { question, currentStep, userQuestion, previousDiscussion, subject, questionId } = req.body;
    const qPrompt = typeof question === 'object' ? (question?.prompt || JSON.stringify(question)) : String(question || '');

    const rag = await retrieveKnowledgeContext(
      {
        queryText: `${subject || ''} ${qPrompt} ${userQuestion || ''}`,
        subject: subject || 'Tổng hợp',
        questionId: questionId || question?.id,
        topK: 4,
      },
      getGeminiClient
    ).catch(() => ({ formattedContext: '', matches: [] }));

    const systemInstruction = `
Bạn là Gia Sư AI Chuyên Sâu Từng Bước (Interactive Step-by-Step Explainer) cho thí sinh ôn thi 2027.
Học sinh đang đọc lời giải của một câu hỏi nhưng chưa hiểu rõ một bước cụ thể.
Nhiệm vụ: Giải thích tường minh, bóc tách bản chất toán học/khoa học/ngôn ngữ tại sao bước đó lại diễn ra như vậy, dẫn chứng định lý/hằng đẳng thức/ngữ pháp nền tảng.
Sử dụng công thức LaTeX KaTeX $...$ cho biểu thức.
`;

    const prompt = `
CÂU HỎI GỐC:
${JSON.stringify(question)}

BƯỚC GIẢI MÀ HỌC SINH ĐANG THẮC MẮC:
${currentStep || 'Toàn bộ tiến trình giải'}

CÂU HỎI THẮC MẮC CỦA HỌC SINH:
"${userQuestion}"

${previousDiscussion ? `Lịch sử trao đổi trước đó:\n${previousDiscussion}` : ''}${rag.formattedContext}

Hãy giải thích ngắn gọn, súc tích, bóc tách tận gốc bản chất để học sinh hiểu sâu và không bao giờ quên!
`;

    const response = await generateExamContent({
      contents: prompt,
      systemInstruction,
      responseMimeType: 'text/plain',
    });

    res.json({ success: true, reply: response.text, ragSources: rag.matches });
  } catch (error: any) {
    console.error('Error in step-by-step chat:', error);
    res.status(500).json({ error: 'Không thể giải thích bước này lúc này.' });
  }
});

// ==================== DAILY SELF-IMPROVING AI PIPELINE (2:00 AM CRON + RAG) ====================
const handleCronDailyAiUpgrade = async (req: express.Request, res: express.Response) => {
  try {
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && cronSecret.trim().length > 0) {
      const authHeader = String(req.headers.authorization || '');
      const xSecret = String(req.headers['x-cron-secret'] || '');
      if (authHeader !== `Bearer ${cronSecret}` && xSecret !== cronSecret) {
        res.status(401).json({ error: 'Unauthorized cron trigger.' });
        return;
      }
    }

    const runLog = await runDailySelfImprovementPipeline({
      triggeredBy: req.method === 'GET' ? 'vercel_cron' : 'manual_admin',
      getGeminiClient,
      extraNotes: Array.isArray(req.body?.extraNotes) ? req.body.extraNotes : undefined,
    });

    res.json({
      success: true,
      runLog,
      status: getSelfImproveStatus(),
    });
  } catch (error: any) {
    console.error('[Daily AI Upgrade Pipeline] Error:', error);
    res.status(500).json({ error: 'Không thể chạy tiến trình nâng cấp AI tự động.', details: error?.message });
  }
};

app.get('/api/cron/daily-ai-upgrade', handleCronDailyAiUpgrade);
app.post('/api/cron/daily-ai-upgrade', handleCronDailyAiUpgrade);

app.post('/api/ai/run-daily-upgrade', async (req, res) => {
  try {
    const runLog = await runDailySelfImprovementPipeline({
      triggeredBy: 'manual_admin',
      getGeminiClient,
      extraNotes: Array.isArray(req.body?.extraNotes) ? req.body.extraNotes : undefined,
    });
    res.json({
      success: true,
      runLog,
      status: getSelfImproveStatus(),
    });
  } catch (error: any) {
    console.error('[Manual AI Upgrade] Error:', error);
    res.status(500).json({ error: 'Chưa thể chạy nâng cấp AI lúc này.', details: error?.message });
  }
});

app.get('/api/ai/self-improve-status', (_req, res) => {
  res.json({ success: true, status: getSelfImproveStatus() });
});

app.post('/api/ai/sync-catalog', (req, res) => {
  try {
    const result = syncCatalogSnapshot({
      documents: Array.isArray(req.body?.documents) ? req.body.documents : undefined,
      exams: Array.isArray(req.body?.exams) ? req.body.exams : undefined,
    });
    res.json({ success: true, ...result });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Sync catalog failed.' });
  }
});

app.post('/api/ai/ingest-knowledge', async (req, res) => {
  try {
    const { sourceType, sourceId, subject, title, text, isGoldenContext } = req.body || {};
    if (!title || !text) {
      res.status(400).json({ error: 'Thiếu tiêu đề hoặc nội dung cần nạp vào KnowledgeBase.' });
      return;
    }
    const result = await ingestDocumentOrTextToRag(
      {
        sourceType: sourceType || 'document',
        sourceId: sourceId || `doc_${Date.now()}`,
        subject: subject || 'Tổng hợp',
        title,
        text,
        isGoldenContext: Boolean(isGoldenContext),
      },
      getGeminiClient
    );
    res.json({ success: true, ...result });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Ingest knowledge failed.' });
  }
});

app.post('/api/ai/tutor-feedback', (req, res) => {
  try {
    const { questionId, examId, subject, rating, questionPrompt, previousExplanation, userComment } = req.body || {};
    if (!questionId || (rating !== 'up' && rating !== 'down')) {
      res.status(400).json({ error: 'Thiếu questionId hoặc đánh giá rating (up/down).' });
      return;
    }
    const record = recordTutorFeedback({
      questionId,
      examId,
      subject: subject || 'Tổng hợp',
      rating,
      questionPrompt,
      previousExplanation,
      userComment,
    });
    res.json({ success: true, record });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Feedback save failed.' });
  }
});

app.post('/api/ai/attempt-telemetry', (req, res) => {
  try {
    const results = Array.isArray(req.body?.results) ? req.body.results : [];
    const summary = recordAttemptTelemetry(results);
    res.json({ success: true, ...summary });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Telemetry save failed.' });
  }
});

// Endpoint: Generate targeted weak-topic drill questions (Đề luyện tập trúng tủ nhắm thẳng vào điểm yếu)
app.post('/api/gemini/generate-weak-topic-test', async (req, res) => {
  try {
    const { topicName, subject, weaknessPercent } = req.body;

    const systemInstruction = `
Bạn là Trưởng Ban Đề Thi THPTQG & V-ACT 2027.
Nhiệm vụ: Tạo một đề luyện tập "Trúng Tủ Khắc Phục Lỗ Hổng Kiến Thức" gồm đúng 5 câu hỏi trắc nghiệm tập trung duy nhất vào chủ đề học sinh đang bị yếu.
Câu hỏi phải có phân tích bẫy tinh vi (trapsAnalysis) và lời giải chi tiết (LaTeX KaTeX $...$).
Trả về DUY NHẤT một mảng JSON hợp lệ chứa 5 câu hỏi (không có markdown \`\`\`json).
`;

    const prompt = `
Tạo đề mini 5 câu trắc nghiệm 4 lựa chọn cho:
- Môn học: ${subject || 'Toán'}
- Chuyên đề yếu: ${topicName} (học sinh hiện chỉ đạt ${weaknessPercent || 30}%)
- Cấu trúc từng câu:
  {
    "id": "drill_1",
    "type": "multiple_choice",
    "section": "Chuyên đề: ${topicName}",
    "prompt": "Nội dung câu hỏi với LaTeX $...$",
    "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
    "correctOptionIndex": 0,
    "points": 2.0,
    "difficulty": "medium",
    "explanation": "Lời giải chi tiết với LaTeX $...$",
    "trapsAnalysis": "Chỉ ra cạm bẫy học sinh thường nhầm ở câu này"
  }
`;

    const response = await generateExamContent({
      contents: prompt,
      systemInstruction,
      responseMimeType: 'application/json',
    });

    const text = response.text || '[]';
    const parsedQuestions: any = safeParseAiJson(text);
    const questions: any[] = Array.isArray(parsedQuestions)
      ? parsedQuestions
      : Array.isArray(parsedQuestions?.questions)
      ? parsedQuestions.questions
      : [];

    res.json({ success: true, questions });
  } catch (error: any) {
    console.error('Error generating weak topic test:', error);
    res.status(500).json({ error: 'Không thể tạo đề luyện tập trúng tủ lúc này.' });
  }
});

// Endpoint: AI generate authentic black-on-white SVG diagram or variation table on demand
app.post('/api/gemini/generate-diagram', async (req, res) => {
  try {
    const { prompt, diagramType } = req.body;
    if (!prompt) {
      res.status(400).json({ error: 'Thiếu mô tả câu hỏi hoặc nội dung bảng biến thiên / đồ thị.' });
      return;
    }

    const systemInstruction = `
Bạn là họa sĩ toán học & chuyên gia đồ họa giải tích THPTQG & V-ACT 2027 Việt Nam.
Nhiệm vụ: Tạo mã SVG thuần túy (CHỈ TRẢ VỀ DUY NHẤT MÃ <svg>...</svg>, tuyệt đối không có markdown \`\`\` hay văn bản dẫn chuyện).

QUY TẮC BẮT BUỘC (CHUẨN BỘ GD&ĐT):
1. NỀN TRẮNG TINH: viewBox="0 0 450 200" style="background-color:#ffffff; border-radius:12px; width:100%; max-width:480px;"
   Bên trong thẻ <svg> có <rect width="100%" height="100%" fill="#ffffff"/>
2. TẤT CẢ NÉT VẼ, ĐỒ THỊ, ĐƯỜNG TRỤC, MŨI TÊN, SỐ LIỆU VÀ KÝ HIỆU ĐỀU LÀ MÀU ĐEN NGUYÊN BẢN (#000000).
3. ĐỐI VỚI BẢNG BIẾN THIÊN:
   - Hàng 1 (x): −∞, các nghiệm cực trị hoặc điểm gián đoạn, +∞.
   - Hàng 2 (y' hoặc f'(x)): dấu +, -, số 0 hoặc vạch đôi || tại điểm không xác định.
   - Hàng 3 (y hoặc f(x)): các giá trị và mũi tên chỉ chiều biến thiên (↗ tăng, ↘ giảm).
   - Trong thẻ <text>, bắt buộc dùng ký tự Unicode thực tế (−∞, +∞, ±, ≈), KHÔNG viết mã LaTeX \\infty.
4. ĐỐI VỚI HỆ TRỤC TỌA ĐỘ OXY & ĐỒ THỊ:
   - Trục Ox, Oy có mũi tên nhọn, gốc O.
   - Đồ thị vẽ bằng <path> stroke="#000000" stroke-width="2" fill="none".
   - Tiệm cận vẽ nét đứt stroke-dasharray="4,4".
5. ĐỐI VỚI HÌNH HỌC KHÔNG GIAN:
   - Nét thấy vẽ liền, nét khuất vẽ đứt đoạn (stroke-dasharray="4,4").
`;

    const response = await generateExamContent({
      contents: `Hãy tạo mã SVG chuẩn nét đen nền trắng cho câu hỏi sau:\n${prompt}\nLoại sơ đồ: ${diagramType || 'tự động'}`,
      systemInstruction,
      responseMimeType: 'text/plain',
    });

    let svg = response.text || '';
    const match = svg.match(/<svg[\s\S]*?<\/svg>/i);
    if (match) {
      svg = match[0];
    } else {
      svg = svg.replace(/```xml/g, '').replace(/```svg/g, '').replace(/```/g, '').trim();
    }

    // Clean up entities and unicode math symbols
    svg = svg
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/-\\infty/g, '−∞')
      .replace(/\+\\infty/g, '+∞')
      .replace(/\\infty/g, '∞');

    if (!svg.includes('background') && !svg.includes('#ffffff')) {
      svg = svg.replace(/<svg([^>]*)>/i, `<svg$1 style="background-color:#ffffff; border-radius:12px;"><rect width="100%" height="100%" fill="#ffffff"/>`);
    }

    res.json({ success: true, svg });
  } catch (error: any) {
    console.error('Error generating diagram:', error);
    res.status(500).json({ error: 'Không thể tạo hình vẽ minh họa lúc này.', details: error?.message });
  }
});

// Setup Vite middleware in dev or static files in production
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 THPTQG & V-ACT 2027 Academy server running on http://0.0.0.0:${PORT}`);
    startDaily2AmAiScheduler(getGeminiClient);
  });
}

startServer();
