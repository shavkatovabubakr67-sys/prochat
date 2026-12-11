import type { PlatformRole, PrivacyVisibility } from '@prisma/client';

export interface UserWithRelations {
  id: string;
  email?: string;
  username: string;
  role: PlatformRole;
  isBlocked?: boolean;
  blockedUntil?: Date | null;
  blockReason?: string | null;
  isOnline: boolean;
  lastSeenAt: Date;
  profile: {
    fullName: string;
    bio: string;
    avatarUrl: string | null;
    statusText?: string | null;
  } | null;
  settings?: {
    lastSeenVisibility: PrivacyVisibility;
    profilePhotoVisibility: PrivacyVisibility;
    callPermission: PrivacyVisibility;
    readReceiptsEnabled: boolean;
  } | null;
}

export interface PublicUserDTO {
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

function canSee(
  visibility: PrivacyVisibility | undefined,
  viewerId: string,
  targetId: string,
  viewerIsContact: boolean
): boolean {
  if (viewerId === targetId) return true;
  if (!visibility || visibility === 'EVERYONE') return true;
  if (visibility === 'CONTACTS') return viewerIsContact;
  return false;
}

export function presentPublicUser(
  target: UserWithRelations,
  viewerId: string,
  viewerIsContact = false,
  includeBlocked = false
): PublicUserDTO {
  const showPresence = canSee(
    target.settings?.lastSeenVisibility,
    viewerId,
    target.id,
    viewerIsContact
  );
  const showAvatar = canSee(
    target.settings?.profilePhotoVisibility,
    viewerId,
    target.id,
    viewerIsContact
  );
  const allowCall = canSee(
    target.settings?.callPermission,
    viewerId,
    target.id,
    viewerIsContact
  );

  return {
    id: target.id,
    username: target.username,
    role: target.role,
    fullName: target.profile?.fullName || target.username,
    bio: target.profile?.bio || '',
    avatarUrl: showAvatar ? (target.profile?.avatarUrl ?? null) : null,
    statusText: target.profile?.statusText ?? null,
    isOnline: showPresence ? target.isOnline : false,
    lastSeenAt: showPresence ? target.lastSeenAt.toISOString() : null,
    canCall: allowCall,
    ...(includeBlocked ? { isBlocked: Boolean(target.isBlocked) } : {}),
  };
}
