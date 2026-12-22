import React, { useEffect, useState } from 'react';
import { Brain, Database, RefreshCw, Sparkles, TrendingUp, CheckCircle2, Clock, BookOpenCheck, ExternalLink } from 'lucide-react';

interface MoetRubricStatus {
  academicYear?: string;
  nlxhUpdateNote?: string;
  nlvhUpdateNote?: string;
  updatedAt: number;
  sources: Array<{ title?: string; url: string }>;
  isLiveWebGrounded?: boolean;
}

interface SelfImproveStatus {
  totalKnowledgeChunks: number;
  goldenContextsCount: number;
  trackedQuestionsCount: number;
  calibratedQuestionsCount: number;
  pendingFeedbackCount: number;
  cachedDocumentsCount: number;
  cachedExamsCount: number;
  lastRun: {
    id: string;
    runDate: string;
    triggeredBy: string;
    ingestedChunks: number;
    rssItemsFetched: number;
    goldenContextsCreated: number;
    difficultiesCalibrated: number;
    usedLiveEmbeddings: boolean;
    ranAt: number;
    summary: string;
  } | null;
  recentKnowledgeTitles: Array<{
    id: string;
    title: string;
    sourceType: string;
    isGoldenContext: boolean;
    subject: string;
  }>;
}

export const AiSelfImprovePanel: React.FC = () => {
  const [status, setStatus] = useState<SelfImproveStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [moetRubric, setMoetRubric] = useState<MoetRubricStatus | null>(null);
  const [refreshingRubric, setRefreshingRubric] = useState(false);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const [resp, rubricResp] = await Promise.all([
        fetch('/api/ai/self-improve-status'),
        fetch('/api/ai/moet-rubric-status'),
      ]);
      const data = await resp.json();
      if (data?.success && data.status) {
        setStatus(data.status);
      }
      const rubricData = await rubricResp.json().catch(() => null);
      if (rubricData?.success && rubricData.rubric) {
        setMoetRubric(rubricData.rubric);
      }
    } catch {
      // ignore transient offline
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshMoetRubric = async () => {
    setRefreshingRubric(true);
    setMessage(null);
    try {
      const resp = await fetch('/api/ai/refresh-moet-rubric', { method: 'POST' });
      const data = await resp.json();
      if (data?.success && data.rubric) {
        setMoetRubric(data.rubric);
        setMessage('Đã cập nhật quy cách chấm điểm Ngữ Văn mới nhất từ Bộ GD&ĐT!');
      } else {
        setMessage(data?.error || 'Không thể cập nhật quy cách chấm điểm lúc này.');
      }
    } catch (err: any) {
      setMessage('Lỗi kết nối khi cập nhật quy cách Bộ GD&ĐT: ' + (err?.message || 'Thử lại sau.'));
    } finally {
      setRefreshingRubric(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const handleRunNow = async () => {
    setRunning(true);
    setMessage(null);
    try {
      const resp = await fetch('/api/ai/run-daily-upgrade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await resp.json();
      if (data?.success) {
        setStatus(data.status);
        setMessage(data.runLog?.summary || 'Đã hoàn tất chu trình nâng cấp AI & RAG!');
      } else {
        setMessage(data?.error || 'Không thể chạy nâng cấp AI lúc này.');
      }
    } catch (err: any) {
      setMessage('Lỗi kết nối khi chạy nâng cấp AI: ' + (err?.message || 'Thử lại sau.'));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900/90 border border-sky-200 dark:border-sky-500/30 shadow-lg space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-2xl bg-sky-500/15 border border-sky-500/30 text-sky-600 dark:text-sky-400 shrink-0">
            <Brain className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2 flex-wrap">
              <span>Hệ Thống AI Tự Cập Nhật Hàng Ngày</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30">
                02:00 AM • Vector RAG
              </span>
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Tự động nạp RSS giáo dục &amp; học liệu mới vào KnowledgeBase, viết lại lời giải Golden Context (sai &gt;60% hoặc 👎), và hiệu chỉnh độ khó thực tế.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRunNow}
          disabled={running}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs shadow-md transition cursor-pointer disabled:opacity-60 shrink-0"
        >
          {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          <span>{running ? 'Đang Nâng Cấp AI...' : 'Chạy Nâng Cấp AI Ngay'}</span>
        </button>
      </div>

      {message && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Database className="w-3.5 h-3.5 text-sky-500" />
            KnowledgeBase
          </div>
          <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
            {loading && !status ? '…' : status?.totalKnowledgeChunks ?? 0}
          </div>
          <div className="text-[10px] text-slate-500">Đoạn vector RAG (1536d)</div>
        </div>

        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            Golden Context
          </div>
          <div className="text-xl font-black text-amber-600 dark:text-amber-300 mt-1">
            {loading && !status ? '…' : status?.goldenContextsCount ?? 0}
          </div>
          <div className="text-[10px] text-slate-500">Lời giải chuẩn đã tối ưu</div>
        </div>

        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
            Đã Hiệu Chỉnh
          </div>
          <div className="text-xl font-black text-emerald-600 dark:text-emerald-300 mt-1">
            {loading && !status ? '…' : status?.calibratedQuestionsCount ?? 0}
          </div>
          <div className="text-[10px] text-slate-500">Câu hỏi cập nhật độ khó</div>
        </div>

        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-rose-500" />
            Phản Hồi Chờ Xử Lý
          </div>
          <div className="text-xl font-black text-rose-600 dark:text-rose-300 mt-1">
            {loading && !status ? '…' : status?.pendingFeedbackCount ?? 0}
          </div>
          <div className="text-[10px] text-slate-500">Đánh giá chưa dễ hiểu (👎)</div>
        </div>
      </div>

      {status?.lastRun && (
        <div className="text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong className="text-slate-900 dark:text-slate-200">Lần chạy gần nhất ({status.lastRun.runDate}):</strong>{' '}
            {status.lastRun.summary}
          </span>
          <span className="font-mono text-[10px] text-slate-500">
            {new Date(status.lastRun.ranAt).toLocaleString('vi-VN')}
          </span>
        </div>
      )}

      {status && status.recentKnowledgeTitles.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
            Tri thức RAG &amp; Golden Context mới nhất:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {status.recentKnowledgeTitles.slice(0, 6).map((k) => (
              <span
                key={k.id}
                className={`text-[10px] px-2.5 py-1 rounded-lg border truncate max-w-[260px] ${
                  k.isGoldenContext
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300 font-semibold'
                    : 'bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
                title={k.title}
              >
                {k.isGoldenContext ? '★ ' : ''}
                {k.title}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Real-time MOET / GD&ĐT Literature Grading Rubric Card */}
      <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-500/30 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpenCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <div>
              <div className="text-xs font-extrabold text-slate-900 dark:text-amber-200">
                Quy Cách Chấm Ngữ Văn Bộ GD&amp;ĐT (Thời Gian Thực)
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                NLXH: 5 tiêu chí cốt lõi chuẩn Bộ • NLVH: Tự động cập nhật barem theo dạng đề GDPT 2018
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleRefreshMoetRubric()}
            disabled={refreshingRubric}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingRubric ? 'animate-spin' : ''}`} />
            {refreshingRubric ? 'Đang cập nhật...' : 'Cập nhật quy cách Bộ GD&ĐT ngay'}
          </button>
        </div>
        {moetRubric && (moetRubric.nlxhUpdateNote || moetRubric.nlvhUpdateNote) && (
          <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
            {moetRubric.nlxhUpdateNote && (
              <p>
                <strong className="text-slate-900 dark:text-amber-100">NLXH:</strong> {moetRubric.nlxhUpdateNote}
              </p>
            )}
            {moetRubric.nlvhUpdateNote && (
              <p>
                <strong className="text-slate-900 dark:text-amber-100">NLVH:</strong> {moetRubric.nlvhUpdateNote}
              </p>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
          <span>
            {moetRubric?.updatedAt
              ? `Cập nhật gần nhất: ${new Date(moetRubric.updatedAt).toLocaleString('vi-VN')}${moetRubric.isLiveWebGrounded ? ' • Đã đồng bộ trực tiếp từ Web' : ''}`
              : `Năm học ${moetRubric?.academicYear || '2026-2027 (GDPT 2018)'} • Bộ quy chuẩn mặc định`}
          </span>
          {Array.isArray(moetRubric?.sources) && moetRubric.sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {moetRubric.sources.slice(0, 2).map((src, idx) => (
                <a
                  key={idx}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline hover:text-amber-600 dark:hover:text-amber-300"
                >
                  {src.title || 'Nguồn GD&ĐT'}
                  <ExternalLink className="w-3 h-3" />
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
