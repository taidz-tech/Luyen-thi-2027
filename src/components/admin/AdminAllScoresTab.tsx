import React from 'react';
import { Search, RefreshCw } from 'lucide-react';
import type { Exam, ExamAttempt } from '../../types';
import { StorageService } from '../../services/storage';
import { CloudSyncService } from '../../services/cloudSync';

interface AdminAllScoresTabProps {
  exams: Exam[];
  filteredScores: ExamAttempt[];
  scoreSearch: string;
  scoreExamFilter: string;
  isRefreshingAttempts: boolean;
  onScoreSearchChange: (value: string) => void;
  onScoreExamFilterChange: (value: string) => void;
  onSetRefreshingAttempts: (value: boolean) => void;
  onExamsUpdated: () => void;
  onInspectAttempt: (attempt: ExamAttempt) => void;
}

export const AdminAllScoresTab: React.FC<AdminAllScoresTabProps> = ({
  exams,
  filteredScores,
  scoreSearch,
  scoreExamFilter,
  isRefreshingAttempts,
  onScoreSearchChange,
  onScoreExamFilterChange,
  onSetRefreshingAttempts,
  onExamsUpdated,
  onInspectAttempt,
}) => {
  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={scoreSearch}
            onChange={(e) => onScoreSearchChange(e.target.value)}
            placeholder="Tìm thí sinh, email, trường..."
            className="w-full pl-9 pr-4 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <span className="text-xs text-slate-400">Lọc theo đề:</span>
          <select
            value={scoreExamFilter}
            onChange={(e) => onScoreExamFilterChange(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
          >
            <option value="all">Tất cả bài thi</option>
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={isRefreshingAttempts}
            onClick={async () => {
              onSetRefreshingAttempts(true);
              try {
                const cloudAtts = await CloudSyncService.fetchAllAttemptsForAdmin();
                if (cloudAtts.length > 0) StorageService.mergeCloudAttempts(cloudAtts);
                onExamsUpdated();
              } finally {
                onSetRefreshingAttempts(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingAttempts ? 'animate-spin' : ''}`} />
            Đồng bộ bài nộp
          </button>
        </div>
      </div>

      <div className="bg-slate-900/90 rounded-2xl border border-slate-800 overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/80 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3.5 font-semibold">Thí Sinh</th>
                <th className="p-3.5 font-semibold">Trường THPT</th>
                <th className="p-3.5 font-semibold">Đề Thi</th>
                <th className="p-3.5 font-semibold text-center">Lần Nộp &amp; Tiến Trình</th>
                <th className="p-3.5 font-semibold text-center">Điểm Số</th>
                <th className="p-3.5 font-semibold text-center">Thời Gian Làm</th>
                <th className="p-3.5 font-semibold text-right">Chi Tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredScores.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    Chưa có lượt nộp bài nào phù hợp.
                  </td>
                </tr>
              ) : (
                filteredScores.map((att) => {
                  const order = StorageService.getAttemptOrder(att.id);
                  return (
                    <tr key={att.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="p-3.5 font-medium text-slate-200">
                        <div>{att.userName}</div>
                        <div className="text-[10px] text-slate-400">{att.userEmail}</div>
                      </td>
                      <td className="p-3.5 text-slate-300">{att.userSchool}</td>
                      <td className="p-3.5 text-slate-300 max-w-xs">
                        <div className="truncate">{att.examTitle}</div>
                        {(att.hasEssay || (att.breakdown || []).some((b) => b.type === 'essay')) && (
                          <span className="inline-block mt-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                            Có tự luận
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-center">
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-amber-300 border border-amber-500/30">
                          Nộp lần thứ {order.attemptNumber}
                        </span>
                        {order.totalAttempts > 1 && (
                          <div
                            className="text-[10px] text-slate-400 font-mono mt-1"
                            title="Lịch sử các lần nộp bài: Lần 1, Lần 2, Lần 3..."
                          >
                            {order.historySummary.map((h) => `L${h.index}: ${h.score}đ`).join(' ➔ ')}
                          </div>
                        )}
                      </td>
                      <td className="p-3.5 text-center">
                        <span
                          className={`font-mono font-bold px-2.5 py-1 rounded-lg ${
                            (att.scaledScore ?? att.score) >= att.maxScore * 0.8
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'bg-slate-800 text-slate-200'
                          }`}
                        >
                          {att.scaledScore ?? att.score} / {att.maxScore}
                        </span>
                      </td>
                      <td className="p-3.5 text-center font-mono text-slate-400">
                        {Math.floor(att.timeSpentSeconds / 60)}p {att.timeSpentSeconds % 60}s
                      </td>
                      <td className="p-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectAttempt(att)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold cursor-pointer transition"
                        >
                          Xem Bài
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
