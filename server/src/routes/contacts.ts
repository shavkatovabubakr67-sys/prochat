import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { presentPublicUser } from '../services/userPresenter.js';
import { AppError } from '../utils/errors.js';
import { addContactSchema } from '../utils/validation.js';
import { getIO } from '../sockets/index.js';

const router = Router();

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const viewerId = req.user!.id;
    const contacts = await prisma.contact.findMany({
      where: { ownerId: viewerId },
      orderBy: { createdAt: 'desc' },
      include: {
        contactUser: {
          include: {
            profile: true,
            settings: true,
            contactsOwned: {
              where: { contactUserId: viewerId },
              select: { id: true },
            },
          },
        },
      },
    });

    res.json({
      success: true,
      data: contacts.map((c) => ({
        id: c.id,
        nickname: c.nickname,
        isBlocked: c.isBlocked,
        createdAt: c.createdAt,
        user: presentPublicUser(
          c.contactUser,
          viewerId,
          c.contactUser.contactsOwned.length > 0
        ),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const body = addContactSchema.parse(req.body);
    const viewerId = req.user!.id;

    let targetUser = null;
    if (body.userId) {
      targetUser = await prisma.user.findUnique({
        where: { id: body.userId },
        include: { profile: true, settings: true },
      });
    } else if (body.username) {
      const cleanUsername = body.username.replace(/^@/, '').toLowerCase();
      targetUser = await prisma.user.findUnique({
        where: { username: cleanUsername },
        include: { profile: true, settings: true },
      });
    }

    if (!targetUser) {
      throw new AppError('Foydalanuvchi topilmadi', 404, 'USER_NOT_FOUND');
    }
    if (targetUser.id === viewerId) {
      throw new AppError('O‘zingizni kontakt sifatida qo‘sha olmaysiz', 400, 'SELF_CONTACT');
    }

    const existing = await prisma.contact.findUnique({
      where: { ownerId_contactUserId: { ownerId: viewerId, contactUserId: targetUser.id } },
    });
    if (existing) {
      throw new AppError('Ushbu foydalanuvchi allaqachon kontaktlaringizda bor', 409, 'CONTACT_EXISTS');
    }

    const contact = await prisma.contact.create({
      data: {
        ownerId: viewerId,
        contactUserId: targetUser.id,
        nickname: body.nickname || null,
      },
    });

    const notification = await prisma.notification.create({
      data: {
        userId: targetUser.id,
        type: 'NEW_CONTACT',
        title: 'Yangi kontakt',
        body: `${req.user!.profile?.fullName || req.user!.username} sizni kontaktlariga qo‘shdi`,
        metadata: { fromUserId: viewerId },
      },
    });

    getIO()?.to(`user:${targetUser.id}`).emit('notification:new', notification);

    res.status(201).json({
      success: true,
      message: 'Kontakt muvaffaqiyatli qo‘shildi',
      data: {
        id: contact.id,
        nickname: contact.nickname,
        isBlocked: contact.isBlocked,
        createdAt: contact.createdAt,
        user: presentPublicUser(targetUser, viewerId, true),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const contact = await prisma.contact.findFirst({
      where: { id: req.params.id, ownerId: req.user!.id },
    });
    if (!contact) {
      throw new AppError('Kontakt topilmadi', 404, 'CONTACT_NOT_FOUND');
    }

    const updated = await prisma.contact.update({
      where: { id: contact.id },
      data: {
        ...(typeof req.body?.nickname === 'string' ? { nickname: req.body.nickname.trim() || null } : {}),
        ...(typeof req.body?.isBlocked === 'boolean' ? { isBlocked: req.body.isBlocked } : {}),
      },
    });

    res.json({
      success: true,
      message: 'Kontakt yangilandi',
      data: updated,
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const deleted = await prisma.contact.deleteMany({
      where: {
        OR: [{ id: req.params.id }, { contactUserId: req.params.id }],
        ownerId: req.user!.id,
      },
    });

    if (deleted.count === 0) {
      throw new AppError('Kontakt topilmadi', 404, 'CONTACT_NOT_FOUND');
    }

    res.json({
      success: true,
      message: 'Kontakt o‘chirildi',
    });
  } catch (err) {
    next(err);
  }
});

export default router;
