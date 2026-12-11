import React, { useEffect, useState } from 'react';
import { UserPlus, Trash2, MessageSquare, Phone, Video, Search } from 'lucide-react';
import { Avatar } from '../common/Avatar';
import { ModalDialog } from '../common/ModalDialog';
import { api, ApiError } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatLastSeen } from '../../utils/format';
import type { ContactItem, PublicUser } from '../../types';

interface ContactsPanelProps {
  onStartChat: (userId: string) => void;
  onStartCall: (user: PublicUser, type: 'AUDIO' | 'VIDEO') => void;
}

export function ContactsPanel({ onStartChat, onStartCall }: ContactsPanelProps) {
  const { showToast } = useToast();
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [search, setSearch] = useState('');
  const [directoryUsers, setDirectoryUsers] = useState<PublicUser[]>([]);
  const [addUsername, setAddUsername] = useState('');
  const [selectedProfile, setSelectedProfile] = useState<PublicUser | null>(null);

  const loadContacts = async () => {
    try {
      const list = await api.get<ContactItem[]>('/api/contacts');
      setContacts(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadContacts();
  }, []);

  useEffect(() => {
    if (!search.trim()) {
      setDirectoryUsers([]);
      return;
    }
    const t = setTimeout(() => {
      api
        .get<PublicUser[]>(`/api/users/search?q=${encodeURIComponent(search.trim())}`)
        .then(setDirectoryUsers)
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const handleAddByUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addUsername.trim()) return;
    try {
      await api.post('/api/contacts', { username: addUsername.trim() });
      setAddUsername('');
      await loadContacts();
      showToast('Kontakt qo‘shildi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Kontakt qo‘shilmadi', 'error');
    }
  };

  const addQuickContact = async (userId: string) => {
    try {
      await api.post('/api/contacts', { userId });
      await loadContacts();
      showToast('Kontakt qo‘shildi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const removeContact = async (contactId: string) => {
    try {
      await api.delete(`/api/contacts/${contactId}`);
      setContacts((prev) => prev.filter((c) => c.id !== contactId));
      showToast('Kontakt o‘chirildi', 'info');
    } catch {
      // ignore
    }
  };

  const contactUserIds = new Set(contacts.map((c) => c.user.id));

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 space-y-2.5 border-b border-[var(--border-subtle)]">
        <form onSubmit={handleAddByUsername} className="flex gap-1.5">
          <input
            type="text"
            value={addUsername}
            onChange={(e) => setAddUsername(e.target.value)}
            placeholder="@username orqali qo‘shish"
            className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs"
          />
          <button
            type="submit"
            aria-label="Kontakt qo‘shish"
            className="px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1"
          >
            <UserPlus className="w-3.5 h-3.5" />
          </button>
        </form>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Kontaktlar va foydalanuvchilarni qidirish..."
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs"
          />
        </div>
      </div>

      <div className="scroller flex-1 p-2 space-y-1">
        {contacts
          .filter((c) => {
            if (!search.trim()) return true;
            const q = search.toLowerCase();
            return (
              c.user.fullName.toLowerCase().includes(q) ||
              c.user.username.toLowerCase().includes(q)
            );
          })
          .map((c) => (
            <div
              key={c.id}
              className="group flex items-center justify-between gap-2 p-2.5 rounded-2xl hover:bg-[var(--bg-surface-hover)] transition-colors"
            >
              <button
                type="button"
                onClick={() => setSelectedProfile(c.user)}
                className="flex items-center gap-3 min-w-0 flex-1 text-left"
              >
                <Avatar
                  name={c.user.fullName}
                  src={c.user.avatarUrl}
                  size="sm"
                  online={c.user.isOnline}
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {c.user.fullName}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)] truncate">
                    {formatLastSeen(c.user.lastSeenAt, c.user.isOnline)}
                  </p>
                </div>
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onStartChat(c.user.id)}
                  title="Yozish"
                  aria-label="Suhbat boshlash"
                  className="p-1.5 rounded-lg text-violet-400 hover:bg-violet-500/15"
                >
                  <MessageSquare className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => removeContact(c.id)}
                  title="Kontaktdan o‘chirish"
                  aria-label="Kontaktni o‘chirish"
                  className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}

        {search.trim() && directoryUsers.some((u) => !contactUserIds.has(u.id)) && (
          <div className="pt-3 mt-2 border-t border-[var(--border-subtle)]">
            <p className="px-2 text-[11px] font-bold uppercase text-[var(--text-secondary)] mb-1">
              Platforma foydalanuvchilari
            </p>
            {directoryUsers
              .filter((u) => !contactUserIds.has(u.id))
              .map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between gap-2 p-2 rounded-xl hover:bg-[var(--bg-surface-hover)]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={u.fullName} src={u.avatarUrl} size="sm" online={u.isOnline} />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{u.fullName}</p>
                      <p className="text-[11px] text-[var(--text-secondary)] truncate">
                        @{u.username}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => addQuickContact(u.id)}
                      className="px-2.5 py-1 rounded-lg bg-violet-600/20 text-violet-300 text-[11px] font-semibold"
                    >
                      + Qo‘shish
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartChat(u.id)}
                      className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}

        {contacts.length === 0 && !search.trim() && (
          <p className="text-xs text-[var(--text-muted)] text-center py-8 px-4">
            Kontaktlar ro‘yxatingiz bo‘sh. Yuqoridan @username orqali foydalanuvchi qo‘shing.
          </p>
        )}
      </div>

      <ModalDialog
        open={Boolean(selectedProfile)}
        onClose={() => setSelectedProfile(null)}
        title="Kontakt profili"
        maxWidthClass="max-w-sm"
      >
        {selectedProfile && (
          <div className="flex flex-col items-center text-center space-y-3">
            <Avatar
              name={selectedProfile.fullName}
              src={selectedProfile.avatarUrl}
              size="xl"
              online={selectedProfile.isOnline}
            />
            <div>
              <h2 className="text-lg font-bold">{selectedProfile.fullName}</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                @{selectedProfile.username} •{' '}
                {formatLastSeen(selectedProfile.lastSeenAt, selectedProfile.isOnline)}
              </p>
            </div>
            {selectedProfile.bio && (
              <p className="text-xs text-[var(--text-secondary)] bg-[var(--bg-surface-2)] p-3 rounded-xl w-full">
                {selectedProfile.bio}
              </p>
            )}
            <div className="flex items-center gap-2 w-full pt-2">
              <button
                type="button"
                onClick={() => {
                  onStartChat(selectedProfile.id);
                  setSelectedProfile(null);
                }}
                className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Yozish</span>
              </button>
              {selectedProfile.canCall && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onStartCall(selectedProfile, 'AUDIO');
                      setSelectedProfile(null);
                    }}
                    className="p-2.5 rounded-xl bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-hover)]"
                    aria-label="Ovozli qo‘ng‘iroq"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onStartCall(selectedProfile, 'VIDEO');
                      setSelectedProfile(null);
                    }}
                    className="p-2.5 rounded-xl bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-hover)]"
                    aria-label="Video qo‘ng‘iroq"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
