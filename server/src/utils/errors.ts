import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, statusCode = 400, code = 'BAD_REQUEST', details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      code: err.code,
      message: err.message,
      details: err.details,
    });
    return;
  }

  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: firstIssue?.message || 'Kiritilgan ma’lumotlar noto‘g‘ri',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: string }).code;
    if (code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        success: false,
        code: 'FILE_TOO_LARGE',
        message: 'Yuklanayotgan fayl hajmi ruxsat etilgan chegaradan oshib ketdi',
      });
      return;
    }
    if (code === 'P2002') {
      res.status(409).json({
        success: false,
        code: 'CONFLICT',
        message: 'Bunday ma’lumot tizimda allaqachon mavjud',
      });
      return;
    }
    if (code === 'P2025') {
      res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'So‘ralgan ma’lumot topilmadi',
      });
      return;
    }
  }

  console.error('[PROCHAT Server Error]:', err);
  res.status(500).json({
    success: false,
    code: 'INTERNAL_ERROR',
    message: 'Serverda kutilmagan xatolik yuz berdi. Birozdan so‘ng qayta urinib ko‘ring',
  });
}
