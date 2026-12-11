import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { pushRealtimeEvent, registerRealtimeStream } from '../notifications/realtimeStream.js';

const router = Router();

router.use(requireAuth);

router.get('/stream', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    registerRealtimeStream(userId, req, res);

    // If there is an active ringing call from the last 45s, deliver it immediately
    const activeRinging = await prisma.call.findFirst({
      where: {
        calleeId: userId,
        status: 'RINGING',
        startedAt: { gte: new Date(Date.now() - 45_000) },
      },
      orderBy: { startedAt: 'desc' },
      include: {
        caller: {
          select: {
            id: true,
            username: true,
            profile: { select: { fullName: true } },
          },
        },
      },
    });

    if (activeRinging) {
      pushRealtimeEvent(userId, 'call', {
        callId: activeRinging.id,
        type: activeRinging.type,
        conversationId: activeRinging.conversationId,
        callerId: activeRinging.callerId,
        callerName: activeRinging.caller.profile?.fullName || activeRinging.caller.username,
        callerUsername: activeRinging.caller.username,
      });
    }
  } catch (err) {
    next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const [items, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.notification.count({
        where: { userId: req.user!.id, isRead: false },
      }),
    ]);

    res.json({
      success: true,
      data: { items, unreadCount },
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/read', async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.user!.id },
      data: { isRead: true },
    });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.post('/read-all', async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.user!.id, isRead: false },
      data: { isRead: true },
    });
    res.json({ success: true, message: 'Barcha bildirishnomalar o‘qildi deb belgilandi' });
  } catch (err) {
    next(err);
  }
});

export default router;
