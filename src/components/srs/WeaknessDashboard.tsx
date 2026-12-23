import React from 'react';
import { Clock, AlertTriangle, Target, ArrowRight, BarChart3 } from 'lucide-react';
import type { KnowledgeTopic } from '../../types';
import {
  COGNITIVE_LEVEL_META,
  type WeaknessAnalyticsSummary,
} from '../../utils/weaknessAnalyzer';

interface WeaknessDashboardProps {
  analytics: WeaknessAnalyticsSummary;
  generatingDrill: boolean;
  onLaunchWeakDrill: (topic: KnowledgeTopic) => void;
}

export const WeaknessDashboard: React.FC<WeaknessDashboardProps> = ({
  analytics,
  generatingDrill,
  onLaunchWeakDrill,
}) => {
  return (
    <div className="space-y-5">
      {/* Top 3 Real KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-amber-500" />
            Độ chính xác thực tế
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-amber-400 tabular-nums">
            {analytics.hasRealData ? `${analytics.overallAccuracy}%` : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {analytics.totalCorrect} / {analytics.totalQuestionsAttempted} câu đã chấm
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-sky-500" />
            Thời gian trung bình / câu
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-sky-400 tabular-nums">
            {analytics.overallAvgTimeSeconds > 0 ? `${analytics.overallAvgTimeSeconds}s` : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Tính theo thời gian làm bài thực tế
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
            Chuyên đề cần khắc phục
          </div>
          <div className="text-2xl font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
            {analytics.topUrgentTopics.length}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Ưu tiên dưới 80% độ thành thạo
          </div>
        </div>
      </div>

      {/* 4-Level Cognitive Breakdown */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Phân tích năng lực theo 4 mức độ nhận thức
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Nhận Biết · Thông Hiểu · Vận Dụng · Vận Dụng Cao
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {analytics.cognitiveStats.map((stat) => {
            const meta = COGNITIVE_LEVEL_META[stat.level];
            return (
              <div
                key={stat.level}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-bold ${meta.colorClass}`}>{meta.label}</span>
                  <span className="text-xs font-mono font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                    {stat.total > 0 ? `${stat.accuracyPercent}%` : '—'}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${meta.barClass}`}
                    style={{ width: `${stat.total > 0 ? stat.accuracyPercent : 0}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>{stat.correct}/{stat.total} câu đúng</span>
                  <span>{stat.avgTimeSeconds > 0 ? `${stat.avgTimeSeconds}s/câu` : '—'}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Top 3 Urgent Topics */}
      {analytics.topUrgentTopics.length > 0 && (
        <div className="p-5 rounded-2xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-500/30 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-rose-800 dark:text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Top 3 chuyên đề khẩn cấp cần ôn ngay</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {analytics.topUrgentTopics.map((topic, idx) => (
              <div
                key={topic.id}
                className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-rose-200/80 dark:border-rose-500/30 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                    Ưu tiên #{idx + 1} · {topic.subject}
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2">
                    {topic.name}
                  </h4>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Đúng {topic.correctCount}/{topic.totalAttempted} ({topic.masteryPercent}%)
                    {topic.avgTimeSeconds ? ` · ${topic.avgTimeSeconds}s/câu` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={generatingDrill}
                  onClick={() => onLaunchWeakDrill(topic)}
                  className="w-full py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>Luyện ngay</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
