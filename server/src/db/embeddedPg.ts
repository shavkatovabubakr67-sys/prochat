import EmbeddedPostgres from 'embedded-postgres';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..', '..');

let pgInstance: EmbeddedPostgres | null = null;

function isPortOpen(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(500);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      resolve(false);
    });
    socket.connect(port, host);
  });
}

export async function ensureDatabaseReady(): Promise<void> {
  if (!env.useEmbeddedPg) {
    return;
  }

  const alreadyListening = await isPortOpen(env.embeddedPgPort);
  if (alreadyListening) {
    return;
  }

  const needsInit = !fs.existsSync(path.join(env.pgDataDir, 'PG_VERSION'));
  pgInstance = new EmbeddedPostgres({
    databaseDir: env.pgDataDir,
    user: env.embeddedPgUser,
    password: env.embeddedPgPassword,
    port: env.embeddedPgPort,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
    onError: (err) => console.error('[EmbeddedPG]:', err),
  });

  if (needsInit) {
    await pgInstance.initialise();
  }
  await pgInstance.start();

  if (needsInit) {
    try {
      await pgInstance.createDatabase(env.embeddedPgDb);
    } catch {
      // Database may already exist
    }
  }

  // Sync schema automatically when embedded DB starts freshly
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  execSync(`${npxCmd} prisma db push --skip-generate`, {
    cwd: serverRoot,
    env: { ...process.env, DATABASE_URL: env.databaseUrl },
    stdio: 'pipe',
  });
}

export async function stopEmbeddedDatabase(): Promise<void> {
  if (pgInstance) {
    const inst = pgInstance;
    pgInstance = null;
    await Promise.race([
      inst.stop().catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
}
