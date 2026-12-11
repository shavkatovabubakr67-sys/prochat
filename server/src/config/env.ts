import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..', '..');
const repoRoot = path.resolve(serverRoot, '..');

dotenv.config({ path: path.join(repoRoot, '.env') });
dotenv.config({ path: path.join(serverRoot, '.env') });

function resolveSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) {
    return process.env.SESSION_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Production muhitida kamida 32 belgili SESSION_SECRET majburiy.');
  }
  const secretFile = path.join(serverRoot, '.dev-session-secret');
  if (fs.existsSync(secretFile)) {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 4000),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  allowTunnelCors: process.env.ALLOW_TUNNEL_CORS === 'true',
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://prochat:prochat_secret@127.0.0.1:5433/prochat?schema=public',
  useEmbeddedPg: process.env.USE_EMBEDDED_PG === 'true',
  embeddedPgPort: Number(process.env.EMBEDDED_PG_PORT || 5433),
  embeddedPgUser: process.env.EMBEDDED_PG_USER || 'prochat',
  embeddedPgPassword: process.env.EMBEDDED_PG_PASSWORD || 'prochat_secret',
  embeddedPgDb: process.env.EMBEDDED_PG_DB || 'prochat',
  sessionSecret: resolveSessionSecret(),
  cookieName: process.env.COOKIE_NAME || 'prochat_sid',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS || 30),
  redisUrl: process.env.REDIS_URL || '',
  stunUrls: (
    process.env.STUN_URLS ||
    'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302,stun:stun.cloudflare.com:3478'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  turnUrls: (process.env.TURN_URLS || process.env.TURN_URL || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  turnUsername: process.env.TURN_USERNAME || '',
  turnCredential: process.env.TURN_CREDENTIAL || '',
  voiceArchitecture: (process.env.VOICE_ARCHITECTURE || 'mesh') as 'mesh' | 'livekit' | 'mediasoup',
  livekitUrl: process.env.LIVEKIT_URL || '',
  livekitApiKey: process.env.LIVEKIT_API_KEY || '',
  livekitApiSecret: process.env.LIVEKIT_API_SECRET || '',
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 25),
  uploadDir: path.resolve(serverRoot, process.env.UPLOAD_DIR || './uploads'),
  pgDataDir: path.resolve(serverRoot, process.env.PG_DATA_DIR || '.pgdata'),
};

export function isOriginAllowed(origin?: string): boolean {
  if (!origin) return true;
  if (env.corsOrigins.includes(origin)) return true;
  if (
    process.env.RAILWAY_PUBLIC_DOMAIN &&
    origin === `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`
  ) {
    return true;
  }
  if (env.allowTunnelCors && /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(origin)) {
    return true;
  }
  return false;
}

if (!fs.existsSync(env.uploadDir)) {
  fs.mkdirSync(env.uploadDir, { recursive: true });
}
