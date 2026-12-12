import React, { useState } from 'react';
import { StorageService } from '../services/storage';
import { ExamScheduleItem } from '../types';
import { Calendar, Clock, Plus, Trash2, CheckCircle2, X, AlertCircle, RefreshCw, Flame, Sparkles } from 'lucide-react';

interface ExamScheduleSettingsModalProps {
  onClose: () => void;
  onSaved?: () => void;
}

export const ExamScheduleSettingsModal: React.FC<ExamScheduleSettingsModalProps> = ({
  onClose,
  onSaved,
}) => {
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>(() =>
    StorageService.getExamSchedules()
  );
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // New exam form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newShortName, setNewShortName] = useState('');
  const [newDateTime, setNewDateTime] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newColor, setNewColor] = useState<ExamScheduleItem['colorScheme']>('amber');

  const handleUpdateItem = (id: string, updates: Partial<ExamScheduleItem>) => {
    setSchedules((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...updates } : s))
    );
  };

  const handleDeleteItem = (id: string) => {
    setSchedules((prev) => prev.filter((s) => s.id !== id));
    setConfirmDeleteId(null);
  };

  const handleAddSchedule = () => {
    if (!newName.trim() || !newDateTime) {
      setFormError('Vui lòng nhập tên kỳ thi và thời gian thi chính thức.');
      return;
    }
    setFormError(null);

    const newItem: ExamScheduleItem = {
      id: 'sched-' + Date.now(),
      name: newName.trim(),
      shortName: newShortName.trim() || newName.trim().slice(0, 15),
      targetDateTime: newDateTime,
      description: newDescription.trim() || 'Kỳ thi theo thông báo chính thức của Bộ GD&ĐT',
      colorScheme: newColor,
      isActive: true,
    };

    setSchedules([...schedules, newItem]);
    setShowAddForm(false);
    setNewName('');
    setNewShortName('');
    setNewDateTime('');
    setNewDescription('');
  };

  const handleSaveAll = () => {
    StorageService.saveExamSchedules(schedules);
    setSuccessMsg('Đã lưu cấu hình lịch đếm ngược kỳ thi thành công! Toàn bộ máy chủ và thí sinh đã được đồng bộ.');
    if (onSaved) onSaved();
    setTimeout(() => {
      onClose();
    }, 1200);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in">
      <div className="bg-slate-900 border border-amber-500/40 rounded-3xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/40">
              <Calendar className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg sm:text-xl font-bold text-white">
                  Bộ Lịch & Cấu Hình Đếm Ngược Kỳ Thi Bộ GD&ĐT
                </h3>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40">
                  Admin Master
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Điều chỉnh ngày giờ thi chính thức. Khi qua ngày thi, bộ đếm sẽ tự động reset về 0 và cho phép Admin nhập lịch thi năm tiếp theo bất cứ lúc nào.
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

        {successMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Schedule List */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <Flame className="w-4 h-4 fill-current text-amber-400" />
              Danh Sách Kỳ Thi Đếm Ngược ({schedules.length})
            </span>
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold flex items-center gap-1 cursor-pointer transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm Mốc Thi Mới</span>
            </button>
          </div>

          {/* Add form */}
          {showAddForm && (
            <div className="p-4 rounded-2xl bg-slate-950 border border-amber-500/30 space-y-3 animate-in fade-in">
              <h4 className="text-xs font-bold text-amber-300 uppercase">Tạo Mốc Đếm Ngược Mới:</h4>
              {formError && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Tên Kỳ Thi:</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="VD: Kỳ Thi Tốt Nghiệp THPT 2028..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Tên Viết Tắt (Hiển thị thẻ):</label>
                  <input
                    type="text"
                    value={newShortName}
                    onChange={(e) => setNewShortName(e.target.value)}
                    placeholder="VD: THPTQG 2028"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Ngày Giờ Thi Chính Thức:</label>
                  <input
                    type="datetime-local"
                    value={newDateTime}
                    onChange={(e) => setNewDateTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Màu Sắc Thẻ:</label>
                  <select
                    value={newColor}
                    onChange={(e) => setNewColor(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                  >
                    <option value="amber">Vàng Hoàng Gia (Amber)</option>
                    <option value="sky">Xanh Dương (Sky)</option>
                    <option value="rose">Đỏ Hồng (Rose)</option>
                    <option value="emerald">Xanh Lá (Emerald)</option>
                    <option value="purple">Tím Đậm (Purple)</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowAddForm(false)}
                  className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white"
                >
                  Hủy
                </button>
                <button
                  onClick={handleAddSchedule}
                  className="px-4 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs"
                >
                  Xác Nhận Thêm
                </button>
              </div>
            </div>
          )}

          {/* List items */}
          <div className="space-y-3">
            {schedules.map((item) => {
              const targetDate = new Date(item.targetDateTime);
              const now = new Date();
              const isPassed = targetDate.getTime() <= now.getTime();

              return (
                <div
                  key={item.id}
                  className={`p-4 rounded-2xl border transition ${
                    isPassed
                      ? 'bg-slate-950/60 border-slate-800'
                      : 'bg-slate-950/90 border-slate-700/80 shadow-md'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-white text-sm">
                          {item.name}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-amber-300 font-mono font-bold border border-slate-700">
                          {item.shortName}
                        </span>
                        {isPassed && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold">
                            Đã diễn ra ✓ (Reset về 0)
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">{item.description}</p>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                      <button
                        onClick={() => handleUpdateItem(item.id, { isActive: !item.isActive })}
                        className={`text-xs px-2.5 py-1 rounded-lg font-bold border transition ${
                          item.isActive
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}
                      >
                        {item.isActive ? 'Đang Hiển Thị' : 'Tạm Ẩn'}
                      </button>

                      {schedules.length > 1 && (
                        confirmDeleteId === item.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(item.id)}
                              className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Xóa ngay
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                            title="Xóa mốc thi này"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Date Input */}
                  <div className="mt-3 pt-3 border-t border-slate-850 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <Clock className="w-3.5 h-3.5 text-amber-400" />
                      <span>Thời điểm thi (Bộ GD&ĐT):</span>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <input
                        type="datetime-local"
                        value={item.targetDateTime}
                        onChange={(e) => handleUpdateItem(item.id, { targetDateTime: e.target.value })}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-amber-300 focus:outline-none focus:border-amber-400 w-full sm:w-auto"
                      />
                      {isPassed && (
                        <button
                          onClick={() => {
                            // Set to next year
                            const nextYearDate = new Date();
                            nextYearDate.setFullYear(nextYearDate.getFullYear() + 1);
                            nextYearDate.setMonth(5); // June
                            nextYearDate.setDate(26);
                            nextYearDate.setHours(7, 30, 0, 0);
                            const y = nextYearDate.getFullYear();
                            const m = String(nextYearDate.getMonth() + 1).padStart(2, '0');
                            const d = String(nextYearDate.getDate()).padStart(2, '0');
                            handleUpdateItem(item.id, {
                              targetDateTime: `${y}-${m}-${d}T07:30`,
                              name: item.name.replace(/\d{4}/, String(y)),
                              shortName: item.shortName.replace(/\d{4}/, String(y)),
                            });
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 text-[11px] font-bold border border-amber-500/40 whitespace-nowrap"
                          title="Tự động gia hạn sang năm tiếp theo"
                        >
                          Gia hạn sang năm tới +1
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer actions */}
        <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
          <div className="text-[11px] text-slate-400">
            Lịch thi đồng bộ thời gian thực theo giờ chuẩn Việt Nam (UTC+7).
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
            >
              Đóng
            </button>
            <button
              onClick={handleSaveAll}
              className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-amber-500/20 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Lưu Cấu Hình Lịch Thi</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
