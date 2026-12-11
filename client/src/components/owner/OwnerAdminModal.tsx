import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Users,
  Link2,
  Shield,
  Settings,
  UserPlus,
  Ban,
  Trash2,
  Copy,
  KeyRound,
  CheckCircle2,
  MessagesSquare,
} from 'lucide-react';
import { ModalDialog } from '../common/ModalDialog';
import { Avatar } from '../common/Avatar';
import { api, ApiError } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatBytes } from '../../utils/format';

interface OwnerAdminModalProps {
  open: boolean;
  onClose: () => void;
}

type AdminTab = 'stats' | 'users' | 'invites' | 'groups' | 'settings';

export function OwnerAdminModal({ open, onClose }: OwnerAdminModalProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<AdminTab>('stats');

  const [stats, setStats] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [invites, setInvites] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [sysSettings, setSysSettings] = useState<any>(null);

  // Add user directly form
  const [showAddUser, setShowAddUser] = useState(false);
  const [newFullName, setNewFullName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'MEMBER' | 'MODERATOR'>('MEMBER');

  // Create invite form
  const [inviteLabel, setInviteLabel] = useState('');
  const [inviteMaxUses, setInviteMaxUses] = useState('');
  const [inviteHours, setInviteHours] = useState('');
  const [inviteRole, setInviteRole] = useState<'MEMBER' | 'MODERATOR'>('MEMBER');

  const loadTabData = async (currentTab: AdminTab) => {
    try {
      if (currentTab === 'stats') {
        setStats(await api.get('/api/owner/stats'));
      } else if (currentTab === 'users') {
        setUsers(await api.get(`/api/owner/users?q=${encodeURIComponent(userSearch)}`));
      } else if (currentTab === 'invites') {
        setInvites(await api.get('/api/owner/invitations'));
      } else if (currentTab === 'groups') {
        setGroups(await api.get('/api/owner/groups'));
      } else if (currentTab === 'settings') {
        setSysSettings(await api.get('/api/owner/settings'));
      }
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Ma’lumotlarni yuklashda xatolik', 'error');
    }
  };

  useEffect(() => {
    if (open) loadTabData(tab);
  }, [open, tab, userSearch]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/owner/users', {
        fullName: newFullName,
        username: newUsername,
        email: newEmail,
        password: newPassword,
        role: newRole,
      });
      showToast('Yangi foydalanuvchi qo‘shildi', 'success');
      setShowAddUser(false);
      setNewFullName('');
      setNewUsername('');
      setNewEmail('');
      setNewPassword('');
      loadTabData('users');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const toggleModerator = async (u: any) => {
    const nextRole = u.role === 'MODERATOR' ? 'MEMBER' : 'MODERATOR';
    try {
      await api.patch(`/api/owner/users/${u.id}/role`, { role: nextRole });
      showToast(
        nextRole === 'MODERATOR' ? 'Moderator tayinlandi' : 'Moderator huquqi bekor qilindi',
        'success'
      );
      loadTabData('users');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const toggleBlock = async (u: any) => {
    try {
      await api.patch(`/api/owner/users/${u.id}/block`, {
        isBlocked: !u.isBlocked,
        durationHours: !u.isBlocked ? 24 : null,
        reason: !u.isBlocked ? 'Administrator tomonidan vaqtincha cheklandi' : undefined,
      });
      showToast(!u.isBlocked ? 'Foydalanuvchi 24 soatga bloklandi' : 'Blokdan chiqarildi', 'info');
      loadTabData('users');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const deleteUser = async (u: any) => {
    try {
      await api.delete(`/api/owner/users/${u.id}`);
      showToast('Foydalanuvchi o‘chirildi', 'info');
      loadTabData('users');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const generateResetCode = async (u: any) => {
    try {
      const res = await api.post<{ resetToken: string }>(`/api/owner/users/${u.id}/reset-token`);
      await navigator.clipboard.writeText(res.resetToken).catch(() => {});
      showToast(`Tiklash kodi nusxalandi: ${res.resetToken}`, 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/owner/invitations', {
        label: inviteLabel.trim() || undefined,
        assignedRole: inviteRole,
        maxUses: inviteMaxUses ? Number(inviteMaxUses) : null,
        expiresInHours: inviteHours ? Number(inviteHours) : null,
      });
      setInviteLabel('');
      setInviteMaxUses('');
      setInviteHours('');
      showToast('Taklif havolasi yaratildi', 'success');
      loadTabData('invites');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const revokeInvite = async (id: string) => {
    try {
      await api.delete(`/api/owner/invitations/${id}`);
      showToast('Taklif havolasi bekor qilindi', 'info');
      loadTabData('invites');
    } catch {
      // ignore
    }
  };

  const deleteGroup = async (id: string) => {
    try {
      await api.delete(`/api/owner/groups/${id}`);
      showToast('Guruh o‘chirildi', 'info');
      loadTabData('groups');
    } catch {
      // ignore
    }
  };

  const saveSystemSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sysSettings) return;
    try {
      const updated = await api.patch('/api/owner/settings', {
        platformName: sysSettings.platformName,
        inviteOnly: sysSettings.inviteOnly,
        maxUploadSizeMb: Number(sysSettings.maxUploadSizeMb),
        minPasswordLength: Number(sysSettings.minPasswordLength),
        allowGroupCreation: sysSettings.allowGroupCreation,
        allowCalls: sysSettings.allowCalls,
        allowVoiceMessages: sysSettings.allowVoiceMessages,
        sessionTtlDays: Number(sysSettings.sessionTtlDays),
      });
      setSysSettings(updated);
      showToast('Tizim sozlamalari saqlandi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Owner Boshqaruv Paneli"
      subtitle="Platforma statistikasi, foydalanuvchilar, takliflar va xavfsizlik"
      maxWidthClass="max-w-3xl"
    >
      <div className="flex flex-wrap gap-1.5 mb-5 p-1 rounded-2xl bg-[var(--bg-surface-2)]">
        {[
          { id: 'stats' as const, label: 'Statistika', icon: <BarChart3 className="w-4 h-4" /> },
          { id: 'users' as const, label: 'Foydalanuvchilar', icon: <Users className="w-4 h-4" /> },
          { id: 'invites' as const, label: 'Taklif havolalari', icon: <Link2 className="w-4 h-4" /> },
          { id: 'groups' as const, label: 'Guruhlar', icon: <MessagesSquare className="w-4 h-4" /> },
          { id: 'settings' as const, label: 'Xavfsizlik', icon: <Settings className="w-4 h-4" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
              tab === t.id
                ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {tab === 'stats' && stats && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[
            { label: 'Jami foydalanuvchilar', value: stats.totalUsers },
            { label: 'Hozir tarmoqda', value: stats.onlineUsers },
            { label: 'Moderatorlar', value: stats.moderatorsCount },
            { label: 'Bloklanganlar', value: stats.blockedUsers },
            { label: 'Guruhlar', value: stats.totalGroups },
            { label: 'Jami xabarlar', value: stats.totalMessages },
            { label: 'Bugungi xabarlar', value: stats.messagesToday },
            { label: 'Qo‘ng‘iroqlar', value: stats.totalCalls },
            { label: 'Fayllar hajmi', value: formatBytes(stats.totalStorageBytes) },
          ].map((card) => (
            <div
              key={card.label}
              className="p-4 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
            >
              <p className="text-xs text-[var(--text-secondary)]">{card.label}</p>
              <p className="text-2xl font-extrabold text-[var(--text-primary)] mt-1">{card.value}</p>
            </div>
          ))}
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Username, ism yoki email bo‘yicha qidirish..."
              className="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
            />
            <button
              type="button"
              onClick={() => setShowAddUser((p) => !p)}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <UserPlus className="w-4 h-4" />
              <span>Foydalanuvchi qo‘shish</span>
            </button>
          </div>

          {showAddUser && (
            <form
              onSubmit={handleCreateUser}
              className="p-4 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="Ism va familiya"
                  className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                />
                <input
                  type="text"
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="Username"
                  className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                />
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="Email"
                  className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Parol (kamida 8 belgi)"
                  className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                />
              </div>
              <div className="flex items-center justify-between">
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as 'MEMBER' | 'MODERATOR')}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                >
                  <option value="MEMBER">Oddiy a’zo</option>
                  <option value="MODERATOR">Moderator</option>
                </select>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                >
                  Saqlash
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2">
            {users.map((u) => (
              <div
                key={u.id}
                className="p-3 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    name={u.profile?.fullName || u.username}
                    src={u.profile?.avatarUrl}
                    size="sm"
                    online={u.isOnline}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {u.profile?.fullName || u.username}
                      </p>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          u.role === 'OWNER'
                            ? 'bg-amber-500/20 text-amber-300'
                            : u.role === 'MODERATOR'
                              ? 'bg-violet-500/20 text-violet-300'
                              : 'bg-slate-500/20 text-[var(--text-secondary)]'
                        }`}
                      >
                        {u.role}
                      </span>
                      {u.isBlocked && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-rose-500/20 text-rose-400">
                          Bloklangan
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] truncate">
                      @{u.username} • {u.email}
                    </p>
                  </div>
                </div>

                {u.role !== 'OWNER' && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => generateResetCode(u)}
                      title="Parolni tiklash kodi yaratish"
                      className="p-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-cyan-400"
                    >
                      <KeyRound className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleModerator(u)}
                      title={u.role === 'MODERATOR' ? 'Moderatorlikni bekor qilish' : 'Moderator tayinlash'}
                      className={`p-2 rounded-xl ${
                        u.role === 'MODERATOR'
                          ? 'bg-violet-500/20 text-violet-300'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Shield className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleBlock(u)}
                      title={u.isBlocked ? 'Blokdan chiqarish' : 'Vaqtincha bloklash'}
                      className={`p-2 rounded-xl ${
                        u.isBlocked
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : 'bg-[var(--bg-surface)] text-amber-400 hover:bg-amber-500/15'
                      }`}
                    >
                      {u.isBlocked ? <CheckCircle2 className="w-4 h-4" /> : <Ban className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteUser(u)}
                      title="Foydalanuvchini o‘chirish"
                      className="p-2 rounded-xl bg-[var(--bg-surface)] text-rose-400 hover:bg-rose-500/15"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'invites' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateInvite}
            className="p-4 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-3"
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Yangi taklif havolasi yaratish
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={inviteLabel}
                onChange={(e) => setInviteLabel(e.target.value)}
                placeholder="Izoh (masalan: Dasturchilar bo‘limi)"
                className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'MEMBER' | 'MODERATOR')}
                className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
              >
                <option value="MEMBER">Oddiy a’zo sifatida</option>
                <option value="MODERATOR">Moderator sifatida</option>
              </select>
              <input
                type="number"
                min={1}
                value={inviteMaxUses}
                onChange={(e) => setInviteMaxUses(e.target.value)}
                placeholder="Maksimal foydalanish (bo‘sh = cheksiz)"
                className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
              />
              <input
                type="number"
                min={1}
                value={inviteHours}
                onChange={(e) => setInviteHours(e.target.value)}
                placeholder="Amal qilish soati (bo‘sh = muddatsiz)"
                className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-semibold"
            >
              Taklif yaratish
            </button>
          </form>

          <div className="space-y-2">
            {invites.map((inv) => {
              const inviteUrl = `${window.location.origin}/?invite=${inv.code}`;
              return (
                <div
                  key={inv.id}
                  className="p-3 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-violet-400">{inv.code}</span>
                      {inv.label && (
                        <span className="text-xs text-[var(--text-primary)] font-medium">
                          — {inv.label}
                        </span>
                      )}
                      {inv.isRevoked && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-rose-500/20 text-rose-400">
                          Bekor qilingan
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      Ishlatilgan: {inv.usedCount} / {inv.maxUses ?? 'Cheksiz'} • Rol: {inv.assignedRole}
                    </p>
                  </div>
                  {!inv.isRevoked && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(inviteUrl);
                          showToast('Taklif havolasi nusxalandi', 'success');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Havolani nusxalash</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => revokeInvite(inv.id)}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-semibold"
                      >
                        Bekor qilish
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'groups' && (
        <div className="space-y-2">
          {groups.map((g) => (
            <div
              key={g.id}
              className="p-3 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
            >
              <div>
                <p className="text-sm font-bold text-[var(--text-primary)]">{g.name}</p>
                <p className="text-xs text-[var(--text-secondary)]">
                  A’zolar: {g.conversation?._count?.members ?? 0} • Xabarlar:{' '}
                  {g.conversation?._count?.messages ?? 0} • Yaratuvchi: @
                  {g.createdBy?.username}
                </p>
              </div>
              <button
                type="button"
                onClick={() => deleteGroup(g.id)}
                className="p-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400"
                title="Guruhni o‘chirish"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
          {groups.length === 0 && (
            <p className="text-xs text-[var(--text-muted)] text-center py-8">Hozircha guruhlar yo‘q</p>
          )}
        </div>
      )}

      {tab === 'settings' && sysSettings && (
        <form onSubmit={saveSystemSettings} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Platforma nomi
              </label>
              <input
                type="text"
                value={sysSettings.platformName}
                onChange={(e) => setSysSettings({ ...sysSettings, platformName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Maksimal fayl hajmi (MB)
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={sysSettings.maxUploadSizeMb}
                onChange={(e) =>
                  setSysSettings({ ...sysSettings, maxUploadSizeMb: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Minimal parol uzunligi
              </label>
              <input
                type="number"
                min={6}
                max={32}
                value={sysSettings.minPasswordLength}
                onChange={(e) =>
                  setSysSettings({ ...sysSettings, minPasswordLength: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Sessiya muddati (kun)
              </label>
              <input
                type="number"
                min={1}
                max={365}
                value={sysSettings.sessionTtlDays}
                onChange={(e) =>
                  setSysSettings({ ...sysSettings, sessionTtlDays: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
          </div>

          <div className="space-y-2">
            {[
              { key: 'inviteOnly', label: 'Faqat taklif havolasi orqali ro‘yxatdan o‘tish' },
              { key: 'allowGroupCreation', label: 'Foydalanuvchilar yangi guruh yarata olsin' },
              { key: 'allowCalls', label: 'Audio va video qo‘ng‘iroqlarga ruxsat berish' },
              { key: 'allowVoiceMessages', label: 'Ovozli xabarlarga ruxsat berish' },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-surface-2)] cursor-pointer"
              >
                <span className="text-sm">{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(sysSettings[item.key])}
                  onChange={(e) =>
                    setSysSettings({ ...sysSettings, [item.key]: e.target.checked })
                  }
                  className="w-4 h-4"
                />
              </label>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-sm font-semibold"
            >
              Sozlamalarni saqlash
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}
