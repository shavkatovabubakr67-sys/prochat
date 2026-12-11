import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '../db/prisma.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../utils/errors.js';
import { generateOpaqueToken, hashPassword, sha256, verifyPassword } from '../utils/crypto.js';
import {
  loginSchema,
  ownerBootstrapSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registerSchema,
} from '../utils/validation.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'TOO_MANY_REQUESTS',
    message: 'Juda ko‘p urinish. Iltimos, 15 daqiqadan so‘ng qayta urinib ko‘ring',
  },
});

function parseDeviceName(ua?: string): string {
  if (!ua) return 'Noma’lum qurilma';
  if (/Mobile|Android|iPhone|iPad/i.test(ua)) return 'Mobil brauzer';
  if (/Edg\//i.test(ua)) return 'Microsoft Edge';
  if (/Chrome\//i.test(ua)) return 'Google Chrome';
  if (/Firefox\//i.test(ua)) return 'Mozilla Firefox';
  if (/Safari\//i.test(ua)) return 'Safari';
  return 'Veb brauzer';
}

const failedLogins = new Map<string, { count: number; lockedUntil: number }>();

function checkAccountLockout(identifier: string): void {
  const rec = failedLogins.get(identifier);
  if (!rec) return;
  if (rec.lockedUntil > Date.now()) {
    const mins = Math.ceil((rec.lockedUntil - Date.now()) / 60000);
    throw new AppError(
      `Juda ko‘p noto‘g‘ri urinish. Akkaunt ${mins} daqiqaga vaqtincha himoyalandi`,
      429,
      'ACCOUNT_LOGIN_COOLDOWN'
    );
  }
  if (rec.lockedUntil > 0 && rec.lockedUntil <= Date.now()) {
    failedLogins.delete(identifier);
  }
}

function recordFailedLogin(identifier: string): void {
  const prev = failedLogins.get(identifier);
  const count = (prev?.count || 0) + 1;
  if (count >= 8) {
    failedLogins.set(identifier, {
      count,
      lockedUntil: Date.now() + 10 * 60 * 1000,
    });
  } else {
    failedLogins.set(identifier, { count, lockedUntil: 0 });
  }
}

function isSecureRequest(req: import('express').Request): boolean {
  return env.cookieSecure || req.secure || req.get('x-forwarded-proto') === 'https';
}

async function createSessionCookie(
  userId: string,
  req: import('express').Request,
  res: import('express').Response
) {
  const sysSettings = await prisma.systemSetting.findUnique({ where: { id: 'singleton' } });
  const ttlDays = sysSettings?.sessionTtlDays ?? env.sessionTtlDays;
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
  const userAgent = req.get('user-agent') || '';

  await prisma.session.create({
    data: {
      userId,
      tokenHash,
      userAgent: userAgent.slice(0, 400),
      deviceName: parseDeviceName(userAgent),
      ipAddress: (req.ip || req.socket.remoteAddress || '').slice(0, 64),
      expiresAt,
    },
  });

  res.cookie(env.cookieName, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    expires: expiresAt,
    path: '/',
  });
}

router.get('/bootstrap-status', async (_req, res, next) => {
  try {
    const [ownerCount, sysSettings] = await Promise.all([
      prisma.user.count({ where: { role: 'OWNER' } }),
      prisma.systemSetting.findUnique({ where: { id: 'singleton' } }),
    ]);

    res.json({
      success: true,
      data: {
        needsOwnerSetup: ownerCount === 0,
        platformName: sysSettings?.platformName ?? 'PROCHAT',
        inviteOnly: sysSettings?.inviteOnly ?? true,
        minPasswordLength: sysSettings?.minPasswordLength ?? 8,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/bootstrap-owner', authLimiter, async (req, res, next) => {
  try {
    const body = ownerBootstrapSchema.parse(req.body);
    const passwordHash = await hashPassword(body.password);

    const owner = await prisma.$transaction(
      async (tx) => {
        const existingCount = await tx.user.count();
        if (existingCount > 0) {
          throw new AppError(
            'Platforma asoschisi allaqachon yaratilgan. Ro‘yxatdan o‘tish uchun taklif havolasi kerak',
            403,
            'OWNER_ALREADY_EXISTS'
          );
        }

        await tx.systemSetting.upsert({
          where: { id: 'singleton' },
          create: { id: 'singleton' },
          update: {},
        });

        return tx.user.create({
          data: {
            email: body.email,
            username: body.username,
            passwordHash,
            role: 'OWNER',
            isOnline: true,
            profile: {
              create: {
                fullName: body.fullName,
                bio: 'PROCHAT platformasi asoschisi',
              },
            },
            settings: {
              create: {},
            },
          },
          include: { profile: true, settings: true },
        });
      },
      { isolationLevel: 'Serializable' }
    );

    await createSessionCookie(owner.id, req, res);

    res.status(201).json({
      success: true,
      message: 'Owner akkaunti muvaffaqiyatli yaratildi',
      data: {
        user: {
          id: owner.id,
          email: owner.email,
          username: owner.username,
          role: owner.role,
          isOnline: owner.isOnline,
          lastSeenAt: owner.lastSeenAt,
          profile: owner.profile,
          settings: owner.settings,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/invite-preview/:code', async (req, res, next) => {
  try {
    const code = req.params.code.trim().toUpperCase();
    const invite = await prisma.invitation.findUnique({ where: { code } });

    if (!invite || invite.isRevoked) {
      throw new AppError('Taklif kodi topilmadi yoki bekor qilingan', 404, 'INVITE_INVALID');
    }
    if (invite.expiresAt && invite.expiresAt <= new Date()) {
      throw new AppError('Taklif havolasining amal qilish muddati tugagan', 410, 'INVITE_EXPIRED');
    }
    if (invite.maxUses !== null && invite.usedCount >= invite.maxUses) {
      throw new AppError('Ushbu taklif kodi bo‘yicha limit tugagan', 410, 'INVITE_EXHAUSTED');
    }

    res.json({
      success: true,
      data: {
        valid: true,
        code: invite.code,
        label: invite.label,
        targetEmail: invite.targetEmail,
        assignedRole: invite.assignedRole,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);

    const sysSettings = await prisma.systemSetting.findUnique({ where: { id: 'singleton' } });
    const minPassLen = sysSettings?.minPasswordLength ?? 8;
    if (body.password.length < minPassLen) {
      throw new AppError(
        `Parol kamida ${minPassLen} ta belgidan iborat bo‘lishi kerak`,
        400,
        'PASSWORD_TOO_SHORT'
      );
    }

    const passwordHash = await hashPassword(body.password);
    const code = body.inviteCode.trim().toUpperCase();

    const user = await prisma.$transaction(async (tx) => {
      const invite = await tx.invitation.findUnique({ where: { code } });
      if (!invite || invite.isRevoked) {
        throw new AppError('Taklif kodi yaroqsiz yoki bekor qilingan', 403, 'INVITE_INVALID');
      }
      if (invite.expiresAt && invite.expiresAt <= new Date()) {
        throw new AppError('Taklif kodining amal qilish muddati tugagan', 403, 'INVITE_EXPIRED');
      }
      if (invite.maxUses !== null && invite.usedCount >= invite.maxUses) {
        throw new AppError('Ushbu taklif kodi limiti tugagan', 403, 'INVITE_EXHAUSTED');
      }
      if (invite.targetEmail && invite.targetEmail.toLowerCase() !== body.email.toLowerCase()) {
        throw new AppError(
          'Ushbu taklif faqat ko‘rsatilgan email manzili uchun amal qiladi',
          403,
          'INVITE_EMAIL_MISMATCH'
        );
      }

      const [existingEmail, existingUsername] = await Promise.all([
        tx.user.findUnique({ where: { email: body.email } }),
        tx.user.findUnique({ where: { username: body.username } }),
      ]);
      if (existingEmail) {
        throw new AppError('Bu email manzili allaqachon ro‘yxatdan o‘tgan', 409, 'EMAIL_EXISTS');
      }
      if (existingUsername) {
        throw new AppError('Bu username band. Boshqa username tanlang', 409, 'USERNAME_EXISTS');
      }

      // Security: Invitation can never grant OWNER role
      const safeRole = invite.assignedRole === 'MODERATOR' ? 'MODERATOR' : 'MEMBER';

      await tx.invitation.update({
        where: { id: invite.id },
        data: { usedCount: { increment: 1 } },
      });

      return tx.user.create({
        data: {
          email: body.email,
          username: body.username,
          passwordHash,
          role: safeRole,
          invitedById: invite.createdById,
          invitationId: invite.id,
          isOnline: true,
          profile: {
            create: {
              fullName: body.fullName,
            },
          },
          settings: {
            create: {},
          },
        },
        include: { profile: true, settings: true },
      });
    });

    await createSessionCookie(user.id, req, res);

    res.status(201).json({
      success: true,
      message: 'Muvaffaqiyatli ro‘yxatdan o‘tdingiz',
      data: {
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          role: user.role,
          isOnline: user.isOnline,
          lastSeenAt: user.lastSeenAt,
          profile: user.profile,
          settings: user.settings,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const identifier = body.identifier.toLowerCase();

    checkAccountLockout(identifier);

    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email: identifier }, { username: identifier }],
      },
      include: { profile: true, settings: true },
    });

    if (!user) {
      recordFailedLogin(identifier);
      throw new AppError('Email/username yoki parol noto‘g‘ri', 401, 'INVALID_CREDENTIALS');
    }

    const valid = await verifyPassword(user.passwordHash, body.password);
    if (!valid) {
      recordFailedLogin(identifier);
      throw new AppError('Email/username yoki parol noto‘g‘ri', 401, 'INVALID_CREDENTIALS');
    }

    failedLogins.delete(identifier);

    if (user.isBlocked && user.role !== 'OWNER') {
      if (user.blockedUntil && user.blockedUntil <= new Date()) {
        await prisma.user.update({
          where: { id: user.id },
          data: { isBlocked: false, blockedUntil: null, blockReason: null },
        });
      } else {
        throw new AppError(
          user.blockReason
            ? `Akkauntingiz bloklangan: ${user.blockReason}`
            : 'Akkauntingiz vaqtincha bloklangan',
          403,
          'ACCOUNT_BLOCKED'
        );
      }
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { isOnline: true, lastSeenAt: new Date() },
    });

    await createSessionCookie(user.id, req, res);

    res.json({
      success: true,
      message: 'Tizimga muvaffaqiyatli kirdingiz',
      data: {
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          role: user.role,
          isOnline: true,
          lastSeenAt: new Date(),
          profile: user.profile,
          settings: user.settings,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    if (req.sessionId) {
      await prisma.session.update({
        where: { id: req.sessionId },
        data: { isRevoked: true },
      });
    }

    res.clearCookie(env.cookieName, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecureRequest(req),
      path: '/',
    });

    res.json({
      success: true,
      message: 'Tizimdan muvaffaqiyatli chiqdingiz',
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res) => {
  res.json({
    success: true,
    data: {
      user: req.user,
    },
  });
});

router.get('/sessions', requireAuth, async (req, res, next) => {
  try {
    const sessions = await prisma.session.findMany({
      where: {
        userId: req.user!.id,
        isRevoked: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { lastActiveAt: 'desc' },
      select: {
        id: true,
        deviceName: true,
        ipAddress: true,
        lastActiveAt: true,
        createdAt: true,
        expiresAt: true,
      },
    });

    res.json({
      success: true,
      data: sessions.map((s) => ({
        ...s,
        isCurrent: s.id === req.sessionId,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/sessions/:id', requireAuth, async (req, res, next) => {
  try {
    const session = await prisma.session.findFirst({
      where: { id: String(req.params.id), userId: req.user!.id },
    });
    if (!session) {
      throw new AppError('Sessiya topilmadi', 404, 'SESSION_NOT_FOUND');
    }

    await prisma.session.update({
      where: { id: session.id },
      data: { isRevoked: true },
    });

    if (session.id === req.sessionId) {
      res.clearCookie(env.cookieName, { path: '/' });
    }

    res.json({
      success: true,
      message: 'Sessiya yakunlandi',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/sessions/revoke-others', requireAuth, async (req, res, next) => {
  try {
    await prisma.session.updateMany({
      where: {
        userId: req.user!.id,
        id: { not: req.sessionId },
        isRevoked: false,
      },
      data: { isRevoked: true },
    });

    res.json({
      success: true,
      message: 'Barcha boshqa qurilmalardagi sessiyalar yakunlandi',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/password-reset/request', authLimiter, async (req, res, next) => {
  try {
    const body = passwordResetRequestSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email } });

    if (user) {
      const rawToken = generateOpaqueToken(24);
      const tokenHash = sha256(rawToken);
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });

      // Notify platform owner so in an invite-only closed network without SMTP, Owner can assist securely
      const owner = await prisma.user.findFirst({ where: { role: 'OWNER' } });
      if (owner && owner.id !== user.id) {
        await prisma.notification.create({
          data: {
            userId: owner.id,
            type: 'SYSTEM',
            title: 'Parolni tiklash so‘rovi',
            body: `@${user.username} parolini tiklashni so‘radi. Boshqaruv panelidan tiklash kodini berishingiz mumkin.`,
          },
        });
      }
    }

    res.json({
      success: true,
      message:
        'Agar ushbu email tizimda mavjud bo‘lsa, parolni tiklash so‘rovi qabul qilindi. Yopiq tarmoqda Owner tomonidan taqdim etilgan tiklash kodidan foydalaning',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/password-reset/confirm', authLimiter, async (req, res, next) => {
  try {
    const body = passwordResetConfirmSchema.parse(req.body);
    const tokenHash = sha256(body.token);

    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      throw new AppError('Tiklash kodi noto‘g‘ri yoki muddati tugagan', 400, 'RESET_TOKEN_INVALID');
    }

    const passwordHash = await hashPassword(body.newPassword);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      }),
      prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      prisma.session.updateMany({
        where: { userId: record.userId },
        data: { isRevoked: true },
      }),
    ]);

    res.json({
      success: true,
      message: 'Parol muvaffaqiyatli yangilandi. Endi yangi parol bilan tizimga kiring',
    });
  } catch (err) {
    next(err);
  }
});

export default router;
