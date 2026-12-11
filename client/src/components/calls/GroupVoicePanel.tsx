import { Mic, MicOff, PhoneOff, Radio, UserX, Volume2 } from 'lucide-react';
import { useCall } from '../../context/CallContext';
import { useAuth } from '../../context/AuthContext';
import { Avatar } from '../common/Avatar';
import type { GroupRoleInfo } from '../../types';

interface GroupVoicePanelProps {
  groupId: string;
  groupName: string;
  myRole: GroupRoleInfo | null;
}

export function GroupVoicePanel({ groupId, groupName, myRole }: GroupVoicePanelProps) {
  const { user } = useAuth();
  const {
    activeVoiceGroup,
    voiceParticipantsByGroup,
    voiceSelfMuted,
    voiceSelfSpeaking,
    joinVoiceRoom,
    leaveVoiceRoom,
    toggleVoiceMute,
    moderateVoiceParticipant,
  } = useCall();

  const participants = voiceParticipantsByGroup[groupId] || [];
  const isJoined = activeVoiceGroup?.groupId === groupId;
  const canModerate =
    user?.role === 'OWNER' ||
    myRole?.role === 'OWNER' ||
    myRole?.role === 'ADMIN' ||
    Boolean(myRole?.canManageVoice);

  return (
    <div className="px-4 py-2.5 bg-gradient-to-r from-violet-950/50 via-indigo-950/40 to-slate-900/40 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
          <Radio className={`w-4 h-4 ${participants.length > 0 ? 'animate-pulse' : ''}`} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[var(--text-primary)]">
              Ovozli xona
            </span>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-secondary)]">
              {participants.length} ishtirokchi
            </span>
            {isJoined && (
              <span className="text-[11px] text-emerald-400 font-semibold">• Ulangan</span>
            )}
          </div>
          {participants.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 mt-1.5">
              {participants.map((p) => {
                const isMe = p.userId === user?.id;
                const speaking = isMe ? voiceSelfSpeaking : p.isSpeaking;
                const muted = isMe ? voiceSelfMuted : p.isMuted;
                return (
                  <div
                    key={p.userId}
                    className={`flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full text-xs border transition-colors ${
                      speaking
                        ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                        : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Avatar name={p.fullName} src={p.avatarUrl} size="xs" speaking={speaking} />
                    <span className="max-w-[90px] truncate font-medium">{p.fullName}</span>
                    {muted ? (
                      <MicOff className="w-3 h-3 text-rose-400" />
                    ) : speaking ? (
                      <Volume2 className="w-3 h-3 text-emerald-400" />
                    ) : null}

                    {canModerate && !isMe && isJoined && (
                      <div className="flex items-center gap-0.5 ml-1">
                        <button
                          type="button"
                          onClick={() => moderateVoiceParticipant(p.userId, 'mute')}
                          title="Mikrofonni o‘chirish"
                          className="p-0.5 rounded hover:bg-white/10 text-amber-300"
                        >
                          <MicOff className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moderateVoiceParticipant(p.userId, 'kick')}
                          title="Xonadan chiqarish"
                          className="p-0.5 rounded hover:bg-white/10 text-rose-400"
                        >
                          <UserX className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isJoined ? (
          <>
            <button
              type="button"
              onClick={toggleVoiceMute}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                voiceSelfMuted
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                  : 'bg-[var(--bg-surface-2)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              {voiceSelfMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              <span>{voiceSelfMuted ? 'Mikrofon o‘chiq' : 'Mikrofon yoqiq'}</span>
            </button>
            <button
              type="button"
              onClick={leaveVoiceRoom}
              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              <span>Chiqish</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => joinVoiceRoom(groupId, groupName)}
            className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md cursor-pointer"
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Ovozli xonaga kirish</span>
          </button>
        )}
      </div>
    </div>
  );
}
