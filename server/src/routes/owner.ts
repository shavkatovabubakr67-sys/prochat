import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { AppError } from '../utils/errors.js';
import { generateInviteCode, generateOpaqueToken, hashPassword, sha256 } from '../utils/crypto.js';
import {
  blockUserSchema,
  createInviteSchema,
  createUserByOwnerSchema,
  updateSystemSettingsSchema,
} from '../utils/validation.js';
import { getIO } from '../sockets/index.js';

const router = Router();

router.use(requireAuth, requireOwner);

router.get('/stats', async (_req, res, next) => {
  try {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [
      totalUsers,
      onlineUsers,
      blockedUsers,
      moderatorsCount,
      totalGroups,
      totalConversations,
      totalMessages,
      messagesToday,
      totalCalls,
      activeInvites,
      storageAgg,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { isOnline: true } }),
      prisma.user.count({ where: { isBlocked: true } }),
      prisma.user.count({ where: { role: 'MODERATOR' } }),
      prisma.group.count(),
      prisma.conversation.count(),
      prisma.message.count({ where: { isDeleted: false } }),
      prisma.message.count({ where: { isDeleted: false, createdAt: { gte: todayStart } } }),
      prisma.call.count(),
      prisma.invitation.count({
        where: {
          isRevoked: false,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
      }),
      prisma.attachment.aggregate({ _sum: { sizeBytes: true } }),
    ]);

    res.json({
      success: true,
      data: {
        totalUsers,
        onlineUsers,
        blockedUsers,
        moderatorsCount,
        totalGroups,
        totalConversations,
        totalMessages,
        messagesToday,
        totalCalls,
        activeInvites,
        totalStorageBytes: storageAgg._sum.sizeBytes || 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/users', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const users = await prisma.user.findMany({
      where: q
        ? {
            OR: [
              { username: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
              { profile: { fullName: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : undefined,
      orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        isBlocked: true,
        blockedUntil: true,
        blockReason: true,
        isOnline: true,
        lastSeenAt: true,
        createdAt: true,
        profile: {
          select: {
            fullName: true,
            avatarUrl: true,
            bio: true,
          },
        },
        _count: {
          select: {
            sessions: { where: { isRevoked: false, expiresAt: { gt: new Date() } } },
            messages: true,
          },
        },
      },
    });

    res.json({ success: true, data: users });
  } catch (err) {
    next(err);
  }
});

router.post('/users', async (req, res, next) => {
  try {
    const body = createUserByOwnerSchema.parse(req.body);
    const [existingEmail, existingUsername] = await Promise.all([
      prisma.user.findUnique({ where: { email: body.email } }),
      prisma.user.findUnique({ where: { username: body.username } }),
    ]);

    if (existingEmail) {
      throw new AppError('Ushbu email allaqachon ro‘yxatdan o‘tgan', 409, 'EMAIL_EXISTS');
    }
    if (existingUsername) {
      throw new AppError('Ushbu username band', 409, 'USERNAME_EXISTS');
    }

    const passwordHash = await hashPassword(body.password);

    const created = await prisma.user.create({
      data: {
        email: body.email,
        username: body.username,
        passwordHash,
        role: body.role,
        invitedById: req.user!.id,
        profile: {
          create: {
            fullName: body.fullName,
          },
        },
        settings: { create: {} },
      },
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        isBlocked: true,
        isOnline: true,
        lastSeenAt: true,
        createdAt: true,
        profile: { select: { fullName: true, avatarUrl: true, bio: true } },
      },
    });

    res.status(201).json({
      success: true,
      message: 'Foydalanuvchi muvaffaqiyatli qo‘shildi',
      data: created,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id/role', async (req, res, next) => {
  try {
    const targetId = req.params.id;
    const role = req.body?.role;
    if (role !== 'MODERATOR' && role !== 'MEMBER') {
      throw new AppError('Faqat MODERATOR yoki MEMBER rolini tayinlash mumkin', 400, 'INVALID_ROLE');
    }

    const target = await prisma.user.findUnique({ where: { id: targetId } });
    if (!target) {
      throw new AppError('Foydalanuvchi topilmadi', 404, 'USER_NOT_FOUND');
    }
    if (target.role === 'OWNER') {
      throw new AppError('Owner rolini o‘zgartirib bo‘lmaydi', 403, 'OWNER_IMMUTABLE');
    }

    const updated = await prisma.user.update({
      where: { id: targetId },
      data: { role },
      select: { id: true, username: true, role: true },
    });

    await prisma.notification.create({
      data: {
        userId: targetId,
        type: 'SYSTEM',
        title: 'Rol yangilandi',
        body:
          role === 'MODERATOR'
            ? 'Sizga platforma moderatori huquqlari berildi'
            : 'Sizning moderator huquqingiz bekor qilindi',
      },
    });

    res.json({
      success: true,
      message: role === 'MODERATOR' ? 'Moderator tayinlandi' : 'Moderator huquqi bekor qilindi',
      data: updated,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id/block', async (req, res, next) => {
  try {
    const targetId = req.params.id;
    const body = blockUserSchema.parse(req.body);

    const target = await prisma.user.findUnique({ where: { id: targetId } });
    if (!target) {
      throw new AppError('Foydalanuvchi topilmadi', 404, 'USER_NOT_FOUND');
    }
    if (target.role === 'OWNER') {
      throw new AppError('Owner akkauntini bloklash mumkin emas', 403, 'OWNER_PROTECTED');
    }

    const blockedUntil =
      body.isBlocked && body.durationHours
        ? new Date(Date.now() + body.durationHours * 60 * 60 * 1000)
        : null;

    const updated = await prisma.user.update({
      where: { id: targetId },
      data: {
        isBlocked: body.isBlocked,
        blockedUntil,
        blockReason: body.isBlocked ? body.reason || 'Qoidalarni buzganlik uchun' : null,
      },
      select: {
        id: true,
        username: true,
        isBlocked: true,
        blockedUntil: true,
        blockReason: true,
      },
    });

    if (body.isBlocked) {
      await prisma.session.updateMany({
        where: { userId: targetId },
        data: { isRevoked: true },
      });
      const io = getIO();
      io?.to(`user:${targetId}`).emit('account:blocked', {
        reason: updated.blockReason,
      });
    }

    res.json({
      success: true,
      message: body.isBlocked ? 'Foydalanuvchi bloklandi' : 'Foydalanuvchi blokdan chiqarildi',
      data: updated,
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/users/:id', async (req, res, next) => {
  try {
    const targetId = req.params.id;
    const target = await prisma.user.findUnique({ where: { id: targetId } });
    if (!target) {
      throw new AppError('Foydalanuvchi topilmadi', 404, 'USER_NOT_FOUND');
    }
    if (target.role === 'OWNER') {
      throw new AppError('Owner akkauntini o‘chirish taqiqlangan', 403, 'OWNER_PROTECTED');
    }

    await prisma.user.delete({ where: { id: targetId } });

    const io = getIO();
    io?.to(`user:${targetId}`).emit('account:deleted', {});

    res.json({
      success: true,
      message: 'Foydalanuvchi butunlay o‘chirildi',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/users/:id/reset-token', async (req, res, next) => {
  try {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) {
      throw new AppError('Foydalanuvchi topilmadi', 404, 'USER_NOT_FOUND');
    }

    const rawToken = generateOpaqueToken(20);
    await prisma.passwordResetToken.create({
      data: {
        userId: target.id,
        tokenHash: sha256(rawToken),
        expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      },
    });

    res.json({
      success: true,
      message: 'Bir martalik tiklash kodi yaratildi (2 soat amal qiladi)',
      data: { resetToken: rawToken },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/invitations', async (_req, res, next) => {
  try {
    const invitations = await prisma.invitation.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        createdBy: {
          select: { id: true, username: true, profile: { select: { fullName: true } } },
        },
      },
    });

    res.json({ success: true, data: invitations });
  } catch (err) {
    next(err);
  }
});

router.post('/invitations', async (req, res, next) => {
  try {
    const body = createInviteSchema.parse(req.body);
    const code = generateInviteCode(12);
    const expiresAt = body.expiresInHours
      ? new Date(Date.now() + body.expiresInHours * 60 * 60 * 1000)
      : null;

    const invitation = await prisma.invitation.create({
      data: {
        code,
        label: body.label || null,
        targetEmail: body.targetEmail || null,
        assignedRole: body.assignedRole,
        createdById: req.user!.id,
        maxUses: body.maxUses ?? null,
        expiresAt,
      },
    });

    res.status(201).json({
      success: true,
      message: 'Taklif havolasi yaratildi',
      data: invitation,
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/invitations/:id', async (req, res, next) => {
  try {
    await prisma.invitation.update({
      where: { id: req.params.id },
      data: { isRevoked: true },
    });

    res.json({
      success: true,
      message: 'Taklif havolasi bekor qilindi',
    });
  } catch (err) {
    next(err);
  }
});

router.get('/groups', async (_req, res, next) => {
  try {
    const groups = await prisma.group.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        createdBy: {
          select: { id: true, username: true, profile: { select: { fullName: true } } },
        },
        conversation: {
          select: {
            id: true,
            lastMessageAt: true,
            _count: { select: { messages: true, members: true } },
          },
        },
      },
    });

    res.json({ success: true, data: groups });
  } catch (err) {
    next(err);
  }
});

router.delete('/groups/:id', async (req, res, next) => {
  try {
    await prisma.group.delete({ where: { id: req.params.id } });
    res.json({
      success: true,
      message: 'Guruh o‘chirildi',
    });
  } catch (err) {
    next(err);
  }
});

router.get('/settings', async (_req, res, next) => {
  try {
    const settings = await prisma.systemSetting.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton' },
      update: {},
    });
    res.json({ success: true, data: settings });
  } catch (err) {
    next(err);
  }
});

router.patch('/settings', async (req, res, next) => {
  try {
    const body = updateSystemSettingsSchema.parse(req.body);
    const updated = await prisma.systemSetting.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', ...body },
      update: body,
    });

    res.json({
      success: true,
      message: 'Tizim va xavfsizlik sozlamalari saqlandi',
      data: updated,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
