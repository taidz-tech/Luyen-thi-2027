export type UserRole = 'admin' | 'user';

export interface User {
  id: string;
  name: string;
  email: string;
  school: string;
  role: UserRole;
  isGuest?: boolean;
  password?: string;
  createdAt: number;
}

export type QuestionType = 'multiple_choice' | 'true_false' | 'short_answer' | 'essay';
export type QuestionDifficulty = 'easy' | 'medium' | 'hard' | 'very_hard';

export interface ExamSection {
  id: string;
  title: string;
  description?: string;
  questionCount?: number;
}

export interface BaseQuestionFields {
  id: string;
  points?: number;
  difficulty?: QuestionDifficulty;
  section?: string;
  sectionId?: string;
  imageUrl?: string;
  illustrationSvg?: string;
  explanation: string;
  // Shared reading passage & stimulus fields (English reading comprehension, V-ACT logic/data set)
  passageId?: string; // Group identifier for questions sharing the same stimulus
  passageInstruction?: string; // Prominent bold instruction (e.g. "Read the following passage and mark the letter A, B, C or D...")
  passageContent?: string; // Full stimulus reading text / article / table / experiment
  passageTitle?: string; // Optional title of the passage
  passageRange?: string; // e.g. "Câu 1 - Câu 8"
  passageImageUrl?: string; // Optional illustration image inside passage
  passageSvg?: string; // Optional SVG inside passage
  passageCitation?: string; // e.g. "(Adapted from www.nationalgeographic.com)"
}

export interface MultipleChoiceQuestion extends BaseQuestionFields {
  type: 'multiple_choice';
  prompt: string;
  options: string[];
  correctOptionIndex: number;
  points: number;
}

export interface TrueFalseSubItem {
  id: string;
  text: string;
  isCorrect: boolean;
  reason?: string;
}

export interface TrueFalseQuestion extends BaseQuestionFields {
  type: 'true_false';
  prompt: string;
  subQuestions: TrueFalseSubItem[];
  points: number;
}

export interface ShortAnswerQuestion extends BaseQuestionFields {
  type: 'short_answer';
  prompt: string;
  correctAnswer: string;
  acceptableAnswers?: string[];
  points: number;
}

export interface RubricStep {
  step: string;
  points: number;
}

export interface EssayQuestion extends BaseQuestionFields {
  type: 'essay';
  prompt: string;
  maxPoints: number;
  rubric: RubricStep[];
  sampleSolution?: string;
}

export type Question =
  | MultipleChoiceQuestion
  | TrueFalseQuestion
  | ShortAnswerQuestion
  | EssayQuestion;

export type ExamCategory = 'thptqg' | 'vact' | 'hsg' | 'practice_quiz';
export type ExamType = 'practice' | 'official';

export interface Exam {
  id: string;
  title: string;
  category: ExamCategory;
  subject: string;
  examType: ExamType;
  timeMinutes: number | null;
  description: string;
  totalPoints: number;
  totalQuestionsCount?: number;
  sections?: ExamSection[];
  questions: Question[];
  createdBy: string;
  createdAt: number;
  updatedAt?: number;
  scheduledStartTime?: number;
  resultsPublished?: boolean;
}

export interface TrueFalseUserAnswer {
  a?: boolean;
  b?: boolean;
  c?: boolean;
  d?: boolean;
}

export interface EssayUserAnswer {
  imageBase64?: string;
  typedText?: string;
  gradingStandard?: 'file_key' | 'bo_gddt_sgk';
  essayCategory?: 'lit_nlxh' | 'lit_nlvh' | 'lit_reading' | 'other_subject_flexible';
  nlvhGenre?: string;
  rubricBadge?: string;
  rubricUpdatedAt?: number;
  rubricSources?: Array<{ title?: string; url: string }>;
  strengths?: string[];
  improvements?: string[];
  aiGraded?: boolean;
  scoreAwarded?: number;
  feedback?: string;
  transcription?: string;
  stepScores?: { step: string; pointsAwarded: number; maxPoints: number; comment?: string }[];
  isGrading?: boolean;
}

export type StudentAnswerValue = number | TrueFalseUserAnswer | string | EssayUserAnswer;

export interface QuestionResultBreakdown {
  questionId: string;
  type: QuestionType;
  scoreAwarded: number;
  maxScore: number;
  isFullyCorrect: boolean;
  explanation: string;
  userAnswer: StudentAnswerValue;
  timeSpentSeconds?: number;
}

export interface ExamAttempt {
  id: string;
  examId: string;
  examTitle: string;
  examType: ExamType;
  category: ExamCategory;
  subject: string;
  userId: string;
  userName: string;
  userEmail: string;
  userSchool: string;
  score: number; // 10.0 scale for THPTQG, 1200 scale for V-ACT
  scaledScore?: number; // Alias for score
  maxScore: number; // 10.0 or 1200
  rawScore: number;
  maxPossibleScore: number;
  timeSpentSeconds: number;
  submittedAt: number;
  answers: Record<string, StudentAnswerValue>;
  breakdown: QuestionResultBreakdown[];
  officialLeaderboardUnlockAt?: number;
  hasEssay?: boolean;
  essayCount?: number;
  hasFullDetails?: boolean;
  questionTimings?: Record<string, number>;
  tabSwitchCount?: number;
  motivationalFeedback?: {
    tier: 'excellent' | 'good' | 'effort';
    title: string;
    message: string;
    quote: string;
  };
}

export interface ExamNotification {
  id: string;
  examId: string;
  examTitle: string;
  subject: string;
  category: ExamCategory;
  examType: ExamType;
  timeMinutes: number | null;
  scheduledTimeStr: string;
  recipientEmails: string[];
  recipientCount?: number;
  message?: string;
  sentAt: number;
  status: 'sent' | 'delivered';
}

export const STANDARD_SUBJECTS = [
  'Toán Học',
  'Ngữ Văn',
  'Tiếng Anh',
  'Vật Lý',
  'Hóa Học',
  'Sinh Học',
  'Lịch Sử',
  'Địa Lý',
  'Tin Học',
  'GDKT-PL',
  'Công Nghệ',
] as const;

export type StandardSubject = typeof STANDARD_SUBJECTS[number];

export type SrsRating = 'forgot' | 'hard' | 'good' | 'easy';

export type CognitiveLevel = 'nhan_biet' | 'thong_hieu' | 'van_dung' | 'van_dung_cao';

export interface ErrorNotebookItem {
  id: string;
  userId: string;
  examId: string;
  examTitle: string;
  subject: string;
  question: Question;
  userAnswer: StudentAnswerValue;
  correctAnswerText: string;
  trapsAnalysis?: string;
  addedAt: number;
  resolved?: boolean;
  // SM-2 Spaced Repetition System fields
  mastered?: boolean; // When reviewed & answered correctly, permanently skipped
  masteredAt?: number;
  nextReviewDate?: number; // epoch ms
  interval?: number; // days
  easeFactor?: number; // default 2.5
  repetitions?: number;
  lastReviewedAt?: number;
  lastRating?: SrsRating;
  cognitiveLevel?: CognitiveLevel;
  avgTimeSeconds?: number;
}

export interface KnowledgeTopic {
  id: string;
  subject: string;
  name: string;
  category: string;
  masteryPercent: number; // 0 - 100
  totalAttempted: number;
  correctCount: number;
  weaknessLevel: 'weak' | 'moderate' | 'strong';
  recommendedAction: string;
  avgTimeSeconds?: number;
  cognitiveBreakdown?: Record<CognitiveLevel, { correct: number; total: number }>;
}

export interface StudySessionRecord {
  id: string;
  userId: string;
  date: string; // YYYY-MM-DD (Vietnam time)
  preset: '25_5' | '50_10';
  focusMinutes: number;
  subject?: string;
  completed: boolean;
  startedAt: number;
  endedAt: number;
}

export interface DocumentPage {
  pageNumber: number;
  title?: string;
  chapter?: string;
  content: string; // Markdown or formatted text with formulas / figures
  notes?: string;
}

export interface StudyDocument {
  id: string;
  title: string;
  subject: string;
  category: 'ebook' | 'theory' | 'cheat_sheet' | 'handbook' | 'reference' | 'quick_formula';
  author: string;
  description: string;
  coverGradient?: string;
  coverImageUrl?: string;
  totalPages?: number;
  totalPageCount?: number;
  pages: DocumentPage[];
  uploadedBy?: string;
  uploadedAt?: number;
  createdAt?: number;
  updatedAt?: number;
  fileUrl?: string; // original file download if uploaded
  pdfDataUrl?: string; // Base64 or object URL of uploaded PDF for direct high-res rendering
  outline?: { title: string; pageNumber: number }[]; // PDF Bookmarks / Table of contents
  fileType?: 'pdf' | 'docx' | 'markdown' | 'text';
  fileSizeMb?: number;
  readCount?: number;
}

export interface DailyAttendanceRecord {
  id: string; // date_userId, e.g. 2027-04-15_user123
  date: string; // YYYY-MM-DD (Vietnam Time)
  dateStr?: string; // alias
  userId: string;
  userName: string;
  userEmail: string;
  userSchool?: string;
  attended: boolean;
  examsCompletedCount: number;
  completedExamsCount?: number;
  totalScoreAccumulated?: number;
  totalTimeSpentSeconds?: number;
  lastActiveAt?: number;
  lastActiveTimestamp?: number;
  examTitles?: string[];
}

export interface ExamScheduleItem {
  id: string;
  name: string;
  shortName: string;
  targetDateTime: string; // YYYY-MM-DDTHH:mm
  description: string;
  colorScheme: 'amber' | 'sky' | 'rose' | 'emerald' | 'purple';
  isActive: boolean;
}

export type AiProvider = 'gemini' | 'openai' | 'claude';
export type AiTier = 'hydrogen' | 'neon' | 'carbon' | 'argon';

export interface EnvConfig {
  AI_DEFAULT_PROVIDER?: AiProvider;
  AI_DEFAULT_TIER?: AiTier;
  GEMINI_USE_PAID_TIERS?: string;
  OPENAI_MODEL?: string;
  CLAUDE_MODEL?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  DATABASE_URL?: string;
  JWT_SECRET?: string;
  JWT_EXPIRES_IN?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  GEMINI_MODEL_FAST?: string;
  GEMINI_MODEL_REASONING?: string;
  GEMINI_MODEL_VISION?: string;
  GEMINI_MODEL_EMBEDDING?: string;
  OFFICIAL_EXAM_PUBLIC_DELAY?: string;
}


