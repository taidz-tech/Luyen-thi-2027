import React, { useState, useMemo } from 'react';
import { User, ErrorNotebookItem, Exam, SrsRating } from '../types';
import { StorageService } from '../services/storage';
import { MathText } from './MathText';
import { DailyReviewSession } from './srs/DailyReviewSession';
import { formatSrsIntervalLabel } from '../utils/srsScheduler';
import {
  BookOpen, Trash2, CheckCircle, X, AlertCircle, Play, Sparkles, Clock
} from 'lucide-react';

interface ErrorNotebookModalProps {
  currentUser: User;
  onClose: () => void;
  onStartCustomExam: (customExam: Exam) => void;
}

export const ErrorNotebookModal: React.FC<ErrorNotebookModalProps> = ({
  currentUser,
  onClose,
  onStartCustomExam,
}) => {
  const [allItems, setAllItems] = useState<ErrorNotebookItem[]>(() =>
    StorageService.getErrorNotebook(currentUser.id)
  );
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);
  const [mode, setMode] = useState<'list' | 'daily_review'>('list');

  // Strictly hide questions that were already reviewed & answered correctly (mastered / resolved)
  const activeItems = useMemo(
    () => allItems.filter((item) => !item.mastered && !item.resolved),
    [allItems]
  );
  const masteredCount = useMemo(
    () => allItems.filter((item) => item.mastered || item.resolved).length,
    [allItems]
  );
  const dueItems = useMemo(() => {
    const now = Date.now();
    return activeItems
      .filter((item) => !item.nextReviewDate || item.nextReviewDate <= now)
      .sort((a, b) => (a.nextReviewDate || a.addedAt) - (b.nextReviewDate || b.addedAt));
  }, [activeItems]);

  const filteredItems = activeItems.filter((item) => {
    if (selectedSubject === 'all') return true;
    return item.subject.toLowerCase().includes(selectedSubject.toLowerCase());
  });

  const refreshNotebook = () => {
    setAllItems(StorageService.getErrorNotebook(currentUser.id));
  };

  const handleRemove = (itemId: string) => {
    StorageService.removeErrorItem(currentUser.id, itemId);
    refreshNotebook();
  };

  const handleRateItem = (item: ErrorNotebookItem, rating: SrsRating, answeredCorrectly: boolean) => {
    StorageService.reviewErrorItem(currentUser.id, item.id, rating, answeredCorrectly);
    refreshNotebook();
  };

  const handleClearAll = () => {
    StorageService.clearErrorNotebook(currentUser.id);
    setAllItems([]);
    setConfirmClearAll(false);
  };

  const handleCreateMiniTest = () => {
    if (activeItems.length === 0) return;

    const selectedErrorQuestions = activeItems.slice(0, 10).map((err, idx) => ({
      ...err.question,
      id: `err_q_${idx + 1}`,
      section: `Câu Sửa Sai ${idx + 1} (Từ bài: ${err.examTitle})`,
      points: 10.0 / Math.min(activeItems.length, 10),
    }));

    const miniExam: Exam = {
      id: `error-minitest-${Date.now()}`,
      title: `Mini-Test Khắc Phục Lỗi Sai (${selectedErrorQuestions.length} Câu)`,
      category: 'practice_quiz',
      subject: activeItems[0]?.subject || 'Tổng Hợp Lỗi Sai',
      examType: 'practice',
      timeMinutes: null,
      totalPoints: 10.0,
      description: `Đề thi trích xuất từ các câu chưa thành thạo trong sổ tay lỗi sai của bạn. Câu đã ôn đúng sẽ tự động được ẩn vĩnh viễn.`,
      createdBy: 'Smart Error Notebook SRS',
      createdAt: Date.now(),
      questions: selectedErrorQuestions,
    };

    onClose();
    onStartCustomExam(miniExam);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-3xl max-w-4xl w-full p-6 sm:p-8 max-h-[92vh] overflow-y-auto space-y-6 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
              <BookOpen className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-rose-600 dark:text-rose-400">Hệ Thống Ôn Tập Lặp Lại Ngắt Quãng (SM-2)</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{activeItems.length} câu cần ôn</span>
                {masteredCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                      Đã thành thạo &amp; ẩn {masteredCount} câu
                    </span>
                  </>
                )}
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                Sổ Tay Lỗi Sai Thông Minh
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng sổ tay lỗi sai"
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setMode('list')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                mode === 'list'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Danh sách câu sai ({activeItems.length})
            </button>
            <button
              type="button"
              onClick={() => setMode('daily_review')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                mode === 'daily_review'
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Ôn tập hôm nay ({dueItems.length})</span>
            </button>
          </div>

          {mode === 'list' && activeItems.length > 0 && (
            <button
              type="button"
              onClick={handleCreateMiniTest}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Tạo Mini-Test ({Math.min(activeItems.length, 10)} câu)</span>
            </button>
          )}
        </div>

        {mode === 'daily_review' ? (
          <DailyReviewSession
            dueItems={dueItems}
            onRateItem={handleRateItem}
            onFinishSession={() => setMode('list')}
          />
        ) : (
          <>
            {/* Filter Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <span className="text-xs text-slate-500 dark:text-slate-400 mr-1 shrink-0">Lọc môn:</span>
                {['all', 'Toán', 'Anh', 'Lí', 'Hóa', 'Văn', 'ĐGNL'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSelectedSubject(s)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                      selectedSubject === s
                        ? 'bg-rose-600 text-white font-bold'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {s === 'all' ? 'Tất cả' : s}
                  </button>
                ))}
              </div>

              {activeItems.length > 0 && (
                <div>
                  {confirmClearAll ? (
                    <div className="flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-500/40 px-2.5 py-1 rounded-xl">
                      <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">Xóa hết?</span>
                      <button
                        type="button"
                        onClick={handleClearAll}
                        className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Xác nhận
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] cursor-pointer"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="px-3 py-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 text-xs font-medium transition cursor-pointer flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Xóa tất cả</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Active Error Items List */}
            {filteredItems.length === 0 ? (
              <div className="p-12 text-center rounded-3xl bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 space-y-3">
                <CheckCircle className="w-12 h-12 text-emerald-500 mx-auto" />
                <h4 className="text-base font-bold text-slate-900 dark:text-white">
                  Không còn câu sai nào cần ôn tập!
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                  Tất cả các câu bạn đã làm đúng trong phiên ôn tập đều đã được đánh dấu thành thạo và tự động ẩn vĩnh viễn.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredItems.map((item, idx) => (
                  <div
                    key={item.id}
                    className="p-5 rounded-2xl bg-slate-50/70 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2 flex-wrap text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          Câu #{idx + 1} · {item.subject}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.examTitle}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                          <Clock className="w-3 h-3" />
                          {formatSrsIntervalLabel(item)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRateItem(item, 'easy', true)}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 transition cursor-pointer"
                          title="Đánh dấu đã thành thạo và ẩn vĩnh viễn"
                        >
                          Đã thuộc
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemove(item.id)}
                          aria-label={`Xóa câu ${idx + 1}`}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      <MathText content={item.question.prompt} />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/30 text-xs space-y-1">
                        <span className="text-[11px] font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" />
                          Bạn đã chọn:
                        </span>
                        <div className="font-semibold text-rose-900 dark:text-rose-200">
                          {typeof item.userAnswer === 'number'
                            ? item.question.type === 'multiple_choice'
                              ? item.question.options[item.userAnswer]
                              : `Lựa chọn #${item.userAnswer + 1}`
                            : typeof item.userAnswer === 'string'
                            ? item.userAnswer
                            : JSON.stringify(item.userAnswer)}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 text-xs space-y-1">
                        <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" />
                          Đáp án đúng:
                        </span>
                        <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                          {item.correctAnswerText || 'Theo hướng dẫn giải chuẩn'}
                        </div>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      <strong className="text-amber-700 dark:text-amber-400 block mb-1">
                        Phương pháp giải &amp; lưu ý:
                      </strong>
                      <MathText content={item.question.explanation || 'Xem lại lý thuyết và công thức cốt lõi.'} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
