import type { Request, Response } from 'express';

const clientsByUser = new Map<string, Set<Response>>();

/**
 * Registers a persistent Server-Sent Events stream for an authenticated user
 * so mobile clients receive messages and incoming calls even while backgrounded.
 */
export function registerRealtimeStream(userId: string, req: Request, res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  req.setTimeout(0);
  res.flushHeaders?.();

  let streams = clientsByUser.get(userId);
  if (!streams) {
    streams = new Set();
    clientsByUser.set(userId, streams);
  }
  streams.add(res);

  res.write(': connected\n\n');

  const keepalive = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      cleanup();
    }
  }, 20_000);

  const cleanup = () => {
    clearInterval(keepalive);
    const set = clientsByUser.get(userId);
    if (set) {
      set.delete(res);
      if (set.size === 0) {
        clientsByUser.delete(userId);
      }
    }
  };

  req.on('close', cleanup);
  res.on('error', cleanup);
}

/**
 * Sends a named SSE event payload to all active background notification streams for a user.
 */
export function pushRealtimeEvent(userId: string, eventName: string, payload: unknown): void {
  const streams = clientsByUser.get(userId);
  if (!streams || streams.size === 0) return;

  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of Array.from(streams)) {
    try {
      res.write(serialized);
    } catch {
      streams.delete(res);
    }
  }
  if (streams.size === 0) {
    clientsByUser.delete(userId);
  }
}
