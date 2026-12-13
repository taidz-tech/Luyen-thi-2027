import React, { useState } from 'react';
import { Copy, Check, ExternalLink, ShieldAlert, X } from 'lucide-react';

interface FirebaseDomainHelpBannerProps {
  hostname: string;
  consoleUrl: string;
  onDismiss?: () => void;
}

export const FirebaseDomainHelpBanner: React.FC<FirebaseDomainHelpBannerProps> = ({
  hostname,
  consoleUrl,
  onDismiss,
}) => {
  const [copied, setCopied] = useState(false);

  const safeHost =
    hostname || (typeof window !== 'undefined' ? window.location.hostname : '');

  const handleCopy = async () => {
    if (!safeHost) return;
    try {
      await navigator.clipboard.writeText(safeHost);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback copy if clipboard API blocked
      const input = document.createElement('input');
      input.value = safeHost;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    }
  };

  return (
    <div
      data-testid="firebase-domain-help-banner"
      className="p-4 rounded-2xl bg-amber-500/12 border border-amber-400/40 text-amber-100 text-xs space-y-3 shadow-lg"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-amber-300 text-xs sm:text-sm">
              Cần cấp phép tên miền Render trên Firebase để bật Đăng Nhập Google (15 giây)
            </div>
            <p className="text-amber-100/85 mt-0.5 leading-relaxed">
              Google chặn popup đăng nhập từ tên miền mới cho đến khi bạn thêm tên miền Render vào danh sách được phép của Firebase (chỉ làm 1 lần duy nhất):
            </p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="text-amber-300/80 hover:text-white p-1 cursor-pointer shrink-0"
            aria-label="Đóng hướng dẫn tên miền"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Hostname copy bar */}
      {safeHost && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950/80 border border-amber-500/30">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] text-slate-400 shrink-0">Tên miền web hiện tại:</span>
            <code className="font-mono font-bold text-amber-300 truncate">{safeHost}</code>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] flex items-center gap-1.5 cursor-pointer transition shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Đã sao chép!' : 'Sao chép tên miền'}</span>
          </button>
        </div>
      )}

      {/* 3 clear steps */}
      <ol className="list-decimal list-inside space-y-1 text-[11px] sm:text-xs text-amber-100/90 leading-relaxed pl-0.5">
        <li>
          Bấm nút <strong className="text-white">Mở Cài Đặt Firebase</strong> bên dưới (đăng nhập bằng Gmail quản trị của bạn).
        </li>
        <li>
          Chọn tab <strong className="text-white">Miền được ủy quyền (Authorized domains)</strong> → bấm <strong className="text-white">Thêm miền (Add domain)</strong>.
        </li>
        <li>
          Dán tên miền <code className="font-mono text-amber-300">{safeHost || 'ten-web.onrender.com'}</code> rồi bấm <strong className="text-white">Thêm (Add)</strong>, sau đó quay lại đây bấm F5 tải lại trang.
        </li>
      </ol>

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <a
          href={consoleUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition shadow"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Mở Cài Đặt Firebase (Authorized Domains)</span>
        </a>
        <span className="text-[11px] text-amber-200/75">
          Lưu ý: Thí sinh trên Render vẫn đọc được đề & sách đã đẩy lên đám mây ngay cả khi dùng Email/Mật khẩu.
        </span>
      </div>
    </div>
  );
};
