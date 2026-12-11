import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import { env, isOriginAllowed } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { resolveSessionFromToken, type AuthenticatedUser } from '../middleware/auth.js';
import { pushRealtimeEvent } from '../notifications/realtimeStream.js';

export interface VoiceParticipant {
  userId: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
  isMuted: boolean;
  isSpeaking: boolean;
  socketId: string;
  joinedAt: string;
}

let ioInstance: Server | null = null;
const userSocketCounts = new Map<string, Set<string>>();
const voiceRooms = new Map<string, Map<string, VoiceParticipant>>();

export function getIO(): Server | null {
  return ioInstance;
}

export function getVoiceRoomParticipants(groupId: string): VoiceParticipant[] {
  const room = voiceRooms.get(groupId);
  if (!room) return [];
  return Array.from(room.values());
}

function parseCookies(rawHeader?: string): Record<string, string> {
  if (!rawHeader) return {};
  const result: Record<string, string> = {};
  for (const part of rawHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

export async function initSocketServer(httpServer: HttpServer): Promise<Server> {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) callback(null, true);
        else callback(new Error('CORS ruxsat etilmagan'));
      },
      credentials: true,
    },
    pingTimeout: 25000,
    pingInterval: 10000,
  });

  if (env.redisUrl) {
    try {
      const pubClient = createClient({ url: env.redisUrl });
      const subClient = pubClient.duplicate();
      await Promise.all([pubClient.connect(), subClient.connect()]);
      io.adapter(createAdapter(pubClient, subClient));
      console.log('[PROCHAT] Socket.IO Redis adapter ulandi');
    } catch (err) {
      console.warn('[PROCHAT] Redis adapter ulanmadi, standart xotira rejimi ishlatiladi:', err);
    }
  }

  io.use(async (socket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const rawToken = cookies[env.cookieName];
      if (!rawToken) {
        next(new Error('UNAUTHORIZED'));
        return;
      }
      const resolved = await resolveSessionFromToken(rawToken);
      if (!resolved) {
        next(new Error('SESSION_EXPIRED'));
        return;
      }
      socket.data.user = resolved.user;
      socket.data.sessionId = resolved.sessionId;
      next();
    } catch (err) {
      next(err instanceof Error ? err : new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', async (socket: Socket) => {
    const user = socket.data.user as AuthenticatedUser;
    const userId = user.id;

    // Per-socket sliding-window rate limiter to mitigate signaling/event flooding
    let eventCount = 0;
    let windowStart = Date.now();
    const allowSocketEvent = (): boolean => {
      const now = Date.now();
      if (now - windowStart > 10_000) {
        windowStart = now;
        eventCount = 0;
      }
      eventCount += 1;
      return eventCount <= 80;
    };

    socket.join(`user:${userId}`);

    let sockets = userSocketCounts.get(userId);
    if (!sockets) {
      sockets = new Set();
      userSocketCounts.set(userId, sockets);
    }
    const wasOffline = sockets.size === 0;
    sockets.add(socket.id);

    if (wasOffline) {
      await prisma.user
        .update({
          where: { id: userId },
          data: { isOnline: true, lastSeenAt: new Date() },
        })
        .catch(() => {});
      io.emit('presence:update', { userId, isOnline: true, lastSeenAt: new Date().toISOString() });
    }

    // Mark undelivered messages to this user as delivered
    const memberships = await prisma.conversationMember.findMany({
      where: { userId },
      select: { conversationId: true },
    });
    const convIds = memberships.map((m) => m.conversationId);
    if (convIds.length > 0) {
      const undelivered = await prisma.message.findMany({
        where: {
          conversationId: { in: convIds },
          senderId: { not: userId },
          isDeleted: false,
          NOT: { deliveredToIds: { has: userId } },
        },
        select: { id: true, conversationId: true, senderId: true },
        take: 100,
      });

      if (undelivered.length > 0) {
        await prisma.$transaction(
          undelivered.map((m) =>
            prisma.message.update({
              where: { id: m.id },
              data: { deliveredToIds: { push: userId } },
            })
          )
        );
        for (const m of undelivered) {
          io.to(`user:${m.senderId}`).emit('message:delivered', {
            conversationId: m.conversationId,
            messageId: m.id,
            userId,
          });
        }
      }
    }

    // Re-deliver any currently ringing incoming call (e.g. user tapped notification while app was closed)
    const pendingRingingCall = await prisma.call.findFirst({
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
            profile: { select: { fullName: true, avatarUrl: true } },
          },
        },
      },
    });
    if (pendingRingingCall) {
      socket.emit('call:incoming', {
        callId: pendingRingingCall.id,
        conversationId: pendingRingingCall.conversationId,
        type: pendingRingingCall.type,
        caller: {
          id: pendingRingingCall.caller.id,
          username: pendingRingingCall.caller.username,
          fullName:
            pendingRingingCall.caller.profile?.fullName || pendingRingingCall.caller.username,
          avatarUrl: pendingRingingCall.caller.profile?.avatarUrl ?? null,
        },
      });
    }

    // Typing indicators
    socket.on('typing:start', async (payload: { conversationId?: string }) => {
      if (!payload?.conversationId) return;
      const members = await prisma.conversationMember.findMany({
        where: { conversationId: payload.conversationId },
        select: { userId: true },
      });
      if (!members.some((m) => m.userId === userId)) return;

      for (const m of members) {
        if (m.userId !== userId) {
          io.to(`user:${m.userId}`).emit('typing:update', {
            conversationId: payload.conversationId,
            userId,
            fullName: user.profile?.fullName || user.username,
            isTyping: true,
          });
        }
      }
    });

    socket.on('typing:stop', async (payload: { conversationId?: string }) => {
      if (!payload?.conversationId) return;
      const members = await prisma.conversationMember.findMany({
        where: { conversationId: payload.conversationId },
        select: { userId: true },
      });
      if (!members.some((m) => m.userId === userId)) return;

      for (const m of members) {
        if (m.userId !== userId) {
          io.to(`user:${m.userId}`).emit('typing:update', {
            conversationId: payload.conversationId,
            userId,
            fullName: user.profile?.fullName || user.username,
            isTyping: false,
          });
        }
      }
    });

    // 1:1 WebRTC Call Signaling
    socket.on(
      'call:initiate',
      async (
        payload: { targetUserId: string; conversationId?: string; type: 'AUDIO' | 'VIDEO' },
        ack?: (res: any) => void
      ) => {
        try {
          const sysSettings = await prisma.systemSetting.findUnique({ where: { id: 'singleton' } });
          if (sysSettings && !sysSettings.allowCalls) {
            ack?.({ ok: false, message: 'Qo‘ng‘iroqlar administrator tomonidan o‘chirilgan' });
            return;
          }

          const target = await prisma.user.findUnique({
            where: { id: payload.targetUserId },
            include: { settings: true },
          });
          if (!target || target.isBlocked) {
            ack?.({ ok: false, message: 'Foydalanuvchi topilmadi' });
            return;
          }

          if (target.settings?.callPermission === 'NOBODY') {
            ack?.({ ok: false, message: 'Ushbu foydalanuvchi qo‘ng‘iroqlarni cheklagan' });
            return;
          }
          if (target.settings?.callPermission === 'CONTACTS') {
            const isContact = await prisma.contact.findUnique({
              where: {
                ownerId_contactUserId: { ownerId: target.id, contactUserId: userId },
              },
            });
            if (!isContact) {
              ack?.({ ok: false, message: 'Foydalanuvchi faqat kontaktlardan qo‘ng‘iroq qabul qiladi' });
              return;
            }
          }

          const call = await prisma.call.create({
            data: {
              callerId: userId,
              calleeId: target.id,
              conversationId: payload.conversationId || null,
              type: payload.type === 'VIDEO' ? 'VIDEO' : 'AUDIO',
              status: 'RINGING',
            },
          });

          const notif = await prisma.notification.create({
            data: {
              userId: target.id,
              type: 'CALL',
              title: payload.type === 'VIDEO' ? 'Kiruvchi video qo‘ng‘iroq' : 'Kiruvchi audio qo‘ng‘iroq',
              body: `${user.profile?.fullName || user.username} sizga qo‘ng‘iroq qilmoqda`,
              metadata: { callId: call.id, callerId: userId },
            },
          });

          io.to(`user:${target.id}`).emit('notification:new', notif);
          io.to(`user:${target.id}`).emit('call:incoming', {
            callId: call.id,
            conversationId: payload.conversationId || null,
            type: call.type,
            caller: {
              id: userId,
              username: user.username,
              fullName: user.profile?.fullName || user.username,
              avatarUrl: user.profile?.avatarUrl ?? null,
            },
          });

          if (target.settings?.notificationsEnabled !== false) {
            pushRealtimeEvent(target.id, 'call', {
              callId: call.id,
              type: call.type,
              conversationId: payload.conversationId || null,
              callerId: userId,
              callerName: user.profile?.fullName || user.username,
              callerUsername: user.username,
            });
          }

          ack?.({ ok: true, callId: call.id });
        } catch {
          ack?.({ ok: false, message: 'Qo‘ng‘iroqni boshlashda xatolik yuz berdi' });
        }
      }
    );

    socket.on('call:accept', async (payload: { callId: string }) => {
      const call = await prisma.call.findUnique({ where: { id: payload.callId } });
      if (!call || call.calleeId !== userId) return;

      await prisma.call.update({
        where: { id: call.id },
        data: { status: 'ACTIVE', answeredAt: new Date() },
      });

      pushRealtimeEvent(userId, 'call_stop', { callId: call.id });
      io.to(`user:${call.callerId}`).emit('call:accepted', {
        callId: call.id,
        byUserId: userId,
      });
    });

    socket.on('call:reject', async (payload: { callId: string }) => {
      const call = await prisma.call.findUnique({ where: { id: payload.callId } });
      if (!call || (call.calleeId !== userId && call.callerId !== userId)) return;

      await prisma.call.update({
        where: { id: call.id },
        data: { status: 'REJECTED', endedAt: new Date() },
      });

      if (call.calleeId) {
        pushRealtimeEvent(call.calleeId, 'call_stop', { callId: call.id });
      }
      const otherId = call.callerId === userId ? call.calleeId : call.callerId;
      if (otherId) {
        io.to(`user:${otherId}`).emit('call:rejected', { callId: call.id });
      }
    });

    socket.on('call:end', async (payload: { callId: string }) => {
      const call = await prisma.call.findUnique({ where: { id: payload.callId } });
      if (!call || (call.calleeId !== userId && call.callerId !== userId)) return;

      const endedAt = new Date();
      const durationSec = call.answeredAt
        ? Math.max(0, Math.round((endedAt.getTime() - call.answeredAt.getTime()) / 1000))
        : 0;
      const status = call.answeredAt ? 'ENDED' : 'MISSED';

      await prisma.call.update({
        where: { id: call.id },
        data: { status, endedAt, durationSec },
      });

      if (call.calleeId) {
        pushRealtimeEvent(call.calleeId, 'call_stop', { callId: call.id });
      }
      const otherId = call.callerId === userId ? call.calleeId : call.callerId;
      if (otherId) {
        io.to(`user:${otherId}`).emit('call:ended', { callId: call.id, durationSec });
      }
    });

    socket.on(
      'call:signal',
      async (payload: { callId: string; targetUserId: string; signal: unknown }) => {
        if (!allowSocketEvent() || !payload?.callId || !payload?.targetUserId) return;
        const serializedSize = JSON.stringify(payload.signal || '').length;
        if (serializedSize > 32768) return;

        const call = await prisma.call.findUnique({ where: { id: payload.callId } });
        if (!call) return;
        const isParticipant =
          (call.callerId === userId && call.calleeId === payload.targetUserId) ||
          (call.calleeId === userId && call.callerId === payload.targetUserId);
        if (!isParticipant) return;

        io.to(`user:${payload.targetUserId}`).emit('call:signal', {
          callId: payload.callId,
          fromUserId: userId,
          signal: payload.signal,
        });
      }
    );

    socket.on(
      'call:media-state',
      async (payload: { callId: string; targetUserId: string; audioEnabled: boolean; videoEnabled: boolean }) => {
        if (!allowSocketEvent() || !payload?.callId || !payload?.targetUserId) return;
        const call = await prisma.call.findUnique({ where: { id: payload.callId } });
        if (!call) return;
        const isParticipant =
          (call.callerId === userId && call.calleeId === payload.targetUserId) ||
          (call.calleeId === userId && call.callerId === payload.targetUserId);
        if (!isParticipant) return;

        io.to(`user:${payload.targetUserId}`).emit('call:media-state', {
          callId: payload.callId,
          fromUserId: userId,
          audioEnabled: Boolean(payload.audioEnabled),
          videoEnabled: Boolean(payload.videoEnabled),
        });
      }
    );

    // Group Voice Room Signaling
    const leaveAllVoiceRooms = async () => {
      for (const [groupId, participants] of voiceRooms.entries()) {
        const existing = participants.get(userId);
        if (existing && existing.socketId === socket.id) {
          participants.delete(userId);
          socket.leave(`voice:${groupId}`);
          io.to(`voice:${groupId}`).emit('voice:user-left', { groupId, userId });
          await broadcastGroupVoiceState(io, groupId);
        }
      }
    };

    socket.on('voice:join', async (payload: { groupId: string }, ack?: (res: any) => void) => {
      try {
        const groupId = payload?.groupId;
        if (!groupId) return;

        const role = await prisma.groupRole.findUnique({
          where: { groupId_userId: { groupId, userId } },
        });
        if (!role) {
          ack?.({ ok: false, message: 'Siz ushbu guruh a’zosi emassiz' });
          return;
        }

        await leaveAllVoiceRooms();

        let room = voiceRooms.get(groupId);
        if (!room) {
          room = new Map();
          voiceRooms.set(groupId, room);
        }

        const participant: VoiceParticipant = {
          userId,
          username: user.username,
          fullName: user.profile?.fullName || user.username,
          avatarUrl: user.profile?.avatarUrl ?? null,
          isMuted: false,
          isSpeaking: false,
          socketId: socket.id,
          joinedAt: new Date().toISOString(),
        };

        const existingParticipants = Array.from(room.values());
        room.set(userId, participant);
        socket.join(`voice:${groupId}`);

        socket.to(`voice:${groupId}`).emit('voice:user-joined', {
          groupId,
          participant,
        });

        await broadcastGroupVoiceState(io, groupId);

        ack?.({
          ok: true,
          participants: existingParticipants,
        });
      } catch {
        ack?.({ ok: false, message: 'Ovozli xonaga kirishda xatolik' });
      }
    });

    socket.on('voice:leave', async () => {
      await leaveAllVoiceRooms();
    });

    socket.on(
      'voice:signal',
      (payload: { groupId: string; targetUserId: string; signal: unknown }) => {
        const room = voiceRooms.get(payload.groupId);
        if (!room || !room.has(userId)) return;
        const target = room.get(payload.targetUserId);
        if (!target) return;

        io.to(target.socketId).emit('voice:signal', {
          groupId: payload.groupId,
          fromUserId: userId,
          signal: payload.signal,
        });
      }
    );

    socket.on('voice:speaking', (payload: { groupId: string; isSpeaking: boolean }) => {
      const room = voiceRooms.get(payload.groupId);
      const participant = room?.get(userId);
      if (!participant) return;
      participant.isSpeaking = Boolean(payload.isSpeaking);
      io.to(`voice:${payload.groupId}`).emit('voice:speaking', {
        groupId: payload.groupId,
        userId,
        isSpeaking: participant.isSpeaking,
      });
    });

    socket.on('voice:mute-self', (payload: { groupId: string; isMuted: boolean }) => {
      const room = voiceRooms.get(payload.groupId);
      const participant = room?.get(userId);
      if (!participant) return;
      participant.isMuted = Boolean(payload.isMuted);
      if (participant.isMuted) participant.isSpeaking = false;
      io.to(`voice:${payload.groupId}`).emit('voice:participant-updated', {
        groupId: payload.groupId,
        userId,
        isMuted: participant.isMuted,
        isSpeaking: participant.isSpeaking,
      });
    });

    socket.on(
      'voice:moderate',
      async (payload: { groupId: string; targetUserId: string; action: 'mute' | 'kick' }) => {
        const actorRole = await prisma.groupRole.findUnique({
          where: { groupId_userId: { groupId: payload.groupId, userId } },
        });
        const canModerate =
          user.role === 'OWNER' ||
          actorRole?.role === 'OWNER' ||
          actorRole?.role === 'ADMIN' ||
          Boolean(actorRole?.canManageVoice);

        if (!canModerate) return;

        const room = voiceRooms.get(payload.groupId);
        const target = room?.get(payload.targetUserId);
        if (!target) return;

        if (payload.action === 'mute') {
          target.isMuted = true;
          target.isSpeaking = false;
          io.to(target.socketId).emit('voice:force-muted', { groupId: payload.groupId });
          io.to(`voice:${payload.groupId}`).emit('voice:participant-updated', {
            groupId: payload.groupId,
            userId: target.userId,
            isMuted: true,
            isSpeaking: false,
          });
        } else if (payload.action === 'kick') {
          room?.delete(target.userId);
          io.to(target.socketId).emit('voice:kicked', { groupId: payload.groupId });
          io.sockets.sockets.get(target.socketId)?.leave(`voice:${payload.groupId}`);
          io.to(`voice:${payload.groupId}`).emit('voice:user-left', {
            groupId: payload.groupId,
            userId: target.userId,
          });
          await broadcastGroupVoiceState(io, payload.groupId);
        }
      }
    );

    socket.on('disconnect', async () => {
      await leaveAllVoiceRooms();

      const set = userSocketCounts.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          userSocketCounts.delete(userId);
          const now = new Date();
          await prisma.user
            .update({
              where: { id: userId },
              data: { isOnline: false, lastSeenAt: now },
            })
            .catch(() => {});
          io.emit('presence:update', {
            userId,
            isOnline: false,
            lastSeenAt: now.toISOString(),
          });
        }
      }
    });
  });

  ioInstance = io;
  return io;
}

async function broadcastGroupVoiceState(io: Server, groupId: string): Promise<void> {
  const members = await prisma.groupRole.findMany({
    where: { groupId },
    select: { userId: true },
  });
  const participants = getVoiceRoomParticipants(groupId);
  for (const m of members) {
    io.to(`user:${m.userId}`).emit('voice:room-updated', {
      groupId,
      participants,
    });
  }
}
