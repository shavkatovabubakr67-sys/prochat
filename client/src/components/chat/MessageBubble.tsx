import { useState } from 'react';
import {
  Check,
  CheckCheck,
  Copy,
  Edit3,
  FileText,
  Forward,
  Pin,
  Reply,
  SmilePlus,
  Trash2,
  Download,
} from 'lucide-react';
import { Avatar } from '../common/Avatar';
import { VoicePlayer } from './VoicePlayer';
import { formatBytes, formatTime, QUICK_EMOJIS } from '../../utils/format';
import type { ChatMessage } from '../../types';

interface MessageBubbleProps {
  message: ChatMessage;
  isOwn: boolean;
  isGroup: boolean;
  canPin: boolean;
  canDeleteForAll: boolean;
  onReply: (msg: ChatMessage) => void;
  onEdit: (msg: ChatMessage) => void;
  onDelete: (msg: ChatMessage, scope: 'me' | 'everyone') => void;
  onPin: (msg: ChatMessage) => void;
  onForward: (msg: ChatMessage) => void;
  onReact: (msg: ChatMessage, emoji: string) => void;
  onJumpToMessage?: (messageId: string) => void;
  onPreviewImage?: (url: string, name: string) => void;
}

export function MessageBubble({
  message,
  isOwn,
  isGroup,
  canPin,
  canDeleteForAll,
  onReply,
  onEdit,
  onDelete,
  onPin,
  onForward,
  onReact,
  onJumpToMessage,
  onPreviewImage,
}: MessageBubbleProps) {
  const [showReactions, setShowReactions] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  if (message.type === 'SYSTEM') {
    return (
      <div id={`msg-${message.id}`} className="flex justify-center my-2 px-4">
        <span className="px-3.5 py-1 rounded-full text-xs font-medium bg-[var(--bg-surface-2)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
          {message.content}
        </span>
      </div>
    );
  }

  const readByOthers = message.readByIds.some((id) => id !== message.senderId);
  const deliveredToOthers = message.deliveredToIds.some((id) => id !== message.senderId);

  // Group reactions by emoji
  const groupedReactions = message.reactions.reduce<
    Record<string, { emoji: string; count: number; mine: boolean }>
  >((acc, r) => {
    if (!acc[r.emoji]) acc[r.emoji] = { emoji: r.emoji, count: 0, mine: false };
    acc[r.emoji].count += 1;
    if (r.mine) acc[r.emoji].mine = true;
    return acc;
  }, {});

  const copyText = () => {
    if (message.content) {
      navigator.clipboard.writeText(message.content).catch(() => {});
    }
  };

  return (
    <div
      id={`msg-${message.id}`}
      className={`group flex items-end gap-2.5 px-3 sm:px-5 py-1 ${
        isOwn ? 'flex-row-reverse' : 'flex-row'
      }`}
    >
      {!isOwn && isGroup && (
        <div className="mb-1 shrink-0">
          <Avatar
            name={message.sender?.fullName || 'Foydalanuvchi'}
            src={message.sender?.avatarUrl}
            size="xs"
          />
        </div>
      )}

      <div className={`flex flex-col max-w-[82%] sm:max-w-[68%] ${isOwn ? 'items-end' : 'items-start'}`}>
        <div
          className={`relative rounded-2xl px-3.5 py-2.5 shadow-sm transition-colors ${
            isOwn
              ? 'text-white rounded-br-md'
              : 'bg-[var(--bubble-in)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-bl-md'
          }`}
          style={isOwn ? { background: 'var(--bubble-out)' } : undefined}
        >
          {/* Sender name in group */}
          {!isOwn && isGroup && message.sender && (
            <p className="text-xs font-bold text-violet-400 mb-1">
              {message.sender.fullName}
            </p>
          )}

          {/* Forwarded header */}
          {message.forwardedFrom && (
            <p className="text-[11px] italic opacity-80 flex items-center gap-1 mb-1">
              <Forward className="w-3 h-3" />
              <span>Uzatilgan: {message.forwardedFrom.senderName}</span>
            </p>
          )}

          {/* Reply preview */}
          {message.replyTo && (
            <button
              type="button"
              onClick={() => onJumpToMessage?.(message.replyTo!.id)}
              className={`w-full text-left mb-1.5 pl-2.5 pr-2 py-1 rounded-lg border-l-2 text-xs truncate ${
                isOwn
                  ? 'bg-black/20 border-white/70 text-white/90'
                  : 'bg-[var(--bg-surface-2)] border-violet-500 text-[var(--text-secondary)]'
              }`}
            >
              <span className="font-semibold block">{message.replyTo.senderName}</span>
              <span className="truncate block opacity-85">{message.replyTo.content || 'Fayl'}</span>
            </button>
          )}

          {message.isDeleted ? (
            <p className="text-xs italic opacity-70">Xabar o‘chirilgan</p>
          ) : (
            <>
              {/* Attachments */}
              {message.attachments.length > 0 && (
                <div className="space-y-2 mb-1.5">
                  {message.attachments.map((att, i) => {
                    if (att.mimeType.startsWith('image/')) {
                      return (
                        <button
                          key={att.id || i}
                          type="button"
                          onClick={() => onPreviewImage?.(att.url, att.fileName)}
                          className="block rounded-xl overflow-hidden max-w-xs border border-white/10"
                        >
                          <img
                            src={att.url}
                            alt={att.fileName}
                            loading="lazy"
                            className="max-h-72 w-auto object-cover"
                          />
                        </button>
                      );
                    }
                    if (att.mimeType.startsWith('video/')) {
                      return (
                        <video
                          key={att.id || i}
                          src={att.url}
                          controls
                          preload="metadata"
                          className="rounded-xl max-h-72 max-w-full bg-black"
                        />
                      );
                    }
                    if (message.type === 'VOICE' || att.mimeType === 'audio/webm' || att.mimeType === 'audio/ogg') {
                      return (
                        <VoicePlayer
                          key={att.id || i}
                          src={att.url}
                          durationSec={att.durationSec}
                          waveform={att.waveform}
                          isOwn={isOwn}
                        />
                      );
                    }
                    if (att.mimeType.startsWith('audio/')) {
                      return (
                        <audio key={att.id || i} src={att.url} controls className="max-w-full h-10" />
                      );
                    }
                    return (
                      <a
                        key={att.id || i}
                        href={att.url}
                        download={att.fileName}
                        target="_blank"
                        rel="noreferrer"
                        className={`flex items-center gap-3 p-2.5 rounded-xl border transition-colors ${
                          isOwn
                            ? 'bg-white/10 border-white/15 hover:bg-white/20 text-white'
                            : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-violet-500/20 flex items-center justify-center shrink-0">
                          <FileText className="w-5 h-5 text-violet-300" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate">{att.fileName}</p>
                          <p className="text-[11px] opacity-75">{formatBytes(att.sizeBytes)}</p>
                        </div>
                        <Download className="w-4 h-4 shrink-0 opacity-80" />
                      </a>
                    );
                  })}
                </div>
              )}

              {/* Text content */}
              {message.content && (
                <p className="text-[14px] leading-relaxed whitespace-pre-wrap break-words">
                  {message.content}
                </p>
              )}
            </>
          )}

          {/* Meta row */}
          <div
            className={`flex items-center justify-end gap-1.5 mt-1 text-[10px] ${
              isOwn ? 'text-white/75' : 'text-[var(--text-muted)]'
            }`}
          >
            {message.isPinned && <Pin className="w-3 h-3" aria-label="Mahkamlangan" />}
            {message.isEdited && !message.isDeleted && <span>tahrirlangan</span>}
            <span>{formatTime(message.createdAt)}</span>
            {isOwn && !message.isDeleted && (
              <span title={readByOthers ? 'O‘qildi' : deliveredToOthers ? 'Yetkazildi' : 'Yuborildi'}>
                {readByOthers ? (
                  <CheckCheck className="w-3.5 h-3.5 text-cyan-300" />
                ) : deliveredToOthers ? (
                  <CheckCheck className="w-3.5 h-3.5" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
              </span>
            )}
          </div>
        </div>

        {/* Reactions display */}
        {Object.keys(groupedReactions).length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {Object.values(groupedReactions).map((r) => (
              <button
                key={r.emoji}
                type="button"
                onClick={() => onReact(message, r.emoji)}
                className={`px-2 py-0.5 rounded-full text-xs flex items-center gap-1 border transition-colors ${
                  r.mine
                    ? 'bg-violet-600/25 border-violet-500/50 text-[var(--text-primary)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <span>{r.emoji}</span>
                <span className="font-semibold text-[11px]">{r.count}</span>
              </button>
            ))}
          </div>
        )}

        {/* Action bar on hover */}
        {!message.isDeleted && (
          <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-1 mt-1 px-1">
            <button
              type="button"
              onClick={() => setShowReactions((p) => !p)}
              title="Reaksiya"
              aria-label="Reaksiya qo‘shish"
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            >
              <SmilePlus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onReply(message)}
              title="Javob berish"
              aria-label="Javob berish"
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            >
              <Reply className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onForward(message)}
              title="Uzatish"
              aria-label="Boshqa suhbatga uzatish"
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            >
              <Forward className="w-3.5 h-3.5" />
            </button>
            {message.content && (
              <button
                type="button"
                onClick={copyText}
                title="Nusxalash"
                aria-label="Matnni nusxalash"
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            )}
            {isOwn && message.type === 'TEXT' && (
              <button
                type="button"
                onClick={() => onEdit(message)}
                title="Tahrirlash"
                aria-label="Xabarni tahrirlash"
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}
            {canPin && (
              <button
                type="button"
                onClick={() => onPin(message)}
                title={message.isPinned ? 'Mahkamlashni yechish' : 'Mahkamlash'}
                aria-label={message.isPinned ? 'Mahkamlashni yechish' : 'Xabarni mahkamlash'}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                <Pin className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowDeleteConfirm((p) => !p)}
              title="O‘chirish"
              aria-label="Xabarni o‘chirish"
              className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Quick Emoji Picker */}
        {showReactions && (
          <div className="mt-1 p-1.5 rounded-2xl glass-panel flex flex-wrap gap-1 max-w-xs shadow-xl z-10">
            {QUICK_EMOJIS.slice(0, 12).map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onReact(message, emoji);
                  setShowReactions(false);
                }}
                className="w-7 h-7 rounded-lg hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-base transition-transform hover:scale-110"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* Delete scope options */}
        {showDeleteConfirm && (
          <div className="mt-1 p-2 rounded-xl glass-panel flex items-center gap-2 text-xs shadow-xl">
            <button
              type="button"
              onClick={() => {
                onDelete(message, 'me');
                setShowDeleteConfirm(false);
              }}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]"
            >
              Men uchun o‘chirish
            </button>
            {canDeleteForAll && (
              <button
                type="button"
                onClick={() => {
                  onDelete(message, 'everyone');
                  setShowDeleteConfirm(false);
                }}
                className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-semibold"
              >
                Hamma uchun o‘chirish
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
