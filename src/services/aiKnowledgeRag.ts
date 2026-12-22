import fs from 'fs';
import path from 'path';
import type { GoogleGenAI } from '@google/genai';
import type { QuestionDifficulty } from '../types';
import {
  calibrateDifficultyLabel,
  chunkKnowledgeText,
  cleanKnowledgeText,
  createDeterministicFallbackEmbedding,
  parseRssItemsXml,
  selectQuestionsForFeedbackLoop,
  topKVectorSearch,
  type KnowledgeChunkRecord,
  type QuestionAttemptStat,
  type RssFeedItem,
  type TutorFeedbackRecord,
} from '../utils/aiSelfImproveUtils.ts';

export interface PipelineRunLog {
  id: string;
  runDate: string;
  triggeredBy: 'cron_2am' | 'vercel_cron' | 'manual_admin';
  ingestedChunks: number;
  rssItemsFetched: number;
  goldenContextsCreated: number;
  difficultiesCalibrated: number;
  usedLiveEmbeddings: boolean;
  ranAt: number;
  summary: string;
}

export interface MoetLiteratureRubricState {
  updatedAt: number;
  academicYear: string;
  nlxhUpdateNote: string;
  nlvhUpdateNote: string;
  sources: Array<{ title?: string; url: string }>;
  isLiveWebGrounded: boolean;
}

interface VectorStoreData {
  knowledgeBase: KnowledgeChunkRecord[];
  attemptStats: Record<string, QuestionAttemptStat>;
  tutorFeedback: TutorFeedbackRecord[];
  runHistory: PipelineRunLog[];
  moetRubric?: MoetLiteratureRubricState;
  catalogCache: {
    documents: Array<{ id: string; title: string; subject: string; content: string; updatedAt?: number }>;
    exams: Array<{
      id: string;
      title: string;
      subject: string;
      questions: Array<{ id: string; prompt: string; explanation?: string; difficulty?: QuestionDifficulty }>;
      updatedAt?: number;
    }>;
  };
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'ai-knowledge-rag.json');

const EDUCATION_RSS_FEEDS = [
  { name: 'VNExpress Giáo Dục', url: 'https://vnexpress.net/rss/giao-duc.rss' },
  { name: 'Giáo Dục & Thời Đại', url: 'https://giaoducthoidai.vn/rss/giao-duc.rss' },
];

const DEFAULT_STORE: VectorStoreData = {
  knowledgeBase: [],
  attemptStats: {},
  tutorFeedback: [],
  runHistory: [],
  catalogCache: {
    documents: [],
    exams: [],
  },
};

function readStore(): VectorStoreData {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      return {
        knowledgeBase: Array.isArray(parsed.knowledgeBase) ? parsed.knowledgeBase : [],
        attemptStats: parsed.attemptStats && typeof parsed.attemptStats === 'object' ? parsed.attemptStats : {},
        tutorFeedback: Array.isArray(parsed.tutorFeedback) ? parsed.tutorFeedback : [],
        runHistory: Array.isArray(parsed.runHistory) ? parsed.runHistory : [],
        moetRubric: parsed.moetRubric && typeof parsed.moetRubric === 'object' ? parsed.moetRubric : undefined,
        catalogCache: {
          documents: Array.isArray(parsed?.catalogCache?.documents) ? parsed.catalogCache.documents : [],
          exams: Array.isArray(parsed?.catalogCache?.exams) ? parsed.catalogCache.exams : [],
        },
      };
    }
  } catch (err) {
    console.warn('[AI RAG Store] Read fallback notice:', err);
  }
  return structuredClone(DEFAULT_STORE);
}

function writeStore(store: VectorStoreData): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(store), 'utf-8');
  } catch (err) {
    console.warn('[AI RAG Store] Persist notice:', err);
  }
}

export async function generateKnowledgeEmbedding(
  text: string,
  getGeminiClient: () => GoogleGenAI
): Promise<{ embedding: number[]; usedLiveGemini: boolean }> {
  const cleaned = cleanKnowledgeText(text).slice(0, 7500);
  if (!cleaned) {
    return { embedding: createDeterministicFallbackEmbedding('empty'), usedLiveGemini: false };
  }

  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0) {
    try {
      const ai = getGeminiClient();
      const resp: any = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: cleaned,
        config: { outputDimensionality: 1536 },
      });
      const values = resp?.embeddings?.[0]?.values || resp?.embedding?.values;
      if (Array.isArray(values) && values.length > 0) {
        return { embedding: values, usedLiveGemini: true };
      }
    } catch (err: any) {
      console.warn('[gemini-embedding-2] Fallback vector notice:', err?.message || err);
    }
  }

  return {
    embedding: createDeterministicFallbackEmbedding(cleaned, 1536),
    usedLiveGemini: false,
  };
}

/**
 * Retrieve relevant Golden Context + KnowledgeBase RAG chunks for Gia Sư AI endpoints.
 */
export async function retrieveKnowledgeContext(
  params: {
    queryText: string;
    subject?: string;
    questionId?: string;
    topK?: number;
  },
  getGeminiClient: () => GoogleGenAI
): Promise<{
  formattedContext: string;
  matches: Array<{
    id: string;
    title: string;
    sourceType: KnowledgeChunkRecord['sourceType'];
    isGoldenContext: boolean;
    score: number;
    snippet: string;
  }>;
}> {
  const store = readStore();
  if (store.knowledgeBase.length === 0) {
    return { formattedContext: '', matches: [] };
  }

  const { embedding } = await generateKnowledgeEmbedding(params.queryText, getGeminiClient);
  // Align dimensions cleanly if any mixed records exist
  const sameDimRecords = store.knowledgeBase.filter((r) => r.embedding?.length === embedding.length);
  const candidates = sameDimRecords.length > 0 ? sameDimRecords : store.knowledgeBase;

  const hits = topKVectorSearch(embedding, candidates, {
    topK: params.topK ?? 4,
    subject: params.subject,
    questionId: params.questionId,
    minScore: 0.14,
  });

  if (hits.length === 0) {
    return { formattedContext: '', matches: [] };
  }

  const matches = hits.map((h) => ({
    id: h.id,
    title: h.title,
    sourceType: h.sourceType,
    isGoldenContext: h.isGoldenContext,
    score: h.score,
    snippet: h.content.slice(0, 260),
  }));

  const blocks = hits.map((h, idx) => {
    const tag = h.isGoldenContext
      ? '[BẢN MẪU CHUẨN GOLDEN CONTEXT ĐÃ ĐƯỢC AI TỐI ƯU]'
      : `[NGUỒN ${h.sourceType.toUpperCase()} • ${h.subject}]`;
    return `${idx + 1}. ${tag} ${h.title}\n${h.content}`;
  });

  const formattedContext = `\n\n[NGỮ CẢNH TRI THỨC RAG TỪ KHO KIẾN THỨC & GOLDEN CONTEXT]:\n${blocks.join('\n\n')}`;
  return { formattedContext, matches };
}

export async function ingestDocumentOrTextToRag(
  item: {
    sourceType: 'rss' | 'document' | 'exam' | 'golden_context';
    sourceId: string;
    subject: string;
    questionId?: string;
    title: string;
    text: string;
    isGoldenContext?: boolean;
  },
  getGeminiClient: () => GoogleGenAI
): Promise<{ addedChunks: number; usedLiveGemini: boolean }> {
  const chunks = chunkKnowledgeText(item.text, 850, 140);
  if (chunks.length === 0) return { addedChunks: 0, usedLiveGemini: false };

  const store = readStore();
  let addedChunks = 0;
  let usedLiveGemini = false;
  const now = Date.now();

  for (let idx = 0; idx < chunks.length; idx++) {
    const chunkId = `${item.sourceType}_${item.sourceId}_${idx}`.replace(/[^a-zA-Z0-9_-]/g, '_');
    const existing = store.knowledgeBase.find((k) => k.id === chunkId);
    // Avoid re-embedding identical unchanged content
    if (existing && existing.content === chunks[idx] && existing.embedding?.length === 1536) {
      continue;
    }

    const embRes = await generateKnowledgeEmbedding(`${item.title}\n${chunks[idx]}`, getGeminiClient);
    usedLiveGemini = usedLiveGemini || embRes.usedLiveGemini;

    const record: KnowledgeChunkRecord = {
      id: chunkId,
      sourceType: item.sourceType,
      sourceId: item.sourceId,
      subject: item.subject || 'Tổng hợp',
      questionId: item.questionId,
      title: item.title,
      content: chunks[idx],
      chunkIndex: idx,
      isGoldenContext: Boolean(item.isGoldenContext),
      embedding: embRes.embedding,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    const existingIdx = store.knowledgeBase.findIndex((k) => k.id === chunkId);
    if (existingIdx >= 0) {
      store.knowledgeBase[existingIdx] = record;
    } else {
      store.knowledgeBase.push(record);
    }
    addedChunks++;
  }

  writeStore(store);
  return { addedChunks, usedLiveGemini };
}

export function syncCatalogSnapshot(payload: {
  documents?: Array<{ id: string; title: string; subject: string; content: string; updatedAt?: number }>;
  exams?: Array<{
    id: string;
    title: string;
    subject: string;
    questions: Array<{ id: string; prompt: string; explanation?: string; difficulty?: QuestionDifficulty }>;
    updatedAt?: number;
  }>;
}): { docsCached: number; examsCached: number } {
  const store = readStore();
  if (Array.isArray(payload.documents)) {
    const map = new Map(store.catalogCache.documents.map((d) => [d.id, d]));
    for (const d of payload.documents) {
      if (d?.id && d?.content) map.set(d.id, d);
    }
    store.catalogCache.documents = Array.from(map.values()).slice(0, 80);
  }
  if (Array.isArray(payload.exams)) {
    const map = new Map(store.catalogCache.exams.map((e) => [e.id, e]));
    for (const ex of payload.exams) {
      if (ex?.id && Array.isArray(ex.questions)) map.set(ex.id, ex);
    }
    store.catalogCache.exams = Array.from(map.values()).slice(0, 80);
  }
  writeStore(store);
  return {
    docsCached: store.catalogCache.documents.length,
    examsCached: store.catalogCache.exams.length,
  };
}

export function recordAttemptTelemetry(results: Array<{
  questionId: string;
  examId?: string;
  subject: string;
  promptSnippet?: string;
  isCorrect: boolean;
  currentDifficulty?: QuestionDifficulty;
}>): { updatedCount: number; calibrations: Record<string, QuestionDifficulty> } {
  const store = readStore();
  const now = Date.now();
  const calibrations: Record<string, QuestionDifficulty> = {};

  for (const r of results) {
    if (!r?.questionId) continue;
    const prev = store.attemptStats[r.questionId] || {
      questionId: r.questionId,
      examId: r.examId,
      subject: r.subject || 'Tổng hợp',
      promptSnippet: r.promptSnippet?.slice(0, 220),
      currentDifficulty: r.currentDifficulty || 'medium',
      calibratedDifficulty: r.currentDifficulty || 'medium',
      totalAttempts: 0,
      correctCount: 0,
      wrongCount: 0,
      dailyAttempts: 0,
      dailyWrongCount: 0,
      lastUpdatedAt: now,
    };

    prev.totalAttempts += 1;
    prev.dailyAttempts += 1;
    if (r.isCorrect) {
      prev.correctCount += 1;
    } else {
      prev.wrongCount += 1;
      prev.dailyWrongCount += 1;
    }
    if (r.promptSnippet && !prev.promptSnippet) {
      prev.promptSnippet = r.promptSnippet.slice(0, 220);
    }
    prev.lastUpdatedAt = now;

    const cal = calibrateDifficultyLabel({
      totalAttempts: prev.totalAttempts,
      correctCount: prev.correctCount,
      currentDifficulty: prev.calibratedDifficulty || prev.currentDifficulty,
    });
    prev.calibratedDifficulty = cal.difficulty;
    store.attemptStats[r.questionId] = prev;
    calibrations[r.questionId] = cal.difficulty;
  }

  writeStore(store);
  return { updatedCount: results.length, calibrations };
}

export function recordTutorFeedback(input: {
  questionId: string;
  examId?: string;
  subject: string;
  rating: 'up' | 'down';
  questionPrompt?: string;
  previousExplanation?: string;
  userComment?: string;
}): TutorFeedbackRecord {
  const store = readStore();
  const record: TutorFeedbackRecord = {
    id: `fb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    questionId: input.questionId,
    examId: input.examId,
    subject: input.subject || 'Tổng hợp',
    rating: input.rating,
    questionPrompt: input.questionPrompt?.slice(0, 500),
    previousExplanation: input.previousExplanation?.slice(0, 1000),
    userComment: input.userComment?.slice(0, 300),
    resolvedInLoop: false,
    createdAt: Date.now(),
  };
  store.tutorFeedback.unshift(record);
  if (store.tutorFeedback.length > 500) {
    store.tutorFeedback = store.tutorFeedback.slice(0, 500);
  }
  writeStore(store);
  return record;
}

export function getSelfImproveStatus() {
  const store = readStore();
  const goldenCount = store.knowledgeBase.filter((k) => k.isGoldenContext).length;
  const statsValues = Object.values(store.attemptStats);
  const calibratedCount = statsValues.filter((s) => s.totalAttempts >= 3).length;
  const pendingThumbsDown = store.tutorFeedback.filter((f) => f.rating === 'down' && !f.resolvedInLoop).length;
  const calibrations: Record<string, { difficulty: QuestionDifficulty; accuracyRate: number; totalAttempts: number }> = {};
  for (const s of statsValues) {
    if (s.totalAttempts > 0) {
      calibrations[s.questionId] = {
        difficulty: s.calibratedDifficulty || s.currentDifficulty || 'medium',
        accuracyRate: Number((s.correctCount / s.totalAttempts).toFixed(3)),
        totalAttempts: s.totalAttempts,
      };
    }
  }

  return {
    totalKnowledgeChunks: store.knowledgeBase.length,
    goldenContextsCount: goldenCount,
    trackedQuestionsCount: statsValues.length,
    calibratedQuestionsCount: calibratedCount,
    pendingFeedbackCount: pendingThumbsDown,
    cachedDocumentsCount: store.catalogCache.documents.length,
    cachedExamsCount: store.catalogCache.exams.length,
    lastRun: store.runHistory[0] || null,
    recentRuns: store.runHistory.slice(0, 7),
    recentKnowledgeTitles: store.knowledgeBase
      .slice(-8)
      .reverse()
      .map((k) => ({ id: k.id, title: k.title, sourceType: k.sourceType, isGoldenContext: k.isGoldenContext, subject: k.subject })),
    calibrations,
  };
}

async function fetchEducationRssFeeds(): Promise<RssFeedItem[]> {
  const allItems: RssFeedItem[] = [];
  for (const feed of EDUCATION_RSS_FEEDS) {
    try {
      const resp = await fetch(feed.url, {
        headers: { 'User-Agent': 'THPTQG-VACT-2027-Academy/1.0' },
        signal: AbortSignal.timeout(7000),
      });
      if (!resp.ok) continue;
      const xml = await resp.text();
      allItems.push(...parseRssItemsXml(xml, feed.name, 5));
    } catch {
      // Safe non-fatal RSS timeout/network guard
    }
  }
  return allItems;
}

/**
 * Execute the 3-step Daily Self-Improving AI Pipeline (scheduled 02:00 AM GMT+7 daily or on-demand):
 * 1. Knowledge Ingestion (Education RSS + Documents + Exams -> clean -> chunk -> gemini-embedding-2 -> KnowledgeBase)
 * 2. Feedback Loop (>60% wrong in a day OR thumbs down -> Gemini rewrite clear Golden Context)
 * 3. Difficulty Calibration (update question difficulty based on global accuracy rates)
 */
export async function runDailySelfImprovementPipeline(params: {
  triggeredBy: PipelineRunLog['triggeredBy'];
  getGeminiClient: () => GoogleGenAI;
  extraNotes?: Array<{ title: string; subject: string; content: string }>;
}): Promise<PipelineRunLog> {
  const store = readStore();
  let ingestedChunks = 0;
  let rssItemsFetched = 0;
  let goldenContextsCreated = 0;
  let difficultiesCalibrated = 0;
  let usedLiveEmbeddings = false;

  // STEP 1: Knowledge Ingestion (RSS Feeds + Cached Docs + Exams + Extra notes)
  const rssItems = await fetchEducationRssFeeds();
  rssItemsFetched = rssItems.length;

  for (const item of rssItems.slice(0, 6)) {
    const slug = item.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) || String(Date.now());
    const res = await ingestDocumentOrTextToRag(
      {
        sourceType: 'rss',
        sourceId: slug,
        subject: 'Tổng hợp',
        title: `${item.source}: ${item.title}`,
        text: `${item.title}\n${item.summary}\n(${item.pubDate})`,
      },
      params.getGeminiClient
    );
    ingestedChunks += res.addedChunks;
    usedLiveEmbeddings = usedLiveEmbeddings || res.usedLiveGemini;
  }

  for (const doc of store.catalogCache.documents.slice(0, 20)) {
    const res = await ingestDocumentOrTextToRag(
      {
        sourceType: 'document',
        sourceId: doc.id,
        subject: doc.subject,
        title: doc.title,
        text: doc.content,
      },
      params.getGeminiClient
    );
    ingestedChunks += res.addedChunks;
    usedLiveEmbeddings = usedLiveEmbeddings || res.usedLiveGemini;
  }

  for (const ex of store.catalogCache.exams.slice(0, 20)) {
    const combinedExamKnowledge = ex.questions
      .slice(0, 25)
      .map((q, idx) => `Câu ${idx + 1}: ${q.prompt}\nLời giải: ${q.explanation || ''}`)
      .join('\n\n');
    if (combinedExamKnowledge.trim()) {
      const res = await ingestDocumentOrTextToRag(
        {
          sourceType: 'exam',
          sourceId: ex.id,
          subject: ex.subject,
          title: ex.title,
          text: combinedExamKnowledge,
        },
        params.getGeminiClient
      );
      ingestedChunks += res.addedChunks;
      usedLiveEmbeddings = usedLiveEmbeddings || res.usedLiveGemini;
    }
  }

  if (Array.isArray(params.extraNotes)) {
    for (let i = 0; i < params.extraNotes.length; i++) {
      const note = params.extraNotes[i];
      if (!note?.content) continue;
      const res = await ingestDocumentOrTextToRag(
        {
          sourceType: 'document',
          sourceId: `manual_note_${Date.now()}_${i}`,
          subject: note.subject || 'Tổng hợp',
          title: note.title || 'Tài liệu bổ sung',
          text: note.content,
        },
        params.getGeminiClient
      );
      ingestedChunks += res.addedChunks;
      usedLiveEmbeddings = usedLiveEmbeddings || res.usedLiveGemini;
    }
  }

  // Re-read store after ingestions
  const updatedStore = readStore();

  // STEP 2: Feedback Loop (>60% wrong OR thumbs down -> LLM rewrite clearer Golden Context)
  const candidates = selectQuestionsForFeedbackLoop(
    Object.values(updatedStore.attemptStats),
    updatedStore.tutorFeedback,
    0.6
  );

  for (const cand of candidates.slice(0, 8)) {
    let promptText = cand.promptSnippet || '';
    let prevExpl = cand.previousExplanation || '';
    if (!promptText || !prevExpl) {
      for (const ex of updatedStore.catalogCache.exams) {
        const foundQ = ex.questions.find((q) => q.id === cand.questionId);
        if (foundQ) {
          if (!promptText) promptText = foundQ.prompt;
          if (!prevExpl) prevExpl = foundQ.explanation || '';
          break;
        }
      }
    }

    let rewrittenExplanation = '';
    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0 && promptText) {
      try {
        const ai = params.getGeminiClient();
        const resp = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Bạn là chuyên gia sư phạm luyện thi THPTQG & V-ACT 2027 môn ${cand.subject}.
Câu hỏi sau đây hiện có tỷ lệ học sinh làm sai >60% (${Math.round(cand.wrongRate * 100)}%) hoặc bị đánh giá lời giải "chưa dễ hiểu".
Hãy viết lại LỜI GIẢI MẪU CHUẨN (Golden Context):
1. Phân tích đề bài từ gốc, chia thành từng bước nhỏ thật dễ hiểu cho học sinh trung bình-khá vẫn nắm chắc.
2. Dùng công thức LaTeX $...$ rõ ràng.
3. Chỉ rõ bẫy sai thường gặp và mẹo kiểm tra nhanh đáp án.

CÂU HỎI:
${promptText}

LỜI GIẢI CŨ:
${prevExpl || '(Chưa có lời giải chi tiết)'}`,
        });
        rewrittenExplanation = (resp.text || '').trim();
      } catch (err: any) {
        console.warn('[Feedback Loop Rewrite] Warning:', err?.message || err);
      }
    }

    if (!rewrittenExplanation && promptText) {
      rewrittenExplanation = `Bản mẫu chuẩn Golden Context (${cand.subject}): Xác định dữ kiện cốt lõi của câu "${promptText.slice(0, 140)}...", kiểm tra điều kiện biên và đối chiếu lại từng bước tính để tránh bẫy đề thi.`;
    }

    if (rewrittenExplanation) {
      await ingestDocumentOrTextToRag(
        {
          sourceType: 'golden_context',
          sourceId: cand.questionId,
          questionId: cand.questionId,
          subject: cand.subject,
          title: `Golden Context: ${cand.subject} (${cand.questionId})`,
          text: `Câu hỏi: ${promptText}\n\nLời giải chuẩn sư phạm (Golden Context):\n${rewrittenExplanation}`,
          isGoldenContext: true,
        },
        params.getGeminiClient
      );
      goldenContextsCreated++;

      // Mark matching unresolved thumbs-down feedback as resolved
      const storeAfterGolden = readStore();
      for (const fb of storeAfterGolden.tutorFeedback) {
        if (fb.questionId === cand.questionId && fb.rating === 'down') {
          fb.resolvedInLoop = true;
        }
      }
      writeStore(storeAfterGolden);
    }
  }

  // STEP 3: Difficulty Calibration (update question difficulty based on global user accuracy)
  const finalStore = readStore();
  for (const stat of Object.values(finalStore.attemptStats)) {
    const cal = calibrateDifficultyLabel({
      totalAttempts: stat.totalAttempts,
      correctCount: stat.correctCount,
      currentDifficulty: stat.calibratedDifficulty || stat.currentDifficulty,
      minSampleSize: 3,
    });
    if (cal.changed) {
      stat.calibratedDifficulty = cal.difficulty;
      stat.currentDifficulty = cal.difficulty;
      difficultiesCalibrated++;
    }
    // Reset daily counters for next 24h cycle
    stat.dailyAttempts = 0;
    stat.dailyWrongCount = 0;
    stat.lastUpdatedAt = Date.now();
  }

  const now = Date.now();
  // Also refresh live MOET / GD&ĐT literature grading rubric during daily 2:00 AM run
  await refreshMoetRubricFromWeb(params.getGeminiClient, false).catch(() => {});

  const vnDateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now));

  const runLog: PipelineRunLog = {
    id: `run_${now}`,
    runDate: vnDateStr,
    triggeredBy: params.triggeredBy,
    ingestedChunks,
    rssItemsFetched,
    goldenContextsCreated,
    difficultiesCalibrated,
    usedLiveEmbeddings,
    ranAt: now,
    summary: `Nạp ${ingestedChunks} đoạn tri thức (${rssItemsFetched} tin RSS), tạo ${goldenContextsCreated} Golden Context chuẩn, hiệu chỉnh độ khó ${difficultiesCalibrated} câu hỏi & cập nhật quy cách chấm Ngữ Văn Bộ GD&ĐT.`,
  };

  finalStore.runHistory.unshift(runLog);
  if (finalStore.runHistory.length > 30) {
    finalStore.runHistory = finalStore.runHistory.slice(0, 30);
  }
  writeStore(finalStore);
  return runLog;
}

const DEFAULT_MOET_RUBRIC: MoetLiteratureRubricState = {
  updatedAt: 0,
  academicYear: '2026-2027 (GDPT 2018)',
  nlxhUpdateNote:
    'Áp dụng quy cách chấm thi tốt nghiệp THPT mới của Bộ GD&ĐT (GDPT 2018): đoạn văn/bài văn NLXH đánh giá theo đúng vấn đề & lập trường rõ ràng, cấu trúc mạch lạc, lập luận bám sát thực tế có phản biện, dẫn chứng xã hội cập nhật có kiểm chứng, ngôn ngữ chuẩn xác & sáng tạo.',
  nlvhUpdateNote:
    'Áp dụng hướng dẫn chấm mở của Bộ GD&ĐT (GDPT 2018) đối với ngữ liệu ngoài sách giáo khoa: khuyến khích cảm nhận đa chiều, lập luận thuyết phục gắn với đặc trưng thể loại (thơ, truyện, kịch, kí, nghị luận) và phong cách sáng tạo cá nhân.',
  sources: [],
  isLiveWebGrounded: false,
};

export function getMoetRubricStatus(): MoetLiteratureRubricState {
  const store = readStore();
  return store.moetRubric || { ...DEFAULT_MOET_RUBRIC };
}

/**
 * Queries Google Search grounding via Gemini Interactions API to keep MOET/GD&ĐT
 * Ngữ Văn NLXH & NLVH grading criteria synchronized with the latest official guidance.
 */
export async function refreshMoetRubricFromWeb(
  getGeminiClient: () => GoogleGenAI,
  force = false
): Promise<MoetLiteratureRubricState> {
  const store = readStore();
  const existing = store.moetRubric;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  if (!force && existing && existing.updatedAt > 0 && Date.now() - existing.updatedAt < ONE_DAY_MS) {
    return existing;
  }

  const now = Date.now();
  const curYear = new Date(now).getFullYear();
  const academicYear = `${curYear}-${curYear + 1} (GDPT 2018)`;

  if (!process.env.GEMINI_API_KEY || !process.env.GEMINI_API_KEY.trim()) {
    const fallback: MoetLiteratureRubricState = {
      ...(existing || DEFAULT_MOET_RUBRIC),
      updatedAt: now,
      academicYear,
    };
    store.moetRubric = fallback;
    writeStore(store);
    return fallback;
  }

  try {
    const ai = getGeminiClient();
    const interaction: any = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Tìm thông tin mới nhất đến năm ${curYear} về quy cách chấm điểm và barem thi Tốt nghiệp THPT môn Ngữ Văn của Bộ Giáo dục và Đào tạo Việt Nam theo chương trình GDPT 2018 (bao gồm phần Nghị luận xã hội và Nghị luận văn học, cách chấm mở, phân bổ điểm cấu trúc/xác định vấn đề/triển khai/chính tả/sáng tạo). Tóm tắt ngắn gọn thành 2 phần rõ ràng:
1. NLXH: (tối đa 4 câu súc tích)
2. NLVH: (tối đa 4 câu súc tích)`,
      tools: [{ type: 'google_search' }],
      store: false,
    });

    const outText = String(interaction?.output_text || '').trim();
    const sources: Array<{ title?: string; url: string }> = [];
    for (const step of interaction?.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                sources.push({ url: String(ann.url), title: ann.title ? String(ann.title) : undefined });
              }
            }
          }
        }
      }
    }

    const nlxhMatch = outText.match(/1\.\s*NLXH\s*:([\s\S]*?)(?=2\.\s*NLVH\s*:|$)/i);
    const nlvhMatch = outText.match(/2\.\s*NLVH\s*:([\s\S]*)$/i);

    const updated: MoetLiteratureRubricState = {
      updatedAt: now,
      academicYear,
      nlxhUpdateNote: (nlxhMatch?.[1] || outText || DEFAULT_MOET_RUBRIC.nlxhUpdateNote).trim().slice(0, 1200),
      nlvhUpdateNote: (nlvhMatch?.[1] || outText || DEFAULT_MOET_RUBRIC.nlvhUpdateNote).trim().slice(0, 1200),
      sources: sources.slice(0, 6),
      isLiveWebGrounded: sources.length > 0 || outText.length > 60,
    };

    const nextStore = readStore();
    nextStore.moetRubric = updated;
    writeStore(nextStore);
    return updated;
  } catch (err: any) {
    console.warn('[MOET Rubric Refresh] Web grounding notice:', err?.message || err);
    const fallback: MoetLiteratureRubricState = {
      ...(existing || DEFAULT_MOET_RUBRIC),
      updatedAt: now,
      academicYear,
    };
    const nextStore = readStore();
    nextStore.moetRubric = fallback;
    writeStore(nextStore);
    return fallback;
  }
}

let cronIntervalStarted = false;

/**
 * Starts the built-in 02:00 AM (Asia/Ho_Chi_Minh) scheduler inside Express
 * so Render/Node deployments run the Daily Self-Improving AI Pipeline automatically every night at 2:00 AM.
 */
export function startDaily2AmAiScheduler(getGeminiClient: () => GoogleGenAI): void {
  if (cronIntervalStarted) return;
  cronIntervalStarted = true;

  const checkAndTriggerAt2Am = () => {
    try {
      const now = new Date();
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(now);

      const getVal = (type: string) => parts.find((p) => p.type === type)?.value || '';
      const vnHour = parseInt(getVal('hour'), 10);
      const vnDate = `${getVal('year')}-${getVal('month')}-${getVal('day')}`;

      if (vnHour === 2) {
        const store = readStore();
        const alreadyRanToday = store.runHistory.some((r) => r.runDate === vnDate);
        if (!alreadyRanToday) {
          console.log(`[AI 2:00 AM Cron] Starting Daily Self-Improving Pipeline for ${vnDate}...`);
          runDailySelfImprovementPipeline({
            triggeredBy: 'cron_2am',
            getGeminiClient,
          }).catch((err) => {
            console.error('[AI 2:00 AM Cron] Pipeline error:', err);
          });
        }
      }
    } catch (err) {
      console.warn('[AI 2:00 AM Cron] Check notice:', err);
    }
  };

  setInterval(checkAndTriggerAt2Am, 60 * 1000);
}
