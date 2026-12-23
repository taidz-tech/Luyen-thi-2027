import React, { useState, useMemo } from 'react';
import { User, KnowledgeTopic, Question, Exam } from '../types';
import { StorageService } from '../services/storage';
import { WeaknessDashboard } from './srs/WeaknessDashboard';
import { Brain, Target, ArrowRight, X, BarChart3 } from 'lucide-react';

interface KnowledgeGraphModalProps {
  currentUser: User;
  onClose: () => void;
  onStartCustomExam: (customExam: Exam) => void;
}

export const KnowledgeGraphModal: React.FC<KnowledgeGraphModalProps> = ({
  currentUser,
  onClose,
  onStartCustomExam,
}) => {
  const analytics = useMemo(
    () => StorageService.getWeaknessAnalytics(currentUser.id),
    [currentUser.id]
  );
  const [generatingDrill, setGeneratingDrill] = useState(false);
  const [subjectFilter, setSubjectFilter] = useState<string>('all');

  const availableSubjects = useMemo(() => {
    const set = new Set<string>(analytics.topics.map((t) => t.subject));
    return ['all', ...Array.from(set)];
  }, [analytics.topics]);

  const filteredTopics = analytics.topics.filter((t) => {
    if (subjectFilter === 'all') return true;
    return t.subject.toLowerCase().includes(subjectFilter.toLowerCase());
  });

  const handleLaunchWeakDrill = async (topic: KnowledgeTopic) => {
    setGeneratingDrill(true);
    try {
      const res = await fetch('/api/gemini/generate-weak-topic-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topicName: topic.name,
          subject: topic.subject,
          weaknessPercent: topic.masteryPercent,
        }),
      });

      const data = await res.json();
      let questions: Question[] = [];

      if (data.success && Array.isArray(data.questions) && data.questions.length > 0) {
        questions = data.questions.map((q: any, i: number) => ({
          id: `drill_${topic.id}_${i + 1}`,
          type: 'multiple_choice' as const,
          section: `Luyện Trọng Tâm: ${topic.name}`,
          prompt: q.prompt || `Câu hỏi luyện tập ${i + 1} chuyên đề ${topic.name}`,
          options: q.options || ['A. Phương án 1', 'B. Phương án 2', 'C. Phương án 3', 'D. Phương án 4'],
          correctOptionIndex: typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : 0,
          points: 2.0,
          difficulty: 'medium' as const,
          explanation: q.explanation || `Lời giải chi tiết cho chuyên đề ${topic.name}.`,
        }));
      }

      if (questions.length === 0) {
        // Pull matching unmastered questions from user's own exams/errors before leaving empty
        const activeErrs = StorageService.getActiveErrorNotebook(currentUser.id).filter((e) =>
          e.subject.toLowerCase().includes(topic.subject.toLowerCase())
        );
        if (activeErrs.length > 0) {
          questions = activeErrs.slice(0, 5).map((e, i) => ({
            ...e.question,
            id: `drill_err_${topic.id}_${i + 1}`,
            section: `Ôn Lại Lỗi Sai: ${topic.name}`,
          }));
        }
      }

      if (questions.length === 0) {
        return;
      }

      const drillExam: Exam = {
        id: `drill-exam-${topic.id}-${Date.now()}`,
        title: `Luyện Trọng Tâm: ${topic.name}`,
        category: 'practice_quiz',
        subject: topic.subject,
        examType: 'practice',
        timeMinutes: null,
        totalPoints: 10.0,
        description: `Bài luyện tập nhắm vào chuyên đề "${topic.name}" (độ thành thạo hiện tại: ${topic.masteryPercent}%).`,
        createdBy: 'Adaptive AI',
        createdAt: Date.now(),
        questions,
      };

      onClose();
      onStartCustomExam(drillExam);
    } catch (err) {
      console.error('Error generating drill:', err);
    } finally {
      setGeneratingDrill(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-3xl max-w-5xl w-full p-6 sm:p-8 max-h-[92vh] overflow-y-auto space-y-6 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
              <Brain className="w-7 h-7" />
            </div>
            <div>
              <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                Phân tích dữ liệu làm bài thực tế · 4 mức độ nhận thức
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                Bản Đồ Tri Thức &amp; Phân Tích Điểm Yếu
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bản đồ tri thức"
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Real 4-Level Cognitive & Top 3 Urgent Topics Dashboard */}
        <WeaknessDashboard
          analytics={analytics}
          generatingDrill={generatingDrill}
          onLaunchWeakDrill={handleLaunchWeakDrill}
        />

        {!analytics.hasRealData ? (
          <div className="p-10 rounded-3xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-center space-y-3">
            <BarChart3 className="w-10 h-10 text-slate-400 mx-auto" />
            <h4 className="text-base font-bold text-slate-900 dark:text-white">
              Chưa có dữ liệu làm bài thực tế
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Hãy hoàn thành ít nhất 1 đề thi để hệ thống thống kê chính xác tỷ lệ đúng theo 4 mức độ (Nhận Biết, Thông Hiểu, Vận Dụng, Vận Dụng Cao), tốc độ làm bài và gợi ý Top 3 chuyên đề cần ôn gấp.
            </p>
          </div>
        ) : (
          <>
            {/* Subject Filter */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0 mr-1">Lọc môn:</span>
              {availableSubjects.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSubjectFilter(s)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                    subjectFilter === s
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {s === 'all' ? 'Tất cả môn' : s}
                </button>
              ))}
            </div>

            {/* Topic Breakdown List */}
            <div className="space-y-3">
              {filteredTopics.map((topic) => {
                const isWeak = topic.weaknessLevel === 'weak';
                const isModerate = topic.weaknessLevel === 'moderate';
                return (
                  <div
                    key={topic.id}
                    className={`p-4 sm:p-5 rounded-2xl border transition-all ${
                      isWeak
                        ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-500/40'
                        : isModerate
                        ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-500/30'
                        : 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-500/30'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                      <div className="space-y-1.5 flex-1 w-full">
                        <div className="flex items-center gap-2 flex-wrap text-xs text-slate-600 dark:text-slate-400">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">{topic.subject}</span>
                          <span aria-hidden="true">·</span>
                          <span>{topic.category}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-bold ${
                              isWeak
                                ? 'text-rose-700 dark:text-rose-300'
                                : isModerate
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {isWeak ? 'Cần khắc phục gấp' : isModerate ? 'Nắm vừa phải' : 'Vững vàng'}
                          </span>
                        </div>
                        <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                          {topic.name}
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {topic.recommendedAction}
                        </p>
                        <div className="w-full bg-slate-200 dark:bg-slate-950 rounded-full h-2 overflow-hidden mt-2">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isWeak ? 'bg-rose-500' : isModerate ? 'bg-amber-500' : 'bg-emerald-500'
                            }`}
                            style={{ width: `${topic.masteryPercent}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto gap-2 shrink-0">
                        <div className="text-left sm:text-right">
                          <div
                            className={`text-2xl font-black tabular-nums ${
                              isWeak
                                ? 'text-rose-600 dark:text-rose-400'
                                : isModerate
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {topic.masteryPercent}%
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {topic.correctCount}/{topic.totalAttempted} câu
                            {topic.avgTimeSeconds ? ` · ${topic.avgTimeSeconds}s/câu` : ''}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleLaunchWeakDrill(topic)}
                          disabled={generatingDrill}
                          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
                            isWeak
                              ? 'bg-rose-600 hover:bg-rose-500 text-white'
                              : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          <Target className="w-3.5 h-3.5" />
                          <span>{generatingDrill ? 'Đang tạo...' : 'Luyện chuyên đề'}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
