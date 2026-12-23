import type { CognitiveLevel, Exam, ExamAttempt, KnowledgeTopic, QuestionDifficulty } from '../types';

export const COGNITIVE_LEVEL_META: Record<
  CognitiveLevel,
  { label: string; shortLabel: string; description: string; colorClass: string; barClass: string }
> = {
  nhan_biet: {
    label: 'Nhận Biết',
    shortLabel: 'NB',
    description: 'Nhắc lại kiến thức, công thức, khái niệm cơ bản',
    colorClass: 'text-sky-600 dark:text-sky-400',
    barClass: 'bg-sky-500',
  },
  thong_hieu: {
    label: 'Thông Hiểu',
    shortLabel: 'TH',
    description: 'Giải thích, biến đổi đơn giản, nhận diện dạng bài',
    colorClass: 'text-emerald-600 dark:text-emerald-400',
    barClass: 'bg-emerald-500',
  },
  van_dung: {
    label: 'Vận Dụng',
    shortLabel: 'VD',
    description: 'Phối hợp nhiều bước giải và xử lý tình huống mới',
    colorClass: 'text-amber-600 dark:text-amber-400',
    barClass: 'bg-amber-500',
  },
  van_dung_cao: {
    label: 'Vận Dụng Cao',
    shortLabel: 'VDC',
    description: 'Câu phân loại 8.5+, tư duy tổng hợp & tối ưu',
    colorClass: 'text-rose-600 dark:text-rose-400',
    barClass: 'bg-rose-500',
  },
};

export interface CognitiveStat {
  level: CognitiveLevel;
  correct: number;
  total: number;
  accuracyPercent: number;
  avgTimeSeconds: number;
}

export interface WeaknessAnalyticsSummary {
  hasRealData: boolean;
  totalQuestionsAttempted: number;
  totalCorrect: number;
  overallAccuracy: number;
  overallAvgTimeSeconds: number;
  cognitiveStats: CognitiveStat[];
  topics: KnowledgeTopic[];
  topUrgentTopics: KnowledgeTopic[];
}

export function mapDifficultyToCognitiveLevel(difficulty?: QuestionDifficulty): CognitiveLevel {
  switch (difficulty) {
    case 'easy':
      return 'nhan_biet';
    case 'medium':
      return 'thong_hieu';
    case 'hard':
      return 'van_dung';
    case 'very_hard':
      return 'van_dung_cao';
    default:
      return 'thong_hieu';
  }
}

export function normalizeSubjectKey(raw?: string): string {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('toán') || s.includes('math')) return 'Toán Học';
  if (s.includes('văn') || s.includes('ngữ văn')) return 'Ngữ Văn';
  if (s.includes('anh') || s.includes('english')) return 'Tiếng Anh';
  if (s.includes('lý') || s.includes('lí') || s.includes('physic')) return 'Vật Lý';
  if (s.includes('hóa') || s.includes('chem')) return 'Hóa Học';
  if (s.includes('sinh') || s.includes('bio')) return 'Sinh Học';
  if (s.includes('sử') || s.includes('history')) return 'Lịch Sử';
  if (s.includes('địa') || s.includes('geo')) return 'Địa Lý';
  if (s.includes('tin') || s.includes('info')) return 'Tin Học';
  if (s.includes('gdkt') || s.includes('công dân') || s.includes('pl')) return 'GDKT-PL';
  if (s.includes('đgnl') || s.includes('v-act') || s.includes('vact')) return 'ĐGNL V-ACT';
  return String(raw || 'Tổng Hợp').trim() || 'Tổng Hợp';
}

function classifyWeakness(masteryPercent: number): 'weak' | 'moderate' | 'strong' {
  if (masteryPercent < 60) return 'weak';
  if (masteryPercent < 80) return 'moderate';
  return 'strong';
}

function buildRecommendation(level: 'weak' | 'moderate' | 'strong', topicName: string, avgTime: number): string {
  if (level === 'weak') {
    return `Ưu tiên ôn lại lý thuyết nền và làm mini-test "${topicName}"${avgTime > 120 ? ' (đang tốn nhiều thời gian/câu)' : ''}.`;
  }
  if (level === 'moderate') {
    return `Đã nắm cơ bản "${topicName}". Luyện thêm câu Vận Dụng để vượt mốc 85%.`;
  }
  return `Phong độ tốt ở "${topicName}". Duy trì tốc độ ${avgTime > 0 ? `${Math.round(avgTime)}s/câu` : 'hiện tại'}.`;
}

/**
 * Computes REAL per-subject/topic & 4-level cognitive weakness analytics strictly from the user's attempts.
 * Never fabricates hardcoded `baseRatio` fallback numbers.
 */
export function analyzeStudentWeaknesses(
  attempts: ExamAttempt[],
  exams: Exam[],
  userId: string
): WeaknessAnalyticsSummary {
  const userAttempts = attempts.filter((a) => a.userId === userId);
  const examMap = new Map<string, Exam>();
  for (const ex of exams) examMap.set(ex.id, ex);

  const cogAcc: Record<CognitiveLevel, { correct: number; total: number; timeSum: number; timeCount: number }> = {
    nhan_biet: { correct: 0, total: 0, timeSum: 0, timeCount: 0 },
    thong_hieu: { correct: 0, total: 0, timeSum: 0, timeCount: 0 },
    van_dung: { correct: 0, total: 0, timeSum: 0, timeCount: 0 },
    van_dung_cao: { correct: 0, total: 0, timeSum: 0, timeCount: 0 },
  };

  interface TopicAcc {
    subject: string;
    name: string;
    category: string;
    correct: number;
    total: number;
    timeSum: number;
    timeCount: number;
    cognitive: Record<CognitiveLevel, { correct: number; total: number }>;
  }
  const topicMap = new Map<string, TopicAcc>();

  let totalQuestionsAttempted = 0;
  let totalCorrect = 0;
  let totalTimeSum = 0;
  let totalTimeCount = 0;

  for (const att of userAttempts) {
    const exam = examMap.get(att.examId);
    const breakdown = Array.isArray(att.breakdown) ? att.breakdown : [];
    const fallbackPerQTime =
      breakdown.length > 0 && att.timeSpentSeconds > 0
        ? att.timeSpentSeconds / breakdown.length
        : 0;
    const normalizedSubject = normalizeSubjectKey(att.subject || exam?.subject);

    for (const item of breakdown) {
      const q = exam?.questions.find((qq) => qq.id === item.questionId);
      const cogLevel = mapDifficultyToCognitiveLevel(q?.difficulty);
      const isCorrect = Boolean(item.isFullyCorrect);

      const timedSec =
        typeof item.timeSpentSeconds === 'number' && item.timeSpentSeconds > 0
          ? item.timeSpentSeconds
          : typeof att.questionTimings?.[item.questionId] === 'number' && att.questionTimings[item.questionId] > 0
          ? att.questionTimings[item.questionId]
          : fallbackPerQTime;

      totalQuestionsAttempted++;
      if (isCorrect) totalCorrect++;
      if (timedSec > 0) {
        totalTimeSum += timedSec;
        totalTimeCount++;
        cogAcc[cogLevel].timeSum += timedSec;
        cogAcc[cogLevel].timeCount++;
      }

      cogAcc[cogLevel].total++;
      if (isCorrect) cogAcc[cogLevel].correct++;

      const rawTopicName = (q?.section || '').replace(/^Câu\s+\d+[\s:.-]*/i, '').trim() || `${normalizedSubject} Tổng Hợp`;
      const topicKey = `${normalizedSubject}::${rawTopicName.toLowerCase()}`;
      let acc = topicMap.get(topicKey);
      if (!acc) {
        acc = {
          subject: normalizedSubject,
          name: rawTopicName.length > 64 ? `${rawTopicName.slice(0, 61)}...` : rawTopicName,
          category: q?.type === 'essay' ? 'Tự luận' : q?.type === 'true_false' ? 'Đúng / Sai' : 'Trắc nghiệm',
          correct: 0,
          total: 0,
          timeSum: 0,
          timeCount: 0,
          cognitive: {
            nhan_biet: { correct: 0, total: 0 },
            thong_hieu: { correct: 0, total: 0 },
            van_dung: { correct: 0, total: 0 },
            van_dung_cao: { correct: 0, total: 0 },
          },
        };
        topicMap.set(topicKey, acc);
      }

      acc.total++;
      if (isCorrect) acc.correct++;
      if (timedSec > 0) {
        acc.timeSum += timedSec;
        acc.timeCount++;
      }
      acc.cognitive[cogLevel].total++;
      if (isCorrect) acc.cognitive[cogLevel].correct++;
    }
  }

  const cognitiveStats: CognitiveStat[] = (
    ['nhan_biet', 'thong_hieu', 'van_dung', 'van_dung_cao'] as CognitiveLevel[]
  ).map((level) => {
    const s = cogAcc[level];
    return {
      level,
      correct: s.correct,
      total: s.total,
      accuracyPercent: s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0,
      avgTimeSeconds: s.timeCount > 0 ? Math.round(s.timeSum / s.timeCount) : 0,
    };
  });

  const topics: KnowledgeTopic[] = Array.from(topicMap.entries())
    .map(([key, acc], idx) => {
      const masteryPercent = acc.total > 0 ? Math.round((acc.correct / acc.total) * 100) : 0;
      const avgTimeSeconds = acc.timeCount > 0 ? Math.round(acc.timeSum / acc.timeCount) : 0;
      const weaknessLevel = classifyWeakness(masteryPercent);
      return {
        id: `topic-${idx}-${key.replace(/[^a-z0-9]/gi, '_').slice(0, 32)}`,
        subject: acc.subject,
        name: acc.name,
        category: acc.category,
        masteryPercent,
        totalAttempted: acc.total,
        correctCount: acc.correct,
        weaknessLevel,
        avgTimeSeconds,
        cognitiveBreakdown: acc.cognitive,
        recommendedAction: buildRecommendation(weaknessLevel, acc.name, avgTimeSeconds),
      };
    })
    .sort((a, b) => a.masteryPercent - b.masteryPercent || b.totalAttempted - a.totalAttempted);

  const topUrgentTopics = topics
    .filter((t) => t.masteryPercent < 80)
    .slice(0, 3);

  return {
    hasRealData: totalQuestionsAttempted > 0,
    totalQuestionsAttempted,
    totalCorrect,
    overallAccuracy:
      totalQuestionsAttempted > 0 ? Math.round((totalCorrect / totalQuestionsAttempted) * 100) : 0,
    overallAvgTimeSeconds: totalTimeCount > 0 ? Math.round(totalTimeSum / totalTimeCount) : 0,
    cognitiveStats,
    topics,
    topUrgentTopics,
  };
}
