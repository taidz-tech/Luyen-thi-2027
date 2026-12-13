import React, { useState } from 'react';
import { Copy, Check, ExternalLink, ShieldAlert, X, KeyRound } from 'lucide-react';

interface FirebaseDomainHelpBannerProps {
  mode?: 'authorized-domain' | 'email-password-provider';
  hostname: string;
  consoleUrl: string;
  providersConsoleUrl?: string;
  onDismiss?: () => void;
}

export const FirebaseDomainHelpBanner: React.FC<FirebaseDomainHelpBannerProps> = ({
  mode = 'authorized-domain',
  hostname,
  consoleUrl,
  providersConsoleUrl,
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

  if (mode === 'email-password-provider') {
    const targetUrl =
      providersConsoleUrl ||
      consoleUrl.replace(/\/authentication\/settings$/, '/authentication/providers');

    return (
      <div
        data-testid="firebase-email-provider-help-banner"
        className="p-4 rounded-2xl bg-sky-500/12 border border-sky-400/40 text-sky-100 text-xs space-y-3 shadow-lg"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <KeyRound className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-sky-300 text-xs sm:text-sm">
                Bật Đăng Nhập Email & Mật Khẩu Đám Mây trên Firebase (chỉ làm 1 lần — 10 giây)
              </div>
              <p className="text-sky-100/85 mt-0.5 leading-relaxed">
                Để tài khoản thí sinh & quản trị đăng ký bằng Email hoạt động đồng bộ trên <strong>mọi thiết bị, mọi tài khoản Chrome và web Render</strong> (không bao giờ bị mất tài khoản khi đổi máy), hãy bật tùy chọn Email/Password trên Firebase:
              </p>
            </div>
          </div>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="text-sky-300/80 hover:text-white p-1 cursor-pointer shrink-0"
              aria-label="Đóng hướng dẫn Email/Password"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <ol className="list-decimal list-inside space-y-1 text-[11px] sm:text-xs text-sky-100/90 leading-relaxed pl-0.5">
          <li>
            Bấm nút <strong className="text-white">Mở Cài Đặt Sign-in Method</strong> bên dưới (đăng nhập Gmail chủ dự án).
          </li>
          <li>
            Bấm <strong className="text-white">Add new provider</strong> → chọn <strong className="text-white">Email/Password</strong>.
          </li>
          <li>
            Gạt bật công tắc <strong className="text-white">Enable</strong> đầu tiên → bấm <strong className="text-white">Save</strong>, sau đó quay lại đây đăng nhập hoặc đăng ký lại là đồng bộ toàn cầu!
          </li>
        </ol>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <a
            href={targetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-xs transition shadow"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Mở Cài Đặt Sign-in Method (Email/Password)</span>
          </a>
        </div>
      </div>
    );
  }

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
          Bấm nút <strong className="text-white">Mở Cài Đặt Firebase</strong> bên dưới (lưu ý mở đúng dự án đang nối với web: <code className="font-mono text-amber-300">{consoleUrl.match(/project\/([^/]+)/)?.[1] || 'gen-lang-client-0244611000'}</code>).
        </li>
        <li>
          Chọn tab <strong className="text-white">Miền được ủy quyền (Authorized domains)</strong> → bấm <strong className="text-white">Thêm miền (Add domain)</strong>.
        </li>
        <li>
          Dán tên miền <code className="font-mono text-amber-300">{safeHost || 'thptqg-vact-2027-academy.onrender.com'}</code> rồi bấm <strong className="text-white">Thêm (Add)</strong>, sau đó quay lại đây bấm F5 và đăng nhập 1 lần duy nhất bằng <strong className="text-white">nguyenthetai0309@gmail.com</strong>.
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
          Lưu ý: Thí sinh mở <code className="font-mono">thptqg-vact-2027-academy.onrender.com</code> luôn làm đề &amp; đọc sách 3D ngay mà KHÔNG cần đăng nhập.
        </span>
      </div>
    </div>
  );
};
