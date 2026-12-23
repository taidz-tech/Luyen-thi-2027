import React, { useState } from 'react';
import { CheckCircle2, RotateCcw, Eye, Sparkles, Clock, Award, XCircle } from 'lucide-react';
import type { ErrorNotebookItem, SrsRating } from '../../types';
import { MathText } from '../MathText';

interface DailyReviewSessionProps {
  dueItems: ErrorNotebookItem[];
  onRateItem: (item: ErrorNotebookItem, rating: SrsRating, answeredCorrectly: boolean) => void;
  onFinishSession: () => void;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const DailyReviewSession: React.FC<DailyReviewSessionProps> = ({
  dueItems,
  onRateItem,
  onFinishSession,
}) => {
  const [queue, setQueue] = useState<ErrorNotebookItem[]>(dueItems);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [pickedOption, setPickedOption] = useState<number | null>(null);
  const [shortInput, setShortInput] = useState('');
  const [checkResult, setCheckResult] = useState<'correct' | 'wrong' | null>(null);
  const [masteredCount, setMasteredCount] = useState(0);

  if (queue.length === 0 || currentIdx >= queue.length) {
    return (
      <div className="p-10 rounded-3xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
          <Award className="w-7 h-7" />
        </div>
        <h4 className="text-lg font-extrabold text-slate-900 dark:text-white">
          Hoàn thành phiên Ôn tập hôm nay!
        </h4>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          {masteredCount > 0
            ? `Bạn đã làm đúng và đánh dấu thành thạo ${masteredCount} câu — các câu này đã được ẩn vĩnh viễn và sẽ không xuất hiện lại nữa.`
            : 'Hiện không còn câu nào đến hạn ôn tập hôm nay. Hãy tiếp tục luyện đề mới nhé!'}
        </p>
        <button
          type="button"
          onClick={onFinishSession}
          className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer transition"
        >
          Quay lại Sổ Tay Lỗi Sai
        </button>
      </div>
    );
  }

  const current = queue[currentIdx];
  const q = current.question;

  const handleCheckAttempt = () => {
    if (q.type === 'multiple_choice') {
      if (pickedOption === null) return;
      const isRight = pickedOption === q.correctOptionIndex;
      setCheckResult(isRight ? 'correct' : 'wrong');
      setRevealed(true);
    } else if (q.type === 'short_answer') {
      const cleanUser = shortInput.trim().replace(/,/g, '.');
      if (!cleanUser) return;
      const cleanCorrect = String(q.correctAnswer).trim().replace(/,/g, '.');
      const acceptable = (q.acceptableAnswers || []).map((a) => String(a).trim().replace(/,/g, '.'));
      const isRight = cleanUser === cleanCorrect || acceptable.includes(cleanUser);
      setCheckResult(isRight ? 'correct' : 'wrong');
      setRevealed(true);
    } else {
      setRevealed(true);
    }
  };

  const handleRate = (rating: SrsRating) => {
    const isMasteredNow = checkResult === 'correct' || rating === 'easy';
    onRateItem(current, rating, checkResult === 'correct');
    if (isMasteredNow) {
      setMasteredCount((c) => c + 1);
    }
    setRevealed(false);
    setPickedOption(null);
    setShortInput('');
    setCheckResult(null);
    setCurrentIdx((idx) => idx + 1);
  };

  const handleQuickSkipMastered = () => {
    onRateItem(current, 'easy', true);
    setMasteredCount((c) => c + 1);
    setRevealed(false);
    setPickedOption(null);
    setShortInput('');
    setCheckResult(null);
    setQueue((prev) => prev.filter((_, i) => i !== currentIdx));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-2 font-semibold">
          <Sparkles className="w-4 h-4 text-amber-500" />
          <span>Ôn Tập Thông Minh (SM-2)</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums font-bold text-slate-900 dark:text-white">
            Câu {currentIdx + 1} / {queue.length}
          </span>
        </div>
        <div className="flex items-center gap-3 tabular-nums">
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            Chu kỳ hiện tại: {current.interval || 0} ngày
          </span>
          <button
            type="button"
            onClick={handleQuickSkipMastered}
            className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
          >
            Đã nhớ chắc (ẩn vĩnh viễn)
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div
          className="h-full bg-amber-500 transition-all duration-200"
          style={{ width: `${Math.round((currentIdx / queue.length) * 100)}%` }}
        />
      </div>

      <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-950/75 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap">
          <span className="font-bold text-rose-600 dark:text-rose-400">{current.subject}</span>
          <span aria-hidden="true">·</span>
          <span>{current.examTitle}</span>
        </div>

        <div className="text-sm sm:text-base font-medium text-slate-900 dark:text-slate-100 leading-relaxed">
          <MathText content={q.prompt} />
        </div>

        {/* Interactive re-attempt inputs */}
        {q.type === 'multiple_choice' && Array.isArray(q.options) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {q.options.map((opt, idx) => {
              const isSelected = pickedOption === idx;
              const isRight = idx === q.correctOptionIndex;
              let cls =
                'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-amber-400';
              if (revealed) {
                if (isRight) {
                  cls =
                    'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-900 dark:text-emerald-200';
                } else if (isSelected && !isRight) {
                  cls =
                    'border-rose-500 bg-rose-50 dark:bg-rose-500/15 text-rose-900 dark:text-rose-200';
                }
              } else if (isSelected) {
                cls =
                  'border-amber-500 bg-amber-50 dark:bg-amber-500/15 text-amber-950 dark:text-amber-200';
              }
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={revealed}
                  onClick={() => setPickedOption(idx)}
                  className={`text-left p-3 rounded-xl border text-xs sm:text-sm flex items-start gap-2 transition cursor-pointer disabled:cursor-default ${cls}`}
                >
                  <span className="font-mono font-bold shrink-0">{LETTERS[idx] || idx}.</span>
                  <span className="flex-1">
                    <MathText content={opt} inline />
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {q.type === 'short_answer' && (
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={shortInput}
              disabled={revealed}
              onChange={(e) => setShortInput(e.target.value)}
              placeholder="Nhập đáp số của bạn..."
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white font-mono focus:outline-none focus:border-amber-500"
            />
          </div>
        )}

        {!revealed ? (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRevealed(true)}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              Xem đáp án ngay
            </button>
            {(q.type === 'multiple_choice' || q.type === 'short_answer') && (
              <button
                type="button"
                disabled={q.type === 'multiple_choice' ? pickedOption === null : !shortInput.trim()}
                onClick={handleCheckAttempt}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-40"
              >
                Kiểm tra đáp án
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            {checkResult && (
              <div
                className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                  checkResult === 'correct'
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-500/15 border-rose-300 dark:border-rose-500/40 text-rose-800 dark:text-rose-200'
                }`}
              >
                {checkResult === 'correct' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Chính xác! Câu này sẽ được đánh dấu Thành Thạo và không xuất hiện lại nữa.</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>Chưa chính xác. Hãy xem kỹ lời giải và chọn mức độ ghi nhớ bên dưới.</span>
                  </>
                )}
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 text-xs space-y-1">
              <div className="font-bold text-emerald-800 dark:text-emerald-300">
                Đáp án chuẩn: {current.correctAnswerText || 'Xem hướng dẫn giải'}
              </div>
              <div className="text-slate-700 dark:text-slate-300 leading-relaxed">
                <MathText content={q.explanation || 'Xem lại lý thuyết nền tảng.'} />
              </div>
            </div>

            {checkResult === 'correct' ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => handleRate('good')}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Đã hiểu &amp; chuyển câu tiếp theo
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  Mức độ ghi nhớ của bạn (hệ thống tự lên lịch ôn SM-2):
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => handleRate('forgot')}
                    className="py-2.5 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/50 text-rose-700 dark:text-rose-300 text-xs font-bold cursor-pointer flex flex-col items-center gap-0.5"
                  >
                    <span>Quên</span>
                    <span className="text-[10px] font-normal opacity-80">Ôn lại 1 ngày</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRate('hard')}
                    className="py-2.5 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 text-amber-800 dark:text-amber-300 text-xs font-bold cursor-pointer flex flex-col items-center gap-0.5"
                  >
                    <span>Khó</span>
                    <span className="text-[10px] font-normal opacity-80">Ôn sớm</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRate('good')}
                    className="py-2.5 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/50 text-sky-800 dark:text-sky-300 text-xs font-bold cursor-pointer flex flex-col items-center gap-0.5"
                  >
                    <span>Tốt</span>
                    <span className="text-[10px] font-normal opacity-80">Chu kỳ chuẩn</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRate('easy')}
                    className="py-2.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/50 text-emerald-800 dark:text-emerald-300 text-xs font-bold cursor-pointer flex flex-col items-center gap-0.5"
                  >
                    <span>Dễ (Thành thạo)</span>
                    <span className="text-[10px] font-normal opacity-80">Ẩn vĩnh viễn</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-start">
        <button
          type="button"
          onClick={onFinishSession}
          className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Tạm dừng &amp; quay về danh sách
        </button>
      </div>
    </div>
  );
};
