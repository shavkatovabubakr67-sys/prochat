import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Sparkles,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
  AtSign,
  KeyRound,
  Upload,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import { api, ApiError } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { AuthUser } from '../types';

type AuthMode = 'login' | 'register' | 'reset-request' | 'reset-confirm' | 'owner-setup';

export function AuthPage() {
  const { bootstrapStatus, setUser, refreshBootstrap } = useAuth();
  const { showToast } = useToast();

  const urlParams = new URLSearchParams(window.location.search);
  const inviteFromUrl = urlParams.get('invite') || '';

  const [mode, setMode] = useState<AuthMode>(() => {
    if (bootstrapStatus?.needsOwnerSetup) return 'owner-setup';
    if (inviteFromUrl) return 'register';
    return 'login';
  });

  useEffect(() => {
    if (bootstrapStatus?.needsOwnerSetup) {
      setMode('owner-setup');
    }
  }, [bootstrapStatus?.needsOwnerSetup]);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState(inviteFromUrl);
  const [resetToken, setResetToken] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [invitePreview, setInvitePreview] = useState<{
    valid: boolean;
    label?: string | null;
    targetEmail?: string | null;
    assignedRole?: string;
  } | null>(null);

  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (mode !== 'register' || inviteCode.trim().length < 4) {
      setInvitePreview(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const info = await api.get<any>(`/api/auth/invite-preview/${encodeURIComponent(inviteCode.trim())}`);
        if (!cancelled) {
          setInvitePreview(info);
          if (info.targetEmail && !email) setEmail(info.targetEmail);
        }
      } catch {
        if (!cancelled) setInvitePreview({ valid: false });
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [inviteCode, mode]);

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarFile(file);
    const reader = new FileReader();
    reader.onload = () => setAvatarPreview(typeof reader.result === 'string' ? reader.result : null);
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);

    try {
      if (mode === 'owner-setup') {
        const res = await api.post<{ user: AuthUser }>('/api/auth/bootstrap-owner', {
          fullName,
          username,
          email,
          password,
          confirmPassword,
        });
        if (avatarFile) {
          const fd = new FormData();
          fd.append('file', avatarFile);
          const av = await api.post<{ avatarUrl: string }>('/api/users/avatar', fd).catch(() => null);
          if (av && res.user.profile) res.user.profile.avatarUrl = av.avatarUrl;
        }
        await refreshBootstrap();
        setUser(res.user);
        showToast('Platforma asoschisi (Owner) yaratildi!', 'success');
      } else if (mode === 'login') {
        const res = await api.post<{ user: AuthUser }>('/api/auth/login', {
          identifier,
          password,
        });
        setUser(res.user);
        showToast('Xush kelibsiz!', 'success');
      } else if (mode === 'register') {
        const res = await api.post<{ user: AuthUser }>('/api/auth/register', {
          fullName,
          username,
          email,
          password,
          confirmPassword,
          inviteCode,
        });
        if (avatarFile) {
          const fd = new FormData();
          fd.append('file', avatarFile);
          const av = await api.post<{ avatarUrl: string }>('/api/users/avatar', fd).catch(() => null);
          if (av && res.user.profile) res.user.profile.avatarUrl = av.avatarUrl;
        }
        setUser(res.user);
        window.history.replaceState({}, '', '/');
        showToast('PROCHAT tizimiga xush kelibsiz!', 'success');
      } else if (mode === 'reset-request') {
        await api.post('/api/auth/password-reset/request', { email });
        showToast('Tiklash so‘rovi yuborildi', 'success');
        setMode('reset-confirm');
      } else if (mode === 'reset-confirm') {
        await api.post('/api/auth/password-reset/confirm', {
          token: resetToken,
          newPassword: password,
          confirmPassword,
        });
        showToast('Parol muvaffaqiyatli tiklandi! Endi tizimga kiring', 'success');
        setPassword('');
        setConfirmPassword('');
        setMode('login');
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Xatolik yuz berdi';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center p-4 sm:p-6 relative overflow-hidden bg-[var(--bg-canvas)]">
      {/* Ambient background glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-32 w-[520px] h-[520px] rounded-full bg-violet-600/20 blur-[130px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -right-32 w-[480px] h-[480px] rounded-full bg-indigo-600/20 blur-[130px]"
      />

      <main className="w-full max-w-md relative z-10">
        <div className="glass-panel rounded-3xl p-6 sm:p-8 shadow-2xl border border-[var(--border-strong)]">
          {/* Header */}
          <div className="flex flex-col items-center text-center mb-6">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center shadow-lg shadow-violet-600/30 mb-3">
              <Sparkles className="w-7 h-7 text-white" />
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
              PROCHAT
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              {mode === 'owner-setup' && 'Platforma asoschisi (Owner) akkauntini sozlash'}
              {mode === 'login' && 'Yopiq professional muloqot tizimiga kirish'}
              {mode === 'register' && 'Taklif havolasi orqali ro‘yxatdan o‘tish'}
              {mode === 'reset-request' && 'Parolni tiklash so‘rovini yuborish'}
              {mode === 'reset-confirm' && 'Tiklash kodi bilan yangi parol o‘rnatish'}
            </p>
          </div>

          {mode === 'owner-setup' && (
            <div className="mb-5 p-3.5 rounded-2xl bg-violet-500/10 border border-violet-500/30 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-violet-400 shrink-0 mt-0.5" />
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Tizimda hali boshqaruvchi mavjud emas. Birinchi yaratiladigan akkaunt avtomatik ravishda{' '}
                <strong className="text-[var(--text-primary)]">OWNER (Bosh administrator)</strong> huquqiga ega bo‘ladi.
              </p>
            </div>
          )}

          {!bootstrapStatus?.needsOwnerSetup && (mode === 'login' || mode === 'register') && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[var(--bg-surface-2)] mb-6 border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setMode('login');
                }}
                className={`py-2.5 px-3 rounded-xl text-sm font-semibold transition-all ${
                  mode === 'login'
                    ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Kirish
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setMode('register');
                }}
                className={`py-2.5 px-3 rounded-xl text-sm font-semibold transition-all ${
                  mode === 'register'
                    ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Ro‘yxatdan o‘tish
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-medium"
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {(mode === 'register' || mode === 'owner-setup') && (
              <>
                <div className="flex items-center gap-4">
                  <label
                    htmlFor="auth-avatar"
                    className="cursor-pointer w-16 h-16 rounded-2xl border-2 border-dashed border-[var(--border-strong)] hover:border-violet-500 flex items-center justify-center overflow-hidden bg-[var(--bg-surface-2)] shrink-0 transition-colors"
                  >
                    {avatarPreview ? (
                      <img src={avatarPreview} alt="Profil rasmi" className="w-full h-full object-cover" />
                    ) : (
                      <Upload className="w-5 h-5 text-[var(--text-secondary)]" />
                    )}
                    <input
                      id="auth-avatar"
                      type="file"
                      accept="image/*"
                      onChange={handleAvatarChange}
                      className="visually-hidden"
                    />
                  </label>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Profil rasmi (ixtiyoriy)
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      JPG, PNG yoki WEBP formatidagi rasm yuklang
                    </p>
                  </div>
                </div>

                {mode === 'register' && (
                  <div>
                    <label
                      htmlFor="invite-code"
                      className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
                    >
                      Taklif kodi *
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="invite-code"
                        name="inviteCode"
                        type="text"
                        required
                        spellCheck={false}
                        autoCorrect="off"
                        autoCapitalize="characters"
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value)}
                        placeholder="Owner bergan taklif kodini kiriting"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:border-violet-500 transition-colors"
                      />
                    </div>
                    {invitePreview && (
                      <p
                        className={`mt-1.5 text-xs flex items-center gap-1.5 ${
                          invitePreview.valid ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {invitePreview.valid ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              Taklif tasdiqlandi
                              {invitePreview.label ? ` (${invitePreview.label})` : ''}
                            </span>
                          </>
                        ) : (
                          <span>Taklif kodi yaroqsiz yoki muddati tugagan</span>
                        )}
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="full-name"
                    className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
                  >
                    Ism va familiya *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="full-name"
                      name="fullName"
                      type="text"
                      required
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Masalan: Azizbek Karimov"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:border-violet-500"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-username"
                    className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
                  >
                    Username *
                  </label>
                  <div className="relative">
                    <AtSign className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="reg-username"
                      name="username"
                      type="text"
                      required
                      autoComplete="username"
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="none"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="azizbek_k"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:border-violet-500"
                    />
                  </div>
                </div>
              </>
            )}

            {(mode === 'register' || mode === 'owner-setup' || mode === 'reset-request') && (
              <div>
                <label
                  htmlFor="reg-email"
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
                >
                  Email manzili *
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="reg-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    spellCheck={false}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ism@kompaniya.uz"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:border-violet-500"
                  />
                </div>
              </div>
            )}

            {mode === 'login' && (
              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
                >
                  Email yoki Username *
                </label>
                <div className="relative">
                  <AtSign className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-identifier"
                    name="identifier"
                    type="text"
                    required
                    autoComplete="username"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="none"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="username yoki email"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:border-violet-500"
                  />
                </div>
              </div>
            )}

            {mode === 'reset-confirm' && (
              <div>
                <label
                  htmlFor="reset-token"
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
                >
                  Tiklash kodi *
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="reset-token"
                    name="token"
                    type="text"
                    required
                    spellCheck={false}
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Owner bergan tiklash kodini kiriting"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:border-violet-500"
                  />
                </div>
              </div>
            )}

            {mode !== 'reset-request' && (
              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
                >
                  {mode === 'reset-confirm' ? 'Yangi parol *' : 'Parol *'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-11 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:border-violet-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    aria-pressed={showPassword}
                    aria-label={showPassword ? 'Parolni yashirish' : 'Parolni ko‘rsatish'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {(mode === 'register' || mode === 'owner-setup' || mode === 'reset-confirm') && (
              <div>
                <label
                  htmlFor="confirm-password"
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
                >
                  Parolni tasdiqlang *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="confirm-password"
                    name="confirmPassword"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:border-violet-500"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-semibold text-sm shadow-lg shadow-violet-600/25 flex items-center justify-center gap-2 transition-all disabled:opacity-60 cursor-pointer"
            >
              <span>
                {submitting
                  ? 'Bajarilmoqda...'
                  : mode === 'owner-setup'
                    ? 'Owner akkauntini yaratish'
                    : mode === 'login'
                      ? 'Tizimga kirish'
                      : mode === 'register'
                        ? 'Ro‘yxatdan o‘tish'
                        : mode === 'reset-request'
                          ? 'Tiklash so‘rovini yuborish'
                          : 'Parolni yangilash'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {mode === 'login' && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setMode('reset-request');
                }}
                className="text-xs font-medium text-violet-400 hover:text-violet-300 transition-colors"
              >
                Parolni unutdingizmi?
              </button>
            </div>
          )}

          {(mode === 'reset-request' || mode === 'reset-confirm') && (
            <div className="mt-4 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => setMode('login')}
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Kirishga qaytish
              </button>
              <button
                type="button"
                onClick={() => setMode(mode === 'reset-request' ? 'reset-confirm' : 'reset-request')}
                className="text-violet-400 hover:text-violet-300"
              >
                {mode === 'reset-request' ? 'Menda tiklash kodi bor' : 'Qayta so‘rov yuborish'}
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
