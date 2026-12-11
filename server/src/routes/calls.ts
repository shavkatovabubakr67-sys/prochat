import { Router } from 'express';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

router.get('/ice-servers', async (_req, res) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: env.stunUrls },
  ];

  if (env.turnUrls.length > 0 && env.turnUsername && env.turnCredential) {
    iceServers.push({
      urls: env.turnUrls,
      username: env.turnUsername,
      credential: env.turnCredential,
    });
  }

  res.json({
    success: true,
    data: {
      iceServers,
      voiceArchitecture: env.voiceArchitecture,
      sfuConfigured: env.voiceArchitecture !== 'mesh' && Boolean(env.livekitUrl),
    },
  });
});

router.get('/history', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const calls = await prisma.call.findMany({
      where: {
        OR: [{ callerId: userId }, { calleeId: userId }],
      },
      orderBy: { startedAt: 'desc' },
      take: 40,
      include: {
        caller: { select: { id: true, username: true, profile: { select: { fullName: true, avatarUrl: true } } } },
        callee: { select: { id: true, username: true, profile: { select: { fullName: true, avatarUrl: true } } } },
        group: { select: { id: true, name: true, avatarUrl: true } },
      },
    });

    res.json({ success: true, data: calls });
  } catch (err) {
    next(err);
  }
});

export default router;
