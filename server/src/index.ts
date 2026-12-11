import http from 'node:http';
import { env } from './config/env.js';
import { prisma } from './db/prisma.js';
import { ensureDatabaseReady, stopEmbeddedDatabase } from './db/embeddedPg.js';
import { createApp } from './app.js';
import { initSocketServer } from './sockets/index.js';

async function bootstrap() {
  await ensureDatabaseReady();

  // Ensure default SystemSetting row exists
  await prisma.systemSetting.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton' },
    update: {},
  });

  // Reset stale online flags after server restart
  await prisma.user.updateMany({
    where: { isOnline: true },
    data: { isOnline: false },
  });

  const app = createApp();
  const httpServer = http.createServer(app);
  await initSocketServer(httpServer);

  httpServer.listen(env.port, '0.0.0.0', () => {
    console.log(`[PROCHAT] Server http://0.0.0.0:${env.port} manzilida ishga tushdi`);
  });

  const shutdown = async () => {
    console.log('[PROCHAT] Server to‘xtatilmoqda...');
    httpServer.close();
    await prisma.$disconnect();
    await stopEmbeddedDatabase();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[PROCHAT] Ishga tushirishda xatolik:', err);
  process.exit(1);
});
