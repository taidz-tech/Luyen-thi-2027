import React from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';

interface ExamConfirmModalsProps {
  showSubmitModal: boolean;
  showExitModal: boolean;
  answeredCount: number;
  totalQuestions: number;
  timeDisplay: string;
  onCloseSubmit: () => void;
  onConfirmSubmit: () => void;
  onCloseExit: () => void;
  onConfirmExit: () => void;
}

export const ExamConfirmModals: React.FC<ExamConfirmModalsProps> = ({
  showSubmitModal,
  showExitModal,
  answeredCount,
  totalQuestions,
  timeDisplay,
  onCloseSubmit,
  onConfirmSubmit,
  onCloseExit,
  onConfirmExit,
}) => {
  return (
    <>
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
                <span className="font-bold text-emerald-400 tabular-nums">
                  {answeredCount} / {totalQuestions} câu
                </span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Chưa làm:</span>
                <span className="font-bold text-rose-400 tabular-nums">
                  {totalQuestions - answeredCount} câu
                </span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Thời gian:</span>
                <span className="font-mono font-bold text-amber-400 tabular-nums">
                  {timeDisplay}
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
                type="button"
                onClick={onCloseSubmit}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Làm Tiếp
              </button>
              <button
                type="button"
                onClick={onConfirmSubmit}
                className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-slate-950 text-xs font-bold shadow-lg shadow-emerald-500/30 cursor-pointer"
              >
                Đồng Ý Nộp Bài
              </button>
            </div>
          </div>
        </div>
      )}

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
                type="button"
                onClick={onCloseExit}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Ở Lại Làm Bài
              </button>
              <button
                type="button"
                onClick={onConfirmExit}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                Xác Nhận Thoát
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
