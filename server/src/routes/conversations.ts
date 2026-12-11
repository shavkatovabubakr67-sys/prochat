import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { presentPublicUser } from '../services/userPresenter.js';
import { buildDirectKey } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import {
  editMessageSchema,
  forwardMessageSchema,
  reactionSchema,
  sendMessageSchema,
} from '../utils/validation.js';
import { getIO } from '../sockets/index.js';
import { pushRealtimeEvent } from '../notifications/realtimeStream.js';

const router = Router();

router.use(requireAuth);

async function requireMembership(conversationId: string, userId: string) {
  const member = await prisma.conversationMember.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
    include: {
      conversation: {
        include: {
          group: {
            include: {
              roles: true,
            },
          },
          members: true,
        },
      },
    },
  });
  if (!member) {
    throw new AppError('Siz ushbu suhbat a’zosi emassiz', 403, 'CONVERSATION_FORBIDDEN');
  }
  return member;
}

const messageInclude = {
  sender: {
    include: { profile: true, settings: true },
  },
  attachments: true,
  reactions: {
    include: {
      user: { select: { id: true, username: true, profile: { select: { fullName: true } } } },
    },
  },
  replyTo: {
    include: {
      sender: { select: { id: true, username: true, profile: { select: { fullName: true } } } },
      attachments: true,
    },
  },
  forwardedFrom: {
    include: {
      sender: { select: { id: true, username: true, profile: { select: { fullName: true } } } },
    },
  },
};

function formatMessage(msg: any, viewerId: string) {
  return {
    id: msg.id,
    conversationId: msg.conversationId,
    senderId: msg.senderId,
    sender: msg.sender
      ? {
          id: msg.sender.id,
          username: msg.sender.username,
          fullName: msg.sender.profile?.fullName || msg.sender.username,
          avatarUrl: msg.sender.profile?.avatarUrl ?? null,
        }
      : null,
    type: msg.type,
    content: msg.isDeleted ? '' : msg.content,
    isEdited: msg.isEdited,
    editedAt: msg.editedAt,
    isPinned: msg.isPinned,
    pinnedAt: msg.pinnedAt,
    isDeleted: msg.isDeleted,
    deliveredToIds: msg.deliveredToIds || [],
    readByIds: msg.readByIds || [],
    createdAt: msg.createdAt,
    replyTo: msg.replyTo
      ? {
          id: msg.replyTo.id,
          senderId: msg.replyTo.senderId,
          senderName: msg.replyTo.sender?.profile?.fullName || msg.replyTo.sender?.username || '',
          type: msg.replyTo.type,
          content: msg.replyTo.isDeleted ? 'Xabar o‘chirilgan' : msg.replyTo.content,
        }
      : null,
    forwardedFrom: msg.forwardedFrom
      ? {
          id: msg.forwardedFrom.id,
          senderName:
            msg.forwardedFrom.sender?.profile?.fullName ||
            msg.forwardedFrom.sender?.username ||
            '',
        }
      : null,
    attachments: msg.isDeleted ? [] : msg.attachments || [],
    reactions: (msg.reactions || []).map((r: any) => ({
      id: r.id,
      emoji: r.emoji,
      userId: r.userId,
      userName: r.user?.profile?.fullName || r.user?.username || '',
      mine: r.userId === viewerId,
    })),
  };
}

router.get('/', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const includeArchived = req.query.archived === 'true';

    const myContacts = await prisma.contact.findMany({
      where: { ownerId: userId },
      select: { contactUserId: true },
    });
    const contactSet = new Set(myContacts.map((c) => c.contactUserId));

    const memberships = await prisma.conversationMember.findMany({
      where: {
        userId,
        isArchived: includeArchived,
      },
      include: {
        conversation: {
          include: {
            group: {
              include: {
                roles: true,
                _count: { select: { roles: true } },
              },
            },
            members: {
              include: {
                user: {
                  include: { profile: true, settings: true },
                },
              },
            },
            messages: {
              where: {
                NOT: { deletedForUserIds: { has: userId } },
              },
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: {
                sender: { select: { id: true, username: true, profile: { select: { fullName: true } } } },
                attachments: true,
              },
            },
          },
        },
      },
      orderBy: [{ isPinned: 'desc' }, { conversation: { lastMessageAt: 'desc' } }],
    });

    const data = await Promise.all(
      memberships.map(async (m) => {
        const conv = m.conversation;
        const lastMessage = conv.messages[0] || null;
        const unreadCount = await prisma.message.count({
          where: {
            conversationId: conv.id,
            senderId: { not: userId },
            isDeleted: false,
            NOT: {
              OR: [{ readByIds: { has: userId } }, { deletedForUserIds: { has: userId } }],
            },
            ...(m.clearedBefore ? { createdAt: { gt: m.clearedBefore } } : {}),
          },
        });

        let peer = null;
        if (conv.type === 'DIRECT') {
          const otherMember = conv.members.find((cm) => cm.userId !== userId) || conv.members[0];
          if (otherMember) {
            peer = presentPublicUser(
              otherMember.user,
              userId,
              contactSet.has(otherMember.userId)
            );
          }
        }

        const myGroupRole = conv.group?.roles.find((r) => r.userId === userId) || null;

        return {
          id: conv.id,
          type: conv.type,
          lastMessageAt: conv.lastMessageAt,
          isArchived: m.isArchived,
          isMuted: m.isMuted,
          isPinned: m.isPinned,
          unreadCount,
          peer,
          group: conv.group
            ? {
                id: conv.group.id,
                name: conv.group.name,
                description: conv.group.description,
                avatarUrl: conv.group.avatarUrl,
                inviteCode: conv.group.inviteCode,
                allowMemberInvites: conv.group.allowMemberInvites,
                onlyAdminsCanMessage: conv.group.onlyAdminsCanMessage,
                memberCount: conv.group._count.roles,
                myRole: myGroupRole,
              }
            : null,
          lastMessage: lastMessage
            ? {
                id: lastMessage.id,
                type: lastMessage.type,
                content: lastMessage.isDeleted ? 'Xabar o‘chirilgan' : lastMessage.content,
                senderId: lastMessage.senderId,
                senderName:
                  lastMessage.sender?.profile?.fullName || lastMessage.sender?.username || '',
                createdAt: lastMessage.createdAt,
                isDeleted: lastMessage.isDeleted,
                readByIds: lastMessage.readByIds,
                deliveredToIds: lastMessage.deliveredToIds,
              }
            : null,
        };
      })
    );

    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post('/direct', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const targetUserId = req.body?.targetUserId;
    if (!targetUserId || typeof targetUserId !== 'string') {
      throw new AppError('Foydalanuvchi identifikatori ko‘rsatilmagan', 400, 'INVALID_TARGET');
    }
    if (targetUserId === userId) {
      throw new AppError('O‘zingiz bilan shaxsiy chat ochib bo‘lmaydi', 400, 'SELF_CHAT');
    }

    const target = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target || target.isBlocked) {
      throw new AppError('Foydalanuvchi topilmadi yoki bloklangan', 404, 'USER_NOT_FOUND');
    }

    const directKey = buildDirectKey(userId, targetUserId);
    let conv = await prisma.conversation.findUnique({ where: { directKey } });

    if (!conv) {
      conv = await prisma.conversation.create({
        data: {
          type: 'DIRECT',
          directKey,
          members: {
            create: [{ userId }, { userId: targetUserId }],
          },
        },
      });
    } else {
      await prisma.conversationMember.updateMany({
        where: { conversationId: conv.id, userId },
        data: { isArchived: false },
      });
    }

    res.json({ success: true, data: { conversationId: conv.id } });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/preferences', async (req, res, next) => {
  try {
    await requireMembership(req.params.id, req.user!.id);
    const updated = await prisma.conversationMember.update({
      where: {
        conversationId_userId: {
          conversationId: req.params.id,
          userId: req.user!.id,
        },
      },
      data: {
        ...(typeof req.body?.isArchived === 'boolean' ? { isArchived: req.body.isArchived } : {}),
        ...(typeof req.body?.isMuted === 'boolean' ? { isMuted: req.body.isMuted } : {}),
        ...(typeof req.body?.isPinned === 'boolean' ? { isPinned: req.body.isPinned } : {}),
      },
    });

    res.json({
      success: true,
      message: 'Suhbat sozlamalari yangilandi',
      data: updated,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/messages', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const member = await requireMembership(req.params.id, userId);
    const limit = Math.min(Math.max(Number(req.query.limit || 40), 1), 100);
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;

    const messages = await prisma.message.findMany({
      where: {
        conversationId: req.params.id,
        NOT: { deletedForUserIds: { has: userId } },
        ...(member.clearedBefore ? { createdAt: { gt: member.clearedBefore } } : {}),
      },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: { createdAt: 'desc' },
      include: messageInclude,
    });

    const hasMore = messages.length > limit;
    const slice = hasMore ? messages.slice(0, limit) : messages;
    const ordered = slice.reverse().map((m) => formatMessage(m, userId));

    res.json({
      success: true,
      data: {
        messages: ordered,
        nextCursor: hasMore ? slice[0]?.id || null : null,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/search', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    await requireMembership(req.params.id, userId);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({ success: true, data: [] });
      return;
    }

    const messages = await prisma.message.findMany({
      where: {
        conversationId: req.params.id,
        isDeleted: false,
        NOT: { deletedForUserIds: { has: userId } },
        content: { contains: q, mode: 'insensitive' },
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: messageInclude,
    });

    res.json({
      success: true,
      data: messages.map((m) => formatMessage(m, userId)),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/pinned', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    await requireMembership(req.params.id, userId);

    const pinned = await prisma.message.findMany({
      where: {
        conversationId: req.params.id,
        isPinned: true,
        isDeleted: false,
      },
      orderBy: { pinnedAt: 'desc' },
      include: messageInclude,
    });

    res.json({
      success: true,
      data: pinned.map((m) => formatMessage(m, userId)),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/messages', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const member = await requireMembership(req.params.id, userId);
    const body = sendMessageSchema.parse(req.body);

    if (!body.content.trim() && body.attachments.length === 0) {
      throw new AppError('Xabar matni yoki fayl bo‘lishi shart', 400, 'EMPTY_MESSAGE');
    }

    // Group permission check
    if (member.conversation.type === 'GROUP' && member.conversation.group?.onlyAdminsCanMessage) {
      const role = member.conversation.group.roles.find((r) => r.userId === userId)?.role;
      if (role !== 'OWNER' && role !== 'ADMIN' && role !== 'MODERATOR' && req.user!.role !== 'OWNER') {
        throw new AppError(
          'Ushbu guruhda faqat admin va moderatorlar xabar yubora oladi',
          403,
          'ONLY_ADMINS_CAN_MESSAGE'
        );
      }
    }

    // Direct chat block check
    if (member.conversation.type === 'DIRECT') {
      const other = member.conversation.members.find((m) => m.userId !== userId);
      if (other) {
        const blockedByOther = await prisma.contact.findFirst({
          where: { ownerId: other.userId, contactUserId: userId, isBlocked: true },
        });
        if (blockedByOther) {
          throw new AppError(
            'Ushbu foydalanuvchi sizni kontaktlaridan bloklagan',
            403,
            'BLOCKED_BY_RECIPIENT'
          );
        }
      }
    }

    const otherMemberIds = member.conversation.members
      .filter((m) => m.userId !== userId)
      .map((m) => m.userId);

    const onlineRecipients = await prisma.user.findMany({
      where: { id: { in: otherMemberIds }, isOnline: true },
      select: { id: true },
    });

    const message = await prisma.message.create({
      data: {
        conversationId: req.params.id,
        senderId: userId,
        type: body.type,
        content: body.content.trim(),
        replyToId: body.replyToId || null,
        forwardedFromId: body.forwardedFromId || null,
        deliveredToIds: onlineRecipients.map((u) => u.id),
        readByIds: [userId],
        attachments:
          body.attachments.length > 0
            ? {
                create: body.attachments.map((att) => ({
                  fileName: att.fileName,
                  storedName: att.storedName,
                  mimeType: att.mimeType,
                  sizeBytes: att.sizeBytes,
                  url: att.url,
                  durationSec: att.durationSec ?? null,
                  waveform: att.waveform ?? [],
                })),
              }
            : undefined,
      },
      include: messageInclude,
    });

    await prisma.conversation.update({
      where: { id: req.params.id },
      data: { lastMessageAt: message.createdAt },
    });

    // Unarchive conversation for recipients when a new message arrives
    await prisma.conversationMember.updateMany({
      where: { conversationId: req.params.id, isArchived: true },
      data: { isArchived: false },
    });

    const io = getIO();
    for (const cm of member.conversation.members) {
      const formatted = formatMessage(message, cm.userId);
      io?.to(`user:${cm.userId}`).emit('message:new', formatted);
    }

    // Create notifications for unmuted other members
    const unmutedRecipients = member.conversation.members.filter(
      (m) => m.userId !== userId && !m.isMuted
    );
    if (unmutedRecipients.length > 0) {
      const senderTitle = req.user!.profile?.fullName || req.user!.username;
      const preview =
        message.content ||
        (message.type === 'VOICE'
          ? 'Ovozli xabar'
          : message.type === 'IMAGE'
            ? 'Rasm'
            : message.type === 'VIDEO'
              ? 'Video'
              : 'Fayl');

      const recipientSettings = await prisma.userSetting.findMany({
        where: { userId: { in: unmutedRecipients.map((r) => r.userId) } },
        select: { userId: true, notificationsEnabled: true },
      });
      const notifDisabledSet = new Set(
        recipientSettings.filter((s) => !s.notificationsEnabled).map((s) => s.userId)
      );

      for (const recipient of unmutedRecipients) {
        const title = member.conversation.group
          ? `${member.conversation.group.name} (${senderTitle})`
          : senderTitle;
        const bodyText = preview.slice(0, 120);
        const notif = await prisma.notification.create({
          data: {
            userId: recipient.userId,
            type: 'NEW_MESSAGE',
            title,
            body: bodyText,
            metadata: { conversationId: req.params.id, messageId: message.id },
          },
        });
        io?.to(`user:${recipient.userId}`).emit('notification:new', notif);

        if (!notifDisabledSet.has(recipient.userId)) {
          pushRealtimeEvent(recipient.userId, 'message', {
            id: message.id,
            conversationId: req.params.id,
            title,
            body: bodyText,
            senderId: userId,
            senderName: senderTitle,
          });
        }
      }
    }

    res.status(201).json({
      success: true,
      data: formatMessage(message, userId),
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/messages/:messageId', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const member = await requireMembership(req.params.id, userId);
    const body = editMessageSchema.parse(req.body);

    const existing = await prisma.message.findFirst({
      where: { id: req.params.messageId, conversationId: req.params.id, isDeleted: false },
    });
    if (!existing) {
      throw new AppError('Xabar topilmadi', 404, 'MESSAGE_NOT_FOUND');
    }
    if (existing.senderId !== userId) {
      throw new AppError('Faqat o‘zingizning xabaringizni tahrirlashingiz mumkin', 403, 'FORBIDDEN');
    }

    const updated = await prisma.message.update({
      where: { id: existing.id },
      data: {
        content: body.content,
        isEdited: true,
        editedAt: new Date(),
      },
      include: messageInclude,
    });

    const io = getIO();
    for (const cm of member.conversation.members) {
      io?.to(`user:${cm.userId}`).emit('message:updated', formatMessage(updated, cm.userId));
    }

    res.json({ success: true, data: formatMessage(updated, userId) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/messages/:messageId', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const scope = req.query.scope === 'me' ? 'me' : 'everyone';
    const member = await requireMembership(req.params.id, userId);

    const existing = await prisma.message.findFirst({
      where: { id: req.params.messageId, conversationId: req.params.id },
    });
    if (!existing) {
      throw new AppError('Xabar topilmadi', 404, 'MESSAGE_NOT_FOUND');
    }

    if (scope === 'me') {
      if (!existing.deletedForUserIds.includes(userId)) {
        await prisma.message.update({
          where: { id: existing.id },
          data: { deletedForUserIds: { push: userId } },
        });
      }
      res.json({ success: true, message: 'Xabar siz uchun o‘chirildi' });
      return;
    }

    const groupRole = member.conversation.group?.roles.find((r) => r.userId === userId);
    const canDelete =
      existing.senderId === userId ||
      req.user!.role === 'OWNER' ||
      groupRole?.role === 'OWNER' ||
      groupRole?.role === 'ADMIN' ||
      Boolean(groupRole?.canDeleteMessages);

    if (!canDelete) {
      throw new AppError('Ushbu xabarni hamma uchun o‘chirish huquqingiz yo‘q', 403, 'FORBIDDEN');
    }

    await prisma.message.update({
      where: { id: existing.id },
      data: {
        isDeleted: true,
        isPinned: false,
        content: '',
      },
    });

    const io = getIO();
    for (const cm of member.conversation.members) {
      io?.to(`user:${cm.userId}`).emit('message:deleted', {
        conversationId: req.params.id,
        messageId: existing.id,
      });
    }

    res.json({ success: true, message: 'Xabar o‘chirildi' });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/messages/:messageId/pin', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const member = await requireMembership(req.params.id, userId);

    if (member.conversation.type === 'GROUP') {
      const groupRole = member.conversation.group?.roles.find((r) => r.userId === userId);
      const canPin =
        req.user!.role === 'OWNER' ||
        groupRole?.role === 'OWNER' ||
        groupRole?.role === 'ADMIN' ||
        Boolean(groupRole?.canPinMessages);
      if (!canPin) {
        throw new AppError('Guruhda xabar mahkamlash huquqingiz yo‘q', 403, 'FORBIDDEN');
      }
    }

    const existing = await prisma.message.findFirst({
      where: { id: req.params.messageId, conversationId: req.params.id, isDeleted: false },
    });
    if (!existing) {
      throw new AppError('Xabar topilmadi', 404, 'MESSAGE_NOT_FOUND');
    }

    const nextPinned = !existing.isPinned;
    const updated = await prisma.message.update({
      where: { id: existing.id },
      data: {
        isPinned: nextPinned,
        pinnedAt: nextPinned ? new Date() : null,
        pinnedById: nextPinned ? userId : null,
      },
      include: messageInclude,
    });

    const io = getIO();
    for (const cm of member.conversation.members) {
      io?.to(`user:${cm.userId}`).emit('message:updated', formatMessage(updated, cm.userId));
    }

    res.json({
      success: true,
      message: nextPinned ? 'Xabar mahkamlandi' : 'Xabar mahkamlanishdan yechildi',
      data: formatMessage(updated, userId),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/messages/:messageId/reactions', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const member = await requireMembership(req.params.id, userId);
    const body = reactionSchema.parse(req.body);

    const existingMsg = await prisma.message.findFirst({
      where: { id: req.params.messageId, conversationId: req.params.id, isDeleted: false },
    });
    if (!existingMsg) {
      throw new AppError('Xabar topilmadi', 404, 'MESSAGE_NOT_FOUND');
    }

    const existingReaction = await prisma.messageReaction.findUnique({
      where: {
        messageId_userId_emoji: {
          messageId: existingMsg.id,
          userId,
          emoji: body.emoji,
        },
      },
    });

    if (existingReaction) {
      await prisma.messageReaction.delete({ where: { id: existingReaction.id } });
    } else {
      await prisma.messageReaction.create({
        data: {
          messageId: existingMsg.id,
          userId,
          emoji: body.emoji,
        },
      });
    }

    const refreshed = await prisma.message.findUnique({
      where: { id: existingMsg.id },
      include: messageInclude,
    });

    const io = getIO();
    if (refreshed) {
      for (const cm of member.conversation.members) {
        io?.to(`user:${cm.userId}`).emit('message:updated', formatMessage(refreshed, cm.userId));
      }
    }

    res.json({
      success: true,
      data: refreshed ? formatMessage(refreshed, userId) : null,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/messages/:messageId/forward', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    await requireMembership(req.params.id, userId);
    const body = forwardMessageSchema.parse(req.body);

    const sourceMsg = await prisma.message.findFirst({
      where: { id: req.params.messageId, conversationId: req.params.id, isDeleted: false },
      include: { attachments: true },
    });
    if (!sourceMsg) {
      throw new AppError('Uzatiladigan xabar topilmadi', 404, 'MESSAGE_NOT_FOUND');
    }

    const createdMessages = [];
    const io = getIO();

    for (const targetConvId of body.targetConversationIds) {
      const targetMember = await requireMembership(targetConvId, userId);

      const forwarded = await prisma.message.create({
        data: {
          conversationId: targetConvId,
          senderId: userId,
          type: sourceMsg.type,
          content: sourceMsg.content,
          forwardedFromId: sourceMsg.id,
          readByIds: [userId],
          attachments:
            sourceMsg.attachments.length > 0
              ? {
                  create: sourceMsg.attachments.map((att) => ({
                    fileName: att.fileName,
                    storedName: att.storedName,
                    mimeType: att.mimeType,
                    sizeBytes: att.sizeBytes,
                    url: att.url,
                    durationSec: att.durationSec,
                    waveform: att.waveform,
                  })),
                }
              : undefined,
        },
        include: messageInclude,
      });

      await prisma.conversation.update({
        where: { id: targetConvId },
        data: { lastMessageAt: forwarded.createdAt },
      });

      for (const cm of targetMember.conversation.members) {
        io?.to(`user:${cm.userId}`).emit('message:new', formatMessage(forwarded, cm.userId));
      }
      createdMessages.push(formatMessage(forwarded, userId));
    }

    res.json({
      success: true,
      message: 'Xabar uzatildi',
      data: createdMessages,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/read', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const member = await requireMembership(req.params.id, userId);

    const readReceiptsEnabled = req.user!.settings?.readReceiptsEnabled ?? true;

    const unreadMessages = await prisma.message.findMany({
      where: {
        conversationId: req.params.id,
        senderId: { not: userId },
        isDeleted: false,
        NOT: { readByIds: { has: userId } },
      },
      select: { id: true, readByIds: true, deliveredToIds: true },
    });

    if (unreadMessages.length > 0) {
      await prisma.$transaction(
        unreadMessages.map((m) =>
          prisma.message.update({
            where: { id: m.id },
            data: {
              readByIds: { push: userId },
              ...(m.deliveredToIds.includes(userId) ? {} : { deliveredToIds: { push: userId } }),
            },
          })
        )
      );

      await prisma.conversationMember.update({
        where: { id: member.id },
        data: {
          lastReadAt: new Date(),
          lastReadMessageId: unreadMessages[unreadMessages.length - 1]?.id || null,
        },
      });

      if (readReceiptsEnabled) {
        const io = getIO();
        for (const cm of member.conversation.members) {
          if (cm.userId !== userId) {
            io?.to(`user:${cm.userId}`).emit('message:read', {
              conversationId: req.params.id,
              readerId: userId,
              messageIds: unreadMessages.map((m) => m.id),
            });
          }
        }
      }
    }

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
