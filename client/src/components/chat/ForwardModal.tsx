import { useState } from 'react';
import { Forward, Check } from 'lucide-react';
import { ModalDialog } from '../common/ModalDialog';
import { Avatar } from '../common/Avatar';
import type { ChatMessage, ConversationItem } from '../../types';

interface ForwardModalProps {
  open: boolean;
  onClose: () => void;
  message: ChatMessage | null;
  conversations: ConversationItem[];
  onConfirm: (targetIds: string[]) => Promise<void>;
}

export function ForwardModal({
  open,
  onClose,
  message,
  conversations,
  onConfirm,
}: ForwardModalProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async () => {
    if (selected.length === 0 || sending) return;
    setSending(true);
    try {
      await onConfirm(selected);
      setSelected([]);
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="Xabarni uzatish" maxWidthClass="max-w-md">
      {message && (
        <div className="mb-4 p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
          <p className="font-semibold text-[var(--text-primary)] mb-1">Tanlangan xabar:</p>
          <p className="line-clamp-2">{message.content || 'Media / Fayl'}</p>
        </div>
      )}

      <div className="space-y-1.5 max-h-64 overflow-y-auto scroller">
        {conversations.map((c) => {
          const title = c.type === 'GROUP' ? c.group?.name || 'Guruh' : c.peer?.fullName || 'Suhbat';
          const avatar = c.type === 'GROUP' ? c.group?.avatarUrl : c.peer?.avatarUrl;
          const isSelected = selected.includes(c.id);
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => toggle(c.id)}
              className={`w-full flex items-center justify-between gap-3 p-2.5 rounded-xl border transition-colors ${
                isSelected
                  ? 'bg-violet-600/20 border-violet-500/50'
                  : 'bg-transparent border-transparent hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Avatar name={title} src={avatar} size="sm" isGroup={c.type === 'GROUP'} />
                <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                  {title}
                </span>
              </div>
              <div
                className={`w-5 h-5 rounded-full flex items-center justify-center border ${
                  isSelected
                    ? 'bg-violet-600 border-violet-500 text-white'
                    : 'border-[var(--border-strong)]'
                }`}
              >
                {isSelected && <Check className="w-3.5 h-3.5" />}
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-xl bg-[var(--bg-surface-2)] text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          Bekor qilish
        </button>
        <button
          type="button"
          disabled={selected.length === 0 || sending}
          onClick={handleSubmit}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-sm font-semibold flex items-center gap-1.5 disabled:opacity-50"
        >
          <Forward className="w-4 h-4" />
          <span>{sending ? 'Uzatilmoqda...' : `Uzatish (${selected.length})`}</span>
        </button>
      </div>
    </ModalDialog>
  );
}
