import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Exam, Question, StudentAnswerValue, TrueFalseUserAnswer, EssayUserAnswer, User } from '../types';
import { StorageService } from '../services/storage';
import { getActivePassageForIndex } from '../utils/passageGroups';
import {
  countEssayWordsAndChars,
  getEssayWorkspaceProfile,
  isEssayAnswerProvided,
} from '../utils/examSubjectAndEssay';
import { MathText } from './MathText';
import { MathDiagram } from './MathDiagram';
import { 
  Clock, ArrowLeft, ArrowRight, Flag, CheckCircle2, XCircle, AlertTriangle, 
  Upload, Sparkles, Send, Brain, RefreshCw, Check, ShieldAlert, Infinity as InfinityIcon,
  Layers, BookOpen, ChevronDown, ChevronUp, Type, FileText, Lock, Flame, Zap, MessageSquare, Pin,
  Sun, Moon, ThumbsUp, ThumbsDown, PenLine, Camera
} from 'lucide-react';

interface ExamRoomProps {
  exam: Exam;
  currentUser: User;
  onExit: () => void;
  onSubmitExam: (answers: Record<string, StudentAnswerValue>, timeSpentSeconds: number) => void;
}

export const ExamRoom: React.FC<ExamRoomProps> = ({
  exam,
  currentUser,
  onExit,
  onSubmitExam,
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, StudentAnswerValue>>({});
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [selectedSectionId, setSelectedSectionId] = useState<string>('all');
  const [passageFontSize, setPassageFontSize] = useState<'sm' | 'base' | 'lg'>('base');
  const [passageHeightMode, setPassageHeightMode] = useState<'normal' | 'expanded' | 'collapsed'>('normal');
  const [paperMode, setPaperMode] = useState<'paper' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('vact_exam_paper_mode');
      return saved === 'dark' ? 'dark' : 'paper';
    } catch {
      return 'paper';
    }
  });
  const isPaper = paperMode === 'paper';
  const togglePaperMode = () => {
    setPaperMode((prev) => {
      const next = prev === 'paper' ? 'dark' : 'paper';
      try {
        localStorage.setItem('vact_exam_paper_mode', next);
      } catch {}
      return next;
    });
  };
  const passageScrollRef = useRef<HTMLDivElement | null>(null);
  const questionScrollRef = useRef<HTMLDivElement | null>(null);
  const prevPassageGroupIdRef = useRef<string | null>(null);

  const isUnlimited = !exam.timeMinutes || exam.timeMinutes <= 0;
  const isPractice = exam.examType === 'practice';
  const isVact = exam.category === 'vact';

  // If timed: countdown; if unlimited: elapsed countup
  const [secondsLeft, setSecondsLeft] = useState((exam.timeMinutes || 60) * 60);
  const [secondsElapsed, setSecondsElapsed] = useState(0);

  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [showExitModal, setShowExitModal] = useState(false);

  // Practice mode: toggle explanation view per question
  const [revealedExplanations, setRevealedExplanations] = useState<Record<string, boolean>>({});

  // Deep AI tutor explanation state
  const [aiTutorLoading, setAiTutorLoading] = useState(false);
  const [aiTutorRagCount, setAiTutorRagCount] = useState<number>(0);
  const [tutorRatings, setTutorRatings] = useState<Record<string, 'up' | 'down'>>({});
  const [essayInputTab, setEssayInputTab] = useState<Record<string, 'type' | 'photo'>>({});
  const [essayError, setEssayError] = useState<string | null>(null);
  const [aiTutorResponse, setAiTutorResponse] = useState<string | null>(null);

  // Check & Lock Question States (Yêu cầu: Không đưa đáp án giải ngay, có nút Check để chấm và khóa câu)
  const [checkedQuestions, setCheckedQuestions] = useState<Record<string, boolean>>({});
  const [answerSwitchCounts, setAnswerSwitchCounts] = useState<Record<string, number>>({});
  const [questionStartTime, setQuestionStartTime] = useState<number>(Date.now());

  // AI Exam Pressure Simulator (Phòng thi ảo áp lực thực chiến)
  const [isPressureMode, setIsPressureMode] = useState<boolean>(false);

  // Interactive Step-by-Step Explainer state
  const [stepExplainerQuery, setStepExplainerQuery] = useState<string>('');
  const [stepExplainerResponse, setStepExplainerResponse] = useState<string | null>(null);
  const [stepExplainerLoading, setStepExplainerLoading] = useState<boolean>(false);

  // Essay grading loading state
  const [essayGradingLoading, setEssayGradingLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currentQ: Question = exam.questions[currentIndex];
  const totalQuestions = exam.questions.length;

  const activePassage = useMemo(
    () => getActivePassageForIndex(exam.questions, currentIndex),
    [exam.questions, currentIndex]
  );

  // Timer effect
  useEffect(() => {
    const timer = setInterval(() => {
      if (isUnlimited) {
        setSecondsElapsed((prev) => prev + 1);
      } else {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            handleSubmit();
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [isUnlimited]);

  // Keep the top shared passage completely stationary when switching between questions in the SAME passage group!
  // Only scroll the bottom question pane back to top; reset passage scroll ONLY when moving to a DIFFERENT passage.
  useEffect(() => {
    const nextGroupId = activePassage?.group.groupId || null;
    const stayedInSamePassage = Boolean(nextGroupId && nextGroupId === prevPassageGroupIdRef.current);

    if (questionScrollRef.current) {
      questionScrollRef.current.scrollTop = 0;
    }

    if (!stayedInSamePassage) {
      if (passageScrollRef.current) {
        passageScrollRef.current.scrollTop = 0;
      }
      if (nextGroupId) {
        setPassageHeightMode((prev) => (prev === 'collapsed' ? 'normal' : prev));
      }
      if (prevPassageGroupIdRef.current !== null || currentIndex > 0) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      prevPassageGroupIdRef.current = nextGroupId;
    }

    setQuestionStartTime(Date.now());
    setStepExplainerResponse(null);
    setStepExplainerQuery('');
    setAiTutorResponse(null);
  }, [currentIndex, activePassage?.group.groupId]);

  const formatTimer = (totalSec: number) => {
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) {
      return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleToggleFlag = (qId: string) => {
    setFlagged((prev) => ({ ...prev, [qId]: !prev[qId] }));
  };

  // Multiple Choice Handler (Chỉ cho phép chọn nếu chưa Check & Khóa)
  const handleSelectOption = (qId: string, optIndex: number) => {
    if (checkedQuestions[qId]) return; // Đã bấm Check thì KHÔNG được sửa lại câu này nữa
    setAnswers((prev) => ({ ...prev, [qId]: optIndex }));
    setAnswerSwitchCounts((prev) => ({ ...prev, [qId]: (prev[qId] || 0) + 1 }));
  };

  // True/False Handler (Chỉ cho phép chọn nếu chưa Check & Khóa)
  const handleSelectTrueFalse = (qId: string, subId: string, val: boolean) => {
    if (checkedQuestions[qId]) return; // Đã khóa
    const currentAns = (answers[qId] as TrueFalseUserAnswer) || {};
    const updated: TrueFalseUserAnswer = { ...currentAns, [subId]: val };
    setAnswers((prev) => ({ ...prev, [qId]: updated }));
    setAnswerSwitchCounts((prev) => ({ ...prev, [qId]: (prev[qId] || 0) + 1 }));
  };

  // Short Answer Handler (Chỉ cho phép nhập nếu chưa Check & Khóa)
  const handleShortAnswerChange = (qId: string, rawVal: string) => {
    if (checkedQuestions[qId]) return; // Đã khóa
    let sanitized = rawVal.replace(/[^0-9\-\,\.]/g, '');
    if (sanitized.length > 4) sanitized = sanitized.slice(0, 4);
    setAnswers((prev) => ({ ...prev, [qId]: sanitized }));
  };

  // Hàm bấm nút "Check": AI chấm luôn câu đó đúng hay sai, khóa câu đó không được làm lại nữa
  const handleCheckQuestion = (qId: string) => {
    const q = exam.questions.find((item) => item.id === qId);
    if (!q) return;

    // Khóa câu này lại và mở lời giải chi tiết
    setCheckedQuestions((prev) => ({ ...prev, [qId]: true }));
    setRevealedExplanations((prev) => ({ ...prev, [qId]: true }));

    // Đánh giá đúng sai
    const userAns = answers[qId];
    let isCorrect = false;
    let correctAnswerText = '';

    if (q.type === 'multiple_choice') {
      isCorrect = userAns === q.correctOptionIndex;
      correctAnswerText = q.options[q.correctOptionIndex] || '';
    } else if (q.type === 'true_false') {
      const tfAns = (userAns as TrueFalseUserAnswer) || {};
      const subItems = q.subQuestions || [];
      const correctSubCount = subItems.filter((sub) => {
        const val = (tfAns as any)[sub.id];
        return val === sub.isCorrect;
      }).length;
      isCorrect = correctSubCount === subItems.length;
      correctAnswerText = subItems.map((s) => `${s.id}: ${s.isCorrect ? 'Đúng' : 'Sai'}`).join(' | ');
    } else if (q.type === 'short_answer') {
      const sanitizedUser = String(userAns || '').trim().replace(',', '.');
      const sanitizedCorrect = String(q.correctAnswer || '').trim().replace(',', '.');
      isCorrect = sanitizedUser === sanitizedCorrect || (q.acceptableAnswers || []).some((a) => String(a).trim().replace(',', '.') === sanitizedUser);
      correctAnswerText = q.correctAnswer;
    }

    // Send non-blocking telemetry for Daily 2:00 AM Difficulty Calibration & Feedback Loop
    fetch('/api/ai/attempt-telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        results: [
          {
            questionId: q.id,
            examId: exam.id,
            subject: exam.subject,
            promptSnippet: (q.prompt || '').slice(0, 220),
            isCorrect,
            currentDifficulty: q.difficulty || 'medium',
          },
        ],
      }),
    }).catch(() => {});

    // Tự động lưu câu sai vào Smart Error Notebook
    if (!isCorrect && userAns !== undefined) {
      StorageService.saveErrorItems([
        {
          id: `err_${currentUser.id}_${q.id}_${Date.now()}`,
          userId: currentUser.id,
          examId: exam.id,
          examTitle: exam.title,
          subject: exam.subject,
          question: q,
          userAnswer: userAns,
          correctAnswerText,
          addedAt: Date.now(),
        },
      ]);
    }
  };

  // Report thumbs-up / thumbs-down feedback on Gia Sư AI responses for the 2:00 AM Golden Context loop
  const handleTutorFeedback = (key: string, rating: 'up' | 'down', explanationText: string) => {
    setTutorRatings((prev) => ({ ...prev, [key]: rating }));
    fetch('/api/ai/tutor-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        questionId: currentQ.id,
        examId: exam.id,
        subject: exam.subject,
        rating,
        questionPrompt: currentQ.prompt,
        previousExplanation: explanationText || currentQ.explanation,
      }),
    }).catch(() => {});
  };

  // Interactive Step-by-Step AI Explainer (Chat hỏi sâu từng bước với AI + RAG)
  const handleAskStepExplainer = async () => {
    if (!stepExplainerQuery.trim()) return;

    setStepExplainerLoading(true);
    try {
      const res = await fetch('/api/gemini/step-by-step-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: currentQ,
          questionId: currentQ.id,
          subject: exam.subject,
          currentStep: currentQ.explanation,
          userQuestion: stepExplainerQuery.trim(),
        }),
      });

      const data = await res.json();
      if (data.success && data.reply) {
        setStepExplainerResponse(data.reply);
        if (Array.isArray(data.ragSources)) {
          setAiTutorRagCount(data.ragSources.length);
        }
      }
    } catch (e) {
      console.error('Error in step explainer:', e);
    } finally {
      setStepExplainerLoading(false);
    }
  };

  // Essay handwritten photo upload & AI grading
  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>, qId: string) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = reader.result as string;
      const currentEssay = ((answers[qId] as EssayUserAnswer) || {});
      const updated: EssayUserAnswer = {
        ...currentEssay,
        imageBase64: base64,
        aiGraded: false,
      };
      setAnswers((prev) => ({ ...prev, [qId]: updated }));

      await gradeEssayWithAI(qId, {
        imageBase64: base64,
        mimeType: file.type,
        typedText: currentEssay.typedText,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleEssayTextChange = (qId: string, text: string) => {
    const prevEssay = (answers[qId] as EssayUserAnswer) || {};
    setAnswers((prev) => ({
      ...prev,
      [qId]: {
        ...prevEssay,
        typedText: text,
      },
    }));
  };

  const gradeEssayWithAI = async (
    qId: string,
    payload: { imageBase64?: string; mimeType?: string; typedText?: string }
  ) => {
    const q = exam.questions.find((item) => item.id === qId);
    if (!q || q.type !== 'essay') return;

    const cleanTyped = (payload.typedText || '').trim();
    if (!payload.imageBase64 && !cleanTyped) {
      setEssayError('Vui lòng gõ bài làm hoặc tải ảnh bài làm viết tay trước khi chấm điểm.');
      return;
    }

    setEssayError(null);
    setEssayGradingLoading(true);
    try {
      const res = await fetch('/api/gemini/grade-essay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: payload.imageBase64,
          mimeType: payload.mimeType || 'image/jpeg',
          typedAnswer: cleanTyped,
          questionId: q.id,
          questionPrompt: q.prompt,
          section: q.section,
          subject: exam.subject,
          examTitle: exam.title,
          sampleSolution: q.sampleSolution,
          explanation: q.explanation,
          rubric: q.rubric,
          maxPoints: q.maxPoints,
        }),
      });

      const data = await res.json();
      if (data.success && data.evaluation) {
        const evalResult = data.evaluation;
        setAnswers((prev) => {
          const prevEssay = ((prev[qId] as EssayUserAnswer) || {});
          return {
            ...prev,
            [qId]: {
              ...prevEssay,
              aiGraded: true,
              gradingStandard: evalResult.gradingStandard,
              essayCategory: evalResult.essayCategory,
              nlvhGenre: evalResult.nlvhGenre,
              rubricBadge: evalResult.rubricBadge,
              rubricUpdatedAt: evalResult.rubricUpdatedAt,
              rubricSources: evalResult.rubricSources,
              strengths: evalResult.strengths,
              improvements: evalResult.improvements,
              scoreAwarded: evalResult.scoreAwarded,
              feedback: evalResult.feedbackSummary,
              transcription: evalResult.transcribedText,
              stepScores: evalResult.stepScores,
            },
          };
        });
        if (isPractice) {
          setRevealedExplanations((prev) => ({ ...prev, [qId]: true }));
        }
      } else {
        setEssayError(data?.error || 'Không thể chấm bài tự luận lúc này.');
      }
    } catch (err) {
      console.error('Lỗi khi chấm bài tự luận với AI:', err);
      setEssayError('Lỗi kết nối khi chấm bài tự luận. Vui lòng thử lại.');
    } finally {
      setEssayGradingLoading(false);
    }
  };

  const handleAskAiTutor = async () => {
    setAiTutorLoading(true);
    setAiTutorResponse(null);
    setAiTutorRagCount(0);
    try {
      const res = await fetch('/api/gemini/explain-question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: currentQ,
          questionId: currentQ.id,
          studentAnswer: answers[currentQ.id],
          subject: exam.subject,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setAiTutorResponse(data.explanation);
        if (Array.isArray(data.ragSources)) {
          setAiTutorRagCount(data.ragSources.length);
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setAiTutorLoading(false);
    }
  };

  const isQuestionAnswered = (q: Question): boolean => {
    const val = answers[q.id];
    if (val === undefined || val === null || val === '') return false;
    if (q.type === 'true_false') {
      const obj = val as TrueFalseUserAnswer;
      return ['a', 'b', 'c', 'd'].some((k) => (obj as any)[k] !== undefined);
    }
    if (q.type === 'essay') {
      return isEssayAnswerProvided(val);
    }
    return true;
  };

  const answeredCount = exam.questions.filter(isQuestionAnswered).length;

  const handleSubmit = () => {
    setShowSubmitModal(false);
    const timeSpent = isUnlimited ? secondsElapsed : ((exam.timeMinutes || 60) * 60 - secondsLeft);

    // Auto-save all wrong answers to Error Notebook & report global attempt telemetry
    try {
      const grading = StorageService.gradeExam(exam, answers);
      const telemetryResults = grading.breakdown
        .filter((b) => answers[b.questionId] !== undefined)
        .map((b) => {
          const q = exam.questions.find((item) => item.id === b.questionId);
          return {
            questionId: b.questionId,
            examId: exam.id,
            subject: exam.subject,
            promptSnippet: (q?.prompt || '').slice(0, 220),
            isCorrect: b.isFullyCorrect,
            currentDifficulty: q?.difficulty || 'medium',
          };
        });
      if (telemetryResults.length > 0) {
        fetch('/api/ai/attempt-telemetry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ results: telemetryResults }),
        }).catch(() => {});
      }

      const wrongItems = grading.breakdown
        .filter((b) => !b.isFullyCorrect && answers[b.questionId] !== undefined)
        .map((b) => {
          const q = exam.questions.find((item) => item.id === b.questionId);
          return {
            id: `err_${currentUser.id}_${b.questionId}_${Date.now()}`,
            userId: currentUser.id,
            examId: exam.id,
            examTitle: exam.title,
            subject: exam.subject,
            question: q || (exam.questions[0] as any),
            userAnswer: answers[b.questionId],
            correctAnswerText: b.explanation?.slice(0, 100) || '',
            addedAt: Date.now(),
          };
        });

      if (wrongItems.length > 0) {
        StorageService.saveErrorItems(wrongItems);
      }
    } catch (e) {
      console.warn('Error saving error items on submit:', e);
    }

    onSubmitExam(answers, timeSpent);
  };

  const hasPassage = Boolean(activePassage);

  return (
    <div
      data-testid="exam-room-root"
      data-paper-mode={paperMode}
      className={`${
        hasPassage
          ? 'min-h-screen pb-16 lg:pb-0 lg:h-screen lg:overflow-hidden lg:flex lg:flex-col'
          : 'min-h-screen pb-16'
      } ${isPaper ? 'exam-paper-light text-slate-900' : ''}`}
    >
      {/* Top sticky test room status bar */}
      <div
        className={`sticky top-0 z-20 shrink-0 backdrop-blur-md border-b px-4 py-3 transition-colors ${
          isPaper
            ? 'bg-white/95 border-slate-300 shadow-sm text-slate-900'
            : 'bg-slate-950/90 border-slate-800 text-slate-100'
        }`}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setShowExitModal(true)}
            className={`flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              isPaper ? 'text-slate-600 hover:text-slate-950' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Thoát Phòng Thi</span>
          </button>

          {/* Exam Title & Subject badge */}
          <div className="hidden md:flex items-center gap-2 min-w-0">
            <span
              className={`text-xs px-2.5 py-0.5 rounded-full font-bold shrink-0 ${
                isPaper
                  ? 'bg-blue-900 text-white'
                  : 'bg-amber-500/10 text-amber-300 border border-amber-500/30'
              }`}
            >
              {exam.subject}
            </span>
            <span
              className={`text-sm font-bold truncate max-w-[300px] ${
                isPaper ? 'text-slate-900' : 'text-slate-200'
              }`}
            >
              {exam.title}
            </span>
            {isVact ? (
              <span
                className={`text-[10px] px-2 py-0.5 rounded-md font-bold shrink-0 ${
                  isPaper
                    ? 'bg-sky-100 text-sky-900 border border-sky-300'
                    : 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                }`}
              >
                Thang 1200 Điểm
              </span>
            ) : exam.category === 'hsg' ? (
              <span
                className={`text-[10px] px-2 py-0.5 rounded-md font-bold shrink-0 ${
                  isPaper
                    ? 'bg-rose-100 text-rose-900 border border-rose-300'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                }`}
              >
                Thang 20.0 Điểm HSG
              </span>
            ) : exam.category === 'practice_quiz' ? (
              <span
                className={`text-[10px] px-2 py-0.5 rounded-md font-bold shrink-0 ${
                  isPaper
                    ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                }`}
              >
                Thang 10 Điểm
              </span>
            ) : null}
          </div>

          {/* Timer & Controls */}
          <div className="flex items-center gap-2 sm:gap-2.5">
            {/* Real Exam Paper Mode vs Dark Mode Toggle */}
            <button
              type="button"
              onClick={togglePaperMode}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                isPaper
                  ? 'bg-amber-50 border-amber-400 text-amber-950 hover:bg-amber-100'
                  : 'bg-slate-900 border-slate-700 text-amber-300 hover:bg-slate-800'
              }`}
              title={isPaper ? 'Chuyển sang giao diện Nền Tối' : 'Chuyển sang giao diện Giấy Thi Thật (Sáng)'}
              aria-label={isPaper ? 'Chuyển sang giao diện nền tối' : 'Chuyển sang giao diện giấy thi thật'}
            >
              {isPaper ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-600" />
                  <span className="hidden sm:inline">Giấy Thi Thật</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Nền Tối</span>
                </>
              )}
            </button>

            {/* Pressure Simulator Mode Toggle */}
            <button
              type="button"
              onClick={() => setIsPressureMode(!isPressureMode)}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                isPressureMode
                  ? 'bg-gradient-to-r from-rose-500 to-amber-500 text-slate-950 shadow-lg shadow-rose-500/20 animate-pulse'
                  : isPaper
                  ? 'bg-slate-100 border border-slate-300 text-slate-700 hover:bg-slate-200'
                  : 'bg-slate-900 border border-slate-700 text-slate-300 hover:text-white'
              }`}
              title="Bật/Tắt mô phỏng áp lực phòng thi thật"
            >
              <Flame className={`w-3.5 h-3.5 ${isPaper && !isPressureMode ? 'text-rose-600' : 'text-rose-400'}`} />
              <span className="hidden md:inline">{isPressureMode ? 'Áp Lực Bật' : 'Áp Lực'}</span>
            </button>

            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border font-mono font-bold text-sm sm:text-base ${
                isUnlimited
                  ? isPaper
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                    : 'bg-slate-900 border-emerald-500/40 text-emerald-300'
                  : secondsLeft <= 300
                  ? isPaper
                    ? 'bg-rose-100 border-rose-500 text-rose-800 animate-pulse'
                    : 'bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse'
                  : isPaper
                  ? 'bg-blue-50 border-blue-300 text-blue-950'
                  : 'bg-slate-900 border-amber-500/30 text-amber-300'
              }`}
            >
              {isUnlimited ? (
                <>
                  <InfinityIcon className={`w-4 h-4 ${isPaper ? 'text-emerald-700' : 'text-emerald-400'}`} />
                  <span className={`text-xs font-sans hidden sm:inline ${isPaper ? 'text-emerald-800' : 'text-slate-400'}`}>
                    Thời gian:
                  </span>
                  <span>{formatTimer(secondsElapsed)}</span>
                </>
              ) : (
                <>
                  <Clock className={`w-4 h-4 ${isPaper ? 'text-blue-800' : 'text-amber-400'}`} />
                  <span>{formatTimer(secondsLeft)}</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowSubmitModal(true)}
              className={`px-4 py-1.5 rounded-xl font-bold text-xs sm:text-sm shadow-md transition-all flex items-center gap-1.5 cursor-pointer ${
                isPaper
                  ? 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-emerald-700/20'
                  : 'bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-slate-950 shadow-emerald-500/20'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Nộp Bài</span>
            </button>
          </div>
        </div>
      </div>

      {/* Pressure Mode Active Status Banner */}
      {isPressureMode && (
        <div className="bg-gradient-to-r from-rose-950/70 via-slate-900 to-amber-950/70 border-b border-rose-500/30 px-4 py-2.5 animate-in slide-in-from-top-2">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-rose-400 flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 fill-current" />
                MÔ PHỎNG ÁP LỰC PHÒNG THI 2027:
              </span>
              <span className="text-slate-300">
                Nhịp độ: <strong>{answeredCount > 0 ? (secondsElapsed / answeredCount).toFixed(0) : '0'}s/câu</strong> (Chuẩn: 90s/câu)
              </span>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-slate-400">Tâm lý:</span>
              {(answerSwitchCounts[currentQ.id] || 0) > 1 ? (
                <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold flex items-center gap-1 animate-pulse">
                  <AlertTriangle className="w-3 h-3 text-amber-400" />
                  Đang phân vân đổi đáp án - Hít sâu 3 giây!
                </span>
              ) : (Date.now() - questionStartTime) < 5000 ? (
                <span className="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 border border-sky-500/40 font-bold flex items-center gap-1">
                  <Zap className="w-3 h-3" />
                  Tốc độ cao - Cảnh giác bẫy đề thi!
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  Bình tĩnh & Phong độ vững vàng
                </span>
              )}

              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-950 text-amber-300 border border-slate-700 font-mono">
                Band dự đoán: {isVact ? '960 - 1120đ' : exam.category === 'hsg' ? '16.5 - 18.5đ' : '8.5 - 9.2đ'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* MAIN WORKSPACE: NON-OVERLAPPING TOP-OVER-BOTTOM SHARED PASSAGE + QUESTION BELOW (9 cols) & NAVIGATOR SIDEBAR (3 cols) */}
      <div
        className={`max-w-7xl w-full mx-auto px-4 pt-4 grid grid-cols-1 lg:grid-cols-12 gap-5 ${
          hasPassage ? 'pb-4 lg:flex-1 lg:min-h-0 lg:items-stretch' : 'pb-12 items-start'
        }`}
      >
        <div
          className={`lg:col-span-9 min-w-0 ${
            hasPassage
              ? 'flex flex-col gap-4 lg:h-full lg:min-h-0'
              : 'space-y-5'
          }`}
        >
          {/* STATIONARY TOP SHARED PASSAGE / STIMULUS PANEL (Pinned on TOP, never overlaps the question below) */}
          {activePassage && (
            <section
              data-testid="sticky-top-passage"
              data-passage-group-id={activePassage.group.groupId}
              className={`relative z-10 shrink-0 rounded-2xl overflow-hidden flex flex-col border-2 transition-colors ${
                isPaper
                  ? 'bg-white border-blue-900/25 shadow-md'
                  : 'bg-slate-900/95 backdrop-blur-xl border-amber-500/40 rounded-3xl shadow-2xl'
              }`}
            >
              {/* Fixed Passage Header + Linked Question Pills */}
              <div
                className={`px-5 py-3 border-b space-y-2.5 ${
                  isPaper
                    ? 'bg-slate-50 border-slate-200'
                    : 'bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`p-2 rounded-xl border shrink-0 ${
                        isPaper
                          ? 'bg-blue-900/10 text-blue-900 border-blue-900/20'
                          : 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                      }`}
                    >
                      <Pin className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3
                          className={`text-xs sm:text-sm font-extrabold uppercase tracking-wider truncate ${
                            isPaper ? 'text-blue-950' : 'text-amber-300'
                          }`}
                        >
                          {activePassage.group.title}
                        </h3>
                        <span
                          className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md border ${
                            isPaper
                              ? 'bg-blue-50 text-blue-900 border-blue-200'
                              : 'bg-amber-500/20 text-amber-300 border-amber-500/35'
                          }`}
                        >
                          {activePassage.group.rangeLabel}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                            isPaper
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          }`}
                        >
                          Câu {activePassage.positionInGroup}/{activePassage.totalInGroup} của nội dung này
                        </span>
                      </div>
                      <p className={`text-[11px] mt-0.5 ${isPaper ? 'text-slate-600' : 'text-slate-400'}`}>
                        Nội dung phía trên giữ nguyên cố định cho đến khi làm hết {activePassage.group.rangeLabel}
                      </p>
                    </div>
                  </div>

                  {/* Font size + Height Controls */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <div
                      className={`flex items-center gap-0.5 p-1 rounded-xl border ${
                        isPaper ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-800'
                      }`}
                    >
                      <span className={`text-[10px] px-1 font-semibold hidden sm:inline-flex items-center gap-0.5 ${isPaper ? 'text-slate-500' : 'text-slate-400'}`}>
                        <Type className="w-3 h-3" />
                      </span>
                      {(['sm', 'base', 'lg'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setPassageFontSize(sz)}
                          className={`px-2 py-0.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                            passageFontSize === sz
                              ? isPaper
                                ? 'bg-blue-900 text-white shadow-sm'
                                : 'bg-amber-500 text-slate-950 shadow'
                              : isPaper
                              ? 'text-slate-600 hover:text-slate-950'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {sz === 'sm' ? 'A-' : sz === 'base' ? 'A' : 'A+'}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setPassageHeightMode((m) =>
                          m === 'normal' ? 'expanded' : m === 'expanded' ? 'collapsed' : 'normal'
                        )
                      }
                      className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                        isPaper
                          ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-800'
                          : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                      }`}
                      title="Thay đổi chiều cao khung nội dung"
                    >
                      {passageHeightMode === 'collapsed' ? (
                        <>
                          <ChevronDown className={`w-3.5 h-3.5 ${isPaper ? 'text-blue-800' : 'text-amber-400'}`} />
                          <span>Mở Nội Dung</span>
                        </>
                      ) : passageHeightMode === 'expanded' ? (
                        <>
                          <ChevronUp className={`w-3.5 h-3.5 ${isPaper ? 'text-blue-800' : 'text-amber-400'}`} />
                          <span>Thu Gọn</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className={`w-3.5 h-3.5 ${isPaper ? 'text-blue-800' : 'text-amber-400'}`} />
                          <span>Mở Rộng</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Linked Question Quick-Jump Row (staying within this passage) */}
                {activePassage.totalInGroup > 1 && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    <span className={`text-[11px] font-semibold mr-1 ${isPaper ? 'text-slate-600' : 'text-slate-400'}`}>
                      Các câu hỏi thuộc bài này:
                    </span>
                    {activePassage.group.questionIndices.map((qIdx) => {
                      const qObj = exam.questions[qIdx];
                      const isCur = qIdx === currentIndex;
                      const isAns = qObj ? isQuestionAnswered(qObj) : false;
                      return (
                        <button
                          key={qObj?.id || qIdx}
                          type="button"
                          onClick={() => setCurrentIndex(qIdx)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                            isCur
                              ? isPaper
                                ? 'bg-blue-900 text-white border-blue-900 shadow-sm'
                                : 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                              : isAns
                              ? isPaper
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-400 hover:bg-emerald-100'
                                : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                              : isPaper
                              ? 'bg-white text-slate-700 border-slate-300 hover:border-blue-400'
                              : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:border-amber-500/50'
                          }`}
                        >
                          Câu {qIdx + 1}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Scrollable Stationary Passage Body (preserves scrollTop across questions in the same group) */}
              {passageHeightMode !== 'collapsed' && (
                <div
                  ref={passageScrollRef}
                  data-testid="sticky-top-passage-body"
                  className={`p-4 sm:p-5 overflow-y-auto space-y-3.5 transition-[max-height] duration-200 ${
                    passageHeightMode === 'expanded' ? 'max-h-[48vh]' : 'max-h-[32vh]'
                  }`}
                >
                  {/* Distinct Bold Instruction Card */}
                  <div
                    className={`p-3 rounded-xl border ${
                      isPaper
                        ? 'bg-amber-50/90 border-amber-300 text-slate-900'
                        : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                    }`}
                  >
                    <div
                      className={`flex items-center gap-1.5 text-[10px] uppercase font-mono font-extrabold tracking-wider mb-1 ${
                        isPaper ? 'text-amber-900' : 'text-amber-400'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Yêu Cầu Chung ({activePassage.group.rangeLabel})</span>
                    </div>
                    <div className="text-xs sm:text-sm font-bold leading-relaxed">
                      <MathText content={activePassage.group.instruction} />
                    </div>
                  </div>

                  {/* Optional Illustration / Chart / Data Figure */}
                  {(activePassage.group.imageUrl || activePassage.group.svg) && (
                    <div className="p-2.5 rounded-xl bg-white border border-slate-300 shadow-inner flex justify-center items-center overflow-hidden">
                      {activePassage.group.imageUrl && (
                        <img
                          src={activePassage.group.imageUrl}
                          alt="Hình minh họa bài đọc"
                          className="max-h-44 object-contain"
                        />
                      )}
                      {activePassage.group.svg && !activePassage.group.imageUrl && (
                        <MathDiagram svgContent={activePassage.group.svg} title="Hình minh họa dữ kiện chung" />
                      )}
                    </div>
                  )}

                  {/* Passage Text */}
                  <div
                    className={`leading-relaxed sm:leading-loose font-normal ${
                      isPaper ? 'text-slate-900' : 'text-slate-100 tracking-wide'
                    } ${
                      passageFontSize === 'lg'
                        ? 'text-base sm:text-lg space-y-3.5'
                        : passageFontSize === 'sm'
                        ? 'text-xs space-y-2'
                        : 'text-sm sm:text-[15px] space-y-3'
                    }`}
                  >
                    <MathText content={activePassage.group.content} />
                  </div>

                  {activePassage.group.citation && (
                    <div
                      className={`text-right text-xs italic pt-2 border-t ${
                        isPaper ? 'text-slate-600 border-slate-200' : 'text-slate-400 border-slate-800'
                      }`}
                    >
                      {activePassage.group.citation}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* BOTTOM ACTIVE QUESTION CARD (Independently scrollable below the stationary top passage) */}
          <div
            ref={questionScrollRef}
            data-testid="active-question-card"
            className={`p-5 sm:p-7 relative transition-colors ${
              isPaper
                ? 'bg-white border border-slate-300 rounded-2xl shadow-md text-slate-900'
                : 'bg-slate-900/90 backdrop-blur-xl border border-slate-800 rounded-3xl shadow-xl'
            } ${hasPassage ? 'flex-1 min-h-0 overflow-y-auto' : 'overflow-hidden'}`}
          >
            {/* Official Exam Paper Masthead Strip (authentic real-exam feel in paper mode) */}
            {isPaper && (
              <div className="mb-4 pb-2.5 border-b border-dashed border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <div className="flex items-center gap-2 font-bold uppercase tracking-wide text-blue-950">
                  <span>{isVact ? 'ĐỀ THI ĐÁNH GIÁ NĂNG LỰC V-ACT' : exam.category === 'hsg' ? 'ĐỀ THI CHỌN HỌC SINH GIỎI' : 'ĐỀ THI CHUẨN BỘ GD&ĐT'}</span>
                  <span className="text-slate-400">•</span>
                  <span className="font-mono text-slate-700">Môn: {exam.subject}</span>
                </div>
                <div className="font-mono text-slate-500">
                  Thí sinh: <strong className="text-slate-800">{currentUser.name}</strong>
                </div>
              </div>
            )}

            {/* Top row: Question Index, Type badge, Flag button */}
            <div
              className={`flex items-center justify-between pb-4 border-b ${
                isPaper ? 'border-slate-200' : 'border-slate-800'
              }`}
            >
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                <span
                  className={`px-3 py-1 rounded-xl font-extrabold text-sm shadow-sm ${
                    isPaper ? 'bg-blue-900 text-white' : 'bg-amber-500 text-slate-950'
                  }`}
                >
                  Câu {currentIndex + 1}
                </span>
                <span className={`text-xs font-medium ${isPaper ? 'text-slate-600' : 'text-slate-400'}`}>
                  / {totalQuestions} câu
                </span>

                <span
                  className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold border ${
                    isPaper
                      ? 'bg-slate-100 text-slate-700 border-slate-300'
                      : 'bg-slate-800 text-slate-300 border-slate-700'
                  }`}
                >
                  {currentQ.type === 'multiple_choice' && (isVact ? `Trắc nghiệm (${currentQ.points} điểm)` : 'Trắc nghiệm 4 lựa chọn (0.25đ)')}
                  {currentQ.type === 'true_false' && (isVact ? `Đúng / Sai (${currentQ.points} điểm)` : 'Đúng / Sai 4 ý (1.0đ)')}
                  {currentQ.type === 'short_answer' && (isVact ? `Trả lời ngắn (${currentQ.points} điểm)` : 'Trả lời ngắn (Tối đa 4 ký tự)')}
                  {currentQ.type === 'essay' && `Tự luận viết tay (${currentQ.maxPoints}đ - AI Chấm)`}
                </span>

                {isVact && currentQ.difficulty && (
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-md font-bold uppercase border ${
                      currentQ.difficulty === 'very_hard'
                        ? isPaper
                          ? 'bg-rose-50 text-rose-800 border-rose-300'
                          : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                        : currentQ.difficulty === 'hard'
                        ? isPaper
                          ? 'bg-amber-50 text-amber-900 border-amber-300'
                          : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                        : isPaper
                        ? 'bg-sky-50 text-sky-900 border-sky-300'
                        : 'bg-sky-500/20 text-sky-300 border-sky-500/30'
                    }`}
                  >
                    {currentQ.difficulty === 'very_hard' ? 'Vận dụng cao' :
                     currentQ.difficulty === 'hard' ? 'Vận dụng' : 'Thông hiểu / Nhận biết'}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleToggleFlag(currentQ.id)}
                className={`p-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  flagged[currentQ.id]
                    ? isPaper
                      ? 'bg-purple-100 text-purple-900 border border-purple-400 shadow-sm'
                      : 'bg-purple-500/20 text-purple-300 border border-purple-500/40 shadow-sm'
                    : isPaper
                    ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
                title="Đánh dấu câu hỏi để xem lại sau"
              >
                <Flag className="w-4 h-4 fill-current" />
                <span className="hidden sm:inline">
                  {flagged[currentQ.id] ? 'Đã Đánh Dấu' : 'Đánh Dấu'}
                </span>
              </button>
            </div>

            {/* Dynamic Section Header */}
            {currentQ.section && (
              <div
                className={`mt-4 mb-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border text-xs font-bold uppercase tracking-wider ${
                  isPaper
                    ? 'bg-blue-50 border-blue-200 text-blue-950'
                    : 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                }`}
              >
                <Layers className={`w-3.5 h-3.5 ${isPaper ? 'text-blue-800' : 'text-amber-400'}`} />
                <span>{currentQ.section}</span>
              </div>
            )}

            {/* Question Prompt & Diagram */}
            {(() => {
              let pText = currentQ.prompt || '';
              let svg = currentQ.illustrationSvg || '';
              const svgMatch = pText.match(/<svg[\s\S]*?<\/svg>/i);
              if (svgMatch) {
                if (!svg) svg = svgMatch[0];
                pText = pText.replace(/<svg[\s\S]*?<\/svg>/gi, '').trim();
              }
              return (
                <div className="my-5 space-y-4">
                  <div
                    className={`text-base sm:text-lg font-medium leading-relaxed ${
                      isPaper ? 'text-slate-950' : 'text-slate-100'
                    }`}
                  >
                    <MathText content={pText} />
                  </div>

                  {(svg || currentQ.imageUrl) && (
                    <MathDiagram
                      svgContent={svg}
                      imageUrl={currentQ.imageUrl}
                      title="Hình vẽ minh họa đề thi"
                    />
                  )}
                </div>
              );
            })()}

            {/* Answer Interaction Area */}
            {/* Answer Interaction Area */}
            {(() => {
              const isLocked = Boolean(checkedQuestions[currentQ.id]);

              return (
                <div className="space-y-5 pt-2">
                  {/* Type 1: Multiple Choice */}
                  {currentQ.type === 'multiple_choice' && (
                    <div className="grid grid-cols-1 gap-3">
                      {(currentQ.options || []).map((opt, optIdx) => {
                        const isSelected = answers[currentQ.id] === optIdx;
                        const isCorrectChoice = optIdx === currentQ.correctOptionIndex;
                        let cardStyle = isPaper
                          ? 'bg-white border-slate-300 text-slate-900 hover:border-blue-500 hover:bg-blue-50/40'
                          : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-950/90';

                        if (isLocked) {
                          if (isCorrectChoice) {
                            cardStyle = isPaper
                              ? 'bg-emerald-50 border-emerald-600 text-emerald-950 font-semibold shadow-sm'
                              : 'bg-emerald-950/50 border-emerald-500/80 text-emerald-200 font-semibold shadow-md shadow-emerald-500/10';
                          } else if (isSelected) {
                            cardStyle = isPaper
                              ? 'bg-rose-50 border-rose-500 text-rose-950'
                              : 'bg-rose-950/50 border-rose-500/80 text-rose-200';
                          } else {
                            cardStyle = isPaper
                              ? 'bg-slate-50 border-slate-200 text-slate-400 opacity-70'
                              : 'bg-slate-950/30 border-slate-900 text-slate-500 opacity-60';
                          }
                        } else if (isSelected) {
                          cardStyle = isPaper
                            ? 'bg-blue-50 border-blue-700 text-blue-950 ring-2 ring-blue-600/20 font-medium shadow-sm'
                            : 'bg-amber-500/15 border-amber-400 text-amber-200 shadow-md shadow-amber-500/10';
                        }

                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={isLocked}
                            onClick={() => handleSelectOption(currentQ.id, optIdx)}
                            className={`w-full text-left p-4 rounded-xl border transition-all flex items-start gap-3 ${cardStyle} ${isLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                          >
                            <span
                              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                                isLocked && isCorrectChoice
                                  ? 'bg-emerald-600 text-white font-black'
                                  : isLocked && isSelected
                                  ? 'bg-rose-600 text-white font-black'
                                  : isSelected
                                  ? isPaper
                                    ? 'bg-blue-800 text-white'
                                    : 'bg-amber-400 text-slate-950'
                                  : isPaper
                                  ? 'bg-slate-100 text-slate-700 border border-slate-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {['A', 'B', 'C', 'D'][optIdx]}
                            </span>
                            <div className="flex-1 text-sm sm:text-base leading-relaxed flex items-center justify-between gap-2 flex-wrap">
                              <MathText content={opt} />
                              {isLocked && isCorrectChoice && (
                                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border flex items-center gap-1 shrink-0 ${
                                  isPaper
                                    ? 'text-emerald-800 bg-emerald-100 border-emerald-300'
                                    : 'text-emerald-400 bg-emerald-500/20 border-emerald-500/30'
                                }`}>
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Đáp án chính xác
                                </span>
                              )}
                              {isLocked && isSelected && !isCorrectChoice && (
                                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border flex items-center gap-1 shrink-0 ${
                                  isPaper
                                    ? 'text-rose-800 bg-rose-100 border-rose-300'
                                    : 'text-rose-400 bg-rose-500/20 border-rose-500/30'
                                }`}>
                                  <XCircle className="w-3.5 h-3.5" /> Bạn đã chọn câu này
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Type 2: True / False */}
                  {currentQ.type === 'true_false' && (
                    <div className="space-y-3">
                      <div
                        className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                          isPaper
                            ? 'bg-amber-50 border-amber-300 text-amber-950'
                            : 'bg-slate-950/40 border-slate-800/80 text-amber-300'
                        }`}
                      >
                        <AlertTriangle className={`w-4 h-4 shrink-0 ${isPaper ? 'text-amber-700' : 'text-amber-400'}`} />
                        <span>
                          Quy tắc trừ điểm chuẩn: Đúng trọn vẹn: 100% điểm câu | Sai 1 ý: trừ 50% | Sai 2 ý: trừ 75% | Sai 3 ý: trừ 90% | Sai cả 4 ý: 0đ.
                        </span>
                      </div>

                      <div
                        className={`divide-y rounded-2xl overflow-hidden border ${
                          isPaper
                            ? 'divide-slate-200 border-slate-300 bg-white'
                            : 'divide-slate-800/80 border-slate-800 bg-slate-950/60'
                        }`}
                      >
                        {(currentQ.subQuestions || []).map((sub, sIdx) => {
                          const currentSubAnswers = (answers[currentQ.id] as TrueFalseUserAnswer) || {};
                          const subKey = sub.id || ['a', 'b', 'c', 'd'][sIdx];
                          const selectedVal = (currentSubAnswers as any)[subKey] ?? (currentSubAnswers as any)[sub.id];
                          const displayLetter = (sub.id?.replace(/^q\d+_?/i, '') || ['a', 'b', 'c', 'd'][sIdx]).toLowerCase();
                          const subText = sub.text || (sub as any).statement || (sub as any).content || (sub as any).prompt || '';

                          return (
                            <div
                              key={subKey}
                              className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                                isPaper ? 'hover:bg-slate-50' : 'hover:bg-slate-900/40'
                              }`}
                            >
                              <div className="flex items-start gap-3 flex-1">
                                <span
                                  className={`w-7 h-7 rounded-lg border text-xs font-mono font-extrabold flex items-center justify-center shrink-0 mt-0.5 ${
                                    isPaper
                                      ? 'bg-blue-50 text-blue-900 border-blue-300'
                                      : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                  }`}
                                >
                                  {displayLetter})
                                </span>
                                <div
                                  className={`text-sm sm:text-base leading-relaxed font-normal ${
                                    isPaper ? 'text-slate-900' : 'text-slate-100'
                                  }`}
                                >
                                  <MathText content={subText || `Mệnh đề ${displayLetter})`} />
                                </div>
                              </div>

                              <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                                <button
                                  type="button"
                                  disabled={isLocked}
                                  onClick={() => handleSelectTrueFalse(currentQ.id, subKey, true)}
                                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                                    selectedVal === true
                                      ? isPaper
                                        ? 'bg-emerald-600 border-emerald-700 text-white shadow-sm'
                                        : 'bg-emerald-500/20 border-emerald-400 text-emerald-300 shadow-sm'
                                      : isPaper
                                      ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                                  } ${isLocked ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'}`}
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Đúng
                                </button>
                                <button
                                  type="button"
                                  disabled={isLocked}
                                  onClick={() => handleSelectTrueFalse(currentQ.id, subKey, false)}
                                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                                    selectedVal === false
                                      ? isPaper
                                        ? 'bg-rose-600 border-rose-700 text-white shadow-sm'
                                        : 'bg-rose-500/20 border-rose-400 text-rose-300 shadow-sm'
                                      : isPaper
                                      ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                                  } ${isLocked ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'}`}
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  Sai
                                </button>
                                {isLocked && (
                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                    sub.isCorrect
                                      ? isPaper ? 'bg-emerald-100 text-emerald-900' : 'bg-emerald-500/20 text-emerald-300'
                                      : isPaper ? 'bg-rose-100 text-rose-900' : 'bg-rose-500/20 text-rose-300'
                                  }`}>
                                    (Chuẩn: {sub.isCorrect ? 'Đúng' : 'Sai'})
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Type 3: Short Answer */}
                  {currentQ.type === 'short_answer' && (
                    <div
                      className={`p-6 rounded-2xl border space-y-4 ${
                        isPaper ? 'bg-slate-50 border-slate-300' : 'bg-slate-950/60 border-slate-800'
                      }`}
                    >
                      <div>
                        <label
                          className={`block text-xs font-semibold mb-2 ${
                            isPaper ? 'text-slate-700' : 'text-slate-400'
                          }`}
                        >
                          Nhập đáp án số (Tối đa 4 ký tự, có thể có dấu âm '-' hoặc dấu phẩy ','):
                        </label>
                        <div className="flex items-center gap-3 max-w-sm">
                          <input
                            type="text"
                            maxLength={4}
                            disabled={isLocked}
                            value={(answers[currentQ.id] as string) || ''}
                            onChange={(e) => handleShortAnswerChange(currentQ.id, e.target.value)}
                            placeholder="Ví dụ: 62 hoặc -2.5"
                            className={`w-48 px-4 py-3 rounded-xl border font-mono text-xl font-bold tracking-widest text-center focus:outline-none ${
                              isPaper
                                ? isLocked
                                  ? 'bg-slate-100 border-slate-300 text-slate-600 cursor-not-allowed'
                                  : 'bg-white border-slate-400 text-blue-950 focus:border-blue-700'
                                : isLocked
                                ? 'bg-slate-900 border-slate-800 text-amber-300 opacity-80 cursor-not-allowed'
                                : 'bg-slate-900 border-slate-700 text-amber-300 focus:border-amber-400'
                            }`}
                          />
                          <span className={`text-xs font-mono ${isPaper ? 'text-slate-600' : 'text-slate-500'}`}>
                            {((answers[currentQ.id] as string) || '').length}/4 ký tự
                          </span>
                        </div>
                        {isLocked && (
                          <div className={`mt-3 text-xs font-bold flex items-center gap-1.5 ${isPaper ? 'text-emerald-800' : 'text-emerald-400'}`}>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Đáp án chuẩn: <strong>{currentQ.correctAnswer}</strong></span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Type 4: Essay — Ngữ Văn ("Làm văn") & Non-STEM large split typed workspace; STEM calculation photo-first */}
                  {currentQ.type === 'essay' && (() => {
                    const profile = getEssayWorkspaceProfile(exam.subject, currentQ);
                    const essayVal = (answers[currentQ.id] as EssayUserAnswer) || {};
                    const activeEssayTab =
                      essayInputTab[currentQ.id] || (profile.prefersTypedEditor ? 'type' : 'photo');
                    const wordStats = countEssayWordsAndChars(essayVal.typedText || '');

                    return (
                      <div
                        className={`p-5 sm:p-6 rounded-2xl border space-y-5 ${
                          isPaper
                            ? 'bg-slate-50 border-slate-200 text-slate-900'
                            : 'bg-slate-950/60 border-slate-800 text-slate-100'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div>
                            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 mb-1.5">
                              {profile.badgeLabel}
                            </div>
                            <h4
                              className={`text-sm font-bold flex items-center gap-1.5 ${
                                isPaper ? 'text-slate-900' : 'text-amber-300'
                              }`}
                            >
                              <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                              {profile.editorTitle}
                            </h4>
                            <p className={`text-xs mt-1 ${isPaper ? 'text-slate-600' : 'text-slate-400'}`}>
                              {profile.editorHint}
                            </p>
                          </div>
                          <span
                            className={`text-xs font-bold px-3 py-1 rounded-xl border shrink-0 self-start ${
                              isPaper
                                ? 'bg-white border-slate-300 text-slate-800'
                                : 'bg-slate-800 border-slate-700 text-slate-200'
                            }`}
                          >
                            Điểm tối đa: {currentQ.maxPoints ?? currentQ.points ?? 2}đ
                          </span>
                        </div>

                        {/* Grading Standard & Rubric display */}
                        <div
                          className={`p-4 rounded-xl border text-xs space-y-2 ${
                            isPaper ? 'bg-white border-slate-200' : 'bg-slate-900/80 border-slate-800'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`font-semibold uppercase tracking-wider text-[11px] ${
                                isPaper ? 'text-slate-700' : 'text-slate-300'
                              }`}
                            >
                              Tiêu chí &amp; Barem chấm điểm:
                            </span>
                            <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-300">
                              {profile.gradingStandardLabel}
                            </span>
                          </div>
                          {(currentQ.rubric || []).map((r, rIdx) => (
                            <div
                              key={rIdx}
                              className={`flex items-center justify-between gap-2 ${
                                isPaper ? 'text-slate-600' : 'text-slate-400'
                              }`}
                            >
                              <span>• {r.step}</span>
                              <span className="font-bold text-amber-600 dark:text-amber-400 shrink-0">
                                +{r.points}đ
                              </span>
                            </div>
                          ))}
                        </div>

                        {/* Mode Switcher: Typed Editor vs Handwritten Photo */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setEssayInputTab((prev) => ({ ...prev, [currentQ.id]: 'type' }))}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                              activeEssayTab === 'type'
                                ? 'bg-amber-500 text-slate-950 border-amber-500 shadow'
                                : isPaper
                                ? 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                                : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                            }`}
                          >
                            <PenLine className="w-3.5 h-3.5" />
                            <span>Gõ Bài Làm Trực Tiếp</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEssayInputTab((prev) => ({ ...prev, [currentQ.id]: 'photo' }))}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                              activeEssayTab === 'photo'
                                ? 'bg-amber-500 text-slate-950 border-amber-500 shadow'
                                : isPaper
                                ? 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                                : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                            }`}
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>Tải Ảnh Chụp Viết Tay</span>
                          </button>
                        </div>

                        {essayError && (
                          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-200 text-xs">
                            {essayError}
                          </div>
                        )}

                        {/* Hidden file input shared by photo tab */}
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*"
                          onChange={(e) => handlePhotoUpload(e, currentQ.id)}
                          className="hidden"
                        />

                        {activeEssayTab === 'type' ? (
                          <div className="space-y-3">
                            {/* Large Typed Essay Workspace (top prompt stays visible right above!) */}
                            <label htmlFor={`essay-editor-${currentQ.id}`} className="sr-only">
                              Khung gõ bài tự luận
                            </label>
                            <textarea
                              id={`essay-editor-${currentQ.id}`}
                              value={essayVal.typedText || ''}
                              onChange={(e) => handleEssayTextChange(currentQ.id, e.target.value)}
                              disabled={isLocked}
                              placeholder={
                                profile.mode === 'ngu_van_lam_van'
                                  ? 'Bắt đầu viết bài văn / đoạn văn của bạn tại đây...\n\nGợi ý: Mở bài nêu vấn đề -> Thân bài triển khai từng luận điểm, lí lẽ và dẫn chứng -> Kết bài khẳng định ý nghĩa & liên hệ bản thân.'
                                  : 'Nhập câu trả lời tự luận của bạn thật chi tiết tại đây...'
                              }
                              className={`w-full ${
                                profile.prefersTypedEditor
                                  ? 'min-h-[340px] sm:min-h-[420px]'
                                  : 'min-h-[200px] sm:min-h-[240px]'
                              } p-4 sm:p-5 rounded-2xl border text-sm sm:text-base leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500 transition ${
                                isPaper
                                  ? 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
                                  : 'bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-500'
                              }`}
                            />
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className={`text-xs font-medium ${isPaper ? 'text-slate-600' : 'text-slate-400'}`}>
                                <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                                  {wordStats.words}
                                </span>{' '}
                                từ •{' '}
                                <span className="font-mono font-bold">{wordStats.chars}</span> ký tự
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  gradeEssayWithAI(currentQ.id, {
                                    typedText: essayVal.typedText,
                                    imageBase64: essayVal.imageBase64,
                                  })
                                }
                                disabled={essayGradingLoading || (!essayVal.typedText?.trim() && !essayVal.imageBase64)}
                                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs sm:text-sm flex items-center gap-2 shadow-md transition cursor-pointer disabled:opacity-50"
                              >
                                {essayGradingLoading ? (
                                  <RefreshCw className="w-4 h-4 animate-spin" />
                                ) : (
                                  <Brain className="w-4 h-4" />
                                )}
                                <span>{essayGradingLoading ? 'AI Đang Chấm Bài...' : 'Chấm Điểm Bằng AI Ngay'}</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {!essayVal.imageBase64 ? (
                              <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                disabled={essayGradingLoading}
                                className={`w-full py-10 border-2 border-dashed rounded-2xl flex flex-col items-center justify-center gap-2 transition-all cursor-pointer group ${
                                  isPaper
                                    ? 'border-slate-300 hover:border-amber-500 bg-white'
                                    : 'border-slate-700 hover:border-amber-400 hover:bg-slate-900/50'
                                }`}
                              >
                                <div className="p-3 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 group-hover:text-amber-500 transition-colors">
                                  <Upload className="w-6 h-6" />
                                </div>
                                <span className={`text-sm font-semibold ${isPaper ? 'text-slate-800' : 'text-slate-300'}`}>
                                  Nhấn để tải lên ảnh chụp bài làm viết tay (.jpg, .png)
                                </span>
                                <span className="text-xs text-slate-500">
                                  Hỗ trợ ảnh chụp từ điện thoại hoặc máy tính
                                </span>
                              </button>
                            ) : (
                              <div className="space-y-3">
                                <div className="relative rounded-2xl overflow-hidden border border-slate-300 dark:border-slate-700 max-h-72 flex items-center justify-center bg-black/10 dark:bg-black/40">
                                  <img
                                    src={essayVal.imageBase64}
                                    alt="Bài làm viết tay"
                                    className="max-h-72 object-contain"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    className="absolute bottom-3 right-3 px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-900 border border-slate-600 text-xs font-semibold text-slate-200 flex items-center gap-1.5 shadow cursor-pointer"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    Đổi Ảnh Khác
                                  </button>
                                </div>
                                {!essayVal.aiGraded && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      gradeEssayWithAI(currentQ.id, {
                                        imageBase64: essayVal.imageBase64,
                                        typedText: essayVal.typedText,
                                      })
                                    }
                                    disabled={essayGradingLoading}
                                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                  >
                                    <Brain className="w-4 h-4" />
                                    Chấm Điểm Bằng AI Ngay
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {essayGradingLoading && (
                          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-3 text-amber-700 dark:text-amber-300 text-xs sm:text-sm">
                            <RefreshCw className="w-5 h-5 animate-spin text-amber-500 shrink-0" />
                            <div>
                              <div className="font-bold">AI Giám Khảo đang chấm bài tự luận của bạn...</div>
                              <div className="text-xs opacity-80">
                                Đang đối chiếu với đáp án gốc hoặc barem chuẩn Bộ GD&amp;ĐT &amp; SGK mới.
                              </div>
                            </div>
                          </div>
                        )}

                        {!essayGradingLoading && essayVal.aiGraded && (
                          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/35 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                                  Đã Chấm Điểm
                                </span>
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/35">
                                  {essayVal.rubricBadge ||
                                    (essayVal.gradingStandard === 'file_key'
                                      ? 'Đối chiếu đáp án & barem gốc'
                                      : 'Chuẩn Bộ GD&ĐT & SGK mới')}
                                </span>
                                {essayVal.rubricUpdatedAt && (
                                  <span className={`text-[10px] ${isPaper ? 'text-slate-600' : 'text-slate-400'}`}>
                                    Cập nhật: {new Date(essayVal.rubricUpdatedAt).toLocaleDateString('vi-VN')}
                                  </span>
                                )}
                              </div>
                              <span className="px-3 py-1 rounded-xl bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 font-extrabold text-sm border border-emerald-500/40">
                                {essayVal.scoreAwarded} / {currentQ.maxPoints} Điểm
                              </span>
                            </div>
                            <p className={`text-xs sm:text-sm italic leading-relaxed ${isPaper ? 'text-slate-700' : 'text-slate-200'}`}>
                              "{essayVal.feedback}"
                            </p>
                            {Array.isArray(essayVal.stepScores) && essayVal.stepScores.length > 0 && (
                              <div className="space-y-1.5 pt-2 border-t border-emerald-500/20">
                                {essayVal.stepScores.map((ss, sIdx) => (
                                  <div key={sIdx} className="flex items-start justify-between gap-2 text-xs">
                                    <div>
                                      <span className="font-semibold">{ss.step}</span>
                                      {ss.comment && (
                                        <span className={`block text-[11px] ${isPaper ? 'text-slate-600' : 'text-slate-400'}`}>
                                          {ss.comment}
                                        </span>
                                      )}
                                    </div>
                                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                                      {ss.pointsAwarded}/{ss.maxPoints}đ
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {((essayVal.strengths && essayVal.strengths.length > 0) ||
                              (essayVal.improvements && essayVal.improvements.length > 0)) && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-emerald-500/20 text-xs">
                                {essayVal.strengths && essayVal.strengths.length > 0 && (
                                  <div className="rounded-xl p-2.5 bg-emerald-500/10 border border-emerald-500/25">
                                    <div className="font-bold text-emerald-700 dark:text-emerald-300 mb-1">Điểm mạnh</div>
                                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                                      {essayVal.strengths.map((s, i) => <li key={i}>{s}</li>)}
                                    </ul>
                                  </div>
                                )}
                                {essayVal.improvements && essayVal.improvements.length > 0 && (
                                  <div className="rounded-xl p-2.5 bg-amber-500/10 border border-amber-500/25">
                                    <div className="font-bold text-amber-800 dark:text-amber-300 mb-1">Góp ý cải thiện</div>
                                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                                      {essayVal.improvements.map((s, i) => <li key={i}>{s}</li>)}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            )}
                            {Array.isArray(essayVal.rubricSources) && essayVal.rubricSources.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2 text-[10px] pt-1 opacity-80">
                                <span className="font-semibold">Nguồn GD&ĐT:</span>
                                {essayVal.rubricSources.slice(0, 3).map((src, si) => (
                                  <a key={si} href={src.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-amber-500">
                                    {src.title || src.url}
                                  </a>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* NÚT CHECK & KHÓA CÂU HỎI (THEO YÊU CẦU ĐẶC BIỆT CỦA BẠN) */}
                  {!isLocked ? (
                    <div className="pt-4 border-t border-slate-800 space-y-2">
                      <button
                        onClick={() => handleCheckQuestion(currentQ.id)}
                        disabled={!isQuestionAnswered(currentQ)}
                        className={`w-full py-3.5 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-xl cursor-pointer ${
                          isQuestionAnswered(currentQ)
                            ? 'bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-slate-950 shadow-amber-500/20 animate-pulse'
                            : 'bg-slate-800/80 text-slate-500 border border-slate-700/60 cursor-not-allowed'
                        }`}
                      >
                        <CheckCircle2 className="w-5 h-5" />
                        <span>Kiểm Tra Câu Này (Check) & Khóa Đáp Án</span>
                      </button>
                      <p className="text-[11px] text-slate-400 text-center">
                        {isQuestionAnswered(currentQ)
                          ? '⚡ Bấm để AI chấm điểm ngay và xem lời giải chi tiết. Sau khi Check, câu này sẽ bị khóa và không thể sửa lại trong lần thi này.'
                          : 'Bạn có thể thoải mái sửa đổi đáp án. Hãy chọn hoặc nhập đáp án trước khi bấm Kiểm tra.'}
                      </p>
                    </div>
                  ) : (
                    <div className="pt-4 border-t border-slate-800 space-y-3">
                      <div className="p-4 rounded-2xl bg-slate-950/90 border border-amber-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400">
                            <Lock className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-xs font-bold text-white flex items-center gap-2">
                              <span>Đã Kiểm Tra (Check) & Khóa Câu Hỏi</span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                                Không thể đổi đáp án
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400">
                              Câu hỏi đã được ghi nhận. Hãy nghiên cứu kỹ lời giải bên dưới hoặc chuyển câu kế tiếp.
                            </p>
                          </div>
                        </div>

                        {currentIndex + 1 < totalQuestions ? (
                          <button
                            onClick={() => setCurrentIndex((prev) => prev + 1)}
                            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-md shadow-amber-500/20 cursor-pointer shrink-0"
                          >
                            <span>Câu Kế Tiếp</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            onClick={() => setShowSubmitModal(true)}
                            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-500/20 cursor-pointer shrink-0"
                          >
                            <span>Hoàn Thành & Nộp Bài</span>
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* LỜI GIẢI CHI TIẾT & GIA SƯ AI GIẢI THÍCH TỪNG BƯỚC */}
                  {revealedExplanations[currentQ.id] && (
                    <div className="mt-6 p-5 sm:p-6 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-4 animate-in fade-in">
                      <div className="flex items-center justify-between border-b border-amber-500/20 pb-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-amber-400">
                          <Sparkles className="w-4 h-4" />
                          Lời Giải Chi Tiết & Phân Tích Cạm Bẫy Đề Thi:
                        </div>
                        <button
                          onClick={handleAskAiTutor}
                          disabled={aiTutorLoading}
                          className="px-3 py-1 rounded-lg bg-purple-500/20 text-purple-300 hover:bg-purple-500/30 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Brain className="w-3.5 h-3.5" />
                          <span>{aiTutorLoading ? 'AI Đang Giải...' : 'Hỏi Sâu Gemini'}</span>
                        </button>
                      </div>

                      <div className="text-sm text-slate-200 leading-relaxed">
                        <MathText content={currentQ.explanation} />
                      </div>

                      {/* Interactive Step-by-Step Explainer */}
                      <div className="pt-3 border-t border-amber-500/20 space-y-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Gia Sư AI Giải Thích Chi Tiết Từng Bước (Interactive Step Explainer):</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={stepExplainerQuery}
                            onChange={(e) => setStepExplainerQuery(e.target.value)}
                            placeholder="Ví dụ: Tại sao ở bước 2 lại suy ra được bất đẳng thức này?"
                            className="flex-1 px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-400"
                            onKeyDown={(e) => e.key === 'Enter' && handleAskStepExplainer()}
                          />
                          <button
                            onClick={handleAskStepExplainer}
                            disabled={stepExplainerLoading || !stepExplainerQuery.trim()}
                            className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            {stepExplainerLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                            <span>Hỏi Ngay</span>
                          </button>
                        </div>

                        {stepExplainerResponse && (
                          <div className="p-4 rounded-xl bg-purple-950/40 border border-purple-500/40 text-xs text-slate-200 leading-relaxed mt-2 space-y-2.5 animate-in fade-in">
                            <MathText content={stepExplainerResponse} />
                            <div className="flex items-center justify-end gap-2 pt-2 border-t border-purple-500/20">
                              <span className="text-[11px] text-slate-400">Lời giải này có dễ hiểu không?</span>
                              <button
                                type="button"
                                onClick={() => handleTutorFeedback(`step_${currentQ.id}`, 'up', stepExplainerResponse)}
                                aria-label="Đánh giá lời giải dễ hiểu"
                                className={`px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border cursor-pointer transition ${
                                  tutorRatings[`step_${currentQ.id}`] === 'up'
                                    ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                                    : 'border-slate-700 text-slate-300 hover:border-emerald-400'
                                }`}
                              >
                                <ThumbsUp className="w-3 h-3" />
                                <span>Dễ hiểu</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTutorFeedback(`step_${currentQ.id}`, 'down', stepExplainerResponse)}
                                aria-label="Đánh giá lời giải chưa dễ hiểu"
                                className={`px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border cursor-pointer transition ${
                                  tutorRatings[`step_${currentQ.id}`] === 'down'
                                    ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                                    : 'border-slate-700 text-slate-300 hover:border-rose-400'
                                }`}
                              >
                                <ThumbsDown className="w-3 h-3" />
                                <span>Chưa dễ hiểu</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {aiTutorResponse && (
                    <div className="p-5 rounded-2xl bg-purple-500/10 border border-purple-500/30 space-y-3 animate-in fade-in">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold text-purple-400">
                          <Brain className="w-4 h-4" />
                          Trợ Lý AI Phân Tích Phương Pháp &amp; Mẹo Casio:
                        </div>
                        {aiTutorRagCount > 0 && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 border border-sky-500/30">
                            Đã tham khảo {aiTutorRagCount} nguồn RAG / Golden Context
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-slate-200 leading-relaxed">
                        <MathText content={aiTutorResponse} />
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-purple-500/20">
                        <span className="text-[11px] text-slate-400">
                          {tutorRatings[`tutor_${currentQ.id}`] === 'down'
                            ? 'Đã ghi nhận! AI sẽ viết lại lời giải Golden Context lúc 2:00 sáng.'
                            : 'Đánh giá giúp AI tự học tốt hơn:'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleTutorFeedback(`tutor_${currentQ.id}`, 'up', aiTutorResponse)}
                          aria-label="Đánh giá Gia Sư AI dễ hiểu"
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border cursor-pointer transition ${
                            tutorRatings[`tutor_${currentQ.id}`] === 'up'
                              ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                              : 'border-slate-700 text-slate-300 hover:border-emerald-400'
                          }`}
                        >
                          <ThumbsUp className="w-3 h-3" />
                          <span>Dễ hiểu</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTutorFeedback(`tutor_${currentQ.id}`, 'down', aiTutorResponse)}
                          aria-label="Đánh giá Gia Sư AI chưa dễ hiểu"
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border cursor-pointer transition ${
                            tutorRatings[`tutor_${currentQ.id}`] === 'down'
                              ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                              : 'border-slate-700 text-slate-300 hover:border-rose-400'
                          }`}
                        >
                          <ThumbsDown className="w-3 h-3" />
                          <span>Chưa dễ hiểu</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Pagination Next / Previous Buttons */}
            <div
              className={`mt-8 pt-6 border-t flex items-center justify-between gap-4 flex-wrap ${
                isPaper ? 'border-slate-200' : 'border-slate-800'
              }`}
            >
              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                disabled={currentIndex === 0}
                className={`px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold disabled:opacity-40 disabled:pointer-events-none transition-all flex items-center gap-2 cursor-pointer ${
                  isPaper
                    ? 'border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800'
                    : 'border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-200'
                }`}
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Câu Trước</span>
              </button>

              <span className={`text-xs font-medium hidden sm:inline ${isPaper ? 'text-slate-600' : 'text-slate-400'}`}>
                {activePassage
                  ? activePassage.isLastInGroup
                    ? `Đây là câu cuối của ${activePassage.group.rangeLabel}`
                    : `Đang làm câu ${activePassage.positionInGroup}/${activePassage.totalInGroup} • Giữ nguyên bài đọc phía trên`
                  : 'Sử dụng bảng mục lục bên phải để nhảy nhanh câu hỏi'}
              </span>

              {currentIndex < totalQuestions - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((prev) => Math.min(totalQuestions - 1, prev + 1))}
                  className={`px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all flex items-center gap-2 cursor-pointer shadow-md ${
                    activePassage && activePassage.isLastInGroup
                      ? 'bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white shadow-sky-500/20'
                      : isPaper
                      ? 'bg-blue-900 hover:bg-blue-800 text-white shadow-blue-900/20'
                      : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 shadow-amber-500/20'
                  }`}
                >
                  <span>
                    {activePassage
                      ? activePassage.isLastInGroup
                        ? 'Sang Nội Dung Mới'
                        : 'Câu Tiếp Theo (Giữ Bài Đọc)'
                      : 'Câu Tiếp Theo'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSubmitModal(true)}
                  className={`px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all flex items-center gap-2 cursor-pointer shadow-md ${
                    isPaper
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      : 'bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-slate-950 shadow-emerald-500/20'
                  }`}
                >
                  <span>Nộp Bài Hoàn Tất</span>
                  <Check className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Question Navigator / Palette Grid (3 cols sidebar on desktop) */}
        <div className={`lg:col-span-3 space-y-4 ${hasPassage ? 'lg:h-full lg:min-h-0 lg:overflow-y-auto' : ''}`}>
          <div
            className={`p-5 transition-colors ${
              isPaper
                ? 'bg-white border border-slate-300 rounded-2xl shadow-md text-slate-900'
                : 'bg-slate-900/90 backdrop-blur-xl border border-slate-800 rounded-3xl shadow-xl'
            } ${hasPassage ? '' : 'lg:sticky lg:top-[68px]'}`}
          >
            <div
              className={`flex items-center justify-between mb-4 pb-3 border-b ${
                isPaper ? 'border-slate-200' : 'border-slate-800'
              }`}
            >
              <h3 className={`text-sm font-bold ${isPaper ? 'text-blue-950' : 'text-slate-200'}`}>
                Mục Lục Câu Hỏi
              </h3>
              <span className={`text-xs font-mono font-bold ${isPaper ? 'text-blue-800' : 'text-amber-400'}`}>
                {answeredCount}/{totalQuestions}
              </span>
            </div>

            {/* Status Legend */}
            <div
              className={`grid grid-cols-2 gap-2 text-[10px] mb-4 pb-3 border-b ${
                isPaper ? 'text-slate-600 border-slate-200' : 'text-slate-400 border-slate-800'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <span>Đã làm</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-full ${isPaper ? 'bg-slate-300' : 'bg-slate-700'}`} />
                <span>Chưa làm</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-500" />
                <span>Đánh dấu</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-full border-2 ${isPaper ? 'border-blue-800' : 'border-amber-400'}`} />
                <span>Đang chọn</span>
              </div>
            </div>

            {/* Dynamic Section Tabs if multi-section */}
            {exam.sections && exam.sections.length > 1 && (
              <div className="flex items-center gap-1 overflow-x-auto pb-2 mb-3 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setSelectedSectionId('all')}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                    selectedSectionId === 'all'
                      ? isPaper
                        ? 'bg-blue-900 text-white shadow-sm'
                        : 'bg-amber-500 text-slate-950 shadow'
                      : isPaper
                      ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Tất cả ({totalQuestions})
                </button>
                {exam.sections.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => {
                      setSelectedSectionId(sec.id);
                      const targetIdx = exam.questions.findIndex(
                        (q) => q.sectionId === sec.id || q.section === sec.title
                      );
                      if (targetIdx >= 0) setCurrentIndex(targetIdx);
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                      selectedSectionId === sec.id
                        ? isPaper
                          ? 'bg-blue-900 text-white shadow-sm'
                          : 'bg-amber-500 text-slate-950 shadow'
                        : isPaper
                        ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                    title={sec.title}
                  >
                    {sec.title.split(':')[0] || sec.title}
                  </button>
                ))}
              </div>
            )}

            {/* Grid of Question Number Buttons */}
            <div className="grid grid-cols-5 gap-2 max-h-[360px] overflow-y-auto pr-1">
              {exam.questions.map((q, qIndex) => {
                const matchesSection =
                  selectedSectionId === 'all' ||
                  q.sectionId === selectedSectionId ||
                  q.section === exam.sections?.find((s) => s.id === selectedSectionId)?.title;

                if (!matchesSection) return null;
                const isCurrent = qIndex === currentIndex;
                const isAnswered = isQuestionAnswered(q);
                const isFlagged = !!flagged[q.id];

                let bgClasses = isPaper
                  ? 'bg-slate-100 text-slate-700 border-slate-300 hover:border-blue-400'
                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:border-slate-500';
                if (isAnswered) {
                  bgClasses = isPaper
                    ? 'bg-emerald-600 text-white border-emerald-700 font-bold'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-bold';
                }
                if (isFlagged) {
                  bgClasses = isPaper
                    ? 'bg-purple-600 text-white border-purple-700 font-bold'
                    : 'bg-purple-500/25 text-purple-300 border-purple-500/50 font-bold';
                }
                if (isCurrent) {
                  bgClasses += isPaper
                    ? ' ring-2 ring-blue-800 scale-105'
                    : ' ring-2 ring-amber-400 scale-105';
                }

                const isPassageQ = Boolean(q.passageContent);

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(qIndex)}
                    className={`h-9 rounded-xl border text-xs font-medium flex items-center justify-center transition-all cursor-pointer relative ${bgClasses}`}
                    title={`Chuyển tới câu ${qIndex + 1}${isPassageQ ? ' (Bài đọc hiểu / dữ kiện dùng chung)' : ''}`}
                  >
                    {qIndex + 1}
                    {isPassageQ && (
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400 border ${
                          isPaper ? 'border-white' : 'border-slate-950'
                        }`}
                        title="Bài đọc hiểu dùng chung"
                      />
                    )}
                    {isFlagged && (
                      <span
                        className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-purple-400 border ${
                          isPaper ? 'border-white' : 'border-slate-950'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Progress bar */}
            <div className={`mt-5 pt-4 border-t ${isPaper ? 'border-slate-200' : 'border-slate-800'}`}>
              <div className={`flex justify-between text-xs mb-1.5 ${isPaper ? 'text-slate-600' : 'text-slate-400'}`}>
                <span>Tiến độ hoàn thành:</span>
                <span className={`font-bold ${isPaper ? 'text-slate-900' : 'text-slate-200'}`}>
                  {Math.round((answeredCount / totalQuestions) * 100)}%
                </span>
              </div>
              <div className={`w-full rounded-full h-2 overflow-hidden ${isPaper ? 'bg-slate-200' : 'bg-slate-800'}`}>
                <div
                  className={`h-2 rounded-full transition-all duration-300 ${
                    isPaper
                      ? 'bg-gradient-to-r from-blue-800 to-emerald-600'
                      : 'bg-gradient-to-r from-amber-500 to-emerald-400'
                  }`}
                  style={{ width: `${(answeredCount / totalQuestions) * 100}%` }}
                />
              </div>
            </div>

            {/* Quick Submit button on sidebar */}
            <button
              onClick={() => setShowSubmitModal(true)}
              className="w-full mt-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Nộp Bài Thi Ngay</span>
            </button>
          </div>
        </div>
      </div>

      {/* Submit Confirmation Modal */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <h3 className="text-lg font-bold text-center text-slate-100">
              Xác Nhận Nộp Bài Thi?
            </h3>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs space-y-2">
              <div className="flex justify-between text-slate-300">
                <span>Đã làm:</span>
                <span className="font-bold text-emerald-400">
                  {answeredCount} / {totalQuestions} câu
                </span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Chưa làm:</span>
                <span className="font-bold text-rose-400">
                  {totalQuestions - answeredCount} câu
                </span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Thời gian:</span>
                <span className="font-mono font-bold text-amber-400">
                  {isUnlimited ? formatTimer(secondsElapsed) : formatTimer(secondsLeft)}
                </span>
              </div>
            </div>

            {totalQuestions - answeredCount > 0 && (
              <p className="text-xs text-amber-300/90 text-center">
                Bạn vẫn còn {totalQuestions - answeredCount} câu chưa hoàn thành. Bạn có chắc chắn muốn nộp bài ngay bây giờ?
              </p>
            )}

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setShowSubmitModal(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Làm Tiếp
              </button>
              <button
                onClick={handleSubmit}
                className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-slate-950 text-xs font-bold shadow-lg shadow-emerald-500/30 cursor-pointer"
              >
                Đồng Ý Nộp Bài
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Exit Confirmation Modal */}
      {showExitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>

            <h3 className="text-lg font-bold text-center text-slate-100">
              Rời Khỏi Phòng Thi?
            </h3>
            <p className="text-xs text-slate-400 text-center">
              Các câu trả lời chưa nộp sẽ không được lưu vào kết quả. Bạn có chắc muốn thoát?
            </p>

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setShowExitModal(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Ở Lại Làm Bài
              </button>
              <button
                onClick={onExit}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                Xác Nhận Thoát
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
