import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

export const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');
export const SERVER_DIR = path.resolve(__dirname, '..', '..');

const rootEnvPath = path.join(ROOT_DIR, '.env');
const serverEnvPath = path.join(SERVER_DIR, '.env');

export let LOADED_ENV_PATH: string | null = null;
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath, override: true });
  LOADED_ENV_PATH = rootEnvPath;
} else if (fs.existsSync(serverEnvPath)) {
  dotenv.config({ path: serverEnvPath, override: true });
  LOADED_ENV_PATH = serverEnvPath;
}

export const SCHEMA_PATH = path.join(ROOT_DIR, 'database', 'schema.sql');
export const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
export const DATABASE_URL_UNPOOLED = (process.env.DATABASE_URL_UNPOOLED || DATABASE_URL).trim();
export const UPLOADS_DIR = path.join(SERVER_DIR, 'uploads');
export const PRIVATE_UPLOADS_DIR = path.join(SERVER_DIR, 'private-uploads');
export const PRIVATE_CHANNEL_UPLOADS_DIR = path.join(PRIVATE_UPLOADS_DIR, 'channels');
export const CLIENT_DIST_DIR = path.join(ROOT_DIR, 'client', 'dist');

export const PORT = Number(process.env.PORT) || 3000;
export const HOST = '0.0.0.0';

const DEFAULT_DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

function normalizeOrigin(origin: string): string {
  return origin.replace(/['"]/g, '').trim().replace(/\/+$/, '');
}

export const CLIENT_URL = normalizeOrigin(process.env.CLIENT_URL || '');

export const ALLOWED_ORIGINS: string[] = Array.from(
  new Set([
    ...DEFAULT_DEV_ORIGINS,
    ...CLIENT_URL.split(',')
      .map(normalizeOrigin)
      .filter(Boolean),
  ])
);

export function isOriginAllowed(origin?: string): boolean {
  if (!origin) return true;
  return ALLOWED_ORIGINS.includes(normalizeOrigin(origin));
}

export const SESSION_COOKIE_NAME = 'interconnection_sid';
export const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const CODE_HASH_SECRET = (process.env.CODE_HASH_SECRET || '').trim();

export const SMTP_HOST = (process.env.SMTP_HOST || '').trim();
export const SMTP_PORT = Number(process.env.SMTP_PORT) || 465;
export const SMTP_SECURE =
  process.env.SMTP_SECURE !== undefined && process.env.SMTP_SECURE.trim() !== ''
    ? process.env.SMTP_SECURE.trim().toLowerCase() === 'true'
    : SMTP_PORT === 465;
export const SMTP_USER = (process.env.SMTP_USER || '').replace(/['"]/g, '').trim();
export const SMTP_PASS = (process.env.SMTP_PASS || '')
  .replace(/['"]/g, '')
  .replace(/\s+/g, '');
export const MAIL_FROM_NAME = (process.env.MAIL_FROM_NAME || '').replace(/['"]/g, '').trim() || 'Meshly';
export const MAIL_FROM_ADDRESS = (process.env.MAIL_FROM_ADDRESS || SMTP_USER)
  .replace(/['"]/g, '')
  .trim();

const PLACEHOLDER_VALUES = new Set([
  'replace-with-a-64-char-random-hex-secret',
  'your-email@gmail.com',
  'your-gmail@gmail.com',
  'your-16-char-app-password',
]);

export function getMissingEmailEnvVars(): string[] {
  const missing: string[] = [];
  const check = (name: string, val: string | undefined) => {
    const trimmed = (val || '').trim();
    if (!trimmed || PLACEHOLDER_VALUES.has(trimmed)) {
      missing.push(name);
    }
  };

  check('CODE_HASH_SECRET', CODE_HASH_SECRET);
  check('SMTP_HOST', SMTP_HOST);
  check('SMTP_PORT', process.env.SMTP_PORT);
  check('SMTP_SECURE', process.env.SMTP_SECURE);
  check('SMTP_USER', SMTP_USER);
  check('SMTP_PASS', SMTP_PASS);
  check('MAIL_FROM_NAME', process.env.MAIL_FROM_NAME);
  check('MAIL_FROM_ADDRESS', MAIL_FROM_ADDRESS);
  return missing;
}

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
export const ALLOWED_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
