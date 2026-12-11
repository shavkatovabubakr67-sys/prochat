import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Trash2, Send, Play, Pause } from 'lucide-react';
import { api, ApiError } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatDuration } from '../../utils/format';
import type { AttachmentItem } from '../../types';

interface VoiceRecorderProps {
  onSendVoice: (attachment: AttachmentItem) => Promise<void>;
  onCancel: () => void;
}

export function VoiceRecorder({ onSendVoice, onCancel }: VoiceRecorderProps) {
  const { showToast } = useToast();
  const [phase, setPhase] = useState<'recording' | 'preview'>('recording');
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [sending, setSending] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const levelsRef = useRef<number[]>([]);
  const secondsRef = useRef(0);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    let levelTimer: ReturnType<typeof setInterval> | null = null;
    let audioCtx: AudioContext | null = null;

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : '';

        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        recorderRef.current = recorder;
        chunksRef.current = [];

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunksRef.current.push(e.data);
        };

        recorder.onstop = () => {
          const blob = new Blob(chunksRef.current, { type: mimeType || 'audio/webm' });
          setAudioBlob(blob);
          setBlobUrl(URL.createObjectURL(blob));
          setPhase('preview');
          stream.getTracks().forEach((t) => t.stop());
        };

        // Waveform sampling
        try {
          audioCtx = new AudioContext();
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          levelTimer = setInterval(() => {
            analyser.getByteFrequencyData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i += 1) sum += data[i];
            const normalized = Math.min(100, Math.max(12, Math.round((sum / data.length) * 1.4)));
            levelsRef.current = [...levelsRef.current.slice(-39), normalized];
            setLevels([...levelsRef.current]);
          }, 150);
        } catch {
          // fallback static bars
        }

        recorder.start(200);
        timer = setInterval(() => {
          secondsRef.current += 1;
          setSeconds(secondsRef.current);
        }, 1000);
      } catch {
        showToast('Mikrofonga ruxsat berilmadi', 'error');
        onCancel();
      }
    })();

    return () => {
      active = false;
      if (timer) clearInterval(timer);
      if (levelTimer) clearInterval(levelTimer);
      if (audioCtx) audioCtx.close().catch(() => {});
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const togglePreviewPlay = () => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play();
      setIsPlayingPreview(true);
    } else {
      audio.pause();
      setIsPlayingPreview(false);
    }
  };

  const handleSend = async () => {
    if (!audioBlob || sending) return;
    setSending(true);
    try {
      const fd = new FormData();
      const file = new File([audioBlob], `ovozli-xabar-${Date.now()}.webm`, {
        type: audioBlob.type || 'audio/webm',
      });
      fd.append('files', file);
      fd.append('isVoiceNote', 'true');
      fd.append('durationSec', String(Math.max(1, seconds)));
      fd.append('waveform', JSON.stringify(levelsRef.current));

      const uploaded = await api.post<AttachmentItem[]>('/api/uploads', fd);
      if (uploaded[0]) {
        await onSendVoice(uploaded[0]);
      }
      onCancel();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Ovozli xabarni yuborib bo‘lmadi',
        'error'
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex items-center gap-3 w-full px-3 py-2 rounded-2xl bg-[var(--bg-surface-2)] border border-violet-500/30">
      <button
        type="button"
        onClick={onCancel}
        aria-label="Ovozli xabarni bekor qilish"
        className="p-2 rounded-xl text-rose-400 hover:bg-rose-500/15 transition-colors"
      >
        <Trash2 className="w-5 h-5" />
      </button>

      {phase === 'recording' ? (
        <>
          <div className="flex items-center gap-2 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
            <span className="text-sm font-mono font-semibold text-[var(--text-primary)]">
              {formatDuration(seconds)}
            </span>
          </div>

          <div className="flex-1 flex items-center gap-1 h-8 overflow-hidden px-2">
            {levels.map((lv, idx) => (
              <span
                key={idx}
                style={{ height: `${Math.max(18, lv)}%` }}
                className="w-1 rounded-full bg-gradient-to-t from-violet-500 to-fuchsia-400 transition-all"
              />
            ))}
          </div>

          <button
            type="button"
            onClick={stopRecording}
            aria-label="Yozishni to‘xtatish"
            className="px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            <span>To‘xtatish</span>
          </button>
        </>
      ) : (
        <>
          {blobUrl && (
            <audio
              ref={previewAudioRef}
              src={blobUrl}
              onEnded={() => setIsPlayingPreview(false)}
              className="hidden"
            />
          )}
          <button
            type="button"
            onClick={togglePreviewPlay}
            aria-label={isPlayingPreview ? 'Pauza' : 'Tinglash'}
            className="p-2 rounded-xl bg-violet-600/20 text-violet-300 hover:bg-violet-600/30 transition-colors"
          >
            {isPlayingPreview ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <div className="flex-1 flex items-center gap-2 min-w-0">
            <Mic className="w-4 h-4 text-violet-400 shrink-0" />
            <span className="text-xs font-medium text-[var(--text-primary)] truncate">
              Ovozli xabar tayyor ({formatDuration(seconds)})
            </span>
          </div>
          <button
            type="button"
            onClick={handleSend}
            disabled={sending}
            aria-label="Ovozli xabarni yuborish"
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? 'Yuborilmoqda...' : 'Yuborish'}</span>
          </button>
        </>
      )}
    </div>
  );
}
