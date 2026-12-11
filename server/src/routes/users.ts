import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { processAndSaveUpload, singleUploadMiddleware } from '../middleware/upload.js';
import { presentPublicUser } from '../services/userPresenter.js';
import { hashPassword, verifyPassword } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import {
  changePasswordSchema,
  updateProfileSchema,
  updateUserSettingsSchema,
} from '../utils/validation.js';

const router = Router();

router.use(requireAuth);

router.get('/search', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const viewerId = req.user!.id;

    const myContacts = await prisma.contact.findMany({
      where: { ownerId: viewerId },
      select: { contactUserId: true },
    });
    const contactSet = new Set(myContacts.map((c) => c.contactUserId));

    const users = await prisma.user.findMany({
      where: {
        id: { not: viewerId },
        isBlocked: false,
        ...(q
          ? {
              OR: [
                { username: { contains: q, mode: 'insensitive' } },
                { profile: { fullName: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      take: 30,
      include: { profile: true, settings: true },
    });

    res.json({
      success: true,
      data: users.map((u) => presentPublicUser(u, viewerId, contactSet.has(u.id))),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const targetId = req.params.id;
    const viewerId = req.user!.id;

    const [target, contactRelation] = await Promise.all([
      prisma.user.findUnique({
        where: { id: targetId },
        include: { profile: true, settings: true },
      }),
      prisma.contact.findUnique({
        where: { ownerId_contactUserId: { ownerId: targetId, contactUserId: viewerId } },
      }),
    ]);

    if (!target) {
      throw new AppError('Foydalanuvchi topilmadi', 404, 'USER_NOT_FOUND');
    }

    res.json({
      success: true,
      data: presentPublicUser(target, viewerId, Boolean(contactRelation)),
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/profile', async (req, res, next) => {
  try {
    const body = updateProfileSchema.parse(req.body);
    const userId = req.user!.id;

    if (body.username && body.username !== req.user!.username) {
      const existing = await prisma.user.findUnique({ where: { username: body.username } });
      if (existing) {
        throw new AppError('Ushbu username allaqachon band', 409, 'USERNAME_EXISTS');
      }
      await prisma.user.update({
        where: { id: userId },
        data: { username: body.username },
      });
    }

    const profile = await prisma.profile.upsert({
      where: { userId },
      create: {
        userId,
        fullName: body.fullName || req.user!.profile?.fullName || req.user!.username,
        bio: body.bio ?? '',
        statusText: body.statusText ?? null,
      },
      update: {
        ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
        ...(body.bio !== undefined ? { bio: body.bio } : {}),
        ...(body.statusText !== undefined ? { statusText: body.statusText } : {}),
      },
    });

    const refreshed = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true, settings: true },
    });

    res.json({
      success: true,
      message: 'Profil muvaffaqiyatli yangilandi',
      data: {
        profile,
        username: refreshed?.username,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/avatar', singleUploadMiddleware, async (req, res, next) => {
  try {
    if (!req.file) {
      throw new AppError('Rasm fayli tanlanmadi', 400, 'NO_FILE');
    }

    const saved = await processAndSaveUpload(req.file, false);
    if (saved.category !== 'IMAGE') {
      throw new AppError('Profil rasmi faqat rasm formatida bo‘lishi kerak', 400, 'INVALID_IMAGE');
    }

    const profile = await prisma.profile.update({
      where: { userId: req.user!.id },
      data: { avatarUrl: saved.url },
    });

    res.json({
      success: true,
      message: 'Profil rasmi yangilandi',
      data: { avatarUrl: profile.avatarUrl },
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/avatar', async (req, res, next) => {
  try {
    await prisma.profile.update({
      where: { userId: req.user!.id },
      data: { avatarUrl: null },
    });
    res.json({ success: true, message: 'Profil rasmi o‘chirildi' });
  } catch (err) {
    next(err);
  }
});

router.post('/change-password', async (req, res, next) => {
  try {
    const body = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) {
      throw new AppError('Foydalanuvchi topilmadi', 404, 'USER_NOT_FOUND');
    }

    const valid = await verifyPassword(user.passwordHash, body.currentPassword);
    if (!valid) {
      throw new AppError('Joriy parol noto‘g‘ri', 400, 'WRONG_PASSWORD');
    }

    const passwordHash = await hashPassword(body.newPassword);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      prisma.session.updateMany({
        where: { userId: user.id, id: { not: req.sessionId } },
        data: { isRevoked: true },
      }),
    ]);

    res.json({
      success: true,
      message: 'Parol muvaffaqiyatli o‘zgartirildi',
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/settings', async (req, res, next) => {
  try {
    const body = updateUserSettingsSchema.parse(req.body);
    const settings = await prisma.userSetting.upsert({
      where: { userId: req.user!.id },
      create: { userId: req.user!.id, ...body },
      update: body,
    });

    res.json({
      success: true,
      message: 'Sozlamalar saqlandi',
      data: settings,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
