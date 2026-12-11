import path from 'node:path';

export interface VerifiedFileInfo {
  safeExt: string;
  detectedMime: string;
  category: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'VOICE' | 'FILE';
}

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.mp4',
  '.webm',
  '.mov',
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.pdf',
  '.txt',
  '.csv',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.zip',
]);

function startsWithBytes(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (buf[offset + i] !== bytes[i]) return false;
  }
  return true;
}

function detectMagicMime(buf: Buffer, declaredMime: string, ext: string): string | null {
  if (startsWithBytes(buf, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWithBytes(buf, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (
    startsWithBytes(buf, [0x52, 0x49, 0x46, 0x46]) &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (
    startsWithBytes(buf, [0x52, 0x49, 0x46, 0x46]) &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'audio/wav';
  }
  if (startsWithBytes(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  if (startsWithBytes(buf, [0x4f, 0x67, 0x67, 0x53])) return 'audio/ogg';
  if (startsWithBytes(buf, [0x1a, 0x45, 0xdf, 0xa3])) {
    return declaredMime.startsWith('audio/') ? 'audio/webm' : 'video/webm';
  }
  if (startsWithBytes(buf, [0x49, 0x44, 0x33]) || startsWithBytes(buf, [0xff, 0xfb]) || startsWithBytes(buf, [0xff, 0xf3])) {
    return 'audio/mpeg';
  }
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    if (ext === '.m4a' || declaredMime.startsWith('audio/')) return 'audio/mp4';
    return 'video/mp4';
  }
  if (startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04])) {
    if (ext === '.docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (ext === '.xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (ext === '.pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    return 'application/zip';
  }
  if (startsWithBytes(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return declaredMime || 'application/msword';
  }
  if (ext === '.txt' || ext === '.csv') {
    const sample = buf.subarray(0, 512);
    const hasNull = sample.includes(0x00);
    if (!hasNull) return ext === '.csv' ? 'text/csv' : 'text/plain';
  }
  return null;
}

export function verifyUploadedFile(
  buffer: Buffer,
  originalName: string,
  declaredMime: string,
  isVoiceNote = false
): VerifiedFileInfo | null {
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return null;
  }

  // SVG and HTML are explicitly excluded to prevent stored XSS
  if (declaredMime.includes('svg') || declaredMime.includes('html') || declaredMime.includes('javascript')) {
    return null;
  }

  const detectedMime = detectMagicMime(buffer, declaredMime, ext);
  if (!detectedMime) {
    return null;
  }

  if (isVoiceNote && (detectedMime.startsWith('audio/') || detectedMime === 'video/webm')) {
    return {
      safeExt: ext,
      detectedMime: detectedMime === 'video/webm' ? 'audio/webm' : detectedMime,
      category: 'VOICE',
    };
  }

  if (detectedMime.startsWith('image/')) {
    return { safeExt: ext, detectedMime, category: 'IMAGE' };
  }
  if (detectedMime.startsWith('video/')) {
    return { safeExt: ext, detectedMime, category: 'VIDEO' };
  }
  if (detectedMime.startsWith('audio/')) {
    return { safeExt: ext, detectedMime, category: 'AUDIO' };
  }

  return { safeExt: ext, detectedMime, category: 'FILE' };
}
