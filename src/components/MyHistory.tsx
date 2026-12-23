import React from 'react';
import { ExamAttempt, User, Exam } from '../types';
import { Clock, Calendar, ChevronRight, BookOpen, EyeOff } from 'lucide-react';

interface MyHistoryProps {
  currentUser: User;
  attempts: ExamAttempt[];
  exams: Exam[];
  onSelectAttempt: (attempt: ExamAttempt) => void;
}

export const MyHistory: React.FC<MyHistoryProps> = ({
  currentUser,
  attempts,
  exams: _exams,
  onSelectAttempt,
}) => {
  const myAttempts = attempts
    .filter((a) => a.userId === currentUser.id)
    .sort((a, b) => b.submittedAt - a.submittedAt);

  const averageScore =
    myAttempts.length > 0
      ? (myAttempts.reduce((acc, cur) => acc + cur.score, 0) / myAttempts.length).toFixed(2)
      : '0.00';

  const bestScore =
    myAttempts.length > 0
      ? Math.max(...myAttempts.map((a) => a.score)).toFixed(2)
      : '0.00';

  const totalQs = myAttempts.reduce((acc, a) => acc + (a.breakdown?.length || 0), 0);
  const totalSecs = myAttempts.reduce((acc, a) => acc + (a.timeSpentSeconds || 0), 0);
  const avgSecPerQ = totalQs > 0 ? Math.round(totalSecs / totalQs) : 0;

  return (
    <div className="space-y-6 pb-12">
      {/* Top Profile Summary */}
      <div className="p-6 rounded-3xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
              Hồ Sơ Năng Lực Thí Sinh
            </span>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
              {currentUser.name}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {currentUser.school} · {currentUser.email}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2.5">
            <div className="px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Đã làm</div>
              <div className="text-base font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                {myAttempts.length} bài
              </div>
            </div>
            <div className="px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Điểm TB</div>
              <div className="text-base font-extrabold text-sky-600 dark:text-sky-400 tabular-nums">
                {averageScore}
              </div>
            </div>
            <div className="px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Cao nhất</div>
              <div className="text-base font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                {bestScore}
              </div>
            </div>
            <div className="px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">TB / câu</div>
              <div className="text-base font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {avgSecPerQ > 0 ? `${avgSecPerQ}s` : '—'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* History List */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-200">
          Nhật Ký Các Bài Thi Đã Thực Hiện
        </h3>

        {myAttempts.map((att) => {
          const qCount = att.breakdown?.length || 0;
          const perQSec = qCount > 0 ? Math.round(att.timeSpentSeconds / qCount) : 0;
          const hasEssay = att.hasEssay || (att.breakdown || []).some((b) => b.type === 'essay');
          return (
            <button
              key={att.id}
              type="button"
              onClick={() => onSelectAttempt(att)}
              className="w-full text-left p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 hover:border-amber-500/50 transition-all flex items-center justify-between gap-4 cursor-pointer group"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">{att.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span>{att.examType === 'official' ? 'Kỳ Thi Chính Thức' : 'Bài Ôn Tập'}</span>
                    {hasEssay && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-purple-700 dark:text-purple-300">Có tự luận</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">Lưu đầy đủ bài làm</span>
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 group-hover:text-amber-600 dark:group-hover:text-amber-300 transition-colors mt-0.5 line-clamp-1">
                    {att.examTitle}
                  </h4>
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 tabular-nums">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {new Date(att.submittedAt).toLocaleDateString('vi-VN')}{' '}
                      {new Date(att.submittedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="flex items-center gap-1 font-mono">
                      <Clock className="w-3 h-3" />
                      {Math.floor(att.timeSpentSeconds / 60)}p {att.timeSpentSeconds % 60}s
                      {perQSec > 0 ? ` (${perQSec}s/câu)` : ''}
                    </span>
                    {typeof att.tabSwitchCount === 'number' && att.tabSwitchCount > 0 && (
                      <span className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-medium">
                        <EyeOff className="w-3 h-3" />
                        Chuyển tab {att.tabSwitchCount} lần
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right">
                  <div className="text-lg font-black text-amber-600 dark:text-amber-400 tabular-nums">
                    {att.category === 'vact' ? att.score : Number(att.score).toFixed(2)}
                    <span className="text-xs text-slate-500 font-normal">
                      {' '}
                      {att.category === 'vact' ? '/ 1200' : att.category === 'hsg' ? '/ 20.0đ' : `/ ${att.maxScore || 10}đ`}
                    </span>
                  </div>
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                    Đã hoàn thành
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-amber-500 transition-colors" />
              </div>
            </button>
          );
        })}

        {myAttempts.length === 0 && (
          <div className="text-center py-16 bg-slate-50 dark:bg-slate-900/40 rounded-3xl border border-slate-200 dark:border-slate-800 text-slate-500 text-xs">
            Bạn chưa thực hiện bài thi nào. Hãy vào phòng thi để bắt đầu làm bài!
          </div>
        )}
      </div>
    </div>
  );
};
