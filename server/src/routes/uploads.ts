import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { processAndSaveUpload, uploadMiddleware } from '../middleware/upload.js';
import { AppError } from '../utils/errors.js';

const router = Router();

router.use(requireAuth);

router.post('/', uploadMiddleware, async (req, res, next) => {
  try {
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      throw new AppError('Yuklash uchun kamida bitta fayl tanlang', 400, 'NO_FILES');
    }

    const isVoiceNote = req.body?.isVoiceNote === 'true';
    const durationSec = req.body?.durationSec ? Number(req.body.durationSec) : null;
    let waveform: number[] = [];
    if (typeof req.body?.waveform === 'string') {
      try {
        const parsed = JSON.parse(req.body.waveform);
        if (Array.isArray(parsed)) {
          waveform = parsed
            .slice(0, 100)
            .map((n) => Math.min(100, Math.max(0, Math.round(Number(n) || 0))));
        }
      } catch {
        waveform = [];
      }
    }

    const savedFiles = await Promise.all(
      files.map(async (f) => {
        const saved = await processAndSaveUpload(f, isVoiceNote);
        return {
          ...saved,
          durationSec:
            saved.category === 'VOICE' || saved.category === 'AUDIO' || saved.category === 'VIDEO'
              ? durationSec
              : null,
          waveform: saved.category === 'VOICE' ? waveform : [],
        };
      })
    );

    res.status(201).json({
      success: true,
      data: savedFiles,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
