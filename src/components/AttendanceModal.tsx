import React, { useEffect, useState } from 'react';
import { User } from '../types';
import { StorageService } from '../services/storage';
import { CloudSyncService } from '../services/cloudSync';
import {
  Calendar, CheckCircle2, AlertCircle, Flame, Send,
  X, RefreshCw, Activity, ArrowRight
} from 'lucide-react';

interface AttendanceModalProps {
  currentUser: User;
  onClose: () => void;
  onStartExam?: () => void;
}

export const AttendanceModal: React.FC<AttendanceModalProps> = ({
  currentUser,
  onClose,
  onStartExam,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const todayStr = StorageService.getTodayDateString();

  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [reminderSuccessMsg, setReminderSuccessMsg] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    const bump = () => setRefreshTick((t) => t + 1);
    window.addEventListener('vact_attendance_updated', bump);
    window.addEventListener('vact_exams_updated', bump);
    return () => {
      window.removeEventListener('vact_attendance_updated', bump);
      window.removeEventListener('vact_exams_updated', bump);
    };
  }, []);

  const handleRefreshCloud = async () => {
    if (!isAdmin || isSyncing) return;
    setIsSyncing(true);
    try {
      const [cloudAtts, cloudAttRecords] = await Promise.all([
        CloudSyncService.fetchAllAttemptsForAdmin(),
        CloudSyncService.fetchAttendanceForAdmin(selectedDate),
      ]);
      if (cloudAtts.length > 0) StorageService.mergeCloudAttempts(cloudAtts);
      if (cloudAttRecords.length > 0) StorageService.mergeCloudAttendance(cloudAttRecords);
      setRefreshTick((t) => t + 1);
    } finally {
      setIsSyncing(false);
    }
  };

  // Candidate Data
  const streak = StorageService.getUserAttendanceStreak(currentUser.id);
  const candidateHistory = StorageService.getUserAttendanceHistory(currentUser.id);
  const todayRecord = candidateHistory.find((r) => r.date === todayStr);

  // Admin Data: Unified attendance reconciled across users + daily presence + ALL local/cloud attempts
  void refreshTick;
  const allUsersAttendance = StorageService.getUnifiedAttendanceRows(selectedDate);
  const completedCount = allUsersAttendance.filter((u) => u.status === 'completed').length;
  const activeOnlyCount = allUsersAttendance.filter((u) => u.status === 'active').length;
  const attendedCount = allUsersAttendance.filter((u) => u.attended).length;
  const totalStudents = allUsersAttendance.length;
  const attendancePercent = totalStudents > 0 ? Math.round((attendedCount / totalStudents) * 100) : 0;
  const totalExamsToday = allUsersAttendance.reduce(
    (acc, u) => acc + u.examsCompletedCount,
    0
  );

  const handleSendReminder = (targetUserId: string) => {
    const notif = StorageService.sendStudyReminder(currentUser.email, targetUserId);
    setReminderSuccessMsg(`Đã gửi thông báo nhắc nhở học tập thành công tới thí sinh!`);
    setTimeout(() => setReminderSuccessMsg(null), 4000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md animate-in fade-in select-none">
      <div className="relative w-full max-w-4xl max-h-[92vh] flex flex-col rounded-3xl bg-slate-900 border border-amber-500/30 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-slate-950/80 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/40">
              <Calendar className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-extrabold text-white">
                  {isAdmin ? 'Sổ Điểm Danh & Chuyên Cần Toàn Trường 2027' : 'Nhật Ký Điểm Danh & Chuỗi Học Tập Hằng Ngày'}
                </h3>
                <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40">
                  {todayStr}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {isAdmin
                  ? 'Theo dõi sĩ số và số lượng bài thi hoàn thành của từng thí sinh mỗi ngày'
                  : 'Mỗi ngày làm ít nhất 1 bài thi để duy trì chuỗi lửa học tập và điểm danh thành công!'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Success Alert */}
        {reminderSuccessMsg && (
          <div className="mx-6 mt-4 p-3 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{reminderSuccessMsg}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* PERSPECTIVE 1: ADMIN SỔ ĐIỂM DANH TOÀN THÍ SINH */}
          {isAdmin ? (
            <div className="space-y-6">
              {/* Top Overview Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Sĩ Số Có Mặt / Đã Điểm Danh:</div>
                  <div className="text-2xl font-black text-amber-400">
                    {attendedCount} / {totalStudents}
                    <span className="text-xs text-slate-500 font-normal"> thí sinh ({attendancePercent}%)</span>
                  </div>
                  <div className="text-[11px] text-emerald-400">
                    ✓ {completedCount} đã nộp bài • {activeOnlyCount} đang học
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Tổng Số Đề Thi Đã Hoàn Thành:</div>
                  <div className="text-2xl font-black text-sky-400">
                    {totalExamsToday} <span className="text-xs text-slate-500 font-normal">lượt bài làm</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Bao gồm cả THPTQG, HSG & V-ACT
                  </div>
                </div>

                {/* Date Filter Selector */}
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                  <label className="text-xs font-semibold text-slate-300 block">
                    Chọn Ngày Kiểm Tra Điểm Danh:
                  </label>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              {/* Table of All Students */}
              <div className="rounded-2xl border border-slate-800 overflow-hidden bg-slate-950 shadow-xl">
                <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white uppercase tracking-wider">
                    Danh Sách Thí Sinh & Trạng Thái Học Tập ({allUsersAttendance.length} thí sinh)
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void handleRefreshCloud()}
                      disabled={isSyncing}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-[11px] font-bold border border-slate-700 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                      Đồng bộ mới nhất
                    </button>
                    <span className="text-xs text-slate-400">
                      Ngày: <strong className="text-amber-400">{selectedDate}</strong>
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="p-3.5 font-semibold">Thí Sinh</th>
                        <th className="p-3.5 font-semibold">Trường THPT</th>
                        <th className="p-3.5 font-semibold text-center">Trạng Thái Điểm Danh</th>
                        <th className="p-3.5 font-semibold text-center">Số Đề Đã Làm</th>
                        <th className="p-3.5 font-semibold">Các Đề Đã Hoàn Thành</th>
                        <th className="p-3.5 font-semibold text-right">Nhắc Nhở</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {allUsersAttendance.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-8 text-center text-slate-400">
                            Chưa có thí sinh nào đăng ký tài khoản email thực tế trên hệ thống. Khi thí sinh đăng ký mới, thông tin điểm danh sẽ tự động cập nhật tại đây.
                          </td>
                        </tr>
                      ) : (
                        allUsersAttendance.map(({ user, status, attended, examsCompletedCount, examTitles, lastActiveAt }) => (
                        <tr key={user.id} className="hover:bg-slate-900/40 transition">
                          <td className="p-3.5 font-bold text-slate-200">
                            <div>{user.name}</div>
                            <div className="text-[10px] text-slate-500 font-normal">
                              {user.email || 'Đồng bộ từ thiết bị khác'}
                              {lastActiveAt
                                ? ` • Hoạt động ${new Date(lastActiveAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`
                                : ''}
                            </div>
                          </td>
                          <td className="p-3.5 text-slate-300">{user.school}</td>
                          <td className="p-3.5 text-center">
                            {status === 'completed' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-[11px] border border-emerald-500/40">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Đã Điểm Danh
                              </span>
                            ) : status === 'active' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/20 text-sky-300 font-bold text-[11px] border border-sky-500/40">
                                <Activity className="w-3.5 h-3.5" />
                                Đang Học / Đã Vào
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300 font-bold text-[11px] border border-rose-500/40">
                                <AlertCircle className="w-3.5 h-3.5" />
                                Vắng / Chưa Vào
                              </span>
                            )}
                          </td>
                          <td className="p-3.5 text-center font-mono font-bold text-amber-400">
                            {examsCompletedCount} bài
                          </td>
                          <td className="p-3.5 text-slate-400 max-w-xs truncate text-[11px]" title={examTitles.join(', ')}>
                            {examTitles.length > 0 ? (
                              examTitles.join(', ')
                            ) : (
                              <span className="text-slate-600 italic">Chưa có đề nào</span>
                            )}
                          </td>
                          <td className="p-3.5 text-right">
                            {!attended && (
                              <button
                                onClick={() => handleSendReminder(user.id)}
                                className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 font-bold text-[11px] transition flex items-center gap-1 ml-auto cursor-pointer"
                                title="Gửi thông báo nhắc nhở thí sinh làm bài"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Nhắc Nhở</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      )))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            /* PERSPECTIVE 2: CANDIDATE LỊCH ĐIỂM DANH & CHUỖI STREAK */
            <div className="space-y-6">
              {/* Candidate Today Status Banner */}
              <div className="p-6 rounded-3xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className={`p-3.5 rounded-2xl border ${
                    todayRecord && todayRecord.examsCompletedCount > 0
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                      : 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                  }`}>
                    {todayRecord && todayRecord.examsCompletedCount > 0 ? (
                      <CheckCircle2 className="w-7 h-7" />
                    ) : (
                      <Flame className="w-7 h-7 animate-pulse" />
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white flex items-center gap-2">
                      <span>Điểm Danh Ngày Hôm Nay ({todayStr}):</span>
                      {todayRecord && todayRecord.examsCompletedCount > 0 ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold border border-emerald-500/40">
                          ĐÃ ĐIỂM DANH THÀNH CÔNG
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-xs font-bold border border-rose-500/40">
                          CHƯA ĐIỂM DANH
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {todayRecord && todayRecord.examsCompletedCount > 0
                        ? `Hôm nay bạn đã hoàn thành ${todayRecord.examsCompletedCount} đề thi. Tinh thần học tập rất tuyệt vời!`
                        : 'Hãy làm ít nhất 1 bài thi ngay bây giờ để được tính điểm danh và duy trì chuỗi học tập nhé!'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  {/* Streak Card */}
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-center shrink-0">
                    <div className="flex items-center justify-center gap-1 text-amber-400 font-extrabold text-lg">
                      <Flame className="w-5 h-5 fill-current" />
                      <span>{streak} Ngày</span>
                    </div>
                    <div className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
                      Chuỗi Liên Tiếp
                    </div>
                  </div>

                  {(!todayRecord || todayRecord.examsCompletedCount === 0) && onStartExam && (
                    <button
                      onClick={() => {
                        onClose();
                        onStartExam();
                      }}
                      className="px-4 py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-amber-500/20 cursor-pointer shrink-0"
                    >
                      <span>Làm 1 Đề Ngay</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Attendance Calendar History */}
              <div className="p-6 rounded-3xl bg-slate-950 border border-slate-800 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <h4 className="text-sm font-bold text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-amber-400" />
                    Lịch Sử Điểm Danh & Hoạt Động 30 Ngày Gần Nhất
                  </h4>
                  <span className="text-xs text-slate-400">
                    Tổng ngày đã tham gia: <strong>{candidateHistory.length} ngày</strong>
                  </span>
                </div>

                <div className="space-y-2">
                  {candidateHistory.length > 0 ? (
                    candidateHistory.slice(0, 10).map((record) => (
                      <div
                        key={record.id}
                        className="p-3.5 rounded-2xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-4 text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold">
                            ✓
                          </div>
                          <div>
                            <div className="font-bold text-white">
                              {record.date} {record.date === todayStr ? '(Hôm nay)' : ''}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Đã hoàn thành: <strong className="text-amber-400">{record.examsCompletedCount} đề thi</strong>
                              {record.examTitles && record.examTitles.length > 0 && (
                                <span className="text-slate-500 ml-1 truncate">({record.examTitles.slice(0, 2).join(', ')})</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="text-right">
                          <span className="text-[10px] px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 font-bold border border-emerald-500/30">
                            Đã Điểm Danh
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="py-8 text-center text-xs text-slate-500">
                      Chưa có lịch sử điểm danh. Hãy hoàn thành đề thi đầu tiên hôm nay!
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
