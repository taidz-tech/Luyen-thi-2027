import React, { useState } from 'react';
import { User, ExamNotification } from '../types';
import { AudioPlayer } from './AudioPlayer';
import { PWAInstallButton } from './PWAInstallButton';
import {
  GraduationCap,
  ShieldCheck,
  LogOut,
  Award,
  BookOpen,
  Bell,
  Mail,
  Clock,
  Check,
  Brain,
  Eye,
  Library,
  CalendarCheck,
  Cloud,
  History,
  Sun,
  Moon,
  Timer,
} from 'lucide-react';
import type { ThemeMode } from '../utils/theme';

interface HeaderProps {
  currentUser: User;
  currentView: 'exams' | 'admin' | 'my_history' | 'leaderboard' | 'documents';
  notifications: ExamNotification[];
  onChangeView: (view: 'exams' | 'admin' | 'my_history' | 'leaderboard' | 'documents') => void;
  onLogout: () => void;
  onSelectExamById?: (examId: string) => void;
  onOpenKnowledgeGraph?: () => void;
  onOpenErrorNotebook?: () => void;
  onOpenVisionTutor?: () => void;
  onOpenAttendance?: () => void;
  onOpenStudyWithMe?: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  currentView,
  notifications,
  onChangeView,
  onLogout,
  onSelectExamById,
  onOpenKnowledgeGraph,
  onOpenErrorNotebook,
  onOpenVisionTutor,
  onOpenAttendance,
  onOpenStudyWithMe,
  theme = 'dark',
  onToggleTheme,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const [showNotifPopover, setShowNotifPopover] = useState(false);

  return (
    <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-950/85 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 px-4 sm:px-6 py-3 transition-all">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-3">
        {/* Logo and title */}
        <div className="flex items-center gap-2 sm:gap-3 w-full md:w-auto md:shrink-0 justify-between md:justify-start">
          <button
            type="button"
            onClick={() => onChangeView('exams')}
            className="flex items-center gap-2 sm:gap-2.5 cursor-pointer group text-left shrink-0"
          >
            <div className="p-2 rounded-xl bg-amber-500/15 dark:bg-gradient-to-tr dark:from-amber-500/20 dark:via-amber-400/20 dark:to-transparent border border-amber-500/40 text-amber-600 dark:text-amber-400 group-hover:scale-105 transition-transform">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="font-extrabold text-sm sm:text-lg text-slate-900 dark:bg-gradient-to-r dark:from-amber-200 dark:to-amber-400 dark:bg-clip-text dark:text-transparent whitespace-nowrap">
                  THPTQG & V-ACT
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  2027
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block whitespace-nowrap">
                Hệ Thống Khảo Thí & Ôn Luyện AI
              </div>
            </div>
          </button>

          {/* Audio player on mobile (constrained cleanly so it never overflows 390px) */}
          <div className="block md:hidden min-w-0 max-w-[165px] overflow-hidden">
            <AudioPlayer />
          </div>
        </div>

        {/* Audio player in desktop middle */}
        <div className="hidden lg:block shrink-0">
          <AudioPlayer />
        </div>

        {/* Navigation & User actions */}
        <div className="flex items-center gap-2 sm:gap-2.5 w-full md:w-auto justify-end flex-wrap">
          {/* Navigation tabs */}
          <button
            type="button"
            onClick={() => onChangeView('exams')}
            className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              currentView === 'exams'
                ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Phòng Thi</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeView('documents')}
            className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              currentView === 'documents'
                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
            }`}
          >
            <Library className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Thư Viện Sách 3D</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeView('leaderboard')}
            className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              currentView === 'leaderboard'
                ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
            }`}
          >
            <Award className="w-4 h-4" />
            <span>Bảng Xếp Hạng</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeView('my_history')}
            className={`px-2.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              currentView === 'my_history'
                ? 'bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/40'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
            }`}
            title="Lịch sử bài làm của tôi"
          >
            <History className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span className="hidden lg:inline">Lịch Sử</span>
          </button>

          {onOpenAttendance && (
            <button
              type="button"
              onClick={onOpenAttendance}
              className="px-2.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 text-amber-700 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 transition-all cursor-pointer"
              title="Điểm danh chuyên cần mỗi ngày"
            >
              <CalendarCheck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span className="hidden sm:inline">Điểm Danh</span>
            </button>
          )}

          {onOpenStudyWithMe && (
            <button
              type="button"
              onClick={onOpenStudyWithMe}
              className="px-2.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 transition-all cursor-pointer"
              title="Study With Me — Đồng hồ Pomodoro tự học"
              aria-label="Study With Me"
            >
              <Timer className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span className="hidden xl:inline">Study With Me</span>
            </button>
          )}

          <PWAInstallButton />

          {/* Admin Dashboard button - ONLY for verified Admin */}
          {isAdmin && (
            <button
              type="button"
              onClick={() => onChangeView('admin')}
              className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all shadow-md cursor-pointer ${
                currentView === 'admin'
                  ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 border border-amber-400'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40 hover:bg-amber-500/25'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Quản Trị Admin</span>
            </button>
          )}

          {/* AI Feature Suite Buttons */}
          {onOpenKnowledgeGraph && (
            <button
              type="button"
              onClick={onOpenKnowledgeGraph}
              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 text-purple-700 dark:text-purple-300 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 transition cursor-pointer"
              title="Xem bản đồ tri thức động và lỗ hổng kiến thức"
              aria-label="Bản Đồ Tri Thức"
            >
              <Brain className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              <span className="hidden xl:inline">Bản Đồ Tri Thức</span>
            </button>
          )}

          {onOpenErrorNotebook && (
            <button
              type="button"
              onClick={onOpenErrorNotebook}
              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 text-rose-700 dark:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 transition cursor-pointer"
              title="Xem sổ tay các câu đã làm sai và tạo mini-test sửa sai"
              aria-label="Sổ Tay Lỗi Sai"
            >
              <BookOpen className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
              <span className="hidden xl:inline">Sổ Tay Lỗi Sai</span>
            </button>
          )}

          {onOpenVisionTutor && (
            <button
              type="button"
              onClick={onOpenVisionTutor}
              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 text-sky-700 dark:text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 transition cursor-pointer"
              title="Gia sư Vision AI: Chụp nháp viết tay & đồ thị"
              aria-label="Gia Sư Vision"
            >
              <Eye className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span className="hidden xl:inline">Gia Sư Vision</span>
            </button>
          )}

          {/* Light / Dark Theme Toggle */}
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
              title={theme === 'dark' ? 'Chuyển sang nền Sáng' : 'Chuyển sang nền Tối'}
              className="p-2 rounded-xl text-slate-600 dark:text-amber-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 transition-all cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4 text-indigo-600" />}
            </button>
          )}

          {/* Notification Bell */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowNotifPopover(!showNotifPopover)}
              className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-amber-500 dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all relative cursor-pointer"
              title="Thông báo kỳ thi"
              aria-label="Thông báo kỳ thi"
            >
              <Bell className="w-4 h-4" />
              {notifications.length > 0 && (
                <>
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-400" />
                </>
              )}
            </button>

            {showNotifPopover && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl p-4 z-50 animate-in fade-in space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
                    <Mail className="w-4 h-4 text-amber-400" />
                    <span>Hộp Thư Thông Báo Kỳ Thi ({notifications.length})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNotifPopover(false)}
                    className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {notifications.map((notif) => (
                    <button
                      type="button"
                      key={notif.id}
                      onClick={() => {
                        setShowNotifPopover(false);
                        if (onSelectExamById) onSelectExamById(notif.examId);
                      }}
                      className="w-full text-left p-3 rounded-xl bg-slate-950/80 border border-slate-800 hover:border-amber-500/40 cursor-pointer transition-all space-y-1.5 group"
                    >
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold">
                          Kỳ Thi Đang Diễn Ra
                        </span>
                        <span className="text-slate-500">
                          {new Date(notif.sentAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <h5 className="text-xs font-bold text-slate-200 group-hover:text-amber-300 transition-colors line-clamp-2">
                        {notif.examTitle}
                      </h5>
                      <div className="text-[11px] text-slate-400 flex items-center justify-between">
                        <span className="flex items-center gap-1 font-mono">
                          <Clock className="w-3 h-3 text-sky-400" />
                          {notif.timeMinutes ? `${notif.timeMinutes} phút` : 'Vô thời hạn'}
                        </span>
                        <span className="text-emerald-400 font-semibold text-[10px] flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          Sẵn sàng làm bài
                        </span>
                      </div>
                    </button>
                  ))}

                  {notifications.length === 0 && (
                    <div className="text-center py-6 text-xs text-slate-500">
                      Chưa có thông báo kỳ thi mới nào.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Authenticated Personal Account Info + Logout */}
          <div className="flex items-center gap-2 pl-2 border-l border-slate-800">
            <div className="text-right hidden sm:block">
              <div className="text-xs font-bold text-slate-200 flex items-center justify-end gap-1">
                {isAdmin ? (
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : (
                  <Cloud className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                )}
                <span className="max-w-[140px] truncate">{currentUser.name}</span>
              </div>
              <div className="text-[10px] text-slate-400 truncate max-w-[160px]">
                {currentUser.email || currentUser.school}
              </div>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-rose-300 hover:bg-rose-500/10 border border-slate-800 hover:border-rose-500/30 transition-all flex items-center gap-1.5 cursor-pointer"
              title="Đăng xuất tài khoản"
              aria-label="Đăng xuất tài khoản"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Đăng xuất</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
