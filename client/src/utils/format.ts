export function formatTime(iso: string | Date): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return date.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });
}

export function formatLastSeen(iso: string | null, isOnline: boolean): string {
  if (isOnline) return 'Tarmoqda';
  if (!iso) return 'Oxirgi faollik yashirilgan';
  const date = new Date(iso);
  const diffMin = Math.floor((Date.now() - date.getTime()) / 60000);
  if (diffMin < 1) return 'Hozirgina tarmoqda edi';
  if (diffMin < 60) return `${diffMin} daqiqa oldin`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} soat oldin`;
  return date.toLocaleDateString('uz-UZ', { day: '2-digit', month: 'short' });
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export const QUICK_EMOJIS = [
  '👍', '❤️', '🔥', '😂', '😮', '😢', '👏', '🎉',
  '🙏', '💯', '🚀', '✨', '😎', '🤔', '🤝', '💜',
  '😍', '🥳', '🫡', '⚡', '✅', '👀', '💬', '🎧',
];
