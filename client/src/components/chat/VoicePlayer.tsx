import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause } from 'lucide-react';
import { formatDuration } from '../../utils/format';

interface VoicePlayerProps {
  src: string;
  durationSec?: number | null;
  waveform?: number[];
  isOwn?: boolean;
}

const DEFAULT_BARS = [24, 48, 35, 72, 90, 56, 40, 82, 65, 30, 54, 88, 60, 42, 76, 52, 36, 68, 45, 28, 62, 48, 30, 50];

export function VoicePlayer({ src, durationSec, waveform, isOwn = false }: VoicePlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSec || 0);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);

  const bars = waveform && waveform.length >= 8 ? waveform.slice(0, 32) : DEFAULT_BARS;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTime = () => setCurrentTime(audio.currentTime);
    const onLoaded = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalDuration(audio.duration);
      }
    };
    const onEnded = () => {
      setPlaying(false);
      setCurrentTime(0);
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('ended', onEnded);
    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('ended', onEnded);
    };
  }, [src]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => {});
      setPlaying(true);
    } else {
      audio.pause();
      setPlaying(false);
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    if (!audio || !totalDuration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * totalDuration;
    setCurrentTime(audio.currentTime);
  };

  const cycleSpeed = () => {
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const progress = totalDuration > 0 ? currentTime / totalDuration : 0;

  return (
    <div className="flex items-center gap-3 min-w-[220px] sm:min-w-[250px] py-1">
      <audio ref={audioRef} src={src} preload="metadata" className="hidden" />
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Ovozli xabarni pauza qilish' : 'Ovozli xabarni tinglash'}
        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
          isOwn
            ? 'bg-white/20 text-white hover:bg-white/30'
            : 'bg-violet-600 text-white hover:bg-violet-500'
        }`}
      >
        {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0">
        <div
          onClick={handleSeek}
          role="slider"
          aria-label="Audio ijro holati"
          aria-valuemin={0}
          aria-valuemax={Math.round(totalDuration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          className="flex items-center gap-[3px] h-7 cursor-pointer"
        >
          {bars.map((val, idx) => {
            const barRatio = (idx + 1) / bars.length;
            const active = barRatio <= progress;
            return (
              <span
                key={idx}
                style={{ height: `${Math.max(20, Math.min(100, val))}%` }}
                className={`flex-1 rounded-full transition-colors ${
                  active
                    ? isOwn
                      ? 'bg-white'
                      : 'bg-violet-400'
                    : isOwn
                      ? 'bg-white/35'
                      : 'bg-[var(--text-muted)]/40'
                }`}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[11px] mt-0.5 opacity-85">
          <span>
            {playing || currentTime > 0
              ? `${formatDuration(currentTime)} / ${formatDuration(totalDuration)}`
              : formatDuration(totalDuration)}
          </span>
          <button
            type="button"
            onClick={cycleSpeed}
            className="px-1.5 py-0.5 rounded bg-black/15 hover:bg-black/25 font-semibold text-[10px]"
          >
            {speed}x
          </button>
        </div>
      </div>
    </div>
  );
}
