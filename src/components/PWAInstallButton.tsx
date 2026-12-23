import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { canInstall, isInstalled, isIos, installApp } = usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (isInstalled || (!canInstall && !isIos)) return null;

  const handleClick = async () => {
    if (canInstall) {
      await installApp();
    } else if (isIos) {
      setShowIosGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="Cài đặt ứng dụng về màn hình chính"
        aria-label="Cài đặt ứng dụng"
        className="px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 transition cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden xl:inline">Cài App</span>
      </button>

      {showIosGuide && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-3 text-slate-900 dark:text-slate-100 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Share className="w-4 h-4 text-sky-500" />
                Cài đặt trên iPhone / iPad
              </h3>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                aria-label="Đóng hướng dẫn"
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <li>Nhấn vào nút <strong>Chia sẻ (Share)</strong> ở thanh dưới của trình duyệt Safari.</li>
              <li>Cuộn xuống và chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong>.</li>
              <li>Nhấn <strong>Thêm (Add)</strong> để mở V-ACT 2027 như một ứng dụng độc lập.</li>
            </ol>
          </div>
        </div>
      )}
    </>
  );
};
