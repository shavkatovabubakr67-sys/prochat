import { Bell, CheckCheck } from 'lucide-react';
import { ModalDialog } from '../common/ModalDialog';
import { formatTime } from '../../utils/format';
import type { NotificationItem } from '../../types';

interface NotificationsModalProps {
  open: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenConversation: (conversationId: string) => void;
}

export function NotificationsModal({
  open,
  onClose,
  notifications,
  onMarkRead,
  onMarkAllRead,
  onOpenConversation,
}: NotificationsModalProps) {
  return (
    <ModalDialog open={open} onClose={onClose} title="Bildirishnomalar" maxWidthClass="max-w-lg">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs text-[var(--text-secondary)]">
          Oxirgi {notifications.length} ta bildirishnoma
        </span>
        {notifications.some((n) => !n.isRead) && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="text-xs font-semibold text-violet-400 hover:text-violet-300 flex items-center gap-1"
          >
            <CheckCheck className="w-4 h-4" />
            <span>Barchasini o‘qilgan qilish</span>
          </button>
        )}
      </div>

      <div className="space-y-2">
        {notifications.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => {
              if (!n.isRead) onMarkRead(n.id);
              if (n.metadata?.conversationId) {
                onOpenConversation(n.metadata.conversationId);
                onClose();
              }
            }}
            className={`w-full text-left p-3 rounded-2xl border transition-colors ${
              n.isRead
                ? 'bg-[var(--bg-surface-2)]/60 border-[var(--border-subtle)] opacity-80'
                : 'bg-violet-600/10 border-violet-500/30'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                {!n.isRead && <span className="w-2 h-2 rounded-full bg-violet-400" />}
                <span>{n.title}</span>
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">{formatTime(n.createdAt)}</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-1">{n.body}</p>
          </button>
        ))}

        {notifications.length === 0 && (
          <div className="py-10 flex flex-col items-center text-center text-[var(--text-muted)]">
            <Bell className="w-8 h-8 mb-2 opacity-50" />
            <p className="text-xs">Hozircha bildirishnomalar yo‘q</p>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
