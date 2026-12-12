import React, { useState, useEffect } from 'react';
import { StorageService } from '../services/storage';
import { ExamScheduleItem } from '../types';
import { Clock, Zap, Sun, Moon, Flame, Brain, Calendar, Compass, ShieldCheck, CheckCircle2, AlertCircle, Edit3 } from 'lucide-react';

interface VietnamBioClockProps {
  compact?: boolean;
  className?: string;
  onOpenAttendance?: () => void;
  onOpenScheduleSettings?: () => void;
  isAdmin?: boolean;
}

interface BioRhythmState {
  periodName: string;
  phaseIcon: 'morning' | 'peak' | 'afternoon' | 'evening' | 'night' | 'rest';
  focusLevelPercent: number;
  recommendation: string;
  brainWave: string;
}

export const VietnamBioClock: React.FC<VietnamBioClockProps> = ({
  compact = false,
  className = '',
  onOpenAttendance,
  onOpenScheduleSettings,
  isAdmin = false,
}) => {
  const [now, setNow] = useState<Date>(new Date());
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>(() =>
    StorageService.getExamSchedules()
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);

    const handleSchedulesUpdate = () => {
      setSchedules(StorageService.getExamSchedules());
    };

    window.addEventListener('vact_exam_schedules_updated', handleSchedulesUpdate);
    return () => {
      clearInterval(timer);
      window.removeEventListener('vact_exam_schedules_updated', handleSchedulesUpdate);
    };
  }, []);

  // Compute exact Vietnam Time (UTC+7)
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const vnDate = new Date(utcMs + 7 * 3600000);

  const hours = vnDate.getHours();
  const minutes = vnDate.getMinutes();
  const seconds = vnDate.getSeconds();

  const timeStr = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const daysOfWeek = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  const dayName = daysOfWeek[vnDate.getDay()];
  const dateStr = `${dayName}, ngày ${vnDate.getDate()} tháng ${vnDate.getMonth() + 1} năm ${vnDate.getFullYear()}`;

  // Circadian Brain Rhythm Analyzer (Dựa trên khoa học thần kinh & lịch sinh học phòng thi)
  const getBioRhythm = (h: number, m: number): BioRhythmState => {
    const totalM = h * 60 + m;

    if (totalM >= 330 && totalM < 510) {
      // 05:30 - 08:30
      return {
        periodName: 'Khởi Động Trí Tuệ & Trí Nhớ Ngắn Hạn',
        phaseIcon: 'morning',
        focusLevelPercent: 88,
        recommendation: 'Thời điểm vàng tiếp thu kiến thức mới, học từ vựng Tiếng Anh & ghi nhớ công thức.',
        brainWave: 'Sóng Alpha (8-12 Hz) - Tỉnh táo & sáng suốt',
      };
    } else if (totalM >= 510 && totalM < 690) {
      // 08:30 - 11:30
      return {
        periodName: 'Đỉnh Cao Tư Duy Logic & Vận Dụng Cao (VDC)',
        phaseIcon: 'peak',
        focusLevelPercent: 98,
        recommendation: 'Trùng khớp với khung giờ thi THPTQG & V-ACT! Thời điểm tốt nhất để giải đề Toán, Lý, Hóa, Logic.',
        brainWave: 'Sóng Beta/Gamma (15-40 Hz) - Trí tuệ cực đại',
      };
    } else if (totalM >= 690 && totalM < 810) {
      // 11:30 - 13:30
      return {
        periodName: 'Hồi Phục Sinh Học & Nạp Năng Lượng',
        phaseIcon: 'rest',
        focusLevelPercent: 65,
        recommendation: 'Ăn trưa nhẹ và nghỉ ngơi 20-30 phút để não bộ tái tổ chức dữ liệu thần kinh.',
        brainWave: 'Sóng Theta (4-8 Hz) - Thư giãn sâu',
      };
    } else if (totalM >= 810 && totalM < 1050) {
      // 13:30 - 17:30
      return {
        periodName: 'Tập Trung Cao Độ & Xử Lý Dữ Liệu Phức Tạp',
        phaseIcon: 'afternoon',
        focusLevelPercent: 92,
        recommendation: 'Thời điểm vàng luyện đề tổ hợp KHXH, Đọc hiểu văn bản & xử lý bài thi tốc độ cao.',
        brainWave: 'Sóng Beta cao - Phản xạ nhanh nhạy',
      };
    } else if (totalM >= 1050 && totalM < 1170) {
      // 17:30 - 19:30
      return {
        periodName: 'Tái Tạo Thể Chất & Chuyển Hóa',
        phaseIcon: 'evening',
        focusLevelPercent: 70,
        recommendation: 'Vận động thể thao nhẹ, tắm rửa thư giãn để giải tỏa áp lực thần kinh sau một ngày học.',
        brainWave: 'Cân bằng nhịp sinh học cơ thể',
      };
    } else if (totalM >= 1170 && totalM < 1350) {
      // 19:30 - 22:30
      return {
        periodName: 'Củng Cố Kiến Thức Sâu & Ghi Nhớ Dài Hạn',
        phaseIcon: 'night',
        focusLevelPercent: 90,
        recommendation: 'Thời điểm vàng chữa đề, ghi chép sổ tay lỗi sai và hệ thống hóa bản đồ tri thức.',
        brainWave: 'Sóng Alpha/Beta phối hợp - Khắc sâu kiến thức',
      };
    } else {
      // 22:30 - 05:30
      return {
        periodName: 'Tái Cấu Trúc Não Bộ & Giấc Ngủ Phục Hồi',
        phaseIcon: 'rest',
        focusLevelPercent: 40,
        recommendation: 'Nên ngủ đủ 7-8 tiếng để củng cố synap thần kinh và duy trì trí nhớ bền vững cho kỳ thi.',
        brainWave: 'Sóng Delta (< 4 Hz) - Tái tạo tế bào',
      };
    }
  };

  const bio = getBioRhythm(hours, minutes);

  // Countdown to 2027 exams (THPTQG target: 25 June 2027; V-ACT target: 28 March 2027)
  const thptTarget = new Date(Date.UTC(2027, 5, 25, 0, 0, 0)); // June 25, 2027
  const vactTarget = new Date(Date.UTC(2027, 2, 28, 0, 0, 0)); // March 28, 2027

  const diffMsTHPT = Math.max(0, thptTarget.getTime() - vnDate.getTime());
  const diffDaysTHPT = Math.floor(diffMsTHPT / (1000 * 60 * 60 * 24));
  const diffHoursTHPT = Math.floor((diffMsTHPT % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

  const diffMsVACT = Math.max(0, vactTarget.getTime() - vnDate.getTime());
  const diffDaysVACT = Math.floor(diffMsVACT / (1000 * 60 * 60 * 24));

  if (compact) {
    return (
      <div className={`p-3 rounded-2xl bg-slate-900/90 border border-amber-500/30 flex items-center justify-between gap-4 shadow-lg ${className}`}>
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/40">
            <Clock className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono font-black text-amber-300 text-sm tracking-wider">
                {timeStr}
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                Giờ VN (UTC+7)
              </span>
            </div>
            <div className="text-[11px] text-slate-400">
              {dayName}, {vnDate.getDate()}/{vnDate.getMonth() + 1}/{vnDate.getFullYear()}
            </div>
          </div>
        </div>

        <div className="text-right border-l border-slate-800 pl-4 hidden sm:block">
          <div className="text-[11px] font-bold text-emerald-400 flex items-center justify-end gap-1">
            <Brain className="w-3.5 h-3.5" />
            <span>Độ tập trung: {bio.focusLevelPercent}%</span>
          </div>
          <div className="text-[10px] text-slate-400 truncate max-w-[200px]">
            {bio.periodName}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden p-5 sm:p-6 rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900/95 to-slate-950 border border-amber-500/30 shadow-2xl ${className}`}>
      {/* Ambient background glow */}
      <div className="absolute top-0 right-0 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />
      <div className="absolute bottom-0 left-0 w-64 h-64 bg-sky-500/10 rounded-full blur-3xl pointer-events-none -ml-20 -mb-20" />

      <div className="relative z-10 space-y-4">
        {/* Header line */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/40 shadow-inner">
              <Clock className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-extrabold text-white tracking-wide uppercase">
                  Đồng Hồ Sinh Học & Đếm Ngược Khảo Thí 2027
                </h3>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40">
                  Chuẩn Giờ Việt Nam
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {dateStr} • Múi giờ Hà Nội / TP.HCM (GMT+7)
              </p>
            </div>
          </div>

          {/* Time digits */}
          <div className="flex items-baseline gap-1 bg-slate-950/90 px-4 py-2 rounded-2xl border border-slate-800 shadow-inner">
            <span className="font-mono text-2xl sm:text-3xl font-black text-amber-400 tracking-wider">
              {timeStr}
            </span>
            <span className="text-[10px] text-slate-500 font-mono">VN</span>
          </div>
        </div>

        {/* Circadian Brain State & Focus Meter */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Box 1: Current Rhythm Period */}
          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 font-medium">Nhịp Não Hiện Tại:</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 font-bold border border-sky-500/40">
                {bio.phaseIcon === 'peak' ? '⚡ Cực Đại' : bio.phaseIcon === 'morning' ? '🌅 Khởi Động' : '🎯 Tập Trung'}
              </span>
            </div>
            <div className="text-sm font-bold text-white leading-snug">
              {bio.periodName}
            </div>
            <div className="text-[11px] text-sky-300 font-mono">
              {bio.brainWave}
            </div>
          </div>

          {/* Box 2: Focus & Efficiency Meter */}
          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 font-medium">Chỉ Số Tiếp Thu & Khả Năng Giải Đề:</span>
              <span className="font-mono font-extrabold text-emerald-400">
                {bio.focusLevelPercent}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden border border-slate-800">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-amber-400 rounded-full transition-all duration-500"
                style={{ width: `${bio.focusLevelPercent}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed italic">
              "{bio.recommendation}"
            </p>
          </div>

          {/* Box 3: Exam Countdown HUD (Admin Customizable & Real-Time) */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/10 via-slate-950 to-slate-950 border border-amber-500/30 space-y-2">
            <div className="flex items-center justify-between text-xs text-amber-400 font-bold">
              <span className="flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 fill-current text-amber-400" />
                Đếm Ngược Kỳ Thi Bộ GD&ĐT:
              </span>
              {onOpenScheduleSettings && (
                <button
                  onClick={onOpenScheduleSettings}
                  className="text-[10px] text-amber-300 hover:text-amber-200 flex items-center gap-1 underline underline-offset-2 cursor-pointer"
                  title="Chỉnh sửa ngày thi chính thức"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>Sửa lịch thi</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              {schedules.filter(s => s.isActive).slice(0, 2).map((sched) => {
                const target = new Date(sched.targetDateTime);
                const diffMs = target.getTime() - vnDate.getTime();
                const isPassed = diffMs <= 0;

                const days = isPassed ? 0 : Math.floor(diffMs / (1000 * 60 * 60 * 24));
                const hrs = isPassed ? 0 : Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                const mins = isPassed ? 0 : Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
                const secs = isPassed ? 0 : Math.floor((diffMs % (1000 * 60)) / 1000);

                return (
                  <div key={sched.id} className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 text-center relative group">
                    <div className="text-[10px] text-slate-300 font-bold truncate" title={sched.name}>
                      {sched.shortName}
                    </div>
                    {isPassed ? (
                      <div className="mt-0.5">
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold">
                          Đã diễn ra ✓
                        </span>
                        <div className="text-[9px] text-slate-500 mt-0.5">Chờ Bộ GD&ĐT công bố năm tới</div>
                      </div>
                    ) : (
                      <div className="mt-0.5">
                        <div className="font-mono font-black text-amber-400 text-sm">
                          {days} <span className="text-[10px] text-slate-400 font-normal">ngày</span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {String(hrs).padStart(2, '0')}:{String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
