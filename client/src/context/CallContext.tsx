import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { api } from '../services/api';
import { useAuth } from './AuthContext';
import { useSocket } from './SocketContext';
import { useToast } from './ToastContext';
import {
  playCallEndSound,
  startIncomingRingtone,
  startOutgoingRingback,
} from '../utils/sounds';
import type { ActiveCallState, VoiceParticipant } from '../types';

declare global {
  interface Window {
    ProchatAndroid?: {
      setCallAudioActive?: (active: boolean, preferSpeaker: boolean) => void;
      setActiveConversation?: (conversationId: string) => void;
      syncAuthSession?: () => void;
      startIncomingRingtone?: () => void;
      stopRingtone?: () => void;
      playMessageTone?: () => void;
    };
  }
}

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
  sampleRate: 48000,
};

const MOBILE_VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 640, max: 854 },
  height: { ideal: 480, max: 480 },
  frameRate: { ideal: 24, max: 30 },
};

function preferHardwareVideoCodecs(pc: RTCPeerConnection) {
  try {
    const capabilities = RTCRtpSender.getCapabilities?.('video');
    if (!capabilities?.codecs?.length) return;
    const codecs = capabilities.codecs;
    const preferred = codecs.filter(
      (c) => /h264|vp8/i.test(c.mimeType) && !/rtx|red|ulpfec/i.test(c.mimeType)
    );
    const others = codecs.filter((c) => !preferred.includes(c));
    if (preferred.length === 0) return;
    const ordered = [...preferred, ...others];
    for (const transceiver of pc.getTransceivers()) {
      const kind = transceiver.sender?.track?.kind || transceiver.receiver?.track?.kind;
      if (kind === 'video' && typeof transceiver.setCodecPreferences === 'function') {
        try {
          transceiver.setCodecPreferences(ordered);
        } catch {
          // ignore per-transceiver codec preference failures
        }
      }
    }
  } catch {
    // ignore unsupported browsers
  }
}

async function tunePeerSenders(pc: RTCPeerConnection) {
  for (const sender of pc.getSenders()) {
    if (!sender.track) continue;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      if (sender.track.kind === 'audio') {
        params.encodings[0].priority = 'high';
        (params.encodings[0] as any).networkPriority = 'high';
        params.encodings[0].maxBitrate = 48_000;
      } else if (sender.track.kind === 'video') {
        params.degradationPreference = 'maintain-framerate';
        params.encodings[0].maxBitrate = 750_000;
        params.encodings[0].maxFramerate = 24;
      }
      await sender.setParameters(params);
    } catch {
      // Fallback: apply minimal bitrate/framerate if browser rejects optional fields
      try {
        const fallbackParams = sender.getParameters();
        if (fallbackParams.encodings?.[0]) {
          if (sender.track.kind === 'video') {
            fallbackParams.encodings[0].maxBitrate = 750_000;
            fallbackParams.encodings[0].maxFramerate = 24;
          } else {
            fallbackParams.encodings[0].maxBitrate = 48_000;
          }
          await sender.setParameters(fallbackParams);
        }
      } catch {
        // ignore
      }
    }
  }
}

interface CallContextValue {
  activeCall: ActiveCallState | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  remoteTrackVersion: number;
  iceStatus: RTCIceConnectionState;
  micEnabled: boolean;
  cameraEnabled: boolean;
  cameraFacing: 'user' | 'environment';
  switchingCamera: boolean;
  speakerOn: boolean;
  peerMediaState: { audioEnabled: boolean; videoEnabled: boolean };
  callConnectedAt: number | null;
  startCall: (
    peer: { id: string; username: string; fullName: string; avatarUrl: string | null },
    type: 'AUDIO' | 'VIDEO',
    conversationId?: string | null
  ) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => void;
  endCall: () => void;
  toggleMic: () => void;
  toggleCamera: () => Promise<void>;
  switchCamera: () => Promise<void>;
  toggleSpeaker: () => void;

  // Group Voice Room
  activeVoiceGroup: { groupId: string; groupName: string } | null;
  voiceParticipantsByGroup: Record<string, VoiceParticipant[]>;
  voiceSelfMuted: boolean;
  voiceSelfSpeaking: boolean;
  voiceRemoteStreams: Record<string, MediaStream>;
  joinVoiceRoom: (groupId: string, groupName: string) => Promise<void>;
  leaveVoiceRoom: () => void;
  toggleVoiceMute: () => void;
  moderateVoiceParticipant: (targetUserId: string, action: 'mute' | 'kick') => void;
}

const CallContext = createContext<CallContextValue | null>(null);

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { socket } = useSocket();
  const { showToast } = useToast();

  const [iceServers, setIceServers] = useState<RTCIceServer[]>([
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
  ]);
  const iceServersRef = useRef<RTCIceServer[]>(iceServers);

  // 1:1 Call states
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [remoteTrackVersion, setRemoteTrackVersion] = useState(0);
  const [iceStatus, setIceStatus] = useState<RTCIceConnectionState>('new');
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [peerMediaState, setPeerMediaState] = useState({ audioEnabled: true, videoEnabled: true });
  const [callConnectedAt, setCallConnectedAt] = useState<number | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const activeCallRef = useRef<ActiveCallState | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const cameraEnabledRef = useRef(true);
  const speakerOnRef = useRef(true);
  const switchingCameraRef = useRef(false);
  const currentVideoIdxRef = useRef(0);

  // Group Voice Room states
  const [activeVoiceGroup, setActiveVoiceGroup] = useState<{
    groupId: string;
    groupName: string;
  } | null>(null);
  const activeVoiceGroupRef = useRef<{ groupId: string; groupName: string } | null>(null);
  const [voiceParticipantsByGroup, setVoiceParticipantsByGroup] = useState<
    Record<string, VoiceParticipant[]>
  >({});
  const [voiceSelfMuted, setVoiceSelfMuted] = useState(false);
  const [voiceSelfSpeaking, setVoiceSelfSpeaking] = useState(false);
  const [voiceRemoteStreams, setVoiceRemoteStreams] = useState<Record<string, MediaStream>>({});

  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voicePeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const voiceAudioCtxRef = useRef<AudioContext | null>(null);
  const voiceRafRef = useRef<number | null>(null);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    activeVoiceGroupRef.current = activeVoiceGroup;
  }, [activeVoiceGroup]);

  useEffect(() => {
    if (!user) return;
    window.ProchatAndroid?.syncAuthSession?.();
    api
      .get<{ iceServers: RTCIceServer[] }>('/api/calls/ice-servers')
      .then((res) => {
        if (res.iceServers?.length) {
          setIceServers(res.iceServers);
          iceServersRef.current = res.iceServers;
        }
      })
      .catch(() => {});
  }, [user?.id]);

  // Track call connection timestamp without causing 1-second context re-renders
  useEffect(() => {
    if (activeCall?.status === 'active') {
      setCallConnectedAt((prev) => prev ?? Date.now());
    } else {
      setCallConnectedAt(null);
    }
  }, [activeCall?.status]);

  // Play incoming ringtone or outgoing ringback while call is ringing
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'ringing') return;
    const soundEnabled = user?.settings?.soundEnabled !== false;
    if (activeCall.direction === 'incoming') {
      return startIncomingRingtone(soundEnabled);
    }
    return startOutgoingRingback(soundEnabled);
  }, [activeCall?.callId, activeCall?.status, activeCall?.direction, user?.settings?.soundEnabled]);

  const cleanupCall = useCallback(() => {
    window.ProchatAndroid?.stopRingtone?.();
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    pendingCandidatesRef.current = [];
    facingModeRef.current = 'user';
    cameraEnabledRef.current = true;
    speakerOnRef.current = true;
    switchingCameraRef.current = false;
    window.ProchatAndroid?.setCallAudioActive?.(false, false);
    setLocalStream(null);
    setRemoteStream(null);
    setRemoteTrackVersion(0);
    setIceStatus('new');
    setActiveCall(null);
    setCallConnectedAt(null);
    setMicEnabled(true);
    setCameraEnabled(true);
    setCameraFacing('user');
    setSwitchingCamera(false);
    setSpeakerOn(true);
    setPeerMediaState({ audioEnabled: true, videoEnabled: true });
  }, []);

  const acquireUserMedia = useCallback(async (type: 'AUDIO' | 'VIDEO') => {
    facingModeRef.current = 'user';
    setCameraFacing('user');
    cameraEnabledRef.current = type === 'VIDEO';
    if (type === 'VIDEO') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
          video: { ...MOBILE_VIDEO_CONSTRAINTS, facingMode: 'user' },
        });
        stream.getAudioTracks().forEach((t) => {
          t.enabled = true;
        });
        stream.getVideoTracks().forEach((t) => {
          t.contentHint = 'motion';
        });
        return { stream, hasVideo: stream.getVideoTracks().length > 0 };
      } catch {
        // Retry with minimal video constraints before falling back to audio-only
        try {
          const simpleStream = await navigator.mediaDevices.getUserMedia({
            audio: AUDIO_CONSTRAINTS,
            video: { facingMode: 'user' },
          });
          simpleStream.getAudioTracks().forEach((t) => {
            t.enabled = true;
          });
          simpleStream.getVideoTracks().forEach((t) => {
            t.contentHint = 'motion';
          });
          return { stream: simpleStream, hasVideo: simpleStream.getVideoTracks().length > 0 };
        } catch {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: AUDIO_CONSTRAINTS,
            video: false,
          });
          audioOnly.getAudioTracks().forEach((t) => {
            t.enabled = true;
          });
          cameraEnabledRef.current = false;
          return { stream: audioOnly, hasVideo: false };
        }
      }
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: AUDIO_CONSTRAINTS,
      video: false,
    });
    stream.getAudioTracks().forEach((t) => {
      t.enabled = true;
    });
    return { stream, hasVideo: false };
  }, []);

  const createPeerConnection = useCallback(
    (callId: string, peerId: string, stream: MediaStream) => {
      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 10,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      });
      const remote = new MediaStream();
      remoteStreamRef.current = remote;
      setRemoteStream(remote);

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      preferHardwareVideoCodecs(pc);
      tunePeerSenders(pc);

      pc.ontrack = (event) => {
        const target = remoteStreamRef.current || remote;
        const incomingTracks =
          event.streams && event.streams[0]
            ? event.streams[0].getTracks()
            : [event.track];
        let added = false;
        for (const track of incomingTracks) {
          track.enabled = true;
          if (!target.getTracks().some((t) => t.id === track.id)) {
            target.addTrack(track);
            added = true;
          }
        }
        if (added) {
          setRemoteTrackVersion((v) => v + 1);
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && socket) {
          socket.emit('call:signal', {
            callId,
            targetUserId: peerId,
            signal: { type: 'candidate', candidate: event.candidate },
          });
        }
      };

      const markActiveIfConnected = () => {
        setIceStatus(pc.iceConnectionState);
        if (
          pc.connectionState === 'connected' ||
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed'
        ) {
          window.ProchatAndroid?.setCallAudioActive?.(true, speakerOnRef.current);
          setActiveCall((prev) => (prev ? { ...prev, status: 'active' } : null));
        } else if (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed') {
          showToast(
            'Tarmoq (NAT/Firewall) tufayli ovozli ulanish o‘rnatilmadi. TURN server sozlanganligini tekshiring',
            'error'
          );
        }
      };

      pc.onconnectionstatechange = markActiveIfConnected;
      pc.oniceconnectionstatechange = markActiveIfConnected;

      pcRef.current = pc;
      return pc;
    },
    [socket, showToast]
  );

  const startCall = useCallback(
    async (
      peer: { id: string; username: string; fullName: string; avatarUrl: string | null },
      type: 'AUDIO' | 'VIDEO',
      conversationId: string | null = null
    ) => {
      if (!socket || activeCallRef.current) return;
      try {
        const { stream, hasVideo } = await acquireUserMedia(type);
        localStreamRef.current = stream;
        setLocalStream(stream);
        setMicEnabled(true);
        setCameraEnabled(hasVideo);

        socket.emit(
          'call:initiate',
          { targetUserId: peer.id, conversationId, type },
          (ack: { ok: boolean; callId?: string; message?: string }) => {
            if (!ack?.ok || !ack.callId) {
              stream.getTracks().forEach((t) => t.stop());
              localStreamRef.current = null;
              setLocalStream(null);
              showToast(ack?.message || 'Qo‘ng‘iroqni boshlab bo‘lmadi', 'error');
              return;
            }
            setActiveCall({
              callId: ack.callId,
              direction: 'outgoing',
              status: 'ringing',
              type,
              conversationId,
              peer,
            });
          }
        );
      } catch {
        showToast('Mikrofon yoki kameraga ruxsat berilmadi', 'error');
      }
    },
    [socket, acquireUserMedia, showToast]
  );

  const acceptCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current || !socket) return;
    try {
      const { stream, hasVideo } = await acquireUserMedia(current.type);
      localStreamRef.current = stream;
      setLocalStream(stream);
      setMicEnabled(true);
      setCameraEnabled(hasVideo);

      createPeerConnection(current.callId, current.peer.id, stream);
      window.ProchatAndroid?.setCallAudioActive?.(true, speakerOnRef.current);
      setActiveCall((prev) => (prev ? { ...prev, status: 'connecting' } : null));
      socket.emit('call:accept', { callId: current.callId });
    } catch {
      showToast('Mikrofon yoki kamerani ishga tushirib bo‘lmadi', 'error');
      socket.emit('call:reject', { callId: current.callId });
      cleanupCall();
    }
  }, [socket, acquireUserMedia, createPeerConnection, cleanupCall, showToast]);

  const rejectCall = useCallback(() => {
    const current = activeCallRef.current;
    if (current && socket) {
      socket.emit('call:reject', { callId: current.callId });
    }
    cleanupCall();
  }, [socket, cleanupCall]);

  const endCall = useCallback(() => {
    const current = activeCallRef.current;
    if (current && socket) {
      socket.emit('call:end', { callId: current.callId });
    }
    cleanupCall();
  }, [socket, cleanupCall]);

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micEnabled;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
    const current = activeCallRef.current;
    if (current && socket) {
      socket.emit('call:media-state', {
        callId: current.callId,
        targetUserId: current.peer.id,
        audioEnabled: next,
        videoEnabled: cameraEnabled,
      });
    }
  }, [micEnabled, cameraEnabled, socket]);

  const toggleCamera = useCallback(async () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !cameraEnabled;
    cameraEnabledRef.current = next;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCameraEnabled(next);
    const current = activeCallRef.current;
    if (current && socket) {
      socket.emit('call:media-state', {
        callId: current.callId,
        targetUserId: current.peer.id,
        audioEnabled: micEnabled,
        videoEnabled: next,
      });
    }
  }, [cameraEnabled, micEnabled, socket]);

  const toggleSpeaker = useCallback(() => {
    const next = !speakerOnRef.current;
    speakerOnRef.current = next;
    setSpeakerOn(next);
    window.ProchatAndroid?.setCallAudioActive?.(true, next);
  }, []);

  const switchCamera = useCallback(async () => {
    const stream = localStreamRef.current;
    const pc = pcRef.current;
    if (!stream || switchingCameraRef.current) return;

    switchingCameraRef.current = true;
    setSwitchingCamera(true);

    const prevFacing = facingModeRef.current;
    const nextFacing: 'user' | 'environment' = prevFacing === 'user' ? 'environment' : 'user';
    const oldVideoTrack = stream.getVideoTracks()[0];
    const oldDeviceId = oldVideoTrack?.getSettings?.().deviceId;

    const acquireNewTrack = async (): Promise<{ track: MediaStreamTrack; facing: 'user' | 'environment' }> => {
      // Release old camera first so Android Camera2 does not block opening the second lens
      if (oldVideoTrack) {
        stream.removeTrack(oldVideoTrack);
        oldVideoTrack.stop();
      }

      // Attempt 1: facingMode exact + mobile-friendly resolution
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { ...MOBILE_VIDEO_CONSTRAINTS, facingMode: { exact: nextFacing } },
        });
        return { track: s.getVideoTracks()[0], facing: nextFacing };
      } catch {
        // Attempt 2: facingMode exact without size constraints
        try {
          const s = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: { exact: nextFacing } },
          });
          return { track: s.getVideoTracks()[0], facing: nextFacing };
        } catch {
          // Attempt 3: enumerateDevices fallback (useful on desktop webcams or quirky WebViews)
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = devices.filter((d) => d.kind === 'videoinput');
          if (videoInputs.length >= 2) {
            const targetHint = nextFacing === 'environment' ? /back|rear|environment/i : /front|user/i;
            let chosen = videoInputs.find(
              (d) => d.deviceId && d.deviceId !== oldDeviceId && targetHint.test(d.label)
            );
            if (!chosen) {
              const curIdx = videoInputs.findIndex((d) => d.deviceId === oldDeviceId);
              currentVideoIdxRef.current =
                ((curIdx >= 0 ? curIdx : currentVideoIdxRef.current) + 1) % videoInputs.length;
              chosen = videoInputs[currentVideoIdxRef.current];
            }
            if (chosen?.deviceId) {
              const s = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { ...MOBILE_VIDEO_CONSTRAINTS, deviceId: { exact: chosen.deviceId } },
              });
              return { track: s.getVideoTracks()[0], facing: nextFacing };
            }
          }
          throw new Error('NO_ALTERNATE_CAMERA');
        }
      }
    };

    try {
      const { track: newVideoTrack, facing } = await acquireNewTrack();
      newVideoTrack.enabled = cameraEnabledRef.current;
      newVideoTrack.contentHint = 'motion';
      stream.addTrack(newVideoTrack);

      const updatedStream = new MediaStream(stream.getTracks());
      localStreamRef.current = updatedStream;
      setLocalStream(updatedStream);
      facingModeRef.current = facing;
      setCameraFacing(facing);

      if (pc) {
        const sender =
          pc.getSenders().find((s) => s.track?.kind === 'video') ||
          pc.getTransceivers().find(
            (t) => t.sender && (t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video')
          )?.sender;
        if (sender) {
          await sender.replaceTrack(newVideoTrack);
          await tunePeerSenders(pc);
        }
      }
    } catch {
      // Restore previous camera so user is not left with a dead video track
      try {
        const restored = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { ...MOBILE_VIDEO_CONSTRAINTS, facingMode: prevFacing },
        });
        const restoredTrack = restored.getVideoTracks()[0];
        if (restoredTrack) {
          restoredTrack.enabled = cameraEnabledRef.current;
          restoredTrack.contentHint = 'motion';
          stream.addTrack(restoredTrack);
          const updatedStream = new MediaStream(stream.getTracks());
          localStreamRef.current = updatedStream;
          setLocalStream(updatedStream);
          const sender = pc?.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) {
            await sender.replaceTrack(restoredTrack);
          }
        }
      } catch {
        // ignore
      }
      showToast('Kamerani almashtirib bo‘lmadi', 'error');
    } finally {
      switchingCameraRef.current = false;
      setSwitchingCamera(false);
    }
  }, [showToast]);

  // Group Voice Room helpers
  const cleanupVoiceRoom = useCallback(() => {
    if (voiceRafRef.current) {
      cancelAnimationFrame(voiceRafRef.current);
      voiceRafRef.current = null;
    }
    if (voiceAudioCtxRef.current) {
      voiceAudioCtxRef.current.close().catch(() => {});
      voiceAudioCtxRef.current = null;
    }
    for (const pc of voicePeersRef.current.values()) {
      pc.close();
    }
    voicePeersRef.current.clear();
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((t) => t.stop());
      voiceStreamRef.current = null;
    }
    if (!activeCallRef.current) {
      window.ProchatAndroid?.setCallAudioActive?.(false, false);
    }
    setVoiceRemoteStreams({});
    setActiveVoiceGroup(null);
    setVoiceSelfMuted(false);
    setVoiceSelfSpeaking(false);
  }, []);

  const createVoicePeer = useCallback(
    async (groupId: string, targetUserId: string, initiator: boolean) => {
      if (!socket || !voiceStreamRef.current) return;
      const existing = voicePeersRef.current.get(targetUserId);
      if (existing) existing.close();

      const pc = new RTCPeerConnection({ iceServers });
      voicePeersRef.current.set(targetUserId, pc);

      voiceStreamRef.current.getAudioTracks().forEach((track) => {
        pc.addTrack(track, voiceStreamRef.current!);
      });

      pc.ontrack = (event) => {
        const stream = event.streams[0] || new MediaStream([event.track]);
        setVoiceRemoteStreams((prev) => ({ ...prev, [targetUserId]: stream }));
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('voice:signal', {
            groupId,
            targetUserId,
            signal: { type: 'candidate', candidate: event.candidate },
          });
        }
      };

      if (initiator) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('voice:signal', {
          groupId,
          targetUserId,
          signal: { type: 'offer', sdp: offer },
        });
      }
      return pc;
    },
    [iceServers, socket]
  );

  const joinVoiceRoom = useCallback(
    async (groupId: string, groupName: string) => {
      if (!socket || !user) return;
      if (activeVoiceGroupRef.current?.groupId === groupId) return;

      cleanupVoiceRoom();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
          video: false,
        });
        voiceStreamRef.current = stream;
        window.ProchatAndroid?.setCallAudioActive?.(true, true);

        // Setup Web Audio API active speaker detection
        try {
          const audioCtx = new AudioContext();
          voiceAudioCtxRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          let lastSpeaking = false;

          const detect = () => {
            if (!voiceStreamRef.current) return;
            analyser.getByteFrequencyData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i += 1) sum += data[i];
            const avg = sum / data.length;
            const muted = !voiceStreamRef.current.getAudioTracks()[0]?.enabled;
            const speakingNow = !muted && avg > 18;
            if (speakingNow !== lastSpeaking) {
              lastSpeaking = speakingNow;
              setVoiceSelfSpeaking(speakingNow);
              socket.emit('voice:speaking', { groupId, isSpeaking: speakingNow });
            }
            voiceRafRef.current = requestAnimationFrame(detect);
          };
          voiceRafRef.current = requestAnimationFrame(detect);
        } catch {
          // AudioContext optional
        }

        socket.emit(
          'voice:join',
          { groupId },
          async (ack: { ok: boolean; participants?: VoiceParticipant[]; message?: string }) => {
            if (!ack?.ok) {
              cleanupVoiceRoom();
              showToast(ack?.message || 'Ovozli xonaga kirib bo‘lmadi', 'error');
              return;
            }
            setActiveVoiceGroup({ groupId, groupName });
            for (const p of ack.participants || []) {
              if (p.userId !== user.id) {
                await createVoicePeer(groupId, p.userId, true);
              }
            }
          }
        );
      } catch {
        showToast('Mikrofonga ruxsat berilmadi', 'error');
      }
    },
    [socket, user, cleanupVoiceRoom, createVoicePeer, showToast]
  );

  const leaveVoiceRoom = useCallback(() => {
    socket?.emit('voice:leave');
    cleanupVoiceRoom();
  }, [socket, cleanupVoiceRoom]);

  const toggleVoiceMute = useCallback(() => {
    const stream = voiceStreamRef.current;
    const vg = activeVoiceGroupRef.current;
    if (!stream || !vg || !socket) return;
    const nextMuted = !voiceSelfMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setVoiceSelfMuted(nextMuted);
    if (nextMuted) setVoiceSelfSpeaking(false);
    socket.emit('voice:mute-self', { groupId: vg.groupId, isMuted: nextMuted });
  }, [voiceSelfMuted, socket]);

  const moderateVoiceParticipant = useCallback(
    (targetUserId: string, action: 'mute' | 'kick') => {
      const vg = activeVoiceGroupRef.current;
      if (!vg || !socket) return;
      socket.emit('voice:moderate', { groupId: vg.groupId, targetUserId, action });
    },
    [socket]
  );

  // Socket listeners for 1:1 calls and Group Voice Rooms
  useEffect(() => {
    if (!socket) return;

    const onIncomingCall = (payload: {
      callId: string;
      conversationId: string | null;
      type: 'AUDIO' | 'VIDEO';
      caller: ActiveCallState['peer'];
    }) => {
      if (activeCallRef.current) {
        socket.emit('call:reject', { callId: payload.callId });
        return;
      }
      setActiveCall({
        callId: payload.callId,
        direction: 'incoming',
        status: 'ringing',
        type: payload.type,
        conversationId: payload.conversationId,
        peer: payload.caller,
      });
    };

    const onCallAccepted = async (payload: { callId: string; byUserId: string }) => {
      const current = activeCallRef.current;
      if (!current || current.callId !== payload.callId || !localStreamRef.current) return;
      window.ProchatAndroid?.setCallAudioActive?.(true, speakerOnRef.current);
      setActiveCall((prev) => (prev ? { ...prev, status: 'connecting' } : null));
      const pc = createPeerConnection(current.callId, current.peer.id, localStreamRef.current);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('call:signal', {
        callId: current.callId,
        targetUserId: current.peer.id,
        signal: { type: 'offer', sdp: offer },
      });
    };

    const onCallRejected = (payload: { callId: string }) => {
      if (activeCallRef.current?.callId === payload.callId) {
        playCallEndSound(user?.settings?.soundEnabled !== false);
        showToast('Qo‘ng‘iroq rad etildi', 'info');
        cleanupCall();
      }
    };

    const onCallEnded = (payload: { callId: string }) => {
      if (activeCallRef.current?.callId === payload.callId) {
        playCallEndSound(user?.settings?.soundEnabled !== false);
        showToast('Qo‘ng‘iroq yakunlandi', 'info');
        cleanupCall();
      }
    };

    const onCallSignal = async (payload: {
      callId: string;
      fromUserId: string;
      signal: any;
    }) => {
      const pc = pcRef.current;
      const current = activeCallRef.current;
      if (!pc || !current || current.callId !== payload.callId) return;

      const sig = payload.signal;
      if (sig.type === 'offer') {
        await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        for (const c of pendingCandidatesRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(c));
        }
        pendingCandidatesRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('call:signal', {
          callId: current.callId,
          targetUserId: payload.fromUserId,
          signal: { type: 'answer', sdp: answer },
        });
      } else if (sig.type === 'answer') {
        await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        for (const c of pendingCandidatesRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(c));
        }
        pendingCandidatesRef.current = [];
      } else if (sig.type === 'candidate' && sig.candidate) {
        if (pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(sig.candidate));
        } else {
          pendingCandidatesRef.current.push(sig.candidate);
        }
      }
    };

    const onPeerMediaState = (payload: {
      callId: string;
      audioEnabled: boolean;
      videoEnabled: boolean;
    }) => {
      if (activeCallRef.current?.callId === payload.callId) {
        setPeerMediaState({
          audioEnabled: payload.audioEnabled,
          videoEnabled: payload.videoEnabled,
        });
      }
    };

    // Group voice listeners
    const onVoiceRoomUpdated = (payload: {
      groupId: string;
      participants: VoiceParticipant[];
    }) => {
      setVoiceParticipantsByGroup((prev) => ({
        ...prev,
        [payload.groupId]: payload.participants,
      }));
    };

    const onVoiceUserLeft = (payload: { groupId: string; userId: string }) => {
      const pc = voicePeersRef.current.get(payload.userId);
      if (pc) {
        pc.close();
        voicePeersRef.current.delete(payload.userId);
      }
      setVoiceRemoteStreams((prev) => {
        const copy = { ...prev };
        delete copy[payload.userId];
        return copy;
      });
    };

    const onVoiceSignal = async (payload: {
      groupId: string;
      fromUserId: string;
      signal: any;
    }) => {
      if (activeVoiceGroupRef.current?.groupId !== payload.groupId) return;
      const sig = payload.signal;
      let pc = voicePeersRef.current.get(payload.fromUserId);

      if (sig.type === 'offer') {
        if (!pc) {
          pc = await createVoicePeer(payload.groupId, payload.fromUserId, false);
        }
        if (!pc) return;
        await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('voice:signal', {
          groupId: payload.groupId,
          targetUserId: payload.fromUserId,
          signal: { type: 'answer', sdp: answer },
        });
      } else if (sig.type === 'answer' && pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
      } else if (sig.type === 'candidate' && sig.candidate && pc) {
        await pc.addIceCandidate(new RTCIceCandidate(sig.candidate)).catch(() => {});
      }
    };

    const onVoiceSpeaking = (payload: {
      groupId: string;
      userId: string;
      isSpeaking: boolean;
    }) => {
      setVoiceParticipantsByGroup((prev) => {
        const list = prev[payload.groupId];
        if (!list) return prev;
        return {
          ...prev,
          [payload.groupId]: list.map((p) =>
            p.userId === payload.userId ? { ...p, isSpeaking: payload.isSpeaking } : p
          ),
        };
      });
    };

    const onVoiceParticipantUpdated = (payload: {
      groupId: string;
      userId: string;
      isMuted: boolean;
      isSpeaking: boolean;
    }) => {
      setVoiceParticipantsByGroup((prev) => {
        const list = prev[payload.groupId];
        if (!list) return prev;
        return {
          ...prev,
          [payload.groupId]: list.map((p) =>
            p.userId === payload.userId
              ? { ...p, isMuted: payload.isMuted, isSpeaking: payload.isSpeaking }
              : p
          ),
        };
      });
    };

    const onForceMuted = () => {
      if (voiceStreamRef.current) {
        voiceStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      setVoiceSelfMuted(true);
      setVoiceSelfSpeaking(false);
      showToast('Ovozli xona boshqaruvchisi mikrofoningizni o‘chirdi', 'info');
    };

    const onKickedFromVoice = () => {
      showToast('Siz ovozli xonadan chiqarildingiz', 'error');
      cleanupVoiceRoom();
    };

    socket.on('call:incoming', onIncomingCall);
    socket.on('call:accepted', onCallAccepted);
    socket.on('call:rejected', onCallRejected);
    socket.on('call:ended', onCallEnded);
    socket.on('call:signal', onCallSignal);
    socket.on('call:media-state', onPeerMediaState);
    socket.on('voice:room-updated', onVoiceRoomUpdated);
    socket.on('voice:user-left', onVoiceUserLeft);
    socket.on('voice:signal', onVoiceSignal);
    socket.on('voice:speaking', onVoiceSpeaking);
    socket.on('voice:participant-updated', onVoiceParticipantUpdated);
    socket.on('voice:force-muted', onForceMuted);
    socket.on('voice:kicked', onKickedFromVoice);

    return () => {
      socket.off('call:incoming', onIncomingCall);
      socket.off('call:accepted', onCallAccepted);
      socket.off('call:rejected', onCallRejected);
      socket.off('call:ended', onCallEnded);
      socket.off('call:signal', onCallSignal);
      socket.off('call:media-state', onPeerMediaState);
      socket.off('voice:room-updated', onVoiceRoomUpdated);
      socket.off('voice:user-left', onVoiceUserLeft);
      socket.off('voice:signal', onVoiceSignal);
      socket.off('voice:speaking', onVoiceSpeaking);
      socket.off('voice:participant-updated', onVoiceParticipantUpdated);
      socket.off('voice:force-muted', onForceMuted);
      socket.off('voice:kicked', onKickedFromVoice);
    };
  }, [socket, createPeerConnection, cleanupCall, createVoicePeer, cleanupVoiceRoom, showToast]);

  const contextValue = useMemo<CallContextValue>(
    () => ({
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
      startCall,
      acceptCall,
      rejectCall,
      endCall,
      toggleMic,
      toggleCamera,
      switchCamera,
      toggleSpeaker,
      activeVoiceGroup,
      voiceParticipantsByGroup,
      voiceSelfMuted,
      voiceSelfSpeaking,
      voiceRemoteStreams,
      joinVoiceRoom,
      leaveVoiceRoom,
      toggleVoiceMute,
      moderateVoiceParticipant,
    }),
    [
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
      startCall,
      acceptCall,
      rejectCall,
      endCall,
      toggleMic,
      toggleCamera,
      switchCamera,
      toggleSpeaker,
      activeVoiceGroup,
      voiceParticipantsByGroup,
      voiceSelfMuted,
      voiceSelfSpeaking,
      voiceRemoteStreams,
      joinVoiceRoom,
      leaveVoiceRoom,
      toggleVoiceMute,
      moderateVoiceParticipant,
    ]
  );

  return (
    <CallContext.Provider value={contextValue}>
      {children}
      {/* Hidden audio elements for remote group voice participants */}
      {Object.entries(voiceRemoteStreams).map(([uid, stream]) => (
        <RemoteAudio key={uid} stream={stream} />
      ))}
    </CallContext.Provider>
  );
}

function RemoteAudio({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    el.muted = false;
    el.volume = 1;
    el.play().catch(() => {});
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline className="sr-only" />;
}

export function useCall() {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall CallProvider ichida ishlatilishi kerak');
  return ctx;
}
