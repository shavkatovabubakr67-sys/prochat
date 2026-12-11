import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { AppError } from '../utils/errors.js';
import { verifyUploadedFile, type VerifiedFileInfo } from '../utils/fileValidation.js';

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 200 * 1024 * 1024, // hard ceiling; enforced dynamically per SystemSetting below
    files: 10,
  },
});

export const uploadMiddleware = memoryUpload.array('files', 10);
export const singleUploadMiddleware = memoryUpload.single('file');

export interface SavedUpload {
  fileName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  category: VerifiedFileInfo['category'];
}

export async function processAndSaveUpload(
  file: Express.Multer.File,
  isVoiceNote = false
): Promise<SavedUpload> {
  const settings = await prisma.systemSetting.findUnique({ where: { id: 'singleton' } });
  const maxMb = settings?.maxUploadSizeMb ?? env.maxUploadMb;
  const maxBytes = maxMb * 1024 * 1024;

  if (file.size > maxBytes) {
    throw new AppError(
      `Fayl hajmi ${maxMb} MB dan oshmasligi kerak`,
      413,
      'FILE_TOO_LARGE'
    );
  }

  const cleanOriginalName = path.basename(file.originalname || 'file');
  const verified = verifyUploadedFile(file.buffer, cleanOriginalName, file.mimetype, isVoiceNote);
  if (!verified) {
    throw new AppError(
      'Ushbu fayl turi xavfsizlik sababli qabul qilinmaydi',
      400,
      'UNSUPPORTED_FILE_TYPE'
    );
  }

  const storedName = `${crypto.randomUUID()}${verified.safeExt}`;
  const targetPath = path.join(env.uploadDir, storedName);
  await fs.writeFile(targetPath, file.buffer);

  return {
    fileName: cleanOriginalName,
    storedName,
    mimeType: verified.detectedMime,
    sizeBytes: file.size,
    url: `/uploads/${storedName}`,
    category: verified.category,
  };
}
