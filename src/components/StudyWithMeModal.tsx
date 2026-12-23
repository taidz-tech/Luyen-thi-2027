import React, { useEffect, useState, useRef } from 'react';
import { X, Play, Pause, RotateCcw, CheckCircle2, Timer, Flame, Coffee } from 'lucide-react';
import { User, StudySessionRecord } from '../types';
import { StorageService } from '../services/storage';
import { CloudSyncService } from '../services/cloudSync';
import { VietnamBioClock } from './VietnamBioClock';
import { AudioPlayer } from './AudioPlayer';

interface StudyWithMeModalProps {
  currentUser: User;
  onClose: () => void;
}

type PresetId = '25_5' | '50_10';
type Phase = 'focus' | 'break';

const PRESETS: Record<PresetId, { focusMin: number; breakMin: number; label: string }> = {
  '25_5': { focusMin: 25, breakMin: 5, label: '25 / 5 (Cổ điển)' },
  '50_10': { focusMin: 50, breakMin: 10, label: '50 / 10 (Chuyên sâu)' },
};

function getVietnamDateKey(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value || '2027';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export const StudyWithMeModal: React.FC<StudyWithMeModalProps> = ({ currentUser, onClose }) => {
  const [preset, setPreset] = useState<PresetId>('25_5');
  const [phase, setPhase] = useState<Phase>('focus');
  const [secondsLeft, setSecondsLeft] = useState(PRESETS['25_5'].focusMin * 60);
  const [running, setRunning] = useState(false);
  const [subject, setSubject] = useState('Toán');
  const [todayMinutes, setTodayMinutes] = useState<number>(() =>
    StorageService.getTodayStudyMinutes(currentUser.id)
  );
  const [recentSessions, setRecentSessions] = useState<StudySessionRecord[]>(() =>
    StorageService.getStudySessions(currentUser.id).slice(0, 5)
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const sessionStartRef = useRef<number | null>(null);
  const accumulatedSecRef = useRef<number>(0);

  const playGentleChime = () => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(528, ctx.currentTime);
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 1.25);
    } catch {
      // AudioContext blocked or unavailable
    }
  };

  const commitStudySession = async (completed: boolean) => {
    const elapsedSec = accumulatedSecRef.current;
    if (elapsedSec < 30 && !completed) return;
    const durationMinutes = Math.max(1, Math.round(elapsedSec / 60));
    const now = Date.now();
    const record: StudySessionRecord = {
      id: `study_${currentUser.id}_${now}`,
      userId: currentUser.id,
      date: getVietnamDateKey(),
      preset,
      focusMinutes: durationMinutes,
      subject,
      completed,
      startedAt: sessionStartRef.current || now - elapsedSec * 1000,
      endedAt: now,
    };
    StorageService.saveStudySession(record);
    setTodayMinutes(StorageService.getTodayStudyMinutes(currentUser.id));
    setRecentSessions(StorageService.getStudySessions(currentUser.id).slice(0, 5));
    accumulatedSecRef.current = 0;
    sessionStartRef.current = null;
    setStatusMessage(
      completed
        ? `Hoàn thành phiên học ${durationMinutes} phút (+${durationMinutes}p vào hôm nay)`
        : `Đã lưu phiên học ${durationMinutes} phút`
    );
    // Sync to Firestore ONLY on completion/manual stop
    await CloudSyncService.saveStudySessionToCloud(record).catch(() => {});
  };

  useEffect(() => {
    if (!running) return;
    if (!sessionStartRef.current && phase === 'focus') {
      sessionStartRef.current = Date.now();
    }
    const timer = window.setInterval(() => {
      if (phase === 'focus') accumulatedSecRef.current += 1;
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setRunning(false);
          playGentleChime();
          if (phase === 'focus') {
            void commitStudySession(true);
            setPhase('break');
            return PRESETS[preset].breakMin * 60;
          }
          setPhase('focus');
          return PRESETS[preset].focusMin * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, phase, preset]);

  const switchPreset = (p: PresetId) => {
    setRunning(false);
    setPreset(p);
    setPhase('focus');
    setSecondsLeft(PRESETS[p].focusMin * 60);
    accumulatedSecRef.current = 0;
    sessionStartRef.current = null;
  };

  const handleReset = () => {
    setRunning(false);
    setPhase('focus');
    setSecondsLeft(PRESETS[preset].focusMin * 60);
    accumulatedSecRef.current = 0;
    sessionStartRef.current = null;
  };

  const handleStopAndSave = async () => {
    setRunning(false);
    if (phase === 'focus' && accumulatedSecRef.current >= 30) {
      await commitStudySession(false);
    }
    setPhase('focus');
    setSecondsLeft(PRESETS[preset].focusMin * 60);
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const totalPhaseSec = (phase === 'focus' ? PRESETS[preset].focusMin : PRESETS[preset].breakMin) * 60;
  const progressPct = Math.min(100, Math.max(0, ((totalPhaseSec - secondsLeft) / totalPhaseSec) * 100));

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div
        data-testid="study-with-me-modal"
        className="w-full max-w-2xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
              <Timer className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-extrabold text-base sm:text-lg leading-tight">Study With Me — Phòng Tự Học</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pomodoro tập trung sâu, đồng bộ tổng giờ học hôm nay lên tài khoản
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng Study With Me"
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Live Vietnam Clock & Ambient Music Player reused */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
            <VietnamBioClock compact />
            <div className="flex items-center justify-between md:justify-end gap-2 px-3 py-2 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Nhạc nền tập trung</span>
              <AudioPlayer />
            </div>
          </div>

          {/* Preset & Subject Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {(['25_5', '50_10'] as PresetId[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => switchPreset(p)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    preset === p
                      ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400'
                  }`}
                >
                  {PRESETS[p].label}
                </button>
              ))}
            </div>

            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              aria-label="Chọn môn đang tự học"
              className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              {['Toán', 'Ngữ Văn', 'Tiếng Anh', 'Vật Lý', 'Hóa Học', 'Sinh Học', 'Lịch Sử', 'Địa Lý', 'V-ACT Tổng Hợp'].map(
                (s) => (
                  <option key={s} value={s}>
                    Môn: {s}
                  </option>
                )
              )}
            </select>
          </div>

          {/* Main Pomodoro Countdown Display */}
          <div className="rounded-3xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-950/70 p-6 text-center space-y-4">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700">
              {phase === 'focus' ? (
                <>
                  <Flame className="w-3.5 h-3.5 text-amber-500" />
                  <span className="text-amber-700 dark:text-amber-300">Phiên Tập Trung Sâu</span>
                </>
              ) : (
                <>
                  <Coffee className="w-3.5 h-3.5 text-emerald-500" />
                  <span className="text-emerald-700 dark:text-emerald-300">Giờ Nghỉ Ngắn Thư Giãn</span>
                </>
              )}
            </div>

            <div className="font-mono text-6xl sm:text-7xl font-black tracking-tight tabular-nums text-slate-900 dark:text-white">
              {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
            </div>

            <div className="w-full max-w-md mx-auto h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-500 ${
                  phase === 'focus' ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setRunning((r) => !r)}
                className="px-6 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm flex items-center gap-2 shadow-lg shadow-amber-500/20 cursor-pointer transition"
              >
                {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{running ? 'Tạm Dừng' : 'Bắt Đầu'}</span>
              </button>

              <button
                type="button"
                onClick={handleStopAndSave}
                className="px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer transition"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Lưu &amp; Kết Thúc</span>
              </button>

              <button
                type="button"
                onClick={handleReset}
                className="px-3.5 py-2.5 rounded-2xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Đặt Lại</span>
              </button>
            </div>

            {statusMessage && (
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{statusMessage}</div>
            )}
          </div>

          {/* Daily Focus Summary & Recent History */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
            <div className="rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                Tổng hôm nay
              </div>
              <div className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-0.5">
                {todayMinutes} phút
              </div>
            </div>

            <div className="sm:col-span-2 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Phiên tự học gần nhất
              </div>
              {recentSessions.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">Chưa có phiên nào được ghi nhận hôm nay.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {recentSessions.map((s) => (
                    <span
                      key={s.id}
                      className="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                    >
                      {s.subject || 'Tự học'}: <strong>{s.focusMinutes}p</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
