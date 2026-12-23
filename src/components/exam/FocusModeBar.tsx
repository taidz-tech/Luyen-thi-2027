import React from 'react';
import { Maximize, Minimize, AlertTriangle, X } from 'lucide-react';

interface FocusModeBarProps {
  isFullscreen: boolean;
  tabSwitchCount: number;
  warningVisible: boolean;
  isTimed: boolean;
  isPaper: boolean;
  onToggleFullscreen: () => void;
  onDismissWarning: () => void;
}

export const FocusModeBar: React.FC<FocusModeBarProps> = ({
  isFullscreen,
  tabSwitchCount,
  warningVisible,
  isTimed,
  isPaper,
  onToggleFullscreen,
  onDismissWarning,
}) => {
  return (
    <>
      <button
        type="button"
        onClick={onToggleFullscreen}
        title={isFullscreen ? 'Thoát toàn màn hình' : 'Chế độ tập trung toàn màn hình'}
        aria-label={isFullscreen ? 'Thoát toàn màn hình' : 'Bật chế độ toàn màn hình'}
        className={`px-2 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 border transition cursor-pointer ${
          isFullscreen
            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
            : isPaper
            ? 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
            : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
        }`}
      >
        {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
        <span className="hidden xl:inline">{isFullscreen ? 'Thoát FS' : 'Tập Trung'}</span>
      </button>

      {isTimed && warningVisible && tabSwitchCount > 0 && (
        <div
          role="alert"
          className="fixed bottom-4 left-4 z-50 max-w-sm rounded-2xl border border-amber-400/50 bg-slate-900/95 text-amber-100 px-4 py-3 shadow-2xl flex items-start gap-2.5 text-xs"
        >
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-0.5">
            <div className="font-bold text-amber-300">
              Cảnh báo mất tập trung ({tabSwitchCount} lần rời tab)
            </div>
            <p className="text-slate-300 leading-relaxed">
              Số lần chuyển tab được ghi nhận trong kết quả lượt thi có tính giờ để bạn tự rèn kỷ luật phòng thi.
            </p>
          </div>
          <button
            type="button"
            onClick={onDismissWarning}
            aria-label="Đóng cảnh báo"
            className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
};
