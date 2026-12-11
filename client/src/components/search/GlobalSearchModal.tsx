import { useEffect, useState } from 'react';
import { Search, MessageSquare, Users, User } from 'lucide-react';
import { ModalDialog } from '../common/ModalDialog';
import { Avatar } from '../common/Avatar';
import { api } from '../../services/api';
import { formatTime } from '../../utils/format';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  onOpenConversation: (conversationId: string, jumpMessageId?: string) => void;
  onStartDirectChat: (userId: string) => void;
}

export function GlobalSearchModal({
  open,
  onClose,
  onOpenConversation,
  onStartDirectChat,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{
    users: any[];
    contacts: any[];
    groups: any[];
    conversations: any[];
    messages: any[];
  }>({ users: [], contacts: [], groups: [], conversations: [], messages: [] });

  useEffect(() => {
    if (!open || !query.trim()) {
      setResults({ users: [], contacts: [], groups: [], conversations: [], messages: [] });
      return;
    }
    const timer = setTimeout(() => {
      api
        .get<typeof results>(`/api/search?q=${encodeURIComponent(query.trim())}`)
        .then(setResults)
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [open, query]);

  return (
    <ModalDialog open={open} onClose={onClose} title="Umumiy qidiruv" maxWidthClass="max-w-xl">
      <div className="relative mb-4">
        <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Foydalanuvchi, kontakt, guruh, suhbat yoki xabar qidiring..."
          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
        />
      </div>

      {!query.trim() ? (
        <p className="text-xs text-[var(--text-muted)] text-center py-8">
          Qidirish uchun kamida bitta so‘z yoki @username kiriting
        </p>
      ) : (
        <div className="space-y-5">
          {results.groups.length > 0 && (
            <section>
              <h2 className="text-xs font-bold uppercase text-[var(--text-secondary)] mb-2 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" /> Guruhlar
              </h2>
              <div className="space-y-1">
                {results.groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      if (g.conversationId) onOpenConversation(g.conversationId);
                      onClose();
                    }}
                    className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-[var(--bg-surface-hover)] text-left"
                  >
                    <Avatar name={g.name} src={g.avatarUrl} size="sm" isGroup />
                    <div>
                      <p className="text-sm font-semibold">{g.name}</p>
                      <p className="text-xs text-[var(--text-secondary)]">{g.memberCount} ta a’zo</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {results.users.length > 0 && (
            <section>
              <h2 className="text-xs font-bold uppercase text-[var(--text-secondary)] mb-2 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5" /> Foydalanuvchilar
              </h2>
              <div className="space-y-1">
                {results.users.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      onStartDirectChat(u.id);
                      onClose();
                    }}
                    className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-[var(--bg-surface-hover)] text-left"
                  >
                    <Avatar name={u.fullName} src={u.avatarUrl} size="sm" online={u.isOnline} />
                    <div>
                      <p className="text-sm font-semibold">{u.fullName}</p>
                      <p className="text-xs text-[var(--text-secondary)]">@{u.username}</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {results.messages.length > 0 && (
            <section>
              <h2 className="text-xs font-bold uppercase text-[var(--text-secondary)] mb-2 flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5" /> Xabarlar
              </h2>
              <div className="space-y-1">
                {results.messages.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onOpenConversation(m.conversationId, m.id);
                      onClose();
                    }}
                    className="w-full p-2.5 rounded-xl hover:bg-[var(--bg-surface-hover)] text-left block"
                  >
                    <div className="flex items-center justify-between text-xs mb-0.5">
                      <span className="font-bold text-violet-400">
                        {m.conversationTitle} • {m.senderName}
                      </span>
                      <span className="text-[var(--text-muted)]">{formatTime(m.createdAt)}</span>
                    </div>
                    <p className="text-xs text-[var(--text-primary)] line-clamp-2">{m.content}</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {results.users.length === 0 &&
            results.groups.length === 0 &&
            results.messages.length === 0 && (
              <p className="text-xs text-[var(--text-muted)] text-center py-6">
                Hech narsa topilmadi
              </p>
            )}
        </div>
      )}
    </ModalDialog>
  );
}
