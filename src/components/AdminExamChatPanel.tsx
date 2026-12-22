import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Sparkles,
  Bot,
  User as UserIcon,
  Loader2,
  Undo2,
  CheckCircle2,
  AlertTriangle,
  MessageSquare,
} from 'lucide-react';
import type { Exam } from '../types';

export interface ExamChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  changesSummary?: string[];
  updatedExam?: boolean;
  detectedSourceQuestions?: number;
  error?: boolean;
  timestamp: number;
}

interface UploadedFileRef {
  name: string;
  mimeType: string;
  base64: string;
}

interface AdminExamChatPanelProps {
  currentExam: Partial<Exam> | null;
  uploadedFile?: UploadedFileRef | null;
  rawText?: string;
  category: string;
  subject: string;
  examType?: 'practice' | 'official';
  targetTotalPoints?: number;
  examTitle?: string;
  canUndo: boolean;
  onApplyExamUpdate: (updatedExam: Partial<Exam>, summary: string[]) => void;
  onUndo: () => void;
}

const QUICK_PROMPTS = [
  'Kiểm tra xem đề đã đủ 100% số câu như file gốc chưa, bổ sung câu thiếu và xóa câu thừa',
  'Rà soát đoạn ngữ liệu đọc hiểu dùng chung, đảm bảo chỉ gắn đúng phạm vi câu quy định',
  'Bổ sung lời giải chi tiết, dễ hiểu cho toàn bộ các câu chưa có giải thích',
  'Kiểm tra lại đáp án đúng, công thức Toán/Lý/Hóa (LaTeX) và sửa lỗi chính tả',
  'Tạo thêm hoặc chuẩn hóa phần Tự luận theo đúng cấu trúc GDPT 2018',
];

export const AdminExamChatPanel: React.FC<AdminExamChatPanelProps> = ({
  currentExam,
  uploadedFile,
  rawText,
  category,
  subject,
  examType = 'practice',
  targetTotalPoints = 10,
  examTitle = '',
  canUndo,
  onApplyExamUpdate,
  onUndo,
}) => {
  const [messages, setMessages] = useState<ExamChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Xin chào Quản trị viên! Bạn có thể trò chuyện trực tiếp với tôi như ChatGPT/Gemini để tạo đề khớp 1:1 với file gốc, rà soát câu thừa/thiếu, chỉnh sửa đáp án, tách/gộp đoạn đọc hiểu hoặc bổ sung lời giải chi tiết mà không cần tạo lại đề từ đầu.',
      timestamp: Date.now(),
    },
  ]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  const sendMessage = async (textOverride?: string) => {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed || isSending) return;

    const userMsg: ExamChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: Date.now(),
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!textOverride) setInput('');
    setIsSending(true);

    try {
      const payload = {
        messages: nextMessages
          .filter((m) => m.id !== 'welcome')
          .slice(-12)
          .map((m) => ({ role: m.role, content: m.content })),
        currentExam: currentExam || null,
        rawContent: rawText || '',
        fileBase64: uploadedFile?.base64 || undefined,
        fileName: uploadedFile?.name || undefined,
        mimeType: uploadedFile?.mimeType || undefined,
        subject: subject || currentExam?.subject || 'Toán Học',
        category: category || currentExam?.category || 'thptqg',
        examType,
        targetTotalPoints,
        examTitle: examTitle || currentExam?.title || '',
      };

      const resp = await fetch('/api/gemini/exam-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || `Lỗi máy chủ (${resp.status})`);
      }

      const applied = Boolean(data.shouldUpdateExam && data.updatedExam);
      const summaryArr = Array.isArray(data.changesSummary) ? data.changesSummary : [];

      if (applied) {
        onApplyExamUpdate(data.updatedExam as Partial<Exam>, summaryArr);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content:
            data.reply ||
            (applied
              ? 'Đã cập nhật đề thi theo yêu cầu của bạn.'
              : 'Đã ghi nhận yêu cầu. Bạn có thể mô tả rõ hơn nếu muốn chỉnh sửa trực tiếp bản đề hiện tại.'),
          changesSummary: summaryArr,
          updatedExam: applied,
          detectedSourceQuestions: Number(data.detectedSourceQuestions) || 0,
          timestamp: Date.now(),
        },
      ]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: `Không thể xử lý yêu cầu: ${err?.message || 'Lỗi kết nối AI'}. Vui lòng thử lại.`,
          error: true,
          timestamp: Date.now(),
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  return (
    <div className="rounded-2xl border border-indigo-200 dark:border-indigo-500/30 bg-white dark:bg-slate-900/90 shadow-sm overflow-hidden flex flex-col">
      {/* Studio Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/80 bg-gradient-to-r from-indigo-50 via-purple-50 to-sky-50 dark:from-indigo-950/60 dark:via-purple-950/40 dark:to-slate-900 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 flex items-center justify-center shadow-sm">
            <MessageSquare className="w-4 h-4 text-white" />
          </div>
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              Trợ Lý AI Chat Tạo & Chỉnh Sửa Đề Thi
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30">
                1:1 Exact
              </span>
            </h4>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              {uploadedFile
                ? `Đang đính kèm file: ${uploadedFile.name}`
                : currentExam?.questions?.length
                ? `Đang làm việc trên bản đề hiện tại (${currentExam.questions.length} câu)`
                : 'Hỗ trợ chat trực tiếp để tạo đề mới hoặc sửa đề từ file/văn bản'}
            </p>
          </div>
        </div>
        {canUndo && (
          <button
            type="button"
            onClick={onUndo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-800 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 hover:bg-amber-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            Khôi phục bản trước
          </button>
        )}
      </div>

      {/* Quick Prompts */}
      <div className="px-3 py-2 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 flex gap-1.5 overflow-x-auto no-scrollbar">
        {QUICK_PROMPTS.map((prompt, i) => (
          <button
            key={i}
            type="button"
            disabled={isSending}
            onClick={() => void sendMessage(prompt)}
            className="shrink-0 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Messages Area */}
      <div className="p-4 space-y-3 max-h-[360px] overflow-y-auto bg-slate-50/50 dark:bg-slate-950/40">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex gap-2.5 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            {m.role === 'assistant' && (
              <div className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0 mt-0.5 border border-indigo-200 dark:border-indigo-500/30">
                {m.error ? <AlertTriangle className="w-4 h-4 text-rose-500" /> : <Bot className="w-4 h-4" />}
              </div>
            )}
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed shadow-xs space-y-2 ${
                m.role === 'user'
                  ? 'bg-indigo-600 text-white rounded-br-sm'
                  : m.error
                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-500/40 rounded-bl-sm'
                  : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-bl-sm'
              }`}
            >
              <div className="whitespace-pre-wrap">{m.content}</div>
              {m.updatedExam && (
                <div className="pt-1.5 border-t border-slate-200 dark:border-slate-700 space-y-1">
                  <div className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Đã áp dụng cập nhật vào bản xem trước đề thi
                    {m.detectedSourceQuestions ? ` (Phát hiện ${m.detectedSourceQuestions} câu trong file gốc)` : ''}
                  </div>
                  {m.changesSummary && m.changesSummary.length > 0 && (
                    <ul className="list-disc pl-4 text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                      {m.changesSummary.map((s, si) => (
                        <li key={si}>{s}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
            {m.role === 'user' && (
              <div className="w-7 h-7 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                <UserIcon className="w-4 h-4" />
              </div>
            )}
          </div>
        ))}
        {isSending && (
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
            <div className="px-3.5 py-2 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300">
              AI đang phân tích file đề & áp dụng chỉnh sửa chính xác...
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input Box */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 flex items-end gap-2">
        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isSending}
          placeholder="Nhập yêu cầu tạo hoặc chỉnh sửa đề (vd: 'Tạo đề đúng 40 câu từ file gốc', 'Sửa câu 12 đáp án B thành 42', 'Bổ sung lời giải câu 5-10')... Enter để gửi, Shift+Enter xuống dòng"
          className="flex-1 resize-none rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
        />
        <button
          type="button"
          onClick={() => void sendMessage()}
          disabled={isSending || !input.trim()}
          className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs sm:text-sm font-bold shadow-sm transition-all cursor-pointer disabled:opacity-50"
        >
          {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span className="hidden sm:inline">Gửi</span>
        </button>
      </div>
    </div>
  );
};
