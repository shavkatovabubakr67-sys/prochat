import type { NextFunction, Request, Response } from 'express';
import type { PlatformRole, PrivacyVisibility } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { env } from '../config/env.js';
import { sha256 } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  username: string;
  role: PlatformRole;
  isBlocked: boolean;
  blockedUntil: Date | null;
  blockReason: string | null;
  isOnline: boolean;
  lastSeenAt: Date;
  profile: {
    fullName: string;
    bio: string;
    avatarUrl: string | null;
    statusText: string | null;
  } | null;
  settings: {
    theme: string;
    lastSeenVisibility: PrivacyVisibility;
    profilePhotoVisibility: PrivacyVisibility;
    callPermission: PrivacyVisibility;
    readReceiptsEnabled: boolean;
    notificationsEnabled: boolean;
    soundEnabled: boolean;
  } | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      sessionId?: string;
    }
  }
}

export async function resolveSessionFromToken(rawToken: string): Promise<{
  user: AuthenticatedUser;
  sessionId: string;
} | null> {
  if (!rawToken) return null;

  const tokenHash = sha256(rawToken);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          profile: true,
          settings: true,
        },
      },
    },
  });

  if (!session || session.isRevoked || session.expiresAt <= new Date()) {
    return null;
  }

  let user = session.user;

  // Auto-unblock if temporary block duration has expired
  if (user.isBlocked && user.blockedUntil && user.blockedUntil <= new Date()) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { isBlocked: false, blockedUntil: null, blockReason: null },
      include: { profile: true, settings: true },
    });
  }

  if (user.isBlocked && user.role !== 'OWNER') {
    throw new AppError(
      user.blockReason
        ? `Akkauntingiz bloklangan: ${user.blockReason}`
        : 'Akkauntingiz vaqtincha bloklangan',
      403,
      'ACCOUNT_BLOCKED'
    );
  }

  // Throttle session lastActiveAt updates (60s)
  if (Date.now() - session.lastActiveAt.getTime() > 60_000) {
    prisma.session
      .update({
        where: { id: session.id },
        data: { lastActiveAt: new Date() },
      })
      .catch(() => {});
  }

  return {
    sessionId: session.id,
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
      isBlocked: user.isBlocked,
      blockedUntil: user.blockedUntil,
      blockReason: user.blockReason,
      isOnline: user.isOnline,
      lastSeenAt: user.lastSeenAt,
      profile: user.profile
        ? {
            fullName: user.profile.fullName,
            bio: user.profile.bio,
            avatarUrl: user.profile.avatarUrl,
            statusText: user.profile.statusText,
          }
        : null,
      settings: user.settings
        ? {
            theme: user.settings.theme,
            lastSeenVisibility: user.settings.lastSeenVisibility,
            profilePhotoVisibility: user.settings.profilePhotoVisibility,
            callPermission: user.settings.callPermission,
            readReceiptsEnabled: user.settings.readReceiptsEnabled,
            notificationsEnabled: user.settings.notificationsEnabled,
            soundEnabled: user.settings.soundEnabled,
          }
        : null,
    },
  };
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const rawToken = req.cookies?.[env.cookieName];
    if (!rawToken || typeof rawToken !== 'string') {
      throw new AppError('Tizimga kirish talab qilinadi', 401, 'UNAUTHORIZED');
    }

    const resolved = await resolveSessionFromToken(rawToken);
    if (!resolved) {
      throw new AppError('Sessiya muddati tugagan yoki bekor qilingan', 401, 'SESSION_EXPIRED');
    }

    req.user = resolved.user;
    req.sessionId = resolved.sessionId;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireOwner(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    next(new AppError('Tizimga kirish talab qilinadi', 401, 'UNAUTHORIZED'));
    return;
  }
  if (req.user.role !== 'OWNER') {
    next(new AppError('Ushbu amal faqat platforma egasi (Owner) uchun ruxsat etilgan', 403, 'FORBIDDEN'));
    return;
  }
  next();
}

export function requireModeratorOrOwner(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    next(new AppError('Tizimga kirish talab qilinadi', 401, 'UNAUTHORIZED'));
    return;
  }
  if (req.user.role !== 'OWNER' && req.user.role !== 'MODERATOR') {
    next(new AppError('Sizda ushbu bo‘limga kirish huquqi yo‘q', 403, 'FORBIDDEN'));
    return;
  }
  next();
}
