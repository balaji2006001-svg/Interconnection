import path from 'path';

export const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');
export const SERVER_DIR = path.resolve(__dirname, '..', '..');
export const DATABASE_DIR = path.join(ROOT_DIR, 'database');
export const DB_PATH = process.env.DB_PATH || path.join(DATABASE_DIR, 'interconnection.db');
export const UPLOADS_DIR = path.join(SERVER_DIR, 'uploads');
export const PRIVATE_UPLOADS_DIR = path.join(SERVER_DIR, 'private-uploads');
export const PRIVATE_CHANNEL_UPLOADS_DIR = path.join(PRIVATE_UPLOADS_DIR, 'channels');
export const CLIENT_DIST_DIR = path.join(ROOT_DIR, 'client', 'dist');

export const PORT = Number(process.env.PORT) || 3000;
export const HOST = '0.0.0.0';

export const SESSION_COOKIE_NAME = 'interconnection_sid';
export const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
export const ALLOWED_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
