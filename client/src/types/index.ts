export type PlatformRole = 'OWNER' | 'MODERATOR' | 'MEMBER';
export type GroupMemberRole = 'OWNER' | 'ADMIN' | 'MODERATOR' | 'MEMBER';
export type MessageType = 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'VOICE' | 'FILE' | 'SYSTEM';
export type PrivacyVisibility = 'EVERYONE' | 'CONTACTS' | 'NOBODY';
export type ThemeChoice = 'system' | 'dark' | 'light';

export interface UserProfile {
  fullName: string;
  bio: string;
  avatarUrl: string | null;
  statusText?: string | null;
}

export interface UserSettings {
  theme: ThemeChoice;
  lastSeenVisibility: PrivacyVisibility;
  profilePhotoVisibility: PrivacyVisibility;
  callPermission: PrivacyVisibility;
  readReceiptsEnabled: boolean;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  role: PlatformRole;
  isOnline: boolean;
  lastSeenAt: string;
  profile: UserProfile | null;
  settings: UserSettings | null;
}

export interface PublicUser {
  id: string;
  username: string;
  role: PlatformRole;
  fullName: string;
  bio: string;
  avatarUrl: string | null;
  statusText: string | null;
  isOnline: boolean;
  lastSeenAt: string | null;
  canCall: boolean;
  isBlocked?: boolean;
}

export interface AttachmentItem {
  id?: string;
  fileName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  durationSec?: number | null;
  waveform?: number[];
  category?: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'VOICE' | 'FILE';
}

export interface MessageReaction {
  id: string;
  emoji: string;
  userId: string;
  userName: string;
  mine: boolean;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  sender: {
    id: string;
    username: string;
    fullName: string;
    avatarUrl: string | null;
  } | null;
  type: MessageType;
  content: string;
  isEdited: boolean;
  editedAt: string | null;
  isPinned: boolean;
  pinnedAt: string | null;
  isDeleted: boolean;
  deliveredToIds: string[];
  readByIds: string[];
  createdAt: string;
  replyTo: {
    id: string;
    senderId: string;
    senderName: string;
    type: MessageType;
    content: string;
  } | null;
  forwardedFrom: {
    id: string;
    senderName: string;
  } | null;
  attachments: AttachmentItem[];
  reactions: MessageReaction[];
}

export interface GroupRoleInfo {
  id: string;
  userId: string;
  role: GroupMemberRole;
  canPinMessages: boolean;
  canDeleteMessages: boolean;
  canManageMembers: boolean;
  canManageVoice: boolean;
  user?: PublicUser;
}

export interface ConversationItem {
  id: string;
  type: 'DIRECT' | 'GROUP';
  lastMessageAt: string | null;
  isArchived: boolean;
  isMuted: boolean;
  isPinned: boolean;
  unreadCount: number;
  peer: PublicUser | null;
  group: {
    id: string;
    name: string;
    description: string;
    avatarUrl: string | null;
    inviteCode: string | null;
    allowMemberInvites: boolean;
    onlyAdminsCanMessage: boolean;
    memberCount: number;
    myRole: GroupRoleInfo | null;
  } | null;
  lastMessage: {
    id: string;
    type: MessageType;
    content: string;
    senderId: string;
    senderName: string;
    createdAt: string;
    isDeleted: boolean;
    readByIds: string[];
    deliveredToIds: string[];
  } | null;
}

export interface ContactItem {
  id: string;
  nickname: string | null;
  isBlocked: boolean;
  createdAt: string;
  user: PublicUser;
}

export interface NotificationItem {
  id: string;
  type: 'NEW_MESSAGE' | 'GROUP_INVITE' | 'CALL' | 'NEW_CONTACT' | 'GROUP_ACTIVITY' | 'SYSTEM';
  title: string;
  body: string;
  isRead: boolean;
  metadata?: Record<string, any> | null;
  createdAt: string;
}

export interface VoiceParticipant {
  userId: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
  isMuted: boolean;
  isSpeaking: boolean;
  socketId: string;
  joinedAt: string;
}

export interface ActiveCallState {
  callId: string;
  direction: 'outgoing' | 'incoming';
  status: 'ringing' | 'connecting' | 'active';
  type: 'AUDIO' | 'VIDEO';
  conversationId: string | null;
  peer: {
    id: string;
    username: string;
    fullName: string;
    avatarUrl: string | null;
  };
}
