import React from 'react';
import { Send } from 'lucide-react';
import type { Exam, Question } from '../../types';

interface QuestionNavigatorProps {
  exam: Exam;
  isPaper: boolean;
  hasPassage: boolean;
  currentIndex: number;
  answeredCount: number;
  totalQuestions: number;
  selectedSectionId: string;
  flagged: Record<string, boolean>;
  isQuestionAnswered: (q: Question) => boolean;
  onSelectSection: (sectionId: string) => void;
  onSelectIndex: (index: number) => void;
  onOpenSubmitModal: () => void;
}

export const QuestionNavigator: React.FC<QuestionNavigatorProps> = ({
  exam,
  isPaper,
  hasPassage,
  currentIndex,
  answeredCount,
  totalQuestions,
  selectedSectionId,
  flagged,
  isQuestionAnswered,
  onSelectSection,
  onSelectIndex,
  onOpenSubmitModal,
}) => {
  return (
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
          <span className={`text-xs font-mono font-bold tabular-nums ${isPaper ? 'text-blue-800' : 'text-amber-400'}`}>
            {answeredCount}/{totalQuestions}
          </span>
        </div>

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

        {exam.sections && exam.sections.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto pb-2 mb-3 no-scrollbar">
            <button
              type="button"
              onClick={() => onSelectSection('all')}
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
                  onSelectSection(sec.id);
                  const targetIdx = exam.questions.findIndex(
                    (q) => q.sectionId === sec.id || q.section === sec.title
                  );
                  if (targetIdx >= 0) onSelectIndex(targetIdx);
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
                onClick={() => onSelectIndex(qIndex)}
                className={`h-9 rounded-xl border text-xs font-medium tabular-nums flex items-center justify-center transition-all cursor-pointer relative ${bgClasses}`}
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

        <div className={`mt-5 pt-4 border-t ${isPaper ? 'border-slate-200' : 'border-slate-800'}`}>
          <div className={`flex justify-between text-xs mb-1.5 ${isPaper ? 'text-slate-600' : 'text-slate-400'}`}>
            <span>Tiến độ hoàn thành:</span>
            <span className={`font-bold tabular-nums ${isPaper ? 'text-slate-900' : 'text-slate-200'}`}>
              {totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0}%
            </span>
          </div>
          <div className={`w-full rounded-full h-2 overflow-hidden ${isPaper ? 'bg-slate-200' : 'bg-slate-800'}`}>
            <div
              className={`h-2 rounded-full transition-all duration-300 ${
                isPaper
                  ? 'bg-gradient-to-r from-blue-800 to-emerald-600'
                  : 'bg-gradient-to-r from-amber-500 to-emerald-400'
              }`}
              style={{ width: `${totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenSubmitModal}
          className="w-full mt-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer transition-all"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Nộp Bài Thi Ngay</span>
        </button>
      </div>
    </div>
  );
};
