import React, { useState } from 'react';
import { User } from '../types';
import { CloudSyncService } from '../services/cloudSync';
import { PRIMARY_ADMIN_EMAIL, PRIMARY_RENDER_DOMAIN } from '../services/firebase';
import { classifyFirebaseAuthError, ClassifiedAuthError } from '../utils/pdfChunkUtils';
import { FirebaseDomainHelpBanner } from './FirebaseDomainHelpBanner';
import {
  GraduationCap,
  Lock,
  UserPlus,
  Mail,
  KeyRound,
  User as UserIcon,
  School,
  Cloud,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  Eye,
  EyeOff,
  Sun,
  Moon,
} from 'lucide-react';
import type { ThemeMode } from '../utils/theme';

interface AuthModalProps {
  onAuthSuccess: (user: User, welcomeNotice?: string) => void;
  totalExamsCount: number;
  totalBooksCount: number;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  onAuthSuccess,
  totalExamsCount,
  totalBooksCount,
  theme,
  onToggleTheme,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [school, setSchool] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [authHelp, setAuthHelp] = useState<ClassifiedAuthError | null>(null);

  const currentHost =
    typeof window !== 'undefined' && window.location.hostname
      ? window.location.hostname
      : PRIMARY_RENDER_DOMAIN;

  const clearAlerts = () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setAuthHelp(null);
  };

  const handleSwitchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    clearAlerts();
  };

  const handleGoogleSignIn = async () => {
    clearAlerts();
    setGoogleLoading(true);
    try {
      const user = await CloudSyncService.signInWithGoogle();
      const notice =
        user.role === 'admin'
          ? `Chào mừng Quản Trị Viên (${user.email})! Hệ thống đang tự động đồng bộ toàn bộ đề thi & sách 3D lên đám mây.`
          : `Chào mừng ${user.name}! Toàn bộ đề thi & thư viện sách 3D từ Quản Trị Viên đã sẵn sàng cho bạn.`;
      onAuthSuccess(user, notice);
    } catch (err: any) {
      const classified = classifyFirebaseAuthError(
        err,
        currentHost,
        CloudSyncService.getProjectId()
      );
      if (classified.needsAuthorizedDomain || classified.needsEmailPasswordProvider) {
        setAuthHelp(classified);
      } else if (classified.code !== 'auth/popup-closed-by-user') {
        setErrorMsg(classified.message);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmitEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Vui lòng nhập địa chỉ Email hợp lệ.');
      return;
    }

    if (!password || password.length < 6) {
      setErrorMsg('Mật khẩu cần có tối thiểu 6 ký tự.');
      return;
    }

    if (mode === 'register') {
      if (!name.trim() || name.trim().length < 2) {
        setErrorMsg('Vui lòng nhập đầy đủ Họ và tên của thí sinh.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Mật khẩu xác nhận không khớp. Vui lòng kiểm tra lại.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const user = await CloudSyncService.signInWithEmail(cleanEmail, password);
        const isUnverifiedAdminEmail =
          cleanEmail === PRIMARY_ADMIN_EMAIL && user.role !== 'admin';
        const notice = isUnverifiedAdminEmail
          ? `Bạn đã đăng nhập ${cleanEmail}. Để kích hoạt đầy đủ quyền Quản Trị & đồng bộ đề lên đám mây, hãy đăng xuất và chọn "Đăng Nhập Nhanh Bằng Google" với tài khoản này.`
          : `Đăng nhập thành công (${user.email})! Toàn bộ đề thi & sách 3D đã được đồng bộ.`;
        onAuthSuccess(user, notice);
      } else {
        const user = await CloudSyncService.registerWithEmail({
          name: name.trim(),
          school: school.trim() || 'Thí Sinh Ôn Thi THPTQG & V-ACT 2027',
          email: cleanEmail,
          password,
        });
        const notice =
          cleanEmail === PRIMARY_ADMIN_EMAIL
            ? `Đã tạo tài khoản ${cleanEmail}. Để mở quyền Quản Trị Đám Mây, hãy dùng nút "Đăng Nhập Nhanh Bằng Google" bằng đúng email này.`
            : `Đăng ký tài khoản đám mây thành công cho ${user.name}! Tài khoản của bạn dùng được trên mọi thiết bị và luôn có đủ đề thi & sách 3D mới nhất.`;
        onAuthSuccess(user, notice);
      }
    } catch (err: any) {
      const classified = classifyFirebaseAuthError(
        err,
        currentHost,
        CloudSyncService.getProjectId()
      );
      if (classified.needsEmailPasswordProvider || classified.needsAuthorizedDomain) {
        setAuthHelp(classified);
      } else {
        setErrorMsg(classified.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    clearAlerts();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Hãy nhập địa chỉ Email của bạn vào ô Email trước khi bấm Quên mật khẩu.');
      return;
    }
    setResetLoading(true);
    try {
      await CloudSyncService.sendPasswordReset(cleanEmail);
      setInfoMsg(
        `Đã gửi đường dẫn đặt lại mật khẩu đến ${cleanEmail}. Hãy kiểm tra hộp thư đến hoặc thư mục Spam.`
      );
    } catch (err: any) {
      const classified = classifyFirebaseAuthError(
        err,
        currentHost,
        CloudSyncService.getProjectId()
      );
      setErrorMsg(classified.message);
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="relative z-10 min-h-screen flex items-center justify-center px-4 py-12 sm:py-12">
      {/* Top-right Dark / Light Background Theme Switch (available right from login screen) */}
      <div className="fixed top-4 right-4 z-40">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
          title={theme === 'dark' ? 'Chuyển sang nền Sáng' : 'Chuyển sang nền Tối'}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-white/90 dark:bg-slate-900/90 hover:bg-white dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-amber-300 shadow-lg backdrop-blur-md text-xs font-bold transition cursor-pointer"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-4 h-4 text-amber-400" />
              <span>Nền Sáng</span>
            </>
          ) : (
            <>
              <Moon className="w-4 h-4 text-indigo-600" />
              <span>Nền Tối</span>
            </>
          )}
        </button>
      </div>

      <div className="w-full max-w-md space-y-5">
        {/* Royal Portal Brand Header */}
        <div className="text-center space-y-2.5">
          <div className="inline-flex items-center justify-center p-3 rounded-2xl bg-amber-500/15 dark:bg-gradient-to-tr dark:from-amber-500/20 dark:via-amber-400/15 dark:to-transparent border border-amber-500/40 text-amber-600 dark:text-amber-400 shadow-lg shadow-amber-500/10">
            <GraduationCap className="w-8 h-8" />
          </div>
          <div>
            <div className="inline-flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:bg-gradient-to-r dark:from-amber-200 dark:via-amber-300 dark:to-amber-500 dark:bg-clip-text dark:text-transparent">
                Cổng Luyện Thi THPTQG &amp; V-ACT 2027
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
              Tài khoản cá nhân đồng bộ đám mây — học mọi nơi, giữ trọn 100% đề thi &amp; sách 3D
            </p>
          </div>
        </div>

        {/* Auth Card */}
        <div className="bg-white/95 dark:bg-slate-900/90 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5">
          {/* Mode Tabs */}
          <div
            role="tablist"
            aria-label="Chế độ tài khoản"
            className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-950/90 border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => handleSwitchMode('login')}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                mode === 'login'
                  ? 'bg-amber-500 text-slate-950 shadow-md'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Lock className="w-4 h-4" />
              <span>Đăng Nhập</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => handleSwitchMode('register')}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                mode === 'register'
                  ? 'bg-amber-500 text-slate-950 shadow-md'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span className="whitespace-nowrap">Đăng Ký Mới</span>
            </button>
          </div>

          {/* Alerts & Firebase Console Help */}
          {errorMsg && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-rose-500/12 border border-rose-500/35 text-rose-200 text-xs flex items-start gap-2.5 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div
              role="status"
              className="p-3.5 rounded-2xl bg-emerald-500/12 border border-emerald-500/35 text-emerald-200 text-xs flex items-start gap-2.5 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {authHelp && (
            <FirebaseDomainHelpBanner
              mode={authHelp.needsEmailPasswordProvider ? 'email-password-provider' : 'authorized-domain'}
              hostname={authHelp.hostname}
              consoleUrl={authHelp.consoleUrl}
              providersConsoleUrl={authHelp.providersConsoleUrl}
              onDismiss={() => setAuthHelp(null)}
            />
          )}

          {/* 1-Click Google Cloud Sign-In */}
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={googleLoading || loading}
            className="w-full py-3 px-4 rounded-2xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 font-bold text-xs sm:text-sm shadow-lg transition flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
          >
            {googleLoading ? (
              <RefreshCw className="w-4 h-4 text-sky-400 dark:text-sky-600 animate-spin" />
            ) : (
              <Cloud className="w-4 h-4 text-sky-400 dark:text-sky-600" />
            )}
            <span>
              {googleLoading
                ? 'Đang kết nối Google...'
                : 'Đăng Nhập Nhanh Bằng Google'}
            </span>
          </button>

          {/* Divider */}
          <div className="relative flex items-center justify-center">
            <div className="w-full border-t border-slate-200 dark:border-slate-800" />
            <span className="px-3 text-[11px] text-slate-500 bg-white dark:bg-slate-900 whitespace-nowrap">
              hoặc dùng Email &amp; Mật khẩu riêng
            </span>
            <div className="w-full border-t border-slate-200 dark:border-slate-800" />
          </div>

          {/* Email / Password Form */}
          <form onSubmit={handleSubmitEmailAuth} className="space-y-3.5" noValidate>
            {mode === 'register' && (
              <>
                <div>
                  <label
                    htmlFor="auth-fullname"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Họ và tên thí sinh
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-fullname"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ví dụ: Nguyễn Minh Anh"
                      autoComplete="name"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-amber-500 dark:focus:border-amber-400 transition"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="auth-school"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Trường THPT / Lớp
                  </label>
                  <div className="relative">
                    <School className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-school"
                      type="text"
                      value={school}
                      onChange={(e) => setSchool(e.target.value)}
                      placeholder="Ví dụ: THPT Chuyên Lê Hồng Phong - 12A1"
                      autoComplete="organization"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-amber-500 dark:focus:border-amber-400 transition"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Địa chỉ Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tenban@gmail.com"
                  autoComplete="email"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-amber-500 dark:focus:border-amber-400 transition"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Mật khẩu
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={resetLoading}
                    className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:text-amber-500 dark:hover:text-amber-300 cursor-pointer disabled:opacity-50"
                  >
                    {resetLoading ? 'Đang gửi email...' : 'Quên mật khẩu?'}
                  </button>
                )}
              </div>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Tối thiểu 6 ký tự"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-amber-500 dark:focus:border-amber-400 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Nhập lại mật khẩu
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu để xác nhận"
                    autoComplete="new-password"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-amber-500 dark:focus:border-amber-400 transition"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || googleLoading}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-extrabold text-sm shadow-lg shadow-amber-500/15 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {loading ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : mode === 'login' ? (
                <Lock className="w-4 h-4" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              <span>
                {loading
                  ? 'Đang xác thực đám mây...'
                  : mode === 'login'
                  ? 'Đăng Nhập Vào Phòng Thi'
                  : 'Đăng Ký Tài Khoản Thí Sinh'}
              </span>
            </button>
          </form>

          {/* Cloud Shared Catalog Assurance Footer */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 space-y-2 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-slate-800 dark:text-slate-300">
              <span className="flex items-center gap-1.5 font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                Kho học liệu đám mây:
              </span>
              <span className="tabular-nums whitespace-nowrap shrink-0 text-amber-600 dark:text-amber-300 font-bold">
                {totalExamsCount} đề • {totalBooksCount} sách 3D
              </span>
            </div>
            <p>
              Mỗi thí sinh đăng ký/đăng nhập bằng Email cá nhân hoặc Google sẽ lưu riêng lịch sử làm bài trên mọi thiết bị và luôn thấy đầy đủ 100% đề thi &amp; sách 3D do Quản Trị Viên (<span className="text-amber-600 dark:text-amber-300 font-medium">{PRIMARY_ADMIN_EMAIL}</span>) tải lên.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
