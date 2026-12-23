import React from 'react';
import { Mail, Send, CheckCircle2 } from 'lucide-react';
import type { ExamNotification } from '../../types';

interface AdminEmailBroadcastsTabProps {
  notifications: ExamNotification[];
}

export const AdminEmailBroadcastsTab: React.FC<AdminEmailBroadcastsTabProps> = ({
  notifications,
}) => {
  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
        <h4 className="text-sm font-bold text-slate-200 flex items-center gap-2">
          <Mail className="w-4 h-4 text-amber-400" />
          Lịch Sử Thông Báo Email Tự Động Tới Toàn Bộ Thí Sinh
        </h4>
        <p className="text-xs text-slate-400 mt-1">
          Khi Admin tạo bất kỳ kỳ thi chính thức nào, hệ thống tự động phát tán email thông báo kèm lịch thi đến danh sách tất cả thí sinh đã đăng ký.
        </p>
      </div>

      <div className="space-y-3">
        {notifications.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
            Chưa có thông báo email nào được gửi.
          </div>
        ) : (
          notifications.map((notif) => (
            <div
              key={notif.id}
              className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 mt-0.5">
                    <Send className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                      {notif.subject}
                    </span>
                    <h5 className="text-sm font-bold text-white mt-0.5">
                      {notif.examTitle}
                    </h5>
                  </div>
                </div>
                <span className="text-[11px] text-slate-400">
                  {new Date(notif.sentAt).toLocaleString('vi-VN')}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800/80 text-xs text-slate-300 font-mono whitespace-pre-line">
                {notif.message}
              </div>

              <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                <span>
                  Đã gửi tới: <strong>{notif.recipientCount} thí sinh</strong>
                </span>
                <div className="flex items-center gap-1.5 text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Đã phân phối thành công</span>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
