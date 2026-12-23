import React from 'react';
import type { Exam, ExamAttempt } from '../../types';
import { ExamSubmissionDetailView } from '../ExamSubmissionDetailView';

interface AdminInspectAttemptModalProps {
  attempt: ExamAttempt;
  exam: Exam | null;
  onClose: () => void;
  onHydrated: (updated: ExamAttempt) => void;
}

export const AdminInspectAttemptModal: React.FC<AdminInspectAttemptModalProps> = ({
  attempt,
  exam,
  onClose,
  onHydrated,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
      <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div>
            <span className="text-xs font-bold text-amber-400 uppercase tracking-wider">
              Chi Tiết Bài Làm Của Thí Sinh:
            </span>
            <h4 className="text-lg font-bold text-white mt-0.5">
              {attempt.userName} ({attempt.userSchool})
            </h4>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết bài làm"
            className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3 p-3 rounded-2xl bg-slate-950 text-center text-xs">
          <div>
            <span className="text-slate-400 block">Điểm Đạt Được:</span>
            <span className="text-lg font-mono font-bold text-amber-400">
              {attempt.scaledScore ?? attempt.score} / {attempt.maxScore}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Thời Gian Làm:</span>
            <span className="text-lg font-mono font-bold text-slate-200">
              {Math.floor(attempt.timeSpentSeconds / 60)}p {attempt.timeSpentSeconds % 60}s
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Thời Điểm Nộp:</span>
            <span className="text-xs text-slate-300 mt-1 block">
              {new Date(attempt.submittedAt).toLocaleTimeString('vi-VN')}
            </span>
          </div>
        </div>

        <div className="space-y-3">
          <h5 className="text-xs font-bold text-slate-300 uppercase">
            Toàn Bộ Bài Làm Của Thí Sinh (Trắc Nghiệm &amp; Tự Luận):
          </h5>
          <ExamSubmissionDetailView
            attempt={attempt}
            exam={exam}
            onHydrated={onHydrated}
          />
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
        >
          Đóng Cửa Sổ
        </button>
      </div>
    </div>
  );
};
