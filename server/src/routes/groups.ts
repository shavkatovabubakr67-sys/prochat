import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { processAndSaveUpload, singleUploadMiddleware } from '../middleware/upload.js';
import { presentPublicUser } from '../services/userPresenter.js';
import { generateInviteCode } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import {
  createGroupSchema,
  groupMemberRoleSchema,
  updateGroupSchema,
} from '../utils/validation.js';
import { getIO, getVoiceRoomParticipants } from '../sockets/index.js';

const router = Router();

router.use(requireAuth);

async function requireGroupMember(groupId: string, userId: string) {
  const group = await prisma.group.findUnique({
    where: { id: groupId },
    include: {
      conversation: true,
      roles: {
        include: {
          user: { include: { profile: true, settings: true } },
        },
      },
    },
  });
  if (!group) {
    throw new AppError('Guruh topilmadi', 404, 'GROUP_NOT_FOUND');
  }
  const myRole = group.roles.find((r) => r.userId === userId);
  if (!myRole) {
    throw new AppError('Siz ushbu guruh a’zosi emassiz', 403, 'NOT_GROUP_MEMBER');
  }
  return { group, myRole };
}

router.post('/', async (req, res, next) => {
  try {
    const sysSettings = await prisma.systemSetting.findUnique({ where: { id: 'singleton' } });
    if (sysSettings && !sysSettings.allowGroupCreation && req.user!.role !== 'OWNER') {
      throw new AppError('Yangi guruh yaratish hozircha administrator tomonidan cheklangan', 403, 'GROUP_CREATION_DISABLED');
    }

    const body = createGroupSchema.parse(req.body);
    const creatorId = req.user!.id;
    const uniqueMemberIds = Array.from(new Set(body.memberIds.filter((id) => id !== creatorId)));

    const validMembers =
      uniqueMemberIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: uniqueMemberIds }, isBlocked: false },
            select: { id: true },
          })
        : [];

    const validIds = validMembers.map((u) => u.id);
    const inviteCode = generateInviteCode(10);

    const created = await prisma.$transaction(async (tx) => {
      const group = await tx.group.create({
        data: {
          name: body.name,
          description: body.description,
          inviteCode,
          allowMemberInvites: body.allowMemberInvites,
          onlyAdminsCanMessage: body.onlyAdminsCanMessage,
          createdById: creatorId,
          roles: {
            create: [
              {
                userId: creatorId,
                role: 'OWNER',
                canPinMessages: true,
                canDeleteMessages: true,
                canManageMembers: true,
                canManageVoice: true,
              },
              ...validIds.map((uid) => ({
                userId: uid,
                role: 'MEMBER' as const,
              })),
            ],
          },
        },
      });

      const conversation = await tx.conversation.create({
        data: {
          type: 'GROUP',
          groupId: group.id,
          lastMessageAt: new Date(),
          members: {
            create: [creatorId, ...validIds].map((uid) => ({ userId: uid })),
          },
          messages: {
            create: {
              senderId: creatorId,
              type: 'SYSTEM',
              content: `${req.user!.profile?.fullName || req.user!.username} "${body.name}" guruhini yaratdi`,
              readByIds: [creatorId],
            },
          },
        },
      });

      return { group, conversation };
    });

    const io = getIO();
    for (const uid of validIds) {
      const notif = await prisma.notification.create({
        data: {
          userId: uid,
          type: 'GROUP_INVITE',
          title: 'Yangi guruhga qo‘shildingiz',
          body: `Siz "${created.group.name}" guruhiga qo‘shildingiz`,
          metadata: { groupId: created.group.id, conversationId: created.conversation.id },
        },
      });
      io?.to(`user:${uid}`).emit('notification:new', notif);
      io?.to(`user:${uid}`).emit('conversation:new', { conversationId: created.conversation.id });
    }

    res.status(201).json({
      success: true,
      message: 'Guruh muvaffaqiyatli yaratildi',
      data: {
        group: created.group,
        conversationId: created.conversation.id,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:groupId', async (req, res, next) => {
  try {
    const viewerId = req.user!.id;
    const { group, myRole } = await requireGroupMember(req.params.groupId, viewerId);

    const myContacts = await prisma.contact.findMany({
      where: { ownerId: viewerId },
      select: { contactUserId: true },
    });
    const contactSet = new Set(myContacts.map((c) => c.contactUserId));

    const voiceParticipants = getVoiceRoomParticipants(group.id);

    res.json({
      success: true,
      data: {
        id: group.id,
        name: group.name,
        description: group.description,
        avatarUrl: group.avatarUrl,
        inviteCode: group.inviteCode,
        allowMemberInvites: group.allowMemberInvites,
        onlyAdminsCanMessage: group.onlyAdminsCanMessage,
        conversationId: group.conversation?.id || null,
        myRole,
        voiceParticipants,
        members: group.roles.map((r) => ({
          id: r.id,
          userId: r.userId,
          role: r.role,
          canPinMessages: r.canPinMessages,
          canDeleteMessages: r.canDeleteMessages,
          canManageMembers: r.canManageMembers,
          canManageVoice: r.canManageVoice,
          assignedAt: r.assignedAt,
          user: presentPublicUser(r.user, viewerId, contactSet.has(r.userId)),
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:groupId', async (req, res, next) => {
  try {
    const { group, myRole } = await requireGroupMember(req.params.groupId, req.user!.id);
    if (myRole.role !== 'OWNER' && myRole.role !== 'ADMIN' && req.user!.role !== 'OWNER') {
      throw new AppError('Guruh sozlamalarini faqat admin o‘zgartira oladi', 403, 'FORBIDDEN');
    }

    const body = updateGroupSchema.parse(req.body);
    const updated = await prisma.group.update({
      where: { id: group.id },
      data: body,
    });

    res.json({
      success: true,
      message: 'Guruh ma’lumotlari yangilandi',
      data: updated,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:groupId/avatar', singleUploadMiddleware, async (req, res, next) => {
  try {
    const { group, myRole } = await requireGroupMember(String(req.params.groupId), req.user!.id);
    if (myRole.role !== 'OWNER' && myRole.role !== 'ADMIN' && req.user!.role !== 'OWNER') {
      throw new AppError('Guruh rasmini faqat admin o‘zgartira oladi', 403, 'FORBIDDEN');
    }
    if (!req.file) {
      throw new AppError('Rasm tanlanmadi', 400, 'NO_FILE');
    }
    const saved = await processAndSaveUpload(req.file, false);
    if (saved.category !== 'IMAGE') {
      throw new AppError('Faqat rasm fayli yuklash mumkin', 400, 'INVALID_IMAGE');
    }

    const updated = await prisma.group.update({
      where: { id: group.id },
      data: { avatarUrl: saved.url },
    });

    res.json({
      success: true,
      message: 'Guruh rasmi yangilandi',
      data: { avatarUrl: updated.avatarUrl },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:groupId/members', async (req, res, next) => {
  try {
    const { group, myRole } = await requireGroupMember(req.params.groupId, req.user!.id);
    const canAdd =
      myRole.role === 'OWNER' ||
      myRole.role === 'ADMIN' ||
      myRole.canManageMembers ||
      group.allowMemberInvites ||
      req.user!.role === 'OWNER';

    if (!canAdd) {
      throw new AppError('A’zo qo‘shish huquqingiz yo‘q', 403, 'FORBIDDEN');
    }

    const userIds: string[] = Array.isArray(req.body?.userIds) ? req.body.userIds : [];
    if (userIds.length === 0) {
      throw new AppError('Kamida bitta foydalanuvchi tanlang', 400, 'EMPTY_USERS');
    }

    const existingIds = new Set(group.roles.map((r) => r.userId));
    const toAdd = userIds.filter((id) => !existingIds.has(id));
    if (toAdd.length === 0) {
      res.json({ success: true, message: 'Tanlangan foydalanuvchilar allaqachon guruhda' });
      return;
    }

    const validUsers = await prisma.user.findMany({
      where: { id: { in: toAdd }, isBlocked: false },
      include: { profile: true },
    });

    await prisma.$transaction(async (tx) => {
      for (const u of validUsers) {
        await tx.groupRole.create({
          data: { groupId: group.id, userId: u.id, role: 'MEMBER' },
        });
        if (group.conversation) {
          await tx.conversationMember.create({
            data: { conversationId: group.conversation.id, userId: u.id },
          });
        }
      }
      if (group.conversation && validUsers.length > 0) {
        await tx.message.create({
          data: {
            conversationId: group.conversation.id,
            senderId: req.user!.id,
            type: 'SYSTEM',
            content: `${validUsers.map((u) => u.profile?.fullName || u.username).join(', ')} guruhga qo‘shildi`,
            readByIds: [req.user!.id],
          },
        });
      }
    });

    const io = getIO();
    for (const u of validUsers) {
      const notif = await prisma.notification.create({
        data: {
          userId: u.id,
          type: 'GROUP_INVITE',
          title: 'Guruhga qo‘shildingiz',
          body: `Siz "${group.name}" guruhiga qo‘shildingiz`,
          metadata: { groupId: group.id, conversationId: group.conversation?.id },
        },
      });
      io?.to(`user:${u.id}`).emit('notification:new', notif);
      io?.to(`user:${u.id}`).emit('conversation:new', { conversationId: group.conversation?.id });
    }

    res.json({
      success: true,
      message: `${validUsers.length} ta a’zo guruhga qo‘shildi`,
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/:groupId/members/:userId', async (req, res, next) => {
  try {
    const targetUserId = req.params.userId;
    const { group, myRole } = await requireGroupMember(req.params.groupId, req.user!.id);
    const targetRole = group.roles.find((r) => r.userId === targetUserId);
    if (!targetRole) {
      throw new AppError('Foydalanuvchi ushbu guruh a’zosi emas', 404, 'MEMBER_NOT_FOUND');
    }

    const isSelf = targetUserId === req.user!.id;
    if (!isSelf) {
      const canKick =
        req.user!.role === 'OWNER' ||
        myRole.role === 'OWNER' ||
        (myRole.role === 'ADMIN' && targetRole.role !== 'OWNER') ||
        (myRole.canManageMembers && targetRole.role === 'MEMBER');

      if (!canKick || targetRole.role === 'OWNER') {
        throw new AppError('Ushbu a’zoni chiqarish huquqingiz yo‘q', 403, 'FORBIDDEN');
      }
    } else if (targetRole.role === 'OWNER' && group.roles.length > 1) {
      throw new AppError(
        'Guruh egasi chiqishdan oldin boshqa admin tayinlashi yoki guruhni o‘chirishi kerak',
        400,
        'OWNER_CANNOT_LEAVE'
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.groupRole.delete({ where: { id: targetRole.id } });
      if (group.conversation) {
        await tx.conversationMember.deleteMany({
          where: { conversationId: group.conversation.id, userId: targetUserId },
        });
      }
    });

    res.json({
      success: true,
      message: isSelf ? 'Guruhdan chiqdingiz' : 'A’zo guruhdan chiqarildi',
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:groupId/members/:userId/role', async (req, res, next) => {
  try {
    const { group, myRole } = await requireGroupMember(req.params.groupId, req.user!.id);
    if (myRole.role !== 'OWNER' && myRole.role !== 'ADMIN' && req.user!.role !== 'OWNER') {
      throw new AppError('Rol tayinlash huquqingiz yo‘q', 403, 'FORBIDDEN');
    }

    const body = groupMemberRoleSchema.parse(req.body);
    const targetRole = group.roles.find((r) => r.userId === req.params.userId);
    if (!targetRole) {
      throw new AppError('A’zo topilmadi', 404, 'MEMBER_NOT_FOUND');
    }
    if (targetRole.role === 'OWNER') {
      throw new AppError('Guruh egasining rolini o‘zgartirib bo‘lmaydi', 403, 'OWNER_IMMUTABLE');
    }

    const updated = await prisma.groupRole.update({
      where: { id: targetRole.id },
      data: {
        role: body.role,
        canPinMessages: body.canPinMessages ?? (body.role !== 'MEMBER'),
        canDeleteMessages: body.canDeleteMessages ?? (body.role !== 'MEMBER'),
        canManageMembers: body.canManageMembers ?? (body.role === 'ADMIN'),
        canManageVoice: body.canManageVoice ?? (body.role !== 'MEMBER'),
      },
    });

    res.json({
      success: true,
      message: 'A’zo huquqlari yangilandi',
      data: updated,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:groupId/invite-link', async (req, res, next) => {
  try {
    const { group, myRole } = await requireGroupMember(req.params.groupId, req.user!.id);
    if (myRole.role !== 'OWNER' && myRole.role !== 'ADMIN' && req.user!.role !== 'OWNER') {
      throw new AppError('Yangi taklif havolasi yaratish huquqingiz yo‘q', 403, 'FORBIDDEN');
    }

    const inviteCode = generateInviteCode(10);
    const updated = await prisma.group.update({
      where: { id: group.id },
      data: { inviteCode },
    });

    res.json({
      success: true,
      message: 'Yangi taklif havolasi yaratildi',
      data: { inviteCode: updated.inviteCode },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/join/:inviteCode', async (req, res, next) => {
  try {
    const code = req.params.inviteCode.trim().toUpperCase();
    const group = await prisma.group.findUnique({
      where: { inviteCode: code },
      include: { conversation: true, roles: true },
    });

    if (!group) {
      throw new AppError('Guruh taklif havolasi noto‘g‘ri yoki eskirgan', 404, 'INVITE_NOT_FOUND');
    }

    const already = group.roles.some((r) => r.userId === req.user!.id);
    if (!already) {
      await prisma.$transaction(async (tx) => {
        await tx.groupRole.create({
          data: { groupId: group.id, userId: req.user!.id, role: 'MEMBER' },
        });
        if (group.conversation) {
          await tx.conversationMember.create({
            data: { conversationId: group.conversation.id, userId: req.user!.id },
          });
          await tx.message.create({
            data: {
              conversationId: group.conversation.id,
              senderId: req.user!.id,
              type: 'SYSTEM',
              content: `${req.user!.profile?.fullName || req.user!.username} taklif havolasi orqali qo‘shildi`,
              readByIds: [req.user!.id],
            },
          });
        }
      });
    }

    res.json({
      success: true,
      message: `"${group.name}" guruhiga qo‘shildingiz`,
      data: { groupId: group.id, conversationId: group.conversation?.id },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
