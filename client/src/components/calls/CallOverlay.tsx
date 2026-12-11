import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  PhoneIncoming,
  RefreshCw,
  Volume2,
  Volume1,
} from 'lucide-react';
import { useCall } from '../../context/CallContext';
import { Avatar } from '../common/Avatar';
import { formatDuration } from '../../utils/format';

function CallDurationText({
  connectedAt,
  fallback,
}: {
  connectedAt: number | null;
  fallback: string;
}) {
  const [sec, setSec] = useState(0);

  useEffect(() => {
    if (!connectedAt) {
      setSec(0);
      return;
    }
    const update = () => setSec(Math.max(0, Math.floor((Date.now() - connectedAt) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [connectedAt]);

  return <>{connectedAt ? formatDuration(sec) : fallback}</>;
}

export function CallOverlay() {
  const {
    activeCall,
    localStream,
    remoteStream,
    remoteTrackVersion,
    iceStatus,
    micEnabled,
    cameraEnabled,
    cameraFacing,
    switchingCamera,
    speakerOn,
    peerMediaState,
    callConnectedAt,
    acceptCall,
    rejectCall,
    endCall,
    toggleMic,
    toggleCamera,
    switchCamera,
    toggleSpeaker,
  } = useCall();

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const boundAudioTrackIdRef = useRef<string | null>(null);
  const boundVideoTrackIdRef = useRef<string | null>(null);
  const [audioPlayBlocked, setAudioPlayBlocked] = useState(false);

  const isVideo = activeCall?.type === 'VIDEO';
  const showRemoteVideo =
    Boolean(isVideo && remoteStream && activeCall?.status === 'active' && peerMediaState.videoEnabled);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el || !localStream) return;
    if (el.srcObject !== localStream) {
      el.srcObject = localStream;
    }
    el.play().catch(() => {});
  }, [localStream, activeCall?.status, cameraEnabled]);

  // Bind remote video track only when the video element mounts or track changes
  useEffect(() => {
    const videoEl = remoteVideoRef.current;
    if (!videoEl || !remoteStream || !showRemoteVideo) {
      boundVideoTrackIdRef.current = null;
      return;
    }
    const videoTracks = remoteStream.getVideoTracks();
    const track = videoTracks[0];
    if (!track) return;
    if (boundVideoTrackIdRef.current !== track.id || !videoEl.srcObject) {
      boundVideoTrackIdRef.current = track.id;
      videoEl.srcObject = new MediaStream([track]);
      videoEl.muted = true;
    }
    videoEl.play().catch(() => {});
  }, [remoteStream, remoteTrackVersion, showRemoteVideo]);

  // Bind remote audio track ONLY once per track ID so status/video toggles never reset the audio decoder
  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl || !remoteStream) {
      boundAudioTrackIdRef.current = null;
      return;
    }
    const audioTracks = remoteStream.getAudioTracks();
    const track = audioTracks[0];
    if (!track) return;
    track.enabled = true;
    if (boundAudioTrackIdRef.current !== track.id || !audioEl.srcObject) {
      boundAudioTrackIdRef.current = track.id;
      audioEl.srcObject = new MediaStream([track]);
      audioEl.muted = false;
      audioEl.volume = 1;
      audioEl
        .play()
        .then(() => setAudioPlayBlocked(false))
        .catch(() => setAudioPlayBlocked(true));
    }
  }, [remoteStream, remoteTrackVersion]);

  if (!activeCall) return null;

  const unblockAudio = () => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    audioEl.muted = false;
    audioEl.volume = 1;
    audioEl
      .play()
      .then(() => setAudioPlayBlocked(false))
      .catch(() => {});
  };

  const statusText =
    activeCall.status === 'ringing'
      ? activeCall.direction === 'incoming'
        ? isVideo
          ? 'Kiruvchi video qo‘ng‘iroq...'
          : 'Kiruvchi audio qo‘ng‘iroq...'
        : 'Chaqirilmoqda...'
      : activeCall.status === 'connecting'
        ? 'Ulanmoqda...'
        : '';

  return (
    <div
      role="dialog"
      aria-label="Qo‘ng‘iroq oynasi"
      className="fixed inset-0 z-[9990] bg-slate-950 flex flex-col justify-between p-4 sm:p-8 text-white"
    >
      {/* Dedicated audio output for both audio and video calls (sr-only so display:none never blocks audio) */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="sr-only" />

      {/* Top info bar */}
      <div className="flex items-center justify-between gap-2 z-10 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-violet-600/30 border border-violet-400/30">
            {isVideo ? 'Video qo‘ng‘iroq' : 'Audio qo‘ng‘iroq'}
          </span>
          {!peerMediaState.audioEnabled && activeCall.status === 'active' && (
            <span className="px-2.5 py-1 rounded-full text-xs bg-rose-500/20 text-rose-300 flex items-center gap-1">
              <MicOff className="w-3.5 h-3.5" />
              Suhbatdosh mikrofoni o‘chiq
            </span>
          )}
          {audioPlayBlocked && (
            <button
              type="button"
              onClick={unblockAudio}
              className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 shadow-lg animate-pulse cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Ovozni yoqish</span>
            </button>
          )}
          {iceStatus === 'failed' && (
            <span className="px-2.5 py-1 rounded-full text-xs bg-amber-500/20 text-amber-300">
              P2P ulanish bloklandi (TURN kerak bo‘lishi mumkin)
            </span>
          )}
        </div>
        <span className="text-sm font-mono text-slate-300">
          <CallDurationText connectedAt={callConnectedAt} fallback={statusText} />
        </span>
      </div>

      {/* Main video / avatar stage */}
      <div className="flex-1 relative flex items-center justify-center my-4 rounded-3xl overflow-hidden bg-gradient-to-br from-slate-900 via-[#12162d] to-slate-950 border border-white/10">
        {showRemoteVideo ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            muted
            playsInline
            className="w-full h-full object-cover transform-gpu"
          />
        ) : (
          <div className="flex flex-col items-center text-center p-6">
            <div className="mb-4 relative">
              <Avatar
                name={activeCall.peer.fullName}
                src={activeCall.peer.avatarUrl}
                size="xl"
                speaking={activeCall.status === 'active'}
              />
            </div>
            <h2 className="text-2xl font-bold">{activeCall.peer.fullName}</h2>
            <p className="text-sm text-slate-400 mt-1">@{activeCall.peer.username}</p>
            <p className="text-sm text-violet-300 mt-3 font-medium">
              <CallDurationText connectedAt={callConnectedAt} fallback={statusText} />
            </p>
          </div>
        )}

        {/* Picture-in-picture local video */}
        {isVideo && localStream && (
          <div className="absolute bottom-4 right-4 w-32 sm:w-44 aspect-[3/4] sm:aspect-video rounded-2xl overflow-hidden border-2 border-white/20 shadow-2xl bg-slate-900">
            {cameraEnabled ? (
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-cover transform-gpu ${
                  cameraFacing === 'user' ? 'scale-x-[-1]' : ''
                }`}
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                Kamera o‘chiq
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom controls */}
      <div className="flex items-center justify-center gap-3 sm:gap-4 pb-2 z-10 flex-wrap">
        {activeCall.direction === 'incoming' && activeCall.status === 'ringing' ? (
          <>
            <button
              type="button"
              onClick={rejectCall}
              aria-label="Rad etish"
              className="px-6 py-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-semibold flex items-center gap-2 shadow-xl transition-transform active:scale-95 cursor-pointer"
            >
              <PhoneOff className="w-5 h-5" />
              <span>Rad etish</span>
            </button>
            <button
              type="button"
              onClick={acceptCall}
              aria-label="Qabul qilish"
              className="px-6 py-4 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-2 shadow-xl transition-transform active:scale-95 cursor-pointer"
            >
              <PhoneIncoming className="w-5 h-5" />
              <span>Qabul qilish</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={toggleMic}
              aria-label={micEnabled ? 'Mikrofonni o‘chirish' : 'Mikrofonni yoqish'}
              title={micEnabled ? 'Mikrofonni o‘chirish' : 'Mikrofonni yoqish'}
              className={`w-14 h-14 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                micEnabled ? 'bg-white/15 hover:bg-white/25' : 'bg-rose-600 hover:bg-rose-500'
              }`}
            >
              {micEnabled ? <Mic className="w-6 h-6" /> : <MicOff className="w-6 h-6" />}
            </button>

            <button
              type="button"
              onClick={toggleSpeaker}
              aria-label={speakerOn ? 'Karnay yoqiq (Quloqchinga o‘tish)' : 'Quloqchin (Karnayni yoqish)'}
              title={speakerOn ? 'Karnay yoqiq' : 'Quloqchin rejimi'}
              className={`w-14 h-14 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                speakerOn ? 'bg-violet-600/80 hover:bg-violet-500' : 'bg-white/15 hover:bg-white/25'
              }`}
            >
              {speakerOn ? <Volume2 className="w-6 h-6" /> : <Volume1 className="w-6 h-6" />}
            </button>

            {isVideo && (
              <>
                <button
                  type="button"
                  onClick={toggleCamera}
                  aria-label={cameraEnabled ? 'Kamerani o‘chirish' : 'Kamerani yoqish'}
                  title={cameraEnabled ? 'Kamerani o‘chirish' : 'Kamerani yoqish'}
                  className={`w-14 h-14 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    cameraEnabled ? 'bg-white/15 hover:bg-white/25' : 'bg-rose-600 hover:bg-rose-500'
                  }`}
                >
                  {cameraEnabled ? <Video className="w-6 h-6" /> : <VideoOff className="w-6 h-6" />}
                </button>
                <button
                  type="button"
                  onClick={switchCamera}
                  disabled={switchingCamera}
                  aria-label="Kamerani almashtirish"
                  title="Kamerani almashtirish"
                  className="w-14 h-14 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-50 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-5 h-5 ${switchingCamera ? 'animate-spin' : ''}`} />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={endCall}
              aria-label="Qo‘ng‘iroqni tugatish"
              title="Qo‘ng‘iroqni tugatish"
              className="w-16 h-14 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-xl transition-transform active:scale-95 cursor-pointer"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
