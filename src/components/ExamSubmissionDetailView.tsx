import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Sparkles,
  FileText,
  Image as ImageIcon,
  Award,
  Loader2,
  ExternalLink,
  AlertCircle,
  BookOpen,
  ThumbsUp,
  Target,
  Clock,
} from 'lucide-react';
import type {
  EssayUserAnswer,
  Exam,
  ExamAttempt,
  Question,
  QuestionResultBreakdown,
} from '../types';
import { CloudSyncService } from '../services/cloudSync';
import { StorageService } from '../services/storage';
import { MathText } from './MathText';

interface ExamSubmissionDetailViewProps {
  attempt: ExamAttempt;
  exam?: Exam | null;
  onHydrated?: (updated: ExamAttempt) => void;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function isEssayAnswer(val: unknown): val is EssayUserAnswer {
  return Boolean(
    val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      ('typedText' in val ||
        'imageBase64' in val ||
        'aiGraded' in val ||
        'feedback' in val ||
        'stepScores' in val ||
        'transcription' in val)
  );
}

export const ExamSubmissionDetailView: React.FC<ExamSubmissionDetailViewProps> = ({
  attempt,
  exam,
  onHydrated,
}) => {
  const [liveAttempt, setLiveAttempt] = useState<ExamAttempt>(attempt);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [imagesTruncated, setImagesTruncated] = useState(false);
  const [cloudAttempted, setCloudAttempted] = useState(false);

  useEffect(() => {
    setLiveAttempt(attempt);
    setImagesTruncated(false);
    setCloudAttempted(false);

    const hasDetails =
      (Array.isArray(attempt.breakdown) && attempt.breakdown.length > 0) ||
      Boolean(attempt.answers && Object.keys(attempt.answers).length > 0);

    if (hasDetails) return;

    let cancelled = false;
    setLoadingCloud(true);
    CloudSyncService.fetchAttemptDetailsFromCloud(attempt.id)
      .then((details) => {
        if (cancelled) return;
        setCloudAttempted(true);
        if (details && (details.breakdown.length > 0 || Object.keys(details.answers).length > 0)) {
          setImagesTruncated(Boolean(details.imagesTruncated));
          const updated = StorageService.saveHydratedAttemptDetails(attempt.id, details) || {
            ...attempt,
            answers: details.answers,
            breakdown: details.breakdown,
            hasFullDetails: true,
          };
          setLiveAttempt(updated);
          onHydrated?.(updated);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCloud(false);
      });

    return () => {
      cancelled = true;
    };
  }, [attempt.id]);

  const breakdownList: QuestionResultBreakdown[] = Array.isArray(liveAttempt.breakdown)
    ? liveAttempt.breakdown
    : [];

  const questionMap = new Map<string, Question>();
  if (exam?.questions) {
    for (const q of exam.questions) {
      questionMap.set(q.id, q);
    }
  }

  const mcCount = breakdownList.filter((b) => b.type !== 'essay').length;
  const essayCount = breakdownList.filter((b) => b.type === 'essay').length;

  if (loadingCloud) {
    return (
      <div className="flex flex-col items-center justify-center py-10 px-4 text-center rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60">
        <Loader2 className="w-6 h-6 text-amber-500 animate-spin mb-2.5" />
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Đang tải toàn bộ bài làm (trắc nghiệm & tự luận) từ máy chủ...
        </p>
      </div>
    );
  }

  if (breakdownList.length === 0) {
    return (
      <div className="rounded-2xl border border-amber-300/60 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-5 text-center space-y-2">
        <AlertCircle className="w-6 h-6 text-amber-600 dark:text-amber-400 mx-auto" />
        <p className="text-sm font-bold text-slate-800 dark:text-amber-100">
          {cloudAttempted
            ? 'Lượt thi này được lưu trước khi bật chế độ lưu trữ toàn văn đám mây.'
            : 'Chưa có dữ liệu chi tiết từng câu hỏi cho lượt thi này.'}
        </p>
        <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          Điểm số tổng ({Number(liveAttempt.score || 0).toFixed(2)}/{liveAttempt.maxScore}) vẫn được bảo toàn đầy đủ. Các bài nộp mới từ nay về sau sẽ lưu vĩnh viễn toàn bộ đáp án trắc nghiệm, bài viết tự luận, ảnh chụp và nhận xét AI trên cả thiết bị lẫn máy chủ.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700/80">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
            <BookOpen className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            Tổng số câu: {breakdownList.length}
          </span>
          {mcCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-500/15 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-500/30">
              Trắc nghiệm / Đ-S / Ngắn: {mcCount}
            </span>
          )}
          {essayCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-500/15 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-500/30">
              <FileText className="w-3.5 h-3.5" />
              Tự luận: {essayCount}
            </span>
          )}
          {typeof liveAttempt.tabSwitchCount === 'number' && liveAttempt.tabSwitchCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30">
              <AlertCircle className="w-3.5 h-3.5" />
              Rời tab: {liveAttempt.tabSwitchCount} lần
            </span>
          )}
        </div>
        {imagesTruncated && (
          <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
            Ảnh chụp bài viết quá lớn đã được nén gọn trên đám mây; toàn văn & nhận xét AI được giữ nguyên.
          </span>
        )}
      </div>

      <div className="space-y-3">
        {breakdownList.map((b, idx) => {
          const q = questionMap.get(b.questionId);
          const rawAns = b.userAnswer !== undefined ? b.userAnswer : liveAttempt.answers?.[b.questionId];
          const isEssay = b.type === 'essay';
          const essayAns = isEssay && isEssayAnswer(rawAns) ? rawAns : null;
          const tfObj =
            b.type === 'true_false' && rawAns && typeof rawAns === 'object' && !Array.isArray(rawAns)
              ? (rawAns as Record<string, boolean | undefined>)
              : null;

          const cardTone = b.isFullyCorrect
            ? 'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/20'
            : isEssay && b.scoreAwarded > 0
            ? 'border-purple-200 dark:border-purple-500/30 bg-purple-50/60 dark:bg-purple-950/20'
            : 'border-rose-200 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-950/15';

          const typeLabel =
            b.type === 'multiple_choice'
              ? 'Trắc nghiệm'
              : b.type === 'true_false'
              ? 'Đúng / Sai'
              : b.type === 'short_answer'
              ? 'Trả lời ngắn'
              : 'Tự luận';

          return (
            <div key={b.questionId || idx} className={`rounded-2xl border p-4 space-y-3 ${cardTone}`}>
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {b.isFullyCorrect ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : isEssay && b.scoreAwarded > 0 ? (
                    <Award className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    Câu {idx + 1}
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    {typeLabel}
                  </span>
                  {(b.timeSpentSeconds ?? liveAttempt.questionTimings?.[b.questionId]) !== undefined && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      <Clock className="w-3 h-3 text-sky-500" />
                      {b.timeSpentSeconds ?? liveAttempt.questionTimings?.[b.questionId]}s
                    </span>
                  )}
                  {isEssay && essayAns?.rubricBadge && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40">
                      <Sparkles className="w-3 h-3" />
                      {essayAns.rubricBadge}
                    </span>
                  )}
                </div>
                <span
                  className={`font-mono text-xs font-extrabold px-2.5 py-1 rounded-lg border ${
                    b.isFullyCorrect
                      ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                      : isEssay && b.scoreAwarded > 0
                      ? 'bg-purple-100 dark:bg-purple-500/20 text-purple-800 dark:text-purple-300 border-purple-300 dark:border-purple-500/40'
                      : 'bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-500/40'
                  }`}
                >
                  +{Number(b.scoreAwarded || 0).toFixed(2)} / {Number(b.maxScore || 0).toFixed(2)} đ
                </span>
              </div>

              {/* Original question prompt if available */}
              {q?.prompt && (
                <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 bg-white/75 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/70 rounded-xl p-3">
                  <MathText content={q.prompt} />
                </div>
              )}

              {/* MULTIPLE CHOICE */}
              {b.type === 'multiple_choice' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl p-2.5 bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                      Bài chọn của thí sinh
                    </div>
                    <div
                      className={`font-semibold ${
                        b.isFullyCorrect
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {typeof rawAns === 'number' && rawAns >= 0 ? (
                        <>
                          <span className="font-mono font-black mr-1">{LETTERS[rawAns] || rawAns}.</span>
                          {q && q.type === 'multiple_choice' && q.options?.[rawAns] ? (
                            <MathText content={q.options[rawAns]} inline />
                          ) : (
                            'Đã chọn'
                          )}
                        </>
                      ) : (
                        <span className="italic text-slate-500 dark:text-slate-400">
                          Bỏ trống / Chưa trả lời
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl p-2.5 bg-white/80 dark:bg-slate-900/70 border border-emerald-200 dark:border-emerald-500/30">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 mb-1">
                      Đáp án đúng
                    </div>
                    <div className="font-semibold text-emerald-800 dark:text-emerald-200">
                      {q && q.type === 'multiple_choice' && typeof q.correctOptionIndex === 'number' ? (
                        <>
                          <span className="font-mono font-black mr-1">
                            {LETTERS[q.correctOptionIndex] || q.correctOptionIndex}.
                          </span>
                          {q.options?.[q.correctOptionIndex] ? (
                            <MathText content={q.options[q.correctOptionIndex]} inline />
                          ) : null}
                        </>
                      ) : (
                        <span className="italic text-slate-500 dark:text-slate-400">
                          Xem giải thích bên dưới
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TRUE / FALSE */}
              {b.type === 'true_false' && (
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70">
                  <div className="grid grid-cols-12 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 px-3 py-1.5 bg-slate-100 dark:bg-slate-800">
                    <div className="col-span-6">Mệnh đề</div>
                    <div className="col-span-3 text-center">Thí sinh</div>
                    <div className="col-span-3 text-center">Đáp án</div>
                  </div>
                  {q && q.type === 'true_false' && Array.isArray(q.subQuestions) && q.subQuestions.length > 0
                    ? q.subQuestions.map((sub, sIdx) => {
                        const letter = (
                          sub.id?.replace(/^q\d+_?/i, '') || ['a', 'b', 'c', 'd'][sIdx]
                        ).toLowerCase();
                        const userVal = tfObj ? tfObj[sub.id] ?? tfObj[letter] : undefined;
                        const matched = typeof sub.isCorrect === 'boolean' && userVal === sub.isCorrect;
                        return (
                          <div
                            key={sub.id || sIdx}
                            className="grid grid-cols-12 items-center px-3 py-2 text-xs border-t border-slate-200/80 dark:border-slate-700/60"
                          >
                            <div className="col-span-6 pr-2 text-slate-800 dark:text-slate-200">
                              <span className="font-mono font-bold uppercase mr-1">{letter})</span>
                              <MathText content={sub.text || `Ý ${letter.toUpperCase()}`} inline />
                            </div>
                            <div
                              className={`col-span-3 text-center font-bold ${
                                userVal === undefined
                                  ? 'text-slate-400'
                                  : matched
                                  ? 'text-emerald-700 dark:text-emerald-300'
                                  : 'text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              {userVal === true ? 'Đúng' : userVal === false ? 'Sai' : '—'}
                            </div>
                            <div className="col-span-3 text-center font-bold text-slate-700 dark:text-slate-200">
                              {sub.isCorrect ? 'Đúng' : 'Sai'}
                            </div>
                          </div>
                        );
                      })
                    : (['a', 'b', 'c', 'd'] as const).map((key) => {
                        const userVal = tfObj ? tfObj[key] : undefined;
                        return (
                          <div
                            key={key}
                            className="grid grid-cols-12 items-center px-3 py-2 text-xs border-t border-slate-200/80 dark:border-slate-700/60"
                          >
                            <div className="col-span-6 pr-2 text-slate-800 dark:text-slate-200 font-semibold">
                              Ý {key.toUpperCase()})
                            </div>
                            <div className="col-span-3 text-center font-bold text-slate-700 dark:text-slate-200">
                              {userVal === true ? 'Đúng' : userVal === false ? 'Sai' : '—'}
                            </div>
                            <div className="col-span-3 text-center text-slate-400">—</div>
                          </div>
                        );
                      })}
                </div>
              )}

              {/* SHORT ANSWER */}
              {b.type === 'short_answer' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl p-2.5 bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                      Đáp số thí sinh nhập
                    </div>
                    <div
                      className={`font-mono font-bold ${
                        b.isFullyCorrect
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {typeof rawAns === 'string' && rawAns.trim() ? rawAns : 'Bỏ trống'}
                    </div>
                  </div>
                  <div className="rounded-xl p-2.5 bg-white/80 dark:bg-slate-900/70 border border-emerald-200 dark:border-emerald-500/30">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 mb-1">
                      Đáp số chuẩn
                    </div>
                    <div className="font-mono font-bold text-emerald-800 dark:text-emerald-200">
                      {q && q.type === 'short_answer' ? q.correctAnswer : '—'}
                    </div>
                  </div>
                </div>
              )}

              {/* ESSAY — FULL SUBMISSION + PHOTO + OCR + RUBRIC + AI FEEDBACK */}
              {isEssay && (
                <div className="space-y-3">
                  {/* Typed essay */}
                  <div className="rounded-xl p-3 bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                      <FileText className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                      Bài làm tự luận thí sinh đã nộp
                    </div>
                    {essayAns?.typedText?.trim() ? (
                      <div className="text-xs sm:text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto pr-1">
                        {essayAns.typedText}
                      </div>
                    ) : !essayAns?.imageBase64 ? (
                      <p className="text-xs italic text-slate-500 dark:text-slate-400">
                        Không có văn bản tự luận được nhập.
                      </p>
                    ) : null}
                  </div>

                  {/* Handwritten photo */}
                  {essayAns?.imageBase64 && (
                    <div className="rounded-xl p-3 bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                        <ImageIcon className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                        Ảnh chụp bài viết tay
                      </div>
                      <img
                        src={essayAns.imageBase64}
                        alt="Ảnh bài tự luận thí sinh"
                        className="max-h-96 w-auto rounded-lg border border-slate-200 dark:border-slate-700 object-contain"
                      />
                    </div>
                  )}

                  {/* OCR transcription */}
                  {essayAns?.transcription?.trim() && (
                    <div className="rounded-xl p-3 bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-500/30 space-y-1">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-sky-800 dark:text-sky-300">
                        Bản đọc OCR từ ảnh viết tay
                      </div>
                      <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {essayAns.transcription}
                      </p>
                    </div>
                  )}

                  {/* Step-by-step rubric scores */}
                  {Array.isArray(essayAns?.stepScores) && essayAns.stepScores.length > 0 && (
                    <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80">
                      <div className="px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 flex flex-wrap items-center justify-between gap-2">
                        <span>Bảng điểm chi tiết theo tiêu chí chấm</span>
                        {essayAns.rubricUpdatedAt ? (
                          <span className="font-normal normal-case text-slate-500 dark:text-slate-400">
                            Cập nhật quy cách: {new Date(essayAns.rubricUpdatedAt).toLocaleDateString('vi-VN')}
                          </span>
                        ) : null}
                      </div>
                      <div className="divide-y divide-slate-200 dark:divide-slate-700/70">
                        {essayAns.stepScores.map((s, si) => (
                          <div key={si} className="p-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                            <div className="space-y-0.5 flex-1">
                              <div className="text-xs font-bold text-slate-900 dark:text-white">{s.step}</div>
                              {s.comment && (
                                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{s.comment}</p>
                              )}
                            </div>
                            <span className="font-mono text-xs font-extrabold px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 shrink-0">
                              {Number(s.pointsAwarded || 0).toFixed(2)} / {Number(s.maxPoints || 0).toFixed(2)} đ
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Strengths & Improvements */}
                  {((essayAns?.strengths && essayAns.strengths.length > 0) ||
                    (essayAns?.improvements && essayAns.improvements.length > 0)) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {essayAns?.strengths && essayAns.strengths.length > 0 && (
                        <div className="rounded-xl p-3 bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                            <ThumbsUp className="w-3.5 h-3.5" />
                            Điểm mạnh
                          </div>
                          <ul className="list-disc pl-4 space-y-1 text-xs text-slate-800 dark:text-slate-200">
                            {essayAns.strengths.map((item, i) => (
                              <li key={i}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {essayAns?.improvements && essayAns.improvements.length > 0 && (
                        <div className="rounded-xl p-3 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                            <Target className="w-3.5 h-3.5" />
                            Cần cải thiện
                          </div>
                          <ul className="list-disc pl-4 space-y-1 text-xs text-slate-800 dark:text-slate-200">
                            {essayAns.improvements.map((item, i) => (
                              <li key={i}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* AI Feedback */}
                  {essayAns?.feedback && (
                    <div className="rounded-xl p-3 bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-500/30 space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-purple-800 dark:text-purple-300">
                        <Sparkles className="w-3.5 h-3.5" />
                        Nhận xét tổng thể từ AI Giám Khảo
                      </div>
                      <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {essayAns.feedback}
                      </p>
                    </div>
                  )}

                  {/* Live MOET rubric citations if available */}
                  {Array.isArray(essayAns?.rubricSources) && essayAns.rubricSources.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                      <span className="font-semibold">Nguồn tham chiếu Bộ GD&ĐT:</span>
                      {essayAns.rubricSources.slice(0, 3).map((src, si) => (
                        <a
                          key={si}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 underline hover:text-amber-600 dark:hover:text-amber-300"
                        >
                          {src.title || 'Văn bản GD&ĐT'}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Explanation / Answer Key */}
              {b.explanation && (
                <div className="text-xs text-slate-700 dark:text-slate-300 bg-white/70 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700/60 rounded-xl p-2.5 leading-relaxed">
                  <span className="font-bold text-slate-900 dark:text-white mr-1">Giải thích / Hướng dẫn:</span>
                  <MathText content={b.explanation} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
