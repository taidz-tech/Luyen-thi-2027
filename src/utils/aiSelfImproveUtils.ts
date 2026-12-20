import type { QuestionDifficulty } from '../types';

export interface KnowledgeChunkRecord {
  id: string;
  sourceType: 'rss' | 'document' | 'exam' | 'golden_context';
  sourceId: string;
  subject: string;
  questionId?: string;
  title: string;
  content: string;
  chunkIndex: number;
  isGoldenContext: boolean;
  embedding: number[];
  createdAt: number;
  updatedAt: number;
}

export interface QuestionAttemptStat {
  questionId: string;
  examId?: string;
  subject: string;
  promptSnippet?: string;
  currentDifficulty?: QuestionDifficulty;
  calibratedDifficulty?: QuestionDifficulty;
  totalAttempts: number;
  correctCount: number;
  wrongCount: number;
  dailyAttempts: number;
  dailyWrongCount: number;
  lastUpdatedAt: number;
}

export interface TutorFeedbackRecord {
  id: string;
  questionId: string;
  examId?: string;
  subject: string;
  rating: 'up' | 'down';
  questionPrompt?: string;
  previousExplanation?: string;
  userComment?: string;
  resolvedInLoop?: boolean;
  createdAt: number;
}

export interface RssFeedItem {
  title: string;
  link: string;
  summary: string;
  pubDate: string;
  source: string;
}

export function cleanKnowledgeText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function chunkKnowledgeText(
  text: string,
  maxChars: number = 850,
  overlap: number = 140
): string[] {
  const cleaned = cleanKnowledgeText(text);
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer = '';

  const pushWithSplit = (block: string) => {
    let cursor = 0;
    const safeOverlap = Math.max(0, Math.min(overlap, Math.floor(maxChars / 3)));
    while (cursor < block.length) {
      const end = Math.min(block.length, cursor + maxChars);
      let sliceEnd = end;
      if (end < block.length) {
        const lastSpace = block.lastIndexOf(' ', end);
        if (lastSpace > cursor + Math.floor(maxChars * 0.6)) {
          sliceEnd = lastSpace;
        }
      }
      const part = block.slice(cursor, sliceEnd).trim();
      if (part) chunks.push(part);
      if (sliceEnd >= block.length) break;
      cursor = Math.max(cursor + 1, sliceEnd - safeOverlap);
    }
  };

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      if (buffer.trim()) {
        chunks.push(buffer.trim());
        buffer = '';
      }
      pushWithSplit(para);
      continue;
    }

    if (buffer.length + para.length + 2 > maxChars && buffer.trim()) {
      chunks.push(buffer.trim());
      const tail = overlap > 0 ? buffer.slice(-overlap).trim() : '';
      buffer = tail ? `${tail}\n\n${para}` : para;
      if (buffer.length > maxChars) {
        buffer = para;
      }
    } else {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }

  if (buffer.trim()) {
    chunks.push(buffer.trim());
  }

  return chunks;
}

export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i] || 0;
    const b = vecB[i] || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!denom || !Number.isFinite(denom)) return 0;
  return dot / denom;
}

export function createDeterministicFallbackEmbedding(text: string, dims: number = 128): number[] {
  const vec = new Array(dims).fill(0);
  const normalized = cleanKnowledgeText(text).toLowerCase();
  if (!normalized) return vec;

  const tokens = normalized.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    let hash = 2166136261;
    for (let j = 0; j < tok.length; j++) {
      hash ^= tok.charCodeAt(j);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % dims;
    vec[idx] += 1;
    if (i + 1 < tokens.length) {
      const bigram = `${tok}_${tokens[i + 1]}`;
      let bHash = 2166136261;
      for (let j = 0; j < bigram.length; j++) {
        bHash ^= bigram.charCodeAt(j);
        bHash = Math.imul(bHash, 16777619);
      }
      vec[Math.abs(bHash) % dims] += 0.7;
    }
  }

  let norm = 0;
  for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
  const mag = Math.sqrt(norm) || 1;
  return vec.map((v) => v / mag);
}

export function normalizeSubjectKey(subject?: string): string {
  const s = (subject || '').toLowerCase().trim();
  if (!s) return '';
  if (s.includes('v-act') || s.includes('đgnl') || s.includes('đánh giá năng lực')) return 'vact';
  if (s.includes('kinh tế') || s.includes('pháp luật') || s.includes('gdkt')) return 'gdkt_pl';
  if (s.includes('công nghệ')) return 'cong_nghe';
  if (s.includes('toán')) return 'toan';
  if (s.includes('văn') || s.includes('ngữ văn')) return 'van';
  if (s.includes('anh') || s.includes('english')) return 'anh';
  if (s.includes('địa')) return 'dia';
  if (s.includes('lịch sử') || s === 'sử' || /\bsử\b/u.test(s)) return 'su';
  if (s.includes('vật lý') || s.includes('vật lí') || s === 'lí' || s === 'lý' || /\bl[íý]\b/u.test(s)) return 'ly';
  if (s.includes('hóa')) return 'hoa';
  if (s.includes('sinh')) return 'sinh';
  if (s.includes('tin')) return 'tin';
  return s;
}

export function topKVectorSearch<
  T extends {
    embedding: number[];
    isGoldenContext?: boolean;
    subject?: string;
    questionId?: string;
  }
>(
  queryVec: number[],
  records: T[],
  options?: { topK?: number; subject?: string; questionId?: string; minScore?: number }
): Array<T & { score: number }> {
  const topK = options?.topK ?? 4;
  const minScore = options?.minScore ?? 0.12;
  const targetSubj = normalizeSubjectKey(options?.subject);

  const scored: Array<T & { score: number }> = [];

  for (const rec of records) {
    const baseSim = cosineSimilarity(queryVec, rec.embedding);
    const sameQuestionBoost =
      options?.questionId && rec.questionId && options.questionId === rec.questionId ? 0.6 : 0;
    const goldenBoost = rec.isGoldenContext ? 0.16 : 0;
    const subjMatch =
      targetSubj && rec.subject && normalizeSubjectKey(rec.subject) === targetSubj ? 0.08 : 0;

    const finalScore = baseSim + sameQuestionBoost + goldenBoost + subjMatch;
    if (finalScore >= minScore || sameQuestionBoost > 0) {
      scored.push({
        ...rec,
        score: Number(finalScore.toFixed(4)),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

/**
 * Calibrate question difficulty based on actual user accuracy rate across all users.
 * Labels align with Vietnamese THPTQG taxonomy:
 * - easy: Nhận biết (>= 80% correct)
 * - medium: Thông hiểu (55% - < 80% correct)
 * - hard: Vận dụng (30% - < 55% correct)
 * - very_hard: Vận dụng cao (< 30% correct)
 */
export function calibrateDifficultyLabel(params: {
  totalAttempts: number;
  correctCount: number;
  currentDifficulty?: QuestionDifficulty;
  minSampleSize?: number;
}): {
  difficulty: QuestionDifficulty;
  accuracyRate: number;
  vietnameseLabel: 'Nhận biết' | 'Thông hiểu' | 'Vận dụng' | 'Vận dụng cao';
  changed: boolean;
} {
  const minSample = params.minSampleSize ?? 3;
  const total = Math.max(0, params.totalAttempts);
  const correct = Math.max(0, Math.min(total, params.correctCount));
  const accuracyRate = total > 0 ? correct / total : 0.5;
  const current = params.currentDifficulty || 'medium';

  const toVi = (d: QuestionDifficulty): 'Nhận biết' | 'Thông hiểu' | 'Vận dụng' | 'Vận dụng cao' => {
    if (d === 'easy') return 'Nhận biết';
    if (d === 'medium') return 'Thông hiểu';
    if (d === 'hard') return 'Vận dụng';
    return 'Vận dụng cao';
  };

  if (total < minSample) {
    return {
      difficulty: current,
      accuracyRate: Number(accuracyRate.toFixed(4)),
      vietnameseLabel: toVi(current),
      changed: false,
    };
  }

  let next: QuestionDifficulty;
  if (accuracyRate >= 0.8) next = 'easy';
  else if (accuracyRate >= 0.55) next = 'medium';
  else if (accuracyRate >= 0.3) next = 'hard';
  else next = 'very_hard';

  return {
    difficulty: next,
    accuracyRate: Number(accuracyRate.toFixed(4)),
    vietnameseLabel: toVi(next),
    changed: next !== current,
  };
}

export interface FeedbackLoopCandidate {
  questionId: string;
  subject: string;
  reason: 'high_error_rate' | 'thumbs_down' | 'both';
  wrongRate: number;
  dailyAttempts: number;
  thumbsDownCount: number;
  promptSnippet?: string;
  previousExplanation?: string;
}

export function selectQuestionsForFeedbackLoop(
  statsList: QuestionAttemptStat[],
  feedbackList: TutorFeedbackRecord[],
  errorRateThreshold: number = 0.6
): FeedbackLoopCandidate[] {
  const map = new Map<string, FeedbackLoopCandidate>();

  for (const stat of statsList) {
    const attempts = stat.dailyAttempts > 0 ? stat.dailyAttempts : stat.totalAttempts;
    const wrong = stat.dailyAttempts > 0 ? stat.dailyWrongCount : stat.wrongCount;
    if (attempts < 2) continue;
    const wrongRate = wrong / attempts;
    if (wrongRate > errorRateThreshold) {
      map.set(stat.questionId, {
        questionId: stat.questionId,
        subject: stat.subject || 'Tổng hợp',
        reason: 'high_error_rate',
        wrongRate: Number(wrongRate.toFixed(3)),
        dailyAttempts: attempts,
        thumbsDownCount: 0,
        promptSnippet: stat.promptSnippet,
      });
    }
  }

  for (const fb of feedbackList) {
    if (fb.rating !== 'down' || fb.resolvedInLoop) continue;
    const existing = map.get(fb.questionId);
    if (existing) {
      existing.reason = 'both';
      existing.thumbsDownCount += 1;
      if (fb.questionPrompt && !existing.promptSnippet) existing.promptSnippet = fb.questionPrompt;
      if (fb.previousExplanation && !existing.previousExplanation) {
        existing.previousExplanation = fb.previousExplanation;
      }
    } else {
      map.set(fb.questionId, {
        questionId: fb.questionId,
        subject: fb.subject || 'Tổng hợp',
        reason: 'thumbs_down',
        wrongRate: 0,
        dailyAttempts: 0,
        thumbsDownCount: 1,
        promptSnippet: fb.questionPrompt,
        previousExplanation: fb.previousExplanation,
      });
    }
  }

  return Array.from(map.values());
}

export function parseRssItemsXml(xml: string, sourceName: string, limit: number = 8): RssFeedItem[] {
  if (!xml || typeof xml !== 'string') return [];
  const items: RssFeedItem[] = [];
  const itemMatches = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) || [];

  for (const block of itemMatches.slice(0, limit)) {
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch =
      block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i) ||
      block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const descMatch =
      block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i) ||
      block.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i) ||
      block.match(/<content\b[^>]*>([\s\S]*?)<\/content>/i);
    const dateMatch =
      block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i) ||
      block.match(/<updated\b[^>]*>([\s\S]*?)<\/updated>/i);

    const title = cleanKnowledgeText(titleMatch?.[1] || '');
    const link = cleanKnowledgeText(linkMatch?.[1] || '');
    const summary = cleanKnowledgeText(descMatch?.[1] || '');
    const pubDate = cleanKnowledgeText(dateMatch?.[1] || '');

    if (title || summary) {
      items.push({
        title: title || 'Tin giáo dục mới',
        link,
        summary,
        pubDate,
        source: sourceName,
      });
    }
  }

  return items;
}
