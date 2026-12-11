import React, { useEffect, useRef, useState } from 'react';
import { Mic, Paperclip, Send, Smile, X, FileText } from 'lucide-react';
import { api, ApiError } from '../../services/api';
import { useSocket } from '../../context/SocketContext';
import { useToast } from '../../context/ToastContext';
import { QUICK_EMOJIS } from '../../utils/format';
import { VoiceRecorder } from './VoiceRecorder';
import type { AttachmentItem, ChatMessage } from '../../types';

interface MessageInputProps {
  conversationId: string;
  replyTo: ChatMessage | null;
  editingMessage: ChatMessage | null;
  disabledReason?: string | null;
  onClearReply: () => void;
  onClearEdit: () => void;
  onSend: (payload: {
    type: 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'VOICE' | 'FILE';
    content: string;
    replyToId?: string | null;
    attachments?: AttachmentItem[];
  }) => Promise<void>;
  onSaveEdit: (messageId: string, content: string) => Promise<void>;
}

export function MessageInput({
  conversationId,
  replyTo,
  editingMessage,
  disabledReason,
  onClearReply,
  onClearEdit,
  onSend,
  onSaveEdit,
}: MessageInputProps) {
  const { socket } = useSocket();
  const { showToast } = useToast();

  const [text, setText] = useState('');
  const [showEmoji, setShowEmoji] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (editingMessage) {
      setText(editingMessage.content);
      textareaRef.current?.focus();
    }
  }, [editingMessage]);

  useEffect(() => {
    setPendingAttachments([]);
    setRecordingVoice(false);
  }, [conversationId]);

  const emitTyping = (isTyping: boolean) => {
    socket?.emit(isTyping ? 'typing:start' : 'typing:stop', { conversationId });
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setText(e.target.value);
    emitTyping(true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => emitTyping(false), 1800);
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setUploading(true);
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f));
      const uploaded = await api.post<AttachmentItem[]>('/api/uploads', fd);
      setPendingAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Faylni yuklab bo‘lmadi',
        'error'
      );
    } finally {
      setUploading(false);
    }
  };

  const submitMessage = async () => {
    if (sending || uploading) return;
    const trimmed = text.trim();

    if (editingMessage) {
      if (!trimmed) return;
      setSending(true);
      try {
        await onSaveEdit(editingMessage.id, trimmed);
        setText('');
        onClearEdit();
      } finally {
        setSending(false);
      }
      return;
    }

    if (!trimmed && pendingAttachments.length === 0) return;

    let msgType: 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'VOICE' | 'FILE' = 'TEXT';
    if (pendingAttachments.length > 0) {
      const first = pendingAttachments[0];
      if (first.mimeType.startsWith('image/')) msgType = 'IMAGE';
      else if (first.mimeType.startsWith('video/')) msgType = 'VIDEO';
      else if (first.mimeType.startsWith('audio/')) msgType = 'AUDIO';
      else msgType = 'FILE';
    }

    setSending(true);
    emitTyping(false);
    try {
      await onSend({
        type: msgType,
        content: trimmed,
        replyToId: replyTo?.id || null,
        attachments: pendingAttachments,
      });
      setText('');
      setPendingAttachments([]);
      onClearReply();
      setShowEmoji(false);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitMessage();
    }
  };

  if (disabledReason) {
    return (
      <div className="p-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center text-xs text-[var(--text-secondary)]">
        {disabledReason}
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] relative">
      {/* Reply / Edit banner */}
      {(replyTo || editingMessage) && (
        <div className="mb-2.5 px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border-l-4 border-violet-500 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-violet-400">
              {editingMessage ? 'Xabarni tahrirlash' : `Javob: ${replyTo?.sender?.fullName || ''}`}
            </p>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {editingMessage ? editingMessage.content : replyTo?.content || 'Fayl'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (editingMessage) {
                onClearEdit();
                setText('');
              } else {
                onClearReply();
              }
            }}
            aria-label="Bekor qilish"
            className="p-1 rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Pending attachments */}
      {pendingAttachments.length > 0 && (
        <div className="mb-2.5 flex flex-wrap gap-2">
          {pendingAttachments.map((att, idx) => (
            <div
              key={att.storedName}
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs"
            >
              {att.mimeType.startsWith('image/') ? (
                <img src={att.url} alt={att.fileName} className="w-7 h-7 rounded object-cover" />
              ) : (
                <FileText className="w-4 h-4 text-violet-400" />
              )}
              <span className="max-w-[140px] truncate">{att.fileName}</span>
              <button
                type="button"
                onClick={() =>
                  setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                }
                aria-label="Faylni olib tashlash"
                className="text-rose-400 hover:text-rose-300"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Emoji popover */}
      {showEmoji && (
        <div className="absolute bottom-full left-3 mb-2 p-3 rounded-2xl glass-panel shadow-2xl border border-[var(--border-strong)] z-20 max-w-xs">
          <div className="grid grid-cols-6 gap-1.5">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => setText((prev) => prev + emoji)}
                className="w-9 h-9 rounded-xl hover:bg-[var(--bg-surface-hover)] text-xl flex items-center justify-center transition-transform hover:scale-110"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}

      {recordingVoice ? (
        <VoiceRecorder
          onCancel={() => setRecordingVoice(false)}
          onSendVoice={async (attachment) => {
            await onSend({
              type: 'VOICE',
              content: '',
              replyToId: replyTo?.id || null,
              attachments: [attachment],
            });
            onClearReply();
          }}
        />
      ) : (
        <div className="flex items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
            onChange={handleFilesSelected}
            className="visually-hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            aria-label="Fayl biriktirish"
            title="Rasm, video, audio yoki hujjat yuborish"
            className="p-2.5 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors shrink-0"
          >
            <Paperclip className={`w-5 h-5 ${uploading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setShowEmoji((p) => !p)}
            aria-label="Emoji tanlash"
            aria-expanded={showEmoji}
            className="p-2.5 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors shrink-0"
          >
            <Smile className="w-5 h-5" />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
            placeholder="Xabar yozing..."
            aria-label="Xabar matni"
            className="flex-1 min-h-[42px] max-h-32 resize-none rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] px-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-violet-500 transition-colors"
          />

          {text.trim() || pendingAttachments.length > 0 ? (
            <button
              type="button"
              onClick={submitMessage}
              disabled={sending}
              aria-label="Yuborish"
              className="p-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white shadow-lg shadow-violet-600/25 transition-all shrink-0 cursor-pointer"
            >
              <Send className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setRecordingVoice(true)}
              aria-label="Ovozli xabar yozish"
              title="Ovozli xabar yozish"
              className="p-2.5 rounded-xl bg-[var(--bg-surface-2)] hover:bg-violet-600 text-[var(--text-secondary)] hover:text-white transition-all shrink-0 cursor-pointer"
            >
              <Mic className="w-5 h-5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
