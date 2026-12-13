import React, { useState } from 'react';
import { StorageService } from '../services/storage';
import { CloudSyncService } from '../services/cloudSync';
import { classifyFirebaseAuthError, ClassifiedAuthError } from '../utils/pdfChunkUtils';
import { FirebaseDomainHelpBanner } from './FirebaseDomainHelpBanner';
import { User } from '../types';
import { GraduationCap, Lock, Mail, User as UserIcon, School, Sparkles, ArrowRight, CheckCircle2, AlertCircle, Shield, Cloud, RefreshCw } from 'lucide-react';

interface AuthScreenProps {
  onSuccess: (user: User) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onSuccess }) => {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Register fields
  const [name, setName] = useState('');
  const [school, setSchool] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [authHelp, setAuthHelp] = useState<ClassifiedAuthError | null>(null);
  const [showLocalFallbackBtn, setShowLocalFallbackBtn] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleGoogleSignIn = async () => {
    setError(null);
    setAuthHelp(null);
    setShowLocalFallbackBtn(false);
    setGoogleLoading(true);
    try {
      const cloudUser = await CloudSyncService.signInWithGoogle();
      StorageService.setCloudUserSession(cloudUser);
      setSuccessMsg(
        cloudUser.role === 'admin'
          ? 'Đăng nhập Quản Trị Viên Google thành công! Đang đồng bộ đề thi & sách 3D lên đám mây...'
          : 'Đăng nhập Google thành công! Đang mở kho đề & sách 3D...'
      );
      setTimeout(() => onSuccess(cloudUser), 350);
    } catch (err: any) {
      const classified = classifyFirebaseAuthError(
        err,
        typeof window !== 'undefined' ? window.location.hostname : '',
        CloudSyncService.getProjectId()
      );
      if (classified.needsAuthorizedDomain || classified.needsEmailPasswordProvider) {
        setAuthHelp(classified);
      } else {
        setError(classified.message);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleLocalFallbackLogin = () => {
    setError(null);
    const res = StorageService.login(email, password);
    if (res.success && res.user) {
      onSuccess(res.user);
    } else {
      setError(res.error || 'Email hoặc mật khẩu không chính xác trên thiết bị này.');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAuthHelp(null);
    setShowLocalFallbackBtn(false);
    if (!email || !password) {
      setError('Vui lòng nhập đầy đủ Email và Mật khẩu.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { user, emailVerified } = await CloudSyncService.signInWithEmailPassword(email, password);
      StorageService.setCloudUserSession(user);
      setSuccessMsg(
        user.role === 'admin'
          ? emailVerified
            ? 'Đăng nhập Quản Trị Viên Đám Mây thành công! Mọi đề thi & sách 3D đã sẵn sàng đồng bộ.'
            : 'Đăng nhập thành công! Lưu ý: hãy xác minh Email Quản Trị trong Gmail để bật quyền đẩy đề/sách lên Đám Mây.'
          : 'Đăng nhập tài khoản Đám Mây thành công! Đang tải kho đề & sách 3D...'
      );
      setTimeout(() => onSuccess(user), 350);
    } catch (err: any) {
      const classified = classifyFirebaseAuthError(
        err,
        typeof window !== 'undefined' ? window.location.hostname : '',
        CloudSyncService.getProjectId()
      );
      if (classified.needsEmailPasswordProvider) {
        setAuthHelp(classified);
        // Only reveal explicit local-only entry if a matching local account already exists on this browser
        const localCheck = StorageService.checkLocalCredentialsOnly(email, password);
        setShowLocalFallbackBtn(localCheck);
      } else if (classified.needsAuthorizedDomain) {
        setAuthHelp(classified);
      } else {
        // Also check if user has a legacy local-only account from before Cloud Auth upgrade
        const localCheck = StorageService.checkLocalCredentialsOnly(email, password);
        if (localCheck) {
          setError(
            'Tài khoản này trước đây chỉ được tạo cục bộ trên trình duyệt này, chưa có trên Đám Mây Firebase. Hãy đăng ký lại 1 lần để đưa lên Đám Mây (dùng mọi thiết bị), hoặc bấm nút vào tạm bên dưới.'
          );
          setShowLocalFallbackBtn(true);
        } else {
          setError(classified.message);
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAuthHelp(null);
    setShowLocalFallbackBtn(false);
    if (!name || !email || !school || !password) {
      setError('Vui lòng điền đầy đủ các thông tin: Họ tên, Email, Trường học, Mật khẩu.');
      return;
    }
    if (password.length < 6) {
      setError('Mật khẩu tự đặt phải có ít nhất 6 ký tự.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Xác nhận mật khẩu không khớp.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { user, emailVerificationSent } = await CloudSyncService.registerWithEmailPassword(
        name,
        email,
        school,
        password
      );
      StorageService.setCloudUserSession(user);
      setSuccessMsg(
        emailVerificationSent
          ? 'Đăng ký tài khoản Đám Mây thành công (dùng được trên mọi thiết bị & Render)! Đã gửi email xác minh vào hộp thư của bạn. Đang vào phòng thi...'
          : 'Đăng ký tài khoản Đám Mây thành công (dùng được trên mọi thiết bị & Render)! Đang vào phòng thi...'
      );
      setTimeout(() => onSuccess(user), 900);
    } catch (err: any) {
      const classified = classifyFirebaseAuthError(
        err,
        typeof window !== 'undefined' ? window.location.hostname : '',
        CloudSyncService.getProjectId()
      );
      if (classified.needsEmailPasswordProvider || classified.needsAuthorizedDomain) {
        setAuthHelp(classified);
      } else {
        setError(classified.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 sm:p-6 z-10">
      <div className="w-full max-w-xl">
        {/* Top Emblem & Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center p-3.5 rounded-2xl bg-gradient-to-br from-amber-500/20 via-amber-400/10 to-transparent border border-amber-500/30 shadow-2xl shadow-amber-500/10 mb-4 animate-gold-pulse">
            <GraduationCap className="w-10 h-10 text-amber-400" />
          </div>
          <div className="flex items-center justify-center gap-2 mb-2">
            <span className="px-3.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold tracking-wider uppercase flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              Chuẩn Cấu Trúc Khảo Thí Quốc Gia 2027
            </span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight bg-gradient-to-r from-amber-200 via-amber-400 to-amber-100 bg-clip-text text-transparent drop-shadow-sm">
            Cổng Luyện Thi Hoàng Gia 2027
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-300 max-w-md mx-auto">
            Hệ thống thi thử & ôn tập trọng điểm <span className="text-amber-400 font-semibold">THPTQG & V-ACT 2027</span> đồng bộ đám mây trên mọi thiết bị.
          </p>
        </div>

        {/* Main Card */}
        <div className="bg-slate-900/85 backdrop-blur-xl border border-slate-700/80 rounded-2xl shadow-2xl shadow-black/80 p-6 sm:p-8 relative overflow-hidden">
          {/* Subtle top color bar */}
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-500 via-sky-400 to-amber-400" />

          {/* Tab Selector */}
          <div className="flex p-1 bg-slate-950/60 rounded-xl border border-slate-800 mb-6">
            <button
              type="button"
              onClick={() => { setTab('login'); setError(null); setAuthHelp(null); setShowLocalFallbackBtn(false); }}
              className={`flex-1 py-2.5 text-sm font-semibold rounded-lg transition-all flex items-center justify-center gap-2 ${
                tab === 'login'
                  ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md shadow-amber-500/25 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Lock className="w-4 h-4" />
              Đăng Nhập
            </button>
            <button
              type="button"
              onClick={() => { setTab('register'); setError(null); setAuthHelp(null); setShowLocalFallbackBtn(false); }}
              className={`flex-1 py-2.5 text-sm font-semibold rounded-lg transition-all flex items-center justify-center gap-2 ${
                tab === 'register'
                  ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md shadow-amber-500/25 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <UserIcon className="w-4 h-4" />
              Đăng Ký Thí Sinh Mới
            </button>
          </div>

          {/* Feedback messages */}
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs sm:text-sm flex items-start gap-2.5 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {authHelp && (
            <div className="mb-4 animate-in fade-in">
              <FirebaseDomainHelpBanner
                mode={authHelp.needsEmailPasswordProvider ? 'email-password-provider' : 'authorized-domain'}
                hostname={authHelp.hostname}
                consoleUrl={authHelp.consoleUrl}
                providersConsoleUrl={authHelp.providersConsoleUrl}
                onDismiss={() => setAuthHelp(null)}
              />
            </div>
          )}

          {showLocalFallbackBtn && (
            <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>Bạn có thể vào tạm tài khoản cục bộ trên trình duyệt này (lưu ý: không tự đồng bộ sang máy khác cho tới khi bật Email/Password hoặc đăng nhập Google).</span>
              <button
                type="button"
                onClick={handleLocalFallbackLogin}
                className="px-3 py-1.5 rounded-lg bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/50 text-amber-200 font-bold text-xs shrink-0 cursor-pointer transition"
              >
                Vào Tạm Chế Độ Cục Bộ
              </button>
            </div>
          )}

          {successMsg && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs sm:text-sm flex items-start gap-2.5 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Google Cloud Sign-In (Primary for Admin Cloud Sync & Instant Cross-Device Student Access) */}
          <div className="mb-5">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={googleLoading || isSubmitting}
              className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-sm shadow-lg transition-all flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
            >
              <Cloud className="w-4 h-4 text-sky-600" />
              <span>
                {googleLoading
                  ? 'Đang kết nối tài khoản Google...'
                  : 'Đăng Nhập Nhanh Bằng Google (Đồng Bộ Đám Mây)'}
              </span>
            </button>
            <div className="flex items-center gap-3 my-4">
              <div className="h-px flex-1 bg-slate-800" />
              <span className="text-[11px] text-slate-500 font-medium">hoặc dùng Tài khoản Email & Mật khẩu Đám Mây</span>
              <div className="h-px flex-1 bg-slate-800" />
            </div>
          </div>

          {/* Login Form */}
          {tab === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-amber-400" />
                  Email tài khoản
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Nhập email của bạn để đăng nhập"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950/70 border border-slate-700/70 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition-all text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  Mật khẩu bảo mật
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950/70 border border-slate-700/70 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition-all text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting || googleLoading}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-bold text-sm tracking-wide shadow-lg shadow-amber-500/30 hover:scale-[1.01] active:scale-[0.99] transition-all flex items-center justify-center gap-2 mt-2 cursor-pointer disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Đang xác thực trên Đám Mây...
                  </>
                ) : (
                  <>
                    Vào Phòng Thi / Bảng Điều Khiển
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          ) : (
            /* Register Form for Candidates */
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1 flex items-center gap-1.5">
                  <UserIcon className="w-3.5 h-3.5 text-amber-400" />
                  Họ và tên thí sinh
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ví dụ: Nguyễn Văn An"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-950/70 border border-slate-700/70 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-amber-400" />
                  Email cá nhân
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Ví dụ: thisinh2027@gmail.com"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-950/70 border border-slate-700/70 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1 flex items-center gap-1.5">
                  <School className="w-3.5 h-3.5 text-amber-400" />
                  Trường THPT / Đơn vị học tập
                </label>
                <input
                  type="text"
                  required
                  value={school}
                  onChange={(e) => setSchool(e.target.value)}
                  placeholder="Ví dụ: THPT Chuyên Lê Hồng Phong"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-950/70 border border-slate-700/70 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    Mật khẩu tự đặt
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tối thiểu 6 ký tự"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950/70 border border-slate-700/70 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                    Nhập lại mật khẩu
                  </label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Khớp với mật khẩu trên"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950/70 border border-slate-700/70 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting || googleLoading}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-bold text-sm tracking-wide shadow-lg shadow-amber-500/30 hover:scale-[1.01] transition-all flex items-center justify-center gap-2 mt-3 cursor-pointer disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Đang tạo tài khoản Đám Mây...
                  </>
                ) : (
                  <>
                    Hoàn Tất Đăng Ký & Vào Phòng Thi
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* Secure privacy notice */}
          <div className="mt-6 pt-4 border-t border-slate-800 text-center">
            <div className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <Shield className="w-3.5 h-3.5 text-amber-400" />
              <span>Tài khoản & kho đề được đồng bộ qua Đám Mây Firebase — đăng nhập chung trên mọi thiết bị & trình duyệt.</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
