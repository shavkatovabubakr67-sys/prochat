import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { env, isOriginAllowed } from './config/env.js';
import { AppError, errorHandler } from './utils/errors.js';
import { requireAuth } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import ownerRoutes from './routes/owner.js';
import userRoutes from './routes/users.js';
import contactRoutes from './routes/contacts.js';
import conversationRoutes from './routes/conversations.js';
import groupRoutes from './routes/groups.js';
import uploadRoutes from './routes/uploads.js';
import notificationRoutes from './routes/notifications.js';
import searchRoutes from './routes/search.js';
import callRoutes from './routes/calls.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          mediaSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:', 'https:', 'http:'],
        },
      },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) callback(null, true);
        else callback(new AppError('CORS ruxsat etilmagan', 403, 'CORS_FORBIDDEN'));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      code: 'RATE_LIMIT',
      message: 'So‘rovlar soni juda ko‘p. Biroz kuting',
    },
  });

  // CSRF / Origin check on state-changing API requests
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const origin = req.get('origin');
      if (origin && !isOriginAllowed(origin)) {
        const reqHost = req.get('host');
        try {
          if (new URL(origin).host !== reqHost) {
            res.status(403).json({
              success: false,
              code: 'CSRF_ORIGIN_BLOCKED',
              message: 'Xavfsizlik tekshiruvi: ruxsat etilmagan manbadan so‘rov',
            });
            return;
          }
        } catch {
          res.status(403).json({
            success: false,
            code: 'CSRF_ORIGIN_BLOCKED',
            message: 'Xavfsizlik tekshiruvi: noto‘g‘ri manba',
          });
          return;
        }
      }
    }
    next();
  });

  app.use('/api', apiLimiter);

  // Serve uploaded media only to authenticated members with strict MIME/download headers
  app.use(
    '/uploads',
    requireAuth,
    express.static(env.uploadDir, {
      setHeaders: (res, filePath) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        const ext = path.extname(filePath).toLowerCase();
        const inlineSafe = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.mp4', '.webm', '.mp3', '.wav', '.ogg', '.m4a', '.pdf'];
        if (!inlineSafe.includes(ext)) {
          res.setHeader('Content-Disposition', 'attachment');
        }
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({ success: true, status: 'ok', service: 'PROCHAT API' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/owner', ownerRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/contacts', contactRoutes);
  app.use('/api/conversations', conversationRoutes);
  app.use('/api/groups', groupRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/search', searchRoutes);
  app.use('/api/calls', callRoutes);

  // Serve built client in production (resolve relative to server root, independent of UPLOAD_DIR)
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(__dirname, '..', '..', 'client', 'dist');
  if (env.isProd && fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);

  return app;
}
