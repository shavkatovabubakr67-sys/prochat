let sharedAudioCtx: AudioContext | null = null;
let lastMessageSoundAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

// Unlock Web Audio on first user gesture for desktop/mobile browsers
if (typeof window !== 'undefined') {
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  volume = 0.14,
  type: OscillatorType = 'sine'
) {
  const start = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + durationSec + 0.02);
}

/**
 * Plays a crisp Telegram-style notification chime when a new message arrives.
 */
export function playMessageSound(enabled = true): void {
  if (!enabled) return;
  const now = Date.now();
  if (now - lastMessageSoundAt < 700) return;
  lastMessageSoundAt = now;

  if (window.ProchatAndroid?.playMessageTone) {
    try {
      window.ProchatAndroid.playMessageTone();
      return;
    } catch {
      // Fallback to Web Audio below
    }
  }

  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 880, 0, 0.11, 0.12, 'sine');
    playTone(ctx, 1318.5, 0.08, 0.16, 0.13, 'triangle');
  } catch {
    // ignore Web Audio errors
  }
}

/**
 * Plays a short tone when a call ends or is rejected.
 */
export function playCallEndSound(enabled = true): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 520, 0, 0.12, 0.1, 'sine');
    playTone(ctx, 370, 0.11, 0.16, 0.1, 'sine');
  } catch {
    // ignore
  }
}

/**
 * Starts an incoming call ringtone loop (Android native ringtone or Web Audio chime)
 * and returns a cleanup function to stop it immediately.
 */
export function startIncomingRingtone(enabled = true): () => void {
  if (!enabled) return () => {};

  let stopped = false;

  if (window.ProchatAndroid?.startIncomingRingtone) {
    try {
      window.ProchatAndroid.startIncomingRingtone();
      return () => {
        if (stopped) return;
        stopped = true;
        try {
          window.ProchatAndroid?.stopRingtone?.();
        } catch {
          // ignore
        }
      };
    } catch {
      // Fall back to Web Audio
    }
  }

  const playBurst = () => {
    if (stopped) return;
    try {
      navigator.vibrate?.([350, 200, 350]);
    } catch {
      // ignore
    }
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      // Soft melodic ringtone arpeggio
      playTone(ctx, 659.25, 0.0, 0.22, 0.14, 'triangle');
      playTone(ctx, 830.61, 0.16, 0.22, 0.14, 'triangle');
      playTone(ctx, 987.77, 0.32, 0.26, 0.14, 'sine');
      playTone(ctx, 1318.51, 0.5, 0.42, 0.13, 'sine');
    } catch {
      // ignore
    }
  };

  playBurst();
  const timer = window.setInterval(playBurst, 2500);

  return () => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(timer);
    try {
      navigator.vibrate?.(0);
    } catch {
      // ignore
    }
  };
}

/**
 * Starts a soft outgoing telephone ringback tone while waiting for the callee to answer.
 */
export function startOutgoingRingback(enabled = true): () => void {
  if (!enabled) return () => {};
  let stopped = false;

  const playBeep = () => {
    if (stopped) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      playTone(ctx, 425, 0, 0.9, 0.08, 'sine');
    } catch {
      // ignore
    }
  };

  playBeep();
  const timer = window.setInterval(playBeep, 3200);

  return () => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(timer);
  };
}
