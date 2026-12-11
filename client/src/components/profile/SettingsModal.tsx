import React, { useEffect, useState } from 'react';
import {
  User,
  Lock,
  Shield,
  Palette,
  MonitorSmartphone,
  Upload,
  Trash2,
  Sun,
  Moon,
  Monitor,
  LogOut,
} from 'lucide-react';
import { ModalDialog } from '../common/ModalDialog';
import { Avatar } from '../common/Avatar';
import { api, ApiError } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import type { PrivacyVisibility, ThemeChoice } from '../../types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

type SettingsTab = 'profile' | 'privacy' | 'password' | 'sessions' | 'appearance';

interface SessionRow {
  id: string;
  deviceName: string | null;
  ipAddress: string | null;
  lastActiveAt: string;
  createdAt: string;
  isCurrent: boolean;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const { user, refreshMe, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();

  const [tab, setTab] = useState<SettingsTab>('profile');

  // Profile fields
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [statusText, setStatusText] = useState('');

  // Privacy fields
  const [lastSeenVisibility, setLastSeenVisibility] = useState<PrivacyVisibility>('EVERYONE');
  const [profilePhotoVisibility, setProfilePhotoVisibility] = useState<PrivacyVisibility>('EVERYONE');
  const [callPermission, setCallPermission] = useState<PrivacyVisibility>('EVERYONE');
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(true);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Password fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Sessions
  const [sessions, setSessions] = useState<SessionRow[]>([]);

  useEffect(() => {
    if (!open || !user) return;
    setFullName(user.profile?.fullName || '');
    setUsername(user.username || '');
    setBio(user.profile?.bio || '');
    setStatusText(user.profile?.statusText || '');

    if (user.settings) {
      setLastSeenVisibility(user.settings.lastSeenVisibility);
      setProfilePhotoVisibility(user.settings.profilePhotoVisibility);
      setCallPermission(user.settings.callPermission);
      setReadReceiptsEnabled(user.settings.readReceiptsEnabled);
      setNotificationsEnabled(user.settings.notificationsEnabled);
      setSoundEnabled(user.settings.soundEnabled);
    }
  }, [open, user]);

  useEffect(() => {
    if (open && tab === 'sessions') {
      api.get<SessionRow[]>('/api/auth/sessions').then(setSessions).catch(() => {});
    }
  }, [open, tab]);

  if (!user) return null;

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.patch('/api/users/profile', {
        fullName: fullName.trim(),
        username: username.trim(),
        bio: bio.trim(),
        statusText: statusText.trim(),
      });
      await refreshMe();
      showToast('Profil yangilandi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik yuz berdi', 'error');
    }
  };

  const uploadAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      await api.post('/api/users/avatar', fd);
      await refreshMe();
      showToast('Profil rasmi yangilandi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Rasm yuklanmadi', 'error');
    }
  };

  const removeAvatar = async () => {
    try {
      await api.delete('/api/users/avatar');
      await refreshMe();
      showToast('Profil rasmi o‘chirildi', 'info');
    } catch {
      // ignore
    }
  };

  const savePrivacy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.patch('/api/users/settings', {
        lastSeenVisibility,
        profilePhotoVisibility,
        callPermission,
        readReceiptsEnabled,
        notificationsEnabled,
        soundEnabled,
      });
      await refreshMe();
      showToast('Maxfiylik sozlamalari saqlandi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/users/change-password', {
        currentPassword,
        newPassword,
        confirmPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('Parol muvaffaqiyatli o‘zgartirildi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const revokeSession = async (id: string) => {
    try {
      await api.delete(`/api/auth/sessions/${id}`);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      showToast('Sessiya yakunlandi', 'info');
    } catch {
      // ignore
    }
  };

  const revokeOthers = async () => {
    try {
      await api.post('/api/auth/sessions/revoke-others');
      setSessions((prev) => prev.filter((s) => s.isCurrent));
      showToast('Boshqa barcha sessiyalar yakunlandi', 'success');
    } catch {
      // ignore
    }
  };

  const handleThemeSelect = async (next: ThemeChoice) => {
    setTheme(next);
    await api.patch('/api/users/settings', { theme: next }).catch(() => {});
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'profile', label: 'Profil', icon: <User className="w-4 h-4" /> },
    { id: 'privacy', label: 'Maxfiylik', icon: <Shield className="w-4 h-4" /> },
    { id: 'password', label: 'Parol', icon: <Lock className="w-4 h-4" /> },
    { id: 'sessions', label: 'Sessiyalar', icon: <MonitorSmartphone className="w-4 h-4" /> },
    { id: 'appearance', label: 'Ko‘rinish', icon: <Palette className="w-4 h-4" /> },
  ];

  return (
    <ModalDialog open={open} onClose={onClose} title="Sozlamalar" maxWidthClass="max-w-2xl">
      <div className="flex flex-wrap gap-1.5 mb-5 p-1 rounded-2xl bg-[var(--bg-surface-2)]">
        {tabs.map((t) => (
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

      {tab === 'profile' && (
        <form onSubmit={saveProfile} className="space-y-4">
          <div className="flex items-center gap-4">
            <Avatar
              name={user.profile?.fullName || user.username}
              src={user.profile?.avatarUrl}
              size="xl"
              online
            />
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="settings-avatar-input"
                  className="cursor-pointer px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Rasm yuklash</span>
                  <input
                    id="settings-avatar-input"
                    type="file"
                    accept="image/*"
                    onChange={uploadAvatar}
                    className="visually-hidden"
                  />
                </label>
                {user.profile?.avatarUrl && (
                  <button
                    type="button"
                    onClick={removeAvatar}
                    className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>O‘chirish</span>
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Email: {user.email} • Rol: {user.role}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="prof-fullname" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Ism va familiya
              </label>
              <input
                id="prof-fullname"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
            <div>
              <label htmlFor="prof-username" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Username
              </label>
              <input
                id="prof-username"
                type="text"
                required
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="prof-status" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Qisqa holat matni
            </label>
            <input
              id="prof-status"
              type="text"
              value={statusText}
              onChange={(e) => setStatusText(e.target.value)}
              placeholder="Masalan: Ishdaman"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
            />
          </div>

          <div>
            <label htmlFor="prof-bio" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              O‘zingiz haqingizda (Bio)
            </label>
            <textarea
              id="prof-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={logout}
              className="px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-semibold flex items-center gap-1.5"
            >
              <LogOut className="w-4 h-4" />
              <span>Tizimdan chiqish</span>
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-sm font-semibold"
            >
              O‘zgarishlarni saqlash
            </button>
          </div>
        </form>
      )}

      {tab === 'privacy' && (
        <form onSubmit={savePrivacy} className="space-y-4">
          <div>
            <label htmlFor="priv-lastseen" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Oxirgi faollik va tarmoqda holatini kim ko‘ra oladi?
            </label>
            <select
              id="priv-lastseen"
              value={lastSeenVisibility}
              onChange={(e) => setLastSeenVisibility(e.target.value as PrivacyVisibility)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
            >
              <option value="EVERYONE">Hamma</option>
              <option value="CONTACTS">Faqat kontaktlar</option>
              <option value="NOBODY">Hech kim</option>
            </select>
          </div>

          <div>
            <label htmlFor="priv-photo" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Profil rasmini kim ko‘ra oladi?
            </label>
            <select
              id="priv-photo"
              value={profilePhotoVisibility}
              onChange={(e) => setProfilePhotoVisibility(e.target.value as PrivacyVisibility)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
            >
              <option value="EVERYONE">Hamma</option>
              <option value="CONTACTS">Faqat kontaktlar</option>
              <option value="NOBODY">Hech kim</option>
            </select>
          </div>

          <div>
            <label htmlFor="priv-calls" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Sizga kim qo‘ng‘iroq qila oladi?
            </label>
            <select
              id="priv-calls"
              value={callPermission}
              onChange={(e) => setCallPermission(e.target.value as PrivacyVisibility)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
            >
              <option value="EVERYONE">Hamma</option>
              <option value="CONTACTS">Faqat kontaktlar</option>
              <option value="NOBODY">Hech kim</option>
            </select>
          </div>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-surface-2)] cursor-pointer">
            <span className="text-sm font-medium">Xabarlarni o‘qilganlik belgisi</span>
            <input
              type="checkbox"
              checked={readReceiptsEnabled}
              onChange={(e) => setReadReceiptsEnabled(e.target.checked)}
              className="w-4 h-4"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-surface-2)] cursor-pointer">
            <span className="text-sm font-medium">Bildirishnomalarni yoqish</span>
            <input
              type="checkbox"
              checked={notificationsEnabled}
              onChange={(e) => setNotificationsEnabled(e.target.checked)}
              className="w-4 h-4"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-surface-2)] cursor-pointer">
            <span className="text-sm font-medium">Xabar tovushi va qo‘ng‘iroq ringtoni</span>
            <input
              type="checkbox"
              checked={soundEnabled}
              onChange={(e) => setSoundEnabled(e.target.checked)}
              className="w-4 h-4"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-sm font-semibold"
            >
              Saqlash
            </button>
          </div>
        </form>
      )}

      {tab === 'password' && (
        <form onSubmit={handlePasswordChange} className="space-y-4">
          <div>
            <label htmlFor="cur-pwd" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Joriy parol
            </label>
            <input
              id="cur-pwd"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
            />
          </div>
          <div>
            <label htmlFor="new-pwd" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Yangi parol
            </label>
            <input
              id="new-pwd"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
            />
          </div>
          <div>
            <label htmlFor="conf-pwd" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Yangi parolni tasdiqlash
            </label>
            <input
              id="conf-pwd"
              type="password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-sm font-semibold"
            >
              Parolni yangilash
            </button>
          </div>
        </form>
      )}

      {tab === 'sessions' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs text-[var(--text-secondary)]">
              Faol qurilmalar ro‘yxati ({sessions.length})
            </p>
            {sessions.length > 1 && (
              <button
                type="button"
                onClick={revokeOthers}
                className="text-xs font-semibold text-rose-400 hover:text-rose-300"
              >
                Boshqa barcha sessiyalarni tugatish
              </button>
            )}
          </div>
          <div className="space-y-2">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <span>{s.deviceName || 'Brauzer'}</span>
                    {s.isCurrent && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-400">
                        Joriy qurilma
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    IP: {s.ipAddress || 'Noma’lum'} • Oxirgi faollik:{' '}
                    {new Date(s.lastActiveAt).toLocaleString('uz-UZ')}
                  </p>
                </div>
                {!s.isCurrent && (
                  <button
                    type="button"
                    onClick={() => revokeSession(s.id)}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-semibold"
                  >
                    Tugatish
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'appearance' && (
        <div className="space-y-3">
          <p className="text-xs text-[var(--text-secondary)]">
            Interfeys rang rejimini tanlang:
          </p>
          <div className="grid grid-cols-3 gap-3">
            {[
              { id: 'system' as const, label: 'Tizim', icon: <Monitor className="w-5 h-5" /> },
              { id: 'dark' as const, label: 'Qorong‘i', icon: <Moon className="w-5 h-5" /> },
              { id: 'light' as const, label: 'Yorug‘', icon: <Sun className="w-5 h-5" /> },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleThemeSelect(opt.id)}
                className={`p-4 rounded-2xl border flex flex-col items-center gap-2 transition-all ${
                  theme === opt.id
                    ? 'bg-violet-600/20 border-violet-500 text-[var(--text-primary)]'
                    : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.icon}
                <span className="text-xs font-semibold">{opt.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
