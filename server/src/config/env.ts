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

export function cleanDatabaseUrl(raw: string | undefined): string {
  let value = (raw || '').trim();
  while (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value.replace(/^['"]+|['"]+$/g, '').trim();
}

export interface ParsedDatabaseUrl {
  url: string;
  protocol: string;
  hostname: string;
}

export function validateDatabaseUrl(
  name: string,
  rawValue: string | undefined
): { ok: true; value: ParsedDatabaseUrl } | { ok: false; error: string } {
  const cleaned = cleanDatabaseUrl(rawValue);

  if (!cleaned) {
    return {
      ok: false,
      error: `[DB] ${name} is missing or empty. Set ${name} to a valid connection string starting with "postgresql://" or "postgres://".`,
    };
  }

  if (!/^(postgres|postgresql):\/\//i.test(cleaned)) {
    let hint = 'Make sure the value starts with "postgresql://" or "postgres://".';
    if (/^psql\s+/i.test(cleaned)) {
      hint = 'Remove the leading "psql" command and quotes — paste only the "postgresql://..." URL.';
    } else if (/^[A-Z0-9_]+=/i.test(cleaned)) {
      hint = `Remove the leading "${name}=" prefix — set only the "postgresql://..." URL as the value.`;
    } else if (cleaned.toLowerCase().includes('your-neon')) {
      hint = 'Replace the placeholder text with your real Neon PostgreSQL connection string.';
    }
    return {
      ok: false,
      error: `[DB] Invalid ${name}: does not start with "postgres://" or "postgresql://". ${hint}`,
    };
  }

  try {
    const parsed = new URL(cleaned);
    if (!parsed.hostname || parsed.hostname.toLowerCase() === 'base') {
      return {
        ok: false,
        error: `[DB] Invalid ${name}: missing or invalid database hostname. Ensure there are no spaces or stray characters around the host.`,
      };
    }
    return {
      ok: true,
      value: {
        url: cleaned,
        protocol: parsed.protocol.replace(/:$/, ''),
        hostname: parsed.hostname,
      },
    };
  } catch {
    return {
      ok: false,
      error: `[DB] Invalid ${name}: URL could not be parsed. Check for unencoded special characters or whitespace in the connection string.`,
    };
  }
}

export const SCHEMA_PATH = path.join(ROOT_DIR, 'database', 'schema.sql');
export const DATABASE_URL = cleanDatabaseUrl(process.env.DATABASE_URL);
export const DATABASE_URL_UNPOOLED = cleanDatabaseUrl(process.env.DATABASE_URL_UNPOOLED) || DATABASE_URL;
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

const parsedClientOrigins = (process.env.CLIENT_URL || '')
  .split(',')
  .map(normalizeOrigin)
  .filter(Boolean);

export const CLIENT_URL = parsedClientOrigins.join(',');

export const ALLOWED_ORIGINS: string[] = Array.from(
  new Set([...DEFAULT_DEV_ORIGINS, ...parsedClientOrigins])
);

export function isOriginAllowed(origin?: string): boolean {
  if (!origin) return true;
  return ALLOWED_ORIGINS.includes(normalizeOrigin(origin));
}

export const COOKIE_DOMAIN =
  (process.env.COOKIE_DOMAIN || '').replace(/['"]/g, '').trim() || undefined;

export const SESSION_COOKIE_NAME = 'interconnection_sid';
export const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const CODE_HASH_SECRET = (process.env.CODE_HASH_SECRET || '').trim();

export const BREVO_API_KEY = (process.env.BREVO_API_KEY || '').replace(/['"]/g, '').trim();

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
export const MAIL_FROM_NAME = (process.env.MAIL_FROM_NAME || '').replace(/['"]/g, '').trim();
export const MAIL_FROM_ADDRESS = (process.env.MAIL_FROM_ADDRESS || '').replace(/['"]/g, '').trim();

const PLACEHOLDER_VALUES = new Set([
  'replace-with-a-64-char-random-hex-secret',
  'your-brevo-api-key',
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
  check('MAIL_FROM_NAME', MAIL_FROM_NAME);
  check('MAIL_FROM_ADDRESS', MAIL_FROM_ADDRESS);

  if (BREVO_API_KEY) {
    check('BREVO_API_KEY', BREVO_API_KEY);
  } else if (SMTP_HOST) {
    check('SMTP_HOST', SMTP_HOST);
    check('SMTP_PORT', process.env.SMTP_PORT);
    check('SMTP_SECURE', process.env.SMTP_SECURE);
    check('SMTP_USER', SMTP_USER);
    check('SMTP_PASS', SMTP_PASS);
  } else {
    missing.push('BREVO_API_KEY');
  }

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

export const CLOUDINARY_URL = (process.env.CLOUDINARY_URL || '')
  .replace(/['"]/g, '')
  .trim();

function parseCloudinaryUrl(rawUrl: string): {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
} {
  if (!rawUrl || !rawUrl.toLowerCase().startsWith('cloudinary://')) {
    return { cloudName: '', apiKey: '', apiSecret: '' };
  }
  try {
    const parsed = new URL(rawUrl);
    return {
      cloudName: decodeURIComponent(parsed.hostname || '').trim(),
      apiKey: decodeURIComponent(parsed.username || '').trim(),
      apiSecret: decodeURIComponent(parsed.password || '').trim(),
    };
  } catch {
    return { cloudName: '', apiKey: '', apiSecret: '' };
  }
}

const parsedCloudinary = parseCloudinaryUrl(CLOUDINARY_URL);

export const CLOUDINARY_CLOUD_NAME =
  (process.env.CLOUDINARY_CLOUD_NAME || '').replace(/['"]/g, '').trim() ||
  parsedCloudinary.cloudName;
export const CLOUDINARY_API_KEY =
  (process.env.CLOUDINARY_API_KEY || '').replace(/['"]/g, '').trim() ||
  parsedCloudinary.apiKey;
export const CLOUDINARY_API_SECRET =
  (process.env.CLOUDINARY_API_SECRET || '').replace(/['"]/g, '').trim() ||
  parsedCloudinary.apiSecret;
export const isCloudinaryConfigured = Boolean(
  CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET
);
