import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { presentPublicUser } from '../services/userPresenter.js';

const router = Router();

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const userId = req.user!.id;

    if (!q || q.length < 1) {
      res.json({
        success: true,
        data: { users: [], contacts: [], groups: [], conversations: [], messages: [] },
      });
      return;
    }

    const myContacts = await prisma.contact.findMany({
      where: { ownerId: userId },
      include: { contactUser: { include: { profile: true, settings: true } } },
    });
    const contactSet = new Set(myContacts.map((c) => c.contactUserId));

    const [users, groups, myConversations, messages] = await Promise.all([
      prisma.user.findMany({
        where: {
          id: { not: userId },
          isBlocked: false,
          OR: [
            { username: { contains: q, mode: 'insensitive' } },
            { profile: { fullName: { contains: q, mode: 'insensitive' } } },
          ],
        },
        take: 15,
        include: { profile: true, settings: true },
      }),
      prisma.group.findMany({
        where: {
          roles: { some: { userId } },
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: 15,
        include: {
          conversation: { select: { id: true } },
          _count: { select: { roles: true } },
        },
      }),
      prisma.conversationMember.findMany({
        where: {
          userId,
          conversation: {
            OR: [
              { group: { name: { contains: q, mode: 'insensitive' } } },
              {
                members: {
                  some: {
                    userId: { not: userId },
                    user: {
                      OR: [
                        { username: { contains: q, mode: 'insensitive' } },
                        { profile: { fullName: { contains: q, mode: 'insensitive' } } },
                      ],
                    },
                  },
                },
              },
            ],
          },
        },
        take: 15,
        include: {
          conversation: {
            include: {
              group: true,
              members: {
                where: { userId: { not: userId } },
                include: { user: { include: { profile: true } } },
              },
            },
          },
        },
      }),
      prisma.message.findMany({
        where: {
          isDeleted: false,
          NOT: { deletedForUserIds: { has: userId } },
          content: { contains: q, mode: 'insensitive' },
          conversation: {
            members: { some: { userId } },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: {
          sender: { select: { id: true, username: true, profile: { select: { fullName: true } } } },
          conversation: {
            include: {
              group: { select: { id: true, name: true } },
              members: {
                where: { userId: { not: userId } },
                include: { user: { select: { id: true, username: true, profile: { select: { fullName: true } } } } },
              },
            },
          },
        },
      }),
    ]);

    const filteredContacts = myContacts
      .filter((c) => {
        const name = c.contactUser.profile?.fullName || '';
        const uname = c.contactUser.username;
        const nick = c.nickname || '';
        const lower = q.toLowerCase();
        return (
          name.toLowerCase().includes(lower) ||
          uname.toLowerCase().includes(lower) ||
          nick.toLowerCase().includes(lower)
        );
      })
      .map((c) => ({
        id: c.id,
        nickname: c.nickname,
        user: presentPublicUser(c.contactUser, userId, true),
      }));

    res.json({
      success: true,
      data: {
        users: users.map((u) => presentPublicUser(u, userId, contactSet.has(u.id))),
        contacts: filteredContacts,
        groups: groups.map((g) => ({
          id: g.id,
          name: g.name,
          description: g.description,
          avatarUrl: g.avatarUrl,
          memberCount: g._count.roles,
          conversationId: g.conversation?.id || null,
        })),
        conversations: myConversations.map((cm) => ({
          id: cm.conversation.id,
          type: cm.conversation.type,
          title:
            cm.conversation.type === 'GROUP'
              ? cm.conversation.group?.name || 'Guruh'
              : cm.conversation.members[0]?.user.profile?.fullName ||
                cm.conversation.members[0]?.user.username ||
                'Suhbat',
          avatarUrl:
            cm.conversation.type === 'GROUP'
              ? cm.conversation.group?.avatarUrl ?? null
              : cm.conversation.members[0]?.user.profile?.avatarUrl ?? null,
        })),
        messages: messages.map((m) => ({
          id: m.id,
          conversationId: m.conversationId,
          conversationTitle:
            m.conversation.type === 'GROUP'
              ? m.conversation.group?.name || 'Guruh'
              : m.conversation.members[0]?.user.profile?.fullName ||
                m.conversation.members[0]?.user.username ||
                'Shaxsiy chat',
          senderName: m.sender.profile?.fullName || m.sender.username,
          content: m.content,
          createdAt: m.createdAt,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
