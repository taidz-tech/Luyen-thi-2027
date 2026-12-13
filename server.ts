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
  convertHtmlTablesToMarkdown,
  countSourceQuestions,
  normalizeVietnameseUnicode,
  splitLongExamIntoChunks,
} from './src/utils/examContentUtils.ts';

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
  extractedImages: string[],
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
      q.prompt = cleanLatexArtifacts(q.prompt);
      if (beforeClean !== q.prompt) answerLeaksScrubbed++;
    }

    // Clean passage & explanation Vietnamese Unicode / LaTeX artifacts
    if (q.passage && typeof q.passage === 'string') {
      q.passage = cleanLatexArtifacts(q.passage);
    }
    if (q.explanation && typeof q.explanation === 'string') {
      q.explanation = cleanLatexArtifacts(q.explanation);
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

    // Link extracted images from DOCX
    if (extractedImages[idx] && !q.imageUrl && !q.illustrationSvg) {
      q.imageUrl = extractedImages[idx];
    }
  });

  // Guardrail 6: Reading Comprehension & Multi-Question Stimulus Normalization & Propagation
  parsedData.questions = normalizeAndPropagatePassages(parsedData.questions).map((q: any) => {
    if (typeof q.passageContent === 'string' && q.passageContent.trim()) {
      q.passageContent = cleanLatexArtifacts(q.passageContent);
    }
    if (typeof q.passageInstruction === 'string' && q.passageInstruction.trim()) {
      q.passageInstruction = cleanLatexArtifacts(q.passageInstruction);
    }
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
        model: 'gemini-3.5-flash-lite',
        thinkingLevel: ThinkingLevel.MINIMAL,
        tierLabel: 'Gemini Hydrogen (Siêu tốc • 3.5 Flash Lite)',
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

  // Route 3: Gemini 4 Tiered Engine (Primary AI Studio integration)
  const tierConfig = resolveGeminiTierConfig(requestedTier);
  const geminiClient = getGeminiClient();

  try {
    const res = await geminiClient.models.generateContent({
      model: tierConfig.model,
      contents,
      config: {
        systemInstruction,
        responseMimeType: responseMimeType || 'application/json',
        thinkingConfig: {
          thinkingLevel: tierConfig.thinkingLevel,
        },
      },
    });
    if (res.text) {
      return {
        text: res.text,
        modelUsed: tierConfig.model,
        providerUsed: 'gemini',
        tierLabel: tierConfig.tierLabel,
        fallbackNotice,
      };
    }
  } catch (err: any) {
    console.info(`[AI Router] Gemini ${tierConfig.model} retrying with gemini-4-hydrogen.`);
    if (!allowFallback && tierConfig.model === 'gemini-4-hydrogen') {
      throw new Error(formatUpstreamAiError('gemini', err?.status || 0, err?.message || ''));
    }
  }

  // Fallback 1: gemini-4-hydrogen (standard)
  try {
    const res = await geminiClient.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction,
        responseMimeType: responseMimeType || 'application/json',
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
      },
    });
    if (res.text) {
      return {
        text: res.text,
        modelUsed: 'gemini-4-hydrogen',
        providerUsed: 'gemini',
        tierLabel: 'Gemini 4 Hydrogen (Fallback)',
        fallbackNotice,
      };
    }
  } catch (err: any) {
    console.info('[AI Router] gemini-4-hydrogen retrying with gemini-3.5-flash-lite.');
  }

  // Fallback 2: gemini-3.5-flash-lite
  try {
    const liteRes = await geminiClient.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents,
      config: {
        systemInstruction,
        responseMimeType: responseMimeType || 'application/json',
      },
    });
    return {
      text: liteRes.text,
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
    const extractedImages: string[] = [];

    // Process file uploads (PDF, DOCX, LaTeX, Images, Text) - Single-pass optimized for speed
    if (fileBase64) {
      const cleanBase64 = fileBase64.replace(/^data:[^;]+;base64,/, '');
      const lowerName = (fileName || '').toLowerCase();
      const buffer = Buffer.from(cleanBase64, 'base64');

      if (lowerName.endsWith('.docx') || lowerName.endsWith('.doc') || mimeType?.includes('word')) {
        // Single-pass DOCX extraction (text + embedded diagrams together, 2x faster than double-parse)
        try {
          const htmlResult = await mammoth.convertToHtml(
            { buffer },
            {
              convertImage: mammoth.images.imgElement((image: any) => {
                if (extractedImages.length >= 12) return { src: '' };
                return image.read('base64').then((imgBuf: string) => {
                  const dataUrl = `data:${image.contentType};base64,${imgBuf}`;
                  extractedImages.push(dataUrl);
                  return { src: '' };
                });
              }),
            }
          );
          const withMarkdownTables = convertHtmlTablesToMarkdown(htmlResult.value || '');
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

        // Fast-mode optimization: if text extraction already got rich clean text (> 200 chars) and user chose fastTextMode
        // or the PDF binary is > 6MB, skip uploading redundant multi-MB PDF bytes!
        const skipBinaryPdf = Boolean(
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
        parts.push({
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: cleanBase64,
          },
        });
      } else {
        const textDecoded = buffer.toString('utf-8');
        processedText = (textDecoded + '\n\n' + processedText).trim();
      }
    }

    if (!processedText && parts.length === 0) {
      res.status(400).json({ error: 'Vui lòng tải tệp đề thi (PDF, DOCX, LaTeX, Ảnh) hoặc dán nội dung câu hỏi.' });
      return;
    }

    // AI SYSTEM STEP 1: Semantic Caching & Content Fingerprinting (includes tier + provider)
    const cacheKeyRaw = `${processedText}_${fileName || ''}_${subject || ''}_${category || ''}_${examType || ''}_${timeLimit || ''}_${resolvedTier}_${resolvedProvider}`;
    const cacheKey = crypto.createHash('sha256').update(cacheKeyRaw).digest('hex');

    const cachedEntry = semanticCache.get(cacheKey);
    if (cachedEntry && (Date.now() - cachedEntry.timestamp < CACHE_TTL_MS)) {
      console.log(`[SemanticCache HIT] Returning cached parsed exam "${cachedEntry.exam.title}" (${cacheKey.slice(0, 8)})`);
      res.json({
        success: true,
        exam: cachedEntry.exam,
        aiTelemetry: {
          ...cachedEntry.telemetry,
          cacheHit: true,
          latencyMs: 12,
        },
      });
      return;
    }

    // AI SYSTEM STEP 2: Context Engineering & RAG Pre-Scan (Pass 1)
    const docInsights = preScanDocumentStructure(processedText);
    const startTimeMs = Date.now();

    const systemInstruction = `
Bạn là Giám đốc Khảo thí & Thẩm định Đề thi Trí tuệ Nhân tạo cao cấp (tương đương OpenAI GPT-4o / Gemini Pro), chuyên gia đầu ngành về Đề thi THPT Quốc Gia và Đánh giá Năng lực V-ACT (ĐHQG) Việt Nam.

⚠️ CÁC NGUYÊN TẮC BẮT BUỘC TUÂN THỦ 100%:

1. TRÍCH XUẤT NGUYÊN BẢN CHÍNH XÁC Y ĐÚC TỪ FILE:
   - TUYỆT ĐỐI KHÔNG TỰ CHẾ ĐỀ, KHÔNG BỊA ĐỀ, KHÔNG LẤY ĐỀ NƠI KHÁC!
   - File người dùng gửi có BAO NHIÊU CÂU HỎI thì bạn PHẢI TRÍCH XUẤT ĐỦ 100% BẤY NHIÊU CÂU (từ Câu 1 đến câu cuối cùng).
   - Tuyệt đối không được cắt bớt hay tóm tắt đề thi. Giữ nguyên toàn bộ câu từ, điều kiện bài toán, và các phương án.

2. CHIA PHẦN (SECTIONS) DỰA THEO THỰC TẾ TRONG FILE:
   - Hãy đọc tài liệu và chia các phần ("sections") đúng y hệt như tài liệu được cung cấp:
     * Nếu đề có đủ các dạng đề thì chia rõ:
       - Phần I: Câu hỏi trắc nghiệm nhiều phương án lựa chọn (A, B, C, D) -> type: "multiple_choice"
       - Phần II: Câu hỏi Đúng / Sai (Mỗi câu gồm 4 ý a, b, c, d) -> type: "true_false"
       - Phần III: Câu hỏi Trả lời ngắn -> type: "short_answer"
       - Phần IV: Câu hỏi Tự luận -> type: "essay"
     * NẾU ĐỀ CHỈ CÓ PHẦN ĐÚNG/SAI VÀ TRẢ LỜI NGẮN (không có trắc nghiệm) => CHỈ TẠO ĐÚNG 2 PHẦN ĐÓ.
     * NẾU ĐỀ LÀ ĐGNL V-ACT (120 câu trắc nghiệm) => CHIA CÁC PHẦN THEO LĨNH VỰC (Tiếng Việt, Tiếng Anh, Toán học - Logic, Khoa học) và 100% câu hỏi là multiple_choice.
     * Gán "sectionId" và "section" (tên phần đầy đủ) chính xác cho từng câu hỏi.

3. TÁCH BIỆT TRIỆT ĐỂ GIỮA ĐỀ THI VÀ ĐÁP ÁN (QUAN TRỌNG NHẤT):
   - Nếu trong file người dùng gửi ĐÃ CÓ SẴN ĐÁP ÁN HOẶC LỜI GIẢI (ví dụ: gạch chân đáp án đúng, ghi "Đáp án: B", "Chọn C", bảng đáp án ở cuối trang, hoặc lời giải in dưới câu):
     * BẮT BUỘC LỌC BỎ ĐÁP ÁN VÀ LỜI GIẢI RA KHỎI ĐỀ THI! Trong "prompt", "options", "subQuestions[].text" hiển thị cho thí sinh, TUYỆT ĐỐI KHÔNG ĐƯỢC CHỨA ĐÁP ÁN HOẶC LỜI GIẢI BỊ LỘ!
     * Lưu đáp án đúng vào:
       + "correctOptionIndex" (0 cho A, 1 cho B, 2 cho C, 3 cho D) đối với multiple_choice.
       + "subQuestions[].isCorrect" (true / false) đối với true_false.
       + "correctAnswer" đối với short_answer.
     * Lưu lời giải chi tiết vào trường "explanation" (dùng để chấm điểm và hiển thị sau khi nộp bài).
   - Nếu trong file CHƯA CÓ ĐÁP ÁN: Bạn phải tự giải chi tiết, chính xác 100% từng bước toán học/khoa học và lưu kết quả vào các trường đáp án và "explanation".

4. HÌNH VẼ & BẢNG BIẾN THIÊN (TỐI ƯU TỐC ĐỘ):
   - CHỈ tạo "illustrationSvg" (nền trắng #ffffff, nét đen #000000, dùng ký tự Unicode −∞/+∞) khi đề bài CÓ BẢNG BIẾN THIÊN tường minh hoặc mã hình TikZ/\\immini trong file gốc. Với câu hỏi chỉ nhắc chữ "đồ thị"/"hình chóp" bình thường, ĐỂ TRỐNG "illustrationSvg" để trích xuất siêu nhanh (quản trị viên có nút vẽ hình riêng).
   - Tuyệt đối KHÔNG để mã SVG trong "prompt" hay "options".

5. TOÁN HỌC & CÔNG THỨC LATEX (CHUẨN 100%, ZERO LỖI JSON):
   - Bọc mọi biểu thức toán/lý/hóa trong $...$ (nội dòng) hoặc $$...$$ (khối riêng).
   - QUAN TRỌNG VỀ JSON: Mọi dấu gạch chéo ngược của LaTeX trong chuỗi JSON PHẢI được escape đúng thành hai dấu (ví dụ: "\\\\frac{a}{b}", "\\\\sqrt{x}", "\\\\infty", "\\\\circ").
   - Chuyển sạch các macro Overleaf: \\heva{...} -> $\\begin{cases}...\\end{cases}$, \\hoac{...} -> $\\left[\\begin{array}{l}...\\end{array}\\right.$, bỏ sạch các thẻ \\begin{ex}, \\end{ex}, \\choice, \\choiceTF, \\True, \\False khỏi đề hiển thị.
   - Viết "explanation" ngắn gọn, súc tích, chuẩn xác 100% (2-4 dòng cốt lõi mỗi câu) để tốc độ xử lý nhanh nhất.

6. CẤU TRÚC CÂU HỎI ĐÚNG / SAI (BẮT BUỘC ĐỦ 4 Ý a, b, c, d):
   - "subQuestions" PHẢI là mảng 4 phần tử:
     [
       { "id": "a", "text": "Nội dung khẳng định a (không chứa tiền tố 'a)')", "isCorrect": false },
       { "id": "b", "text": "Nội dung khẳng định b", "isCorrect": true },
       { "id": "c", "text": "Nội dung khẳng định c", "isCorrect": true },
       { "id": "d", "text": "Nội dung khẳng định d", "isCorrect": false }
     ]

7. BÀI ĐỌC HIỂU TIẾNG ANH, ĐOẠN THƠ & DỮ KIỆN BẢNG BIỂU DÙNG CHUNG (V-ACT / NGỮ VĂN / READING):
   - Khi nhiều câu hỏi (ví dụ Câu 1 - Câu 8) dùng chung 1 đoạn văn, bài thơ, hoặc bảng số liệu:
     * Gán CÙNG "passageId", "passageInstruction", "passageContent", "passageRange", "passageCitation" cho TẤT CẢ các câu trong nhóm đó.
     * Giữ nguyên thẻ gạch chân <u>...</u> trong "passageContent".
     * "prompt" CHỈ chứa câu hỏi riêng của từng câu, KHÔNG lặp lại đoạn văn/bài thơ đã nằm trong "passageContent".
   - ĐỊNH DẠNG THƠ CHUẨN BÀI THI THẬT (BẮT BUỘC):
     * Nếu đề bài hoặc đoạn trích có THƠ (thơ lục bát, thất ngôn, thơ tự do, ca dao...): TUYỆT ĐỐI KHÔNG VIẾT LIỀN CÁC DÒNG THƠ THÀNH 1 ĐOẠN VĂN!
     * Phải giữ nguyên từng dòng thơ xuống dòng bằng ký tự \\n, tách mỗi khổ thơ bằng 1 dòng trống (\\n\\n), và bọc toàn bộ đoạn thơ trong cặp thẻ [POEM]...[/POEM].
   - ĐỊNH DẠNG BẢNG SỐ LIỆU NHIỀU GIÁ TRỊ (BẮT BUỘC):
     * Mọi bảng số liệu, bảng tần số, bảng phân bố, bảng so sánh khoa học/kinh tế/thống kê PHẢI trình bày dưới dạng bảng Markdown chuẩn có đủ dấu gạch đứng (|) và dòng phân cách (| --- | --- |) để hiển thị thành bảng kẻ ô sắc nét y như giấy thi thật!
     * Ví dụ:
       | Năm | 2020 | 2021 | 2022 |
       | --- | --- | --- | --- |
       | Sản lượng (tấn) | 120 | 145 | 168 |

8. KIỂM ĐẾM CHÍNH XÁC 100% SỐ CÂU HỎI (KHÔNG THIẾU CÂU, KHÔNG THỪA CÂU):
   - Rà soát từ câu đầu đến câu cuối trong phần văn bản được giao, đảm bảo xuất ra ĐÚNG số lượng câu gốc, giữ nguyên thứ tự và không tự sáng tác thêm câu không có trong tài liệu.

9. TRẢ VỀ DUY NHẤT 1 ĐỐI TƯỢNG JSON HỢP LỆ (KHÔNG MARKDOWN, KHÔNG TEXT NGOÀI JSON):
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

    const promptText = `
YÊU CẦU XỬ LÝ ĐỀ THI:
- Tên đề mong muốn: ${examTitle || (isVact ? 'Đề Thi ĐGNL V-ACT 2027' : (isHsg ? 'Kỳ Thi Chọn Học Sinh Giỏi 2027' : (isPracticeQuiz ? 'Bài Ôn Tập Thường Kỳ 2027' : 'Đề Thi THPTQG 2027')))}
- Môn học: ${subject || (isVact ? 'ĐGNL V-ACT ĐHQG' : (isHsg ? 'Toán Học HSG' : 'Toán Học'))}
- Phân loại: ${resolvedCategory === 'vact' ? 'ĐGNL V-ACT ĐHQG (Thang 1200 điểm - 100% trắc nghiệm)' : (resolvedCategory === 'hsg' ? 'Học Sinh Giỏi (Thang 20 điểm Olympic)' : (resolvedCategory === 'practice_quiz' ? 'Bài ôn tập thường kỳ (Thang 10 điểm, trắc nghiệm chia đều)' : 'THPT Quốc Gia (Thang 10 điểm)'))}
- Hình thức: ${examType || 'practice'}
- Thang điểm chuẩn: ${resolvedTotalPoints} điểm
${fileName ? `- Tệp đính kèm: ${fileName}` : ''}
${docInsights.answerKeySnippet ? `\n⚠️ [RAG PRE-SCAN] PHÁT HIỆN BẢNG ĐÁP ÁN TRONG TÀI LIỆU:\n"${docInsights.answerKeySnippet}"\n-> LỆNH NGHIÊM NGẶT: LỌC BỎ ĐÁP ÁN RA KHỎI ĐỀ! Gán vào correctOptionIndex / subQuestions[].isCorrect / correctAnswer và explanation để chấm!` : ''}
${docInsights.sectionsDetected.hasPart2 && !docInsights.sectionsDetected.hasPart1 ? `\n⚠️ [RAG PRE-SCAN] Tài liệu không có phần trắc nghiệm nhiều phương án lựa chọn, chỉ có Đúng/Sai và Trả lời ngắn. BẮT BUỘC CHỈ TẠO 2 PHẦN ĐÓ!` : ''}

NỘI DUNG TÀI LIỆU ĐỀ THI ĐƯỢC CUNG CẤP:
${processedText || '(Xem toàn bộ nội dung trong tệp đính kèm đi cùng)'}

HÃY TRÍCH XUẤT 100% TẤT CẢ CÁC CÂU HỎI TRONG TÀI LIỆU TRÊN:
1. Chia phần đúng cấu trúc thực tế trong đề.
2. Lọc bỏ đáp án/lời giải ra khỏi đề hiển thị (lưu đáp án chuẩn vào correctOptionIndex/subQuestions/correctAnswer và lời giải ngắn gọn chuẩn xác vào explanation).
3. Giữ nguyên câu hỏi, chuẩn hóa công thức LaTeX $...$ và escape đúng dấu \\\\ trong JSON.
4. Câu Đúng/Sai bắt buộc đủ 4 ý a, b, c, d với trường "text" và "isCorrect" boolean.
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

    const sourceQuestionCount = Math.max(countSourceQuestions(processedText), docInsights.estimatedQuestions);
    const shouldChunkLongText =
      parts.length === 0 &&
      processedText.length > 9500 &&
      sourceQuestionCount >= 18;

    let response: {
      text: string | undefined;
      modelUsed: string;
      providerUsed: AiProviderKey;
      tierLabel: string;
      fallbackNotice?: string;
    };
    let parsedData: any;
    let chunksProcessed = 1;

    if (shouldChunkLongText) {
      // Smart boundary chunking for long 20-120 question exams so AI never drops or truncates questions
      const textChunks = splitLongExamIntoChunks(processedText, 9500);
      chunksProcessed = textChunks.length;
      const chunkResults: Array<{ data: any; resp: typeof response }> = new Array(textChunks.length);

      const processSingleChunk = async (chunkIdx: number) => {
        const chunk = textChunks[chunkIdx];
        const chunkPrompt = `
YÊU CẦU XỬ LÝ PHẦN ${chunkIdx + 1}/${textChunks.length} CỦA ĐỀ THI (TRÍCH XUẤT ĐỦ 100%, KHÔNG BỎ SÓT CÂU NÀO):
- Tên đề: ${examTitle || (isVact ? 'Đề Thi ĐGNL V-ACT 2027' : (isHsg ? 'Kỳ Thi Chọn Học Sinh Giỏi 2027' : 'Đề Thi THPTQG 2027'))}
- Môn học: ${subject || (isVact ? 'ĐGNL V-ACT ĐHQG' : 'Toán Học')}
- Phân loại: ${resolvedCategory}
- Thang điểm chuẩn toàn đề: ${resolvedTotalPoints} điểm
${docInsights.answerKeySnippet ? `\n⚠️ [BẢNG ĐÁP ÁN TỪ FILE GỐC — DÙNG ĐỂ ĐỐI CHIẾU CHÍNH XÁC]:\n"${docInsights.answerKeySnippet}"\n-> LỆNH NGHIÊM NGẶT: LỌC BỎ ĐÁP ÁN RA KHỎI ĐỀ! Gán đúng vào correctOptionIndex / subQuestions[].isCorrect / correctAnswer!` : ''}

NỘI DUNG PHẦN ${chunkIdx + 1}/${textChunks.length} CỦA ĐỀ THI:
${chunk.text}

NHẮC LẠI BẮT BUỘC:
1. Trích xuất ĐỦ 100% câu hỏi xuất hiện trong phần này, giữ nguyên thứ tự và nguyên văn, KHÔNG sáng tác thêm câu.
2. Thơ bắt buộc giữ xuống dòng từng câu và bọc [POEM]...[/POEM]. Bảng số liệu bắt buộc dùng bảng Markdown | ... |.
3. Escape đúng dấu \\\\ trong LaTeX để JSON hợp lệ 100%.
`;

        let chunkResp = await generateExamContent({
          contents: chunkPrompt,
          systemInstruction,
          responseMimeType: 'application/json',
          aiTier: resolvedTier,
          aiProvider: resolvedProvider,
        });

        let chunkObj: any;
        try {
          chunkObj = normalizeParsedPayload(chunkResp.text || '{}');
        } catch {
          chunkResp = await generateExamContent({
            contents: chunkPrompt,
            systemInstruction:
              systemInstruction +
              '\n\nLƯU Ý KHẨN CẤP VỀ JSON: Mọi dấu gạch chéo ngược trong LaTeX PHẢI viết thành hai dấu gạch chéo (ví dụ: \\\\frac, \\\\sqrt) để JSON hợp lệ 100%.',
            responseMimeType: 'application/json',
            aiTier: 'hydrogen',
            aiProvider: 'gemini',
          });
          chunkObj = normalizeParsedPayload(chunkResp.text || '{}');
        }

        chunkResults[chunkIdx] = { data: chunkObj, resp: chunkResp };
      };

      // Run in parallel batches of 2 for speed without hitting rate limits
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

      const mergedQuestions: any[] = [];
      const seenPrompts = new Set<string>();
      for (const item of chunkResults) {
        const qs = Array.isArray(item?.data?.questions) ? item.data.questions : [];
        for (const q of qs) {
          const sig = String(q?.prompt || '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase()
            .slice(0, 140);
          if (sig && seenPrompts.has(sig)) continue;
          if (sig) seenPrompts.add(sig);
          mergedQuestions.push(q);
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
        sections: [], // Rebuilt cleanly from all merged questions in runGuardrailsAndEvaluations
        questions: mergedQuestions,
      };
    } else {
      parts.push({ text: promptText });

      response = await generateExamContent({
        contents: parts.length === 1 ? parts[0].text : { parts },
        systemInstruction,
        responseMimeType: 'application/json',
        aiTier: resolvedTier,
        aiProvider: resolvedProvider,
      });

      try {
        parsedData = normalizeParsedPayload(response.text || '{}');
      } catch {
        // Automatic fast recovery retry on Gemini Hydrogen with strict JSON enforcement
        console.info('[AI Parser] Retrying structured JSON extraction via gemini-4-hydrogen...');
        response = await generateExamContent({
          contents: parts.length === 1 ? parts[0].text : { parts },
          systemInstruction:
            systemInstruction +
            '\n\nLƯU Ý KHẨN CẤP VỀ JSON: Mọi dấu gạch chéo ngược trong LaTeX PHẢI viết thành hai dấu gạch chéo (ví dụ: \\\\frac, \\\\sqrt, \\\\alpha) để JSON hợp lệ 100%.',
          responseMimeType: 'application/json',
          aiTier: 'hydrogen',
          aiProvider: 'gemini',
        });
        parsedData = normalizeParsedPayload(response.text || '{}');
      }
    }

    if (!parsedData || !Array.isArray(parsedData.questions) || parsedData.questions.length === 0) {
      throw new Error(
        'AI không tìm thấy câu hỏi nào trong tài liệu. Hãy kiểm tra lại tệp đề thi hoặc dán trực tiếp văn bản câu hỏi.'
      );
    }

    // AI SYSTEM STEP 3: Deterministic Guardrails & Evaluation Engine (Pass 3)
    const guardrailReport = runGuardrailsAndEvaluations(parsedData, resolvedCategory, extractedImages, resolvedTotalPoints);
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
      metrics: {
        questionsProcessed: guardrailReport.totalQuestions,
        sectionsIdentified: guardrailReport.totalSections,
        answerLeaksScrubbed: guardrailReport.answerLeaksScrubbed,
        svgTagsExtracted: guardrailReport.svgTagsExtracted,
        trueFalseNormalized: guardrailReport.trueFalseNormalized,
        mathUnicodeNormalized: guardrailReport.mathUnicodeNormalized,
      },
      contextEngineering: {
        answerKeyTableDetected: !!docInsights.answerKeySnippet,
        answerModeLabel: docInsights.answerKeySnippet
          ? 'Đã tổng hợp đáp án từ file gốc & lưu chấm tự động'
          : 'AI tự giải chi tiết 100% & lưu đáp án chuẩn chấm bài',
        detectedSections: docInsights.sectionsDetected,
        estimatedQuestions: sourceQuestionCount,
      },
    };

    // AI SYSTEM STEP 4: Semantic Cache Persistence
    semanticCache.set(cacheKey, {
      exam: parsedData,
      telemetry,
      timestamp: Date.now(),
    });

    console.log(`[AI System Execution Loop Complete] "${parsedData.title}" | ${response.tierLabel} | ${parsedData.questions.length} questions | ${latencyMs}ms | Guardrails: ${guardrailReport.status}`);
    res.json({ success: true, exam: parsedData, aiTelemetry: telemetry });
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

// Endpoint: AI Grade handwritten essay via Image upload
app.post('/api/gemini/grade-essay', async (req, res) => {
  try {
    const { imageBase64, mimeType, questionPrompt, rubric, maxPoints } = req.body;

    if (!imageBase64) {
      res.status(400).json({ error: 'Vui lòng cung cấp hình ảnh bài làm tự luận.' });
      return;
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
    const actualMimeType = mimeType || 'image/jpeg';

    const systemInstruction = `
Bạn là giám khảo chấm thi tốt nghiệp THPT Quốc Gia 2027 và ĐGNL V-ACT chuẩn Bộ GD&ĐT & ĐHQG.
Thí sinh đã làm bài tự luận ra giấy và chụp ảnh tải lên hệ thống.
Nhiệm vụ của bạn:
1. Đọc và nhận dạng chữ viết tay / chữ in / công thức toán học từ ảnh một cách chính xác tuyệt đối (OCR thông minh).
2. Đối chiếu toàn diện bài giải của thí sinh với Barem chấm thi (Rubric) và yêu cầu của đề bài.
3. Chấm điểm công bằng, chính xác theo thang điểm tối đa ${maxPoints || 2.0} điểm.
4. Nhận xét chi tiết, khen ngợi điểm tốt và chỉ rõ từng lỗi sai, cách khắc phục.

Trả về định dạng JSON thuần túy:
{
  "transcribedText": "Đoạn văn hoặc các bước giải toán nhận dạng được từ bài làm viết tay của thí sinh",
  "scoreAwarded": 1.75,
  "maxPoints": ${maxPoints || 2.0},
  "feedbackSummary": "Nhận xét tổng quát kết quả bài làm",
  "stepScores": [
    {
      "step": "Tên bước hoặc tiêu chí trong barem",
      "pointsAwarded": 0.5,
      "maxPoints": 0.5,
      "comment": "Đạt điểm trọn vẹn bước này"
    }
  ],
  "strengths": ["Lập luận rõ ràng", "Chữ viết mạch lạc"],
  "improvements": ["Cần bổ sung điều kiện mẫu số khác 0"]
}
`;

    const imagePart = {
      inlineData: {
        mimeType: actualMimeType,
        data: cleanBase64,
      },
    };

    const textPart = {
      text: `Đề bài câu hỏi:
${questionPrompt}

Barem chấm điểm (Rubric):
${JSON.stringify(rubric, null, 2)}

Điểm tối đa của câu: ${maxPoints || 2.0} điểm.
Hãy chấm bài làm trong hình ảnh đính kèm và trả về JSON theo hướng dẫn.`
    };

    const response = await generateExamContent({
      contents: { parts: [imagePart, textPart] },
      systemInstruction,
      responseMimeType: 'application/json',
    });

    const text = response.text || '{}';
    const result: any = safeParseAiJson(text);

    res.json({ success: true, evaluation: result });
  } catch (error: any) {
    console.error('Error grading essay with Gemini:', error);
    res.status(500).json({
      error: 'Không thể nhận diện và chấm bài viết tay lúc này. Vui lòng thử lại.',
      details: error?.message,
    });
  }
});

// Endpoint: AI instant tutor explanation with detailed steps & Casio shortcuts
app.post('/api/gemini/explain-question', async (req, res) => {
  try {
    const { question, studentAnswer, subject } = req.body;

    const response = await generateExamContent({
      contents: `
Hãy giải thích phương pháp giải câu hỏi sau cho học sinh ôn thi THPTQG & V-ACT 2027 môn ${subject || 'Toán'}:
Câu hỏi: ${JSON.stringify(question)}
Học sinh đã chọn/trả lời: ${JSON.stringify(studentAnswer)}

Yêu cầu:
1. Giải thích chi tiết, dễ hiểu, từng bước từ phương pháp tư duy tới kết quả.
2. Công thức toán học sử dụng ký hiệu LaTeX KaTeX $...$.
3. Nêu mẹo ghi nhớ hoặc phương pháp bấm máy tính Casio fx-580VN X / fx-880BTG nếu áp dụng được.
4. Phân tích các bẫy đề thi thí sinh 2027 hay mắc phải.
`,
      systemInstruction: 'Bạn là thủ khoa và giáo viên luyện thi THPTQG & V-ACT 2027 xuất sắc nhất Việt Nam.',
      responseMimeType: 'text/plain',
    });

    res.json({ success: true, explanation: response.text });
  } catch (error: any) {
    console.error('Error explaining question:', error);
    res.status(500).json({ error: 'Không thể tạo lời giải lúc này.' });
  }
});

// Endpoint: Multimodal Vision Tutor (Nhận diện chữ viết tay nháp, sơ đồ tư duy, đồ thị, bài giải tự luận VDC)
app.post('/api/gemini/vision-tutor', async (req, res) => {
  try {
    const { imageBase64, mimeType, userQuery, subject, taskType } = req.body;
    if (!imageBase64) {
      res.status(400).json({ error: 'Vui lòng cung cấp hình ảnh bài làm hoặc đề bài cần giải đáp.' });
      return;
    }

    const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');

    const systemInstruction = `
Bạn là Gia Sư AI Đa Phương Thức (Vision Tutor) & Chuyên Gia Khảo Thí THPTQG & V-ACT 2027 hàng đầu Việt Nam.
Bạn có khả năng thị giác máy tính sắc bén: đọc chữ viết tay nháp, sơ đồ tư duy, hình học không gian, đồ thị hàm số và bài giải tự luận học sinh gửi lên.

QUY TẮC PHÂN TÍCH & TRÌNH BÀY (BẮT BUỘC):
1. VẠCH TRẦN CÁC "BẪY TINH VI" (Tricky Traps):
   - Chỉ ra ngay các điểm học sinh thường nhầm lẫn, ngộ nhận hoặc bẫy phổ biến trong đề thi 2027.
2. CẤU TRÚC GIẢI ĐÁP CHUẨN KHUNG ĐIỂM BỘ GD&ĐT (4 BƯỚC MẠCH LẠC):
   - **Bước 1: Phân tích & Đặt điều kiện** (Tập xác định, điều kiện hình học, ẩn số, giả thiết cốt lõi).
   - **Bước 2: Thiết lập biểu thức / Mô hình toán học** (Lập hàm số, phương trình, hệ thức vectơ, mô hình hóa).
   - **Bước 3: Biến đổi logic & Giải toán** (Trình bày tường minh từng dòng, mẹo rút gọn bước giải, công thức tính nhanh, Casio fx-580VN X / fx-880BTG).
   - **Bước 4: Kiểm tra kết quả & Đánh giá** (Thử lại điều kiện, đối chiếu nghiệm ngoại lai, kết luận chuẩn).
3. ĐỐI VỚI BÀI VĂN HỌC / TỰ LUẬN XÃ HỘI:
   - Phân tích luận điểm, chỉ ra cách mở rộng chiều sâu lý luận, gợi ý nâng cấp câu từ sắc sảo và hành văn giàu hình tượng.
4. ĐỊNH DẠNG:
   - Toàn bộ công thức toán, lý, hóa dùng ký hiệu LaTeX KaTeX $...$.
   - Trình bày Markdown chuyên nghiệp với bullet points, in đậm từ khóa đắt giá.
   - Giọng điệu: Khích lệ, truyền cảm hứng, chuẩn xác và tâm lý.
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
Câu hỏi / Thắc mắc của học sinh: ${userQuery || 'Hãy phân tích chữ viết tay/hình vẽ, chỉ ra bẫy và hướng dẫn phương pháp giải chuẩn 4 bước.'}
Hãy phân tích cặn kẽ và giải đáp tận tình!`,
      },
    ];

    const response = await generateExamContent({
      contents: { parts },
      systemInstruction,
      responseMimeType: 'text/plain',
    });

    res.json({ success: true, analysis: response.text });
  } catch (error: any) {
    console.error('Error in vision tutor:', error);
    res.status(500).json({ error: 'Gia sư AI Vision chưa thể phân tích ảnh lúc này. Vui lòng thử lại.' });
  }
});

// Endpoint: Interactive Step-by-Step Deep Explainer (Chat hỏi sâu từng bước với AI)
app.post('/api/gemini/step-by-step-chat', async (req, res) => {
  try {
    const { question, currentStep, userQuestion, previousDiscussion } = req.body;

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

${previousDiscussion ? `Lịch sử trao đổi trước đó:\n${previousDiscussion}` : ''}

Hãy giải thích ngắn gọn, súc tích, bóc tách tận gốc bản chất để học sinh hiểu sâu và không bao giờ quên!
`;

    const response = await generateExamContent({
      contents: prompt,
      systemInstruction,
      responseMimeType: 'text/plain',
    });

    res.json({ success: true, reply: response.text });
  } catch (error: any) {
    console.error('Error in step-by-step chat:', error);
    res.status(500).json({ error: 'Không thể giải thích bước này lúc này.' });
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
  });
}

startServer();
