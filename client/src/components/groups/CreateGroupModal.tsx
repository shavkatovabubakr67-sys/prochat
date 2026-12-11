import React, { useEffect, useState } from 'react';
import { Check, Users } from 'lucide-react';
import { ModalDialog } from '../common/ModalDialog';
import { Avatar } from '../common/Avatar';
import { api, ApiError } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import type { PublicUser } from '../../types';

interface CreateGroupModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (conversationId: string) => void;
}

export function CreateGroupModal({ open, onClose, onCreated }: CreateGroupModalProps) {
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [allowMemberInvites, setAllowMemberInvites] = useState(true);
  const [onlyAdminsCanMessage, setOnlyAdminsCanMessage] = useState(false);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    api
      .get<PublicUser[]>(`/api/users/search?q=${encodeURIComponent(search)}`)
      .then(setUsers)
      .catch(() => {});
  }, [open, search]);

  const toggleUser = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await api.post<{ conversationId: string }>('/api/groups', {
        name: name.trim(),
        description: description.trim(),
        memberIds: selectedIds,
        allowMemberInvites,
        onlyAdminsCanMessage,
      });
      showToast('Guruh muvaffaqiyatli yaratildi', 'success');
      setName('');
      setDescription('');
      setSelectedIds([]);
      onCreated(res.conversationId);
      onClose();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Guruh yaratishda xatolik', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="Yangi guruh yaratish">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="group-name" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
            Guruh nomi *
          </label>
          <input
            id="group-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Masalan: Frontend jamoasi"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
          />
        </div>

        <div>
          <label htmlFor="group-desc" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
            Tavsif
          </label>
          <textarea
            id="group-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Guruh maqsadi haqida qisqacha..."
            className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
          />
        </div>

        <div className="space-y-2 pt-1">
          <label className="flex items-center gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={allowMemberInvites}
              onChange={(e) => setAllowMemberInvites(e.target.checked)}
              className="w-4 h-4 rounded"
            />
            <span>A’zolar boshqa foydalanuvchilarni qo‘sha olsin</span>
          </label>
          <label className="flex items-center gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={onlyAdminsCanMessage}
              onChange={(e) => setOnlyAdminsCanMessage(e.target.checked)}
              className="w-4 h-4 rounded"
            />
            <span>Faqat admin va moderatorlar xabar yozsin</span>
          </label>
        </div>

        <div>
          <label htmlFor="group-member-search" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
            A’zolarni tanlash ({selectedIds.length})
          </label>
          <input
            id="group-member-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Foydalanuvchini qidirish..."
            className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm mb-2"
          />
          <div className="max-h-44 overflow-y-auto scroller space-y-1 border border-[var(--border-subtle)] rounded-xl p-1.5">
            {users.map((u) => {
              const checked = selectedIds.includes(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => toggleUser(u.id)}
                  className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-lg text-left transition-colors ${
                    checked ? 'bg-violet-600/20' : 'hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={u.fullName} src={u.avatarUrl} size="xs" online={u.isOnline} />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {u.fullName}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] truncate">
                        @{u.username}
                      </p>
                    </div>
                  </div>
                  <div
                    className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                      checked
                        ? 'bg-violet-600 border-violet-500 text-white'
                        : 'border-[var(--border-strong)]'
                    }`}
                  >
                    {checked && <Check className="w-3.5 h-3.5" />}
                  </div>
                </button>
              );
            })}
            {users.length === 0 && (
              <p className="text-xs text-[var(--text-muted)] text-center py-4">
                Foydalanuvchi topilmadi
              </p>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[var(--bg-surface-2)] text-sm font-medium text-[var(--text-secondary)]"
          >
            Bekor qilish
          </button>
          <button
            type="submit"
            disabled={submitting || !name.trim()}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-50"
          >
            <Users className="w-4 h-4" />
            <span>{submitting ? 'Yaratilmoqda...' : 'Guruh yaratish'}</span>
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
