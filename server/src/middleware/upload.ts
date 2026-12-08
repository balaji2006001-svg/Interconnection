import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import {
  ALLOWED_IMAGE_EXTENSIONS,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_SIZE_BYTES,
  PRIVATE_CHANNEL_UPLOADS_DIR,
  UPLOADS_DIR,
} from '../config/env';

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_CHANNEL_UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXTENSIONS.has(ext) ? ext : '.jpg';
    const uniqueName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`;
    cb(null, uniqueName);
  },
});

export const uploadImage = multer({
  storage,
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mimeOk = ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype.toLowerCase());
    const extOk = ALLOWED_IMAGE_EXTENSIONS.has(ext);

    if (!mimeOk || !extOk) {
      cb(new Error('Invalid image format. Only JPG, JPEG, PNG, and WEBP images are allowed.'));
      return;
    }

    cb(null, true);
  },
});

export function verifyImageMagicBytes(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buffer = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buffer, 0, 12, 0);
    fs.closeSync(fd);

    if (bytesRead < 4) return false;

    // JPEG: FF D8 FF
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    const isPng =
      bytesRead >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a;
    // WEBP: "RIFF" .... "WEBP"
    const isWebp =
      bytesRead >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP';

    return isJpeg || isPng || isWebp;
  } catch {
    return false;
  }
}

export function deleteUploadedFile(imagePath: string | null | undefined): void {
  if (!imagePath) return;
  const filename = path.basename(imagePath);
  const fullPath = path.join(UPLOADS_DIR, filename);
  if (fullPath.startsWith(UPLOADS_DIR) && fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // Ignore cleanup errors
    }
  }
}

const channelStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const channelId = String(req.params.id || '0').replace(/[^0-9]/g, '') || '0';
    const dir = path.join(PRIVATE_CHANNEL_UPLOADS_DIR, channelId);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXTENSIONS.has(ext) ? ext : '.jpg';
    const uniqueName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`;
    cb(null, uniqueName);
  },
});

export const uploadChannelMedia = multer({
  storage: channelStorage,
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mimeOk = ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype.toLowerCase());
    const extOk = ALLOWED_IMAGE_EXTENSIONS.has(ext);

    if (!mimeOk || !extOk) {
      cb(new Error('Invalid image format. Only JPG, JPEG, PNG, and WEBP images are allowed.'));
      return;
    }

    cb(null, true);
  },
});

export function deleteChannelMediaFile(channelId: number, mediaPath: string | null | undefined): void {
  if (!mediaPath) return;
  const filename = path.basename(mediaPath);
  const channelDir = path.join(PRIVATE_CHANNEL_UPLOADS_DIR, String(channelId));
  const fullPath = path.join(channelDir, filename);
  if (fullPath.startsWith(channelDir + path.sep) && fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // Ignore cleanup errors
    }
  }
}
