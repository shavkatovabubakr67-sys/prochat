import React, { useEffect, useState } from 'react';
import {
  X,
  UserPlus,
  Link2,
  Shield,
  Trash2,
  LogOut,
  Copy,
  RefreshCw,
  Bell,
  BellOff,
  Archive,
  Upload,
  Check,
} from 'lucide-react';
import { api, ApiError } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Avatar } from '../common/Avatar';
import { formatLastSeen } from '../../utils/format';
import type { ConversationItem, GroupRoleInfo, PublicUser } from '../../types';

interface RightInfoDrawerProps {
  open: boolean;
  onClose: () => void;
  conversation: ConversationItem | null;
  onRefreshConversations: () => void;
  onLeaveGroup: () => void;
}

interface GroupDetails {
  id: string;
  name: string;
  description: string;
  avatarUrl: string | null;
  inviteCode: string | null;
  allowMemberInvites: boolean;
  onlyAdminsCanMessage: boolean;
  myRole: GroupRoleInfo | null;
  members: Array<GroupRoleInfo & { user: PublicUser }>;
}

export function RightInfoDrawer({
  open,
  onClose,
  conversation,
  onRefreshConversations,
  onLeaveGroup,
}: RightInfoDrawerProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [groupDetails, setGroupDetails] = useState<GroupDetails | null>(null);
  const [editingGroup, setEditingGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [onlyAdminsMsg, setOnlyAdminsMsg] = useState(false);

  const [addingMember, setAddingMember] = useState(false);
  const [allUsers, setAllUsers] = useState<PublicUser[]>([]);

  useEffect(() => {
    if (!open || !conversation || conversation.type !== 'GROUP' || !conversation.group) {
      setGroupDetails(null);
      return;
    }
    api
      .get<GroupDetails>(`/api/groups/${conversation.group.id}`)
      .then((d) => {
        setGroupDetails(d);
        setGroupName(d.name);
        setGroupDesc(d.description);
        setOnlyAdminsMsg(d.onlyAdminsCanMessage);
      })
      .catch(() => {});
  }, [open, conversation?.id, conversation?.group?.id]);

  if (!open || !conversation) return null;

  const isGroup = conversation.type === 'GROUP';
  const myGroupRole = groupDetails?.myRole;
  const isGroupAdmin =
    user?.role === 'OWNER' || myGroupRole?.role === 'OWNER' || myGroupRole?.role === 'ADMIN';

  const toggleMute = async () => {
    try {
      await api.patch(`/api/conversations/${conversation.id}/preferences`, {
        isMuted: !conversation.isMuted,
      });
      onRefreshConversations();
      showToast(
        conversation.isMuted ? 'Bildirishnomalar yoqildi' : 'Suhbat ovozsiz rejimga o‘tkazildi',
        'info'
      );
    } catch {
      // ignore
    }
  };

  const toggleArchive = async () => {
    try {
      await api.patch(`/api/conversations/${conversation.id}/preferences`, {
        isArchived: !conversation.isArchived,
      });
      onRefreshConversations();
      showToast(
        conversation.isArchived ? 'Suhbat arxivdan chiqarildi' : 'Suhbat arxivlandi',
        'success'
      );
      onClose();
    } catch {
      // ignore
    }
  };

  const handleSaveGroupSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupDetails) return;
    try {
      await api.patch(`/api/groups/${groupDetails.id}`, {
        name: groupName.trim(),
        description: groupDesc.trim(),
        onlyAdminsCanMessage: onlyAdminsMsg,
      });
      const updated = await api.get<GroupDetails>(`/api/groups/${groupDetails.id}`);
      setGroupDetails(updated);
      setEditingGroup(false);
      onRefreshConversations();
      showToast('Guruh sozlamalari saqlandi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const handleGroupAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !groupDetails) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      await api.post(`/api/groups/${groupDetails.id}/avatar`, fd);
      const updated = await api.get<GroupDetails>(`/api/groups/${groupDetails.id}`);
      setGroupDetails(updated);
      onRefreshConversations();
      showToast('Guruh rasmi yangilandi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Rasm yuklanmadi', 'error');
    }
  };

  const regenerateInvite = async () => {
    if (!groupDetails) return;
    try {
      const res = await api.post<{ inviteCode: string }>(`/api/groups/${groupDetails.id}/invite-link`);
      setGroupDetails({ ...groupDetails, inviteCode: res.inviteCode });
      showToast('Yangi taklif kodi yaratildi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const openAddMembers = async () => {
    setAddingMember((p) => !p);
    if (!addingMember) {
      const list = await api.get<PublicUser[]>('/api/users/search').catch(() => []);
      const existing = new Set(groupDetails?.members.map((m) => m.userId) || []);
      setAllUsers(list.filter((u) => !existing.has(u.id)));
    }
  };

  const addMember = async (uid: string) => {
    if (!groupDetails) return;
    try {
      await api.post(`/api/groups/${groupDetails.id}/members`, { userIds: [uid] });
      const updated = await api.get<GroupDetails>(`/api/groups/${groupDetails.id}`);
      setGroupDetails(updated);
      setAllUsers((prev) => prev.filter((u) => u.id !== uid));
      onRefreshConversations();
      showToast('A’zo qo‘shildi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const toggleModerator = async (member: GroupRoleInfo & { user: PublicUser }) => {
    if (!groupDetails) return;
    const nextRole = member.role === 'MODERATOR' ? 'MEMBER' : 'MODERATOR';
    try {
      await api.patch(`/api/groups/${groupDetails.id}/members/${member.userId}/role`, {
        role: nextRole,
      });
      const updated = await api.get<GroupDetails>(`/api/groups/${groupDetails.id}`);
      setGroupDetails(updated);
      showToast(nextRole === 'MODERATOR' ? 'Moderator tayinlandi' : 'Moderator huquqi olindi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const kickMember = async (targetUserId: string) => {
    if (!groupDetails) return;
    try {
      await api.delete(`/api/groups/${groupDetails.id}/members/${targetUserId}`);
      if (targetUserId === user?.id) {
        onLeaveGroup();
        onClose();
      } else {
        const updated = await api.get<GroupDetails>(`/api/groups/${groupDetails.id}`);
        setGroupDetails(updated);
        onRefreshConversations();
      }
      showToast('Bajarildi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const addAsContact = async () => {
    if (!conversation.peer) return;
    try {
      await api.post('/api/contacts', { userId: conversation.peer.id });
      showToast('Kontaktlarga qo‘shildi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  return (
    <aside
      aria-label="Suhbat ma’lumotlari"
      className="w-full sm:w-80 lg:w-84 shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col h-full fixed sm:static inset-0 z-30"
    >
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-subtle)]">
        <h2 className="text-sm font-bold text-[var(--text-primary)]">
          {isGroup ? 'Guruh ma’lumotlari' : 'Foydalanuvchi profili'}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Panelni yopish"
          className="p-1.5 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="scroller flex-1 p-4 space-y-5">
        {/* Header card */}
        <div className="flex flex-col items-center text-center">
          <div className="relative">
            <Avatar
              name={isGroup ? groupDetails?.name || conversation.group?.name || 'Guruh' : conversation.peer?.fullName || 'Foydalanuvchi'}
              src={isGroup ? groupDetails?.avatarUrl || conversation.group?.avatarUrl : conversation.peer?.avatarUrl}
              size="xl"
              online={!isGroup ? conversation.peer?.isOnline : undefined}
              isGroup={isGroup}
            />
            {isGroup && isGroupAdmin && (
              <label
                htmlFor="group-avatar-upload"
                title="Guruh rasmini yangilash"
                className="cursor-pointer absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-violet-600 text-white flex items-center justify-center shadow-lg"
              >
                <Upload className="w-3.5 h-3.5" />
                <input
                  id="group-avatar-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleGroupAvatar}
                  className="visually-hidden"
                />
              </label>
            )}
          </div>

          <h3 className="text-base font-bold text-[var(--text-primary)] mt-3">
            {isGroup ? groupDetails?.name || conversation.group?.name : conversation.peer?.fullName}
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {isGroup
              ? `${groupDetails?.members.length ?? conversation.group?.memberCount ?? 0} ta a’zo`
              : `@${conversation.peer?.username} • ${formatLastSeen(
                  conversation.peer?.lastSeenAt || null,
                  Boolean(conversation.peer?.isOnline)
                )}`}
          </p>

          {!isGroup && conversation.peer?.bio && (
            <p className="mt-3 text-xs text-[var(--text-secondary)] bg-[var(--bg-surface-2)] p-3 rounded-xl w-full">
              {conversation.peer.bio}
            </p>
          )}
          {isGroup && groupDetails?.description && (
            <p className="mt-3 text-xs text-[var(--text-secondary)] bg-[var(--bg-surface-2)] p-3 rounded-xl w-full">
              {groupDetails.description}
            </p>
          )}
        </div>

        {/* Quick actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={toggleMute}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold text-[var(--text-primary)]"
          >
            {conversation.isMuted ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
            <span>{conversation.isMuted ? 'Ovozli qilish' : 'Ovozsiz'}</span>
          </button>
          <button
            type="button"
            onClick={toggleArchive}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold text-[var(--text-primary)]"
          >
            <Archive className="w-4 h-4" />
            <span>{conversation.isArchived ? 'Arxivdan' : 'Arxivlash'}</span>
          </button>
        </div>

        {!isGroup && conversation.peer && (
          <button
            type="button"
            onClick={addAsContact}
            className="w-full py-2.5 px-3 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/30 text-violet-300 text-xs font-semibold flex items-center justify-center gap-2"
          >
            <UserPlus className="w-4 h-4" />
            <span>Kontaktlarga qo‘shish</span>
          </button>
        )}

        {/* Group specific section */}
        {isGroup && groupDetails && (
          <>
            {isGroupAdmin && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setEditingGroup((p) => !p)}
                  className="w-full py-2 px-3 rounded-xl bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold text-[var(--text-primary)]"
                >
                  {editingGroup ? 'Tahrirlashni yopish' : 'Guruh sozlamalarini tahrirlash'}
                </button>

                {editingGroup && (
                  <form
                    onSubmit={handleSaveGroupSettings}
                    className="p-3 rounded-xl bg-[var(--bg-surface-2)] space-y-2.5 border border-[var(--border-subtle)]"
                  >
                    <input
                      type="text"
                      value={groupName}
                      onChange={(e) => setGroupName(e.target.value)}
                      placeholder="Guruh nomi"
                      className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                    />
                    <textarea
                      rows={2}
                      value={groupDesc}
                      onChange={(e) => setGroupDesc(e.target.value)}
                      placeholder="Tavsif"
                      className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                    />
                    <label className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlyAdminsMsg}
                        onChange={(e) => setOnlyAdminsMsg(e.target.checked)}
                      />
                      <span>Faqat adminlar yozsin</span>
                    </label>
                    <button
                      type="submit"
                      className="w-full py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold flex items-center justify-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Saqlash</span>
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* Group invite link */}
            {groupDetails.inviteCode && (
              <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Link2 className="w-3.5 h-3.5" />
                    Guruh taklif kodi
                  </span>
                  {isGroupAdmin && (
                    <button
                      type="button"
                      onClick={regenerateInvite}
                      title="Yangilash"
                      className="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-violet-400"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] font-mono text-xs">
                  <span>{groupDetails.inviteCode}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(groupDetails.inviteCode || '');
                      showToast('Taklif kodi nusxalandi', 'success');
                    }}
                    className="text-violet-400 hover:text-violet-300"
                    aria-label="Taklif kodini nusxalash"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Members */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  A’zolar ({groupDetails.members.length})
                </h4>
                {(isGroupAdmin || groupDetails.allowMemberInvites) && (
                  <button
                    type="button"
                    onClick={openAddMembers}
                    className="text-xs font-semibold text-violet-400 hover:text-violet-300 flex items-center gap-1"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Qo‘shish</span>
                  </button>
                )}
              </div>

              {addingMember && (
                <div className="mb-3 p-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] max-h-40 overflow-y-auto scroller space-y-1">
                  {allUsers.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] text-center py-2">
                      Qo‘shish uchun yangi foydalanuvchi yo‘q
                    </p>
                  ) : (
                    allUsers.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => addMember(u.id)}
                        className="w-full flex items-center justify-between p-1.5 rounded-lg hover:bg-[var(--bg-surface-hover)] text-left"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar name={u.fullName} src={u.avatarUrl} size="xs" />
                          <span className="text-xs truncate">{u.fullName}</span>
                        </div>
                        <span className="text-[11px] text-violet-400 font-semibold">+ Qo‘shish</span>
                      </button>
                    ))
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                {groupDetails.members.map((m) => (
                  <div
                    key={m.userId}
                    className="flex items-center justify-between gap-2 p-2 rounded-xl hover:bg-[var(--bg-surface-2)] transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        name={m.user.fullName}
                        src={m.user.avatarUrl}
                        size="sm"
                        online={m.user.isOnline}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {m.user.fullName}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] truncate">
                          {m.role === 'OWNER'
                            ? 'Guruh egasi'
                            : m.role === 'ADMIN'
                              ? 'Admin'
                              : m.role === 'MODERATOR'
                                ? 'Moderator'
                                : `@${m.user.username}`}
                        </p>
                      </div>
                    </div>

                    {isGroupAdmin && m.role !== 'OWNER' && m.userId !== user?.id && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleModerator(m)}
                          title={m.role === 'MODERATOR' ? 'Moderatorlikni olish' : 'Moderator qilish'}
                          className={`p-1.5 rounded-lg ${
                            m.role === 'MODERATOR'
                              ? 'text-violet-400 bg-violet-500/15'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          <Shield className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => kickMember(m.userId)}
                          title="Guruhdan chiqarish"
                          className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {myGroupRole?.role !== 'OWNER' && (
              <button
                type="button"
                onClick={() => user && kickMember(user.id)}
                className="w-full py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-semibold flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>Guruhdan chiqish</span>
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
