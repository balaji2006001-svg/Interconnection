import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { v2 as cloudinary } from 'cloudinary';
import {
  ALLOWED_IMAGE_EXTENSIONS,
  CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET,
  CLOUDINARY_CLOUD_NAME,
  PRIVATE_CHANNEL_UPLOADS_DIR,
  UPLOADS_DIR,
  isCloudinaryConfigured,
} from '../config/env';

if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
    secure: true,
  });
}

function getSafeFormat(originalName: string): 'jpg' | 'png' | 'webp' {
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_IMAGE_EXTENSIONS.has(ext) || ext === '.jpeg' || ext === '.jpg') {
    return 'jpg';
  }
  return ext === '.png' ? 'png' : 'webp';
}

export function verifyImageMagicBytesBuffer(buffer: Buffer | undefined): boolean {
  if (!buffer || buffer.length < 4) return false;

  // JPEG: FF D8 FF
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    buffer.length >= 8 &&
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
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';

  return isJpeg || isPng || isWebp;
}

function uploadBufferToCloudinary(
  buffer: Buffer,
  options: {
    folder?: string;
    public_id?: string;
    format?: string;
    type: 'upload' | 'authenticated';
  }
): Promise<{ secure_url: string; public_id: string }> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: 'image',
        type: options.type,
        folder: options.folder,
        public_id: options.public_id,
        format: options.format,
      },
      (err, result) => {
        if (err || !result) {
          reject(err || new Error('Cloudinary upload failed.'));
          return;
        }
        resolve({ secure_url: result.secure_url, public_id: result.public_id });
      }
    );
    stream.end(buffer);
  });
}

export async function uploadPublicImage(
  buffer: Buffer,
  originalName: string,
  folder: 'meshly/posts' | 'meshly/avatars'
): Promise<string> {
  const format = getSafeFormat(originalName);

  if (isCloudinaryConfigured) {
    const uploaded = await uploadBufferToCloudinary(buffer, {
      folder,
      type: 'upload',
      format,
    });
    return uploaded.secure_url;
  }

  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const filename = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${format}`;
  await fs.promises.writeFile(path.join(UPLOADS_DIR, filename), buffer);
  return `/uploads/${filename}`;
}

export async function uploadPrivateChannelMedia(
  buffer: Buffer,
  originalName: string,
  channelId: number
): Promise<string> {
  const format = getSafeFormat(originalName);
  const publicId = `meshly_ch_${channelId}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const filename = `${publicId}.${format}`;

  if (isCloudinaryConfigured) {
    await uploadBufferToCloudinary(buffer, {
      public_id: publicId,
      format,
      type: 'authenticated',
    });
    return `/api/channels/${channelId}/media/${filename}`;
  }

  const channelDir = path.join(PRIVATE_CHANNEL_UPLOADS_DIR, String(channelId));
  fs.mkdirSync(channelDir, { recursive: true });
  await fs.promises.writeFile(path.join(channelDir, filename), buffer);
  return `/api/channels/${channelId}/media/${filename}`;
}

function extractCloudinaryPublicId(imageUrl: string): string | null {
  try {
    const parsed = new URL(imageUrl);
    if (!parsed.hostname.endsWith('cloudinary.com')) return null;
    const match = parsed.pathname.match(/\/image\/upload\/(?:v\d+\/)?(.+)\.[a-zA-Z0-9]+$/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

export async function deletePublicMedia(imagePath: string | null | undefined): Promise<void> {
  if (!imagePath) return;

  if (/^https?:\/\//i.test(imagePath)) {
    const publicId = extractCloudinaryPublicId(imagePath);
    if (publicId && isCloudinaryConfigured) {
      try {
        await cloudinary.uploader.destroy(publicId, {
          resource_type: 'image',
          type: 'upload',
        });
      } catch {
        // Ignore remote cleanup errors
      }
    }
    return;
  }

  const filename = path.basename(imagePath);
  const fullPath = path.join(UPLOADS_DIR, filename);
  if (fullPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(fullPath)) {
    try {
      await fs.promises.unlink(fullPath);
    } catch {
      // Ignore cleanup errors
    }
  }
}

export async function deleteChannelMedia(
  channelId: number,
  mediaPath: string | null | undefined
): Promise<void> {
  if (!mediaPath) return;

  const filename = path.basename(mediaPath);
  const channelDir = path.join(PRIVATE_CHANNEL_UPLOADS_DIR, String(channelId));
  const fullPath = path.join(channelDir, filename);
  if (fullPath.startsWith(channelDir + path.sep) && fs.existsSync(fullPath)) {
    try {
      await fs.promises.unlink(fullPath);
    } catch {
      // Ignore cleanup errors
    }
  }

  if (isCloudinaryConfigured) {
    const parsed = path.parse(filename);
    if (parsed.name.startsWith(`meshly_ch_${channelId}_`)) {
      try {
        await cloudinary.uploader.destroy(parsed.name, {
          resource_type: 'image',
          type: 'authenticated',
        });
      } catch {
        // Ignore remote cleanup errors
      }
    }
  }
}

export async function loadChannelMedia(
  channelId: number,
  filename: string
): Promise<
  | { kind: 'local'; filePath: string }
  | { kind: 'buffer'; buffer: Buffer; contentType: string }
  | null
> {
  const safeName = path.basename(filename);
  const channelDir = path.join(PRIVATE_CHANNEL_UPLOADS_DIR, String(channelId));
  const fullPath = path.join(channelDir, safeName);

  if (fullPath.startsWith(channelDir + path.sep) && fs.existsSync(fullPath)) {
    return { kind: 'local', filePath: fullPath };
  }

  if (isCloudinaryConfigured) {
    const parsed = path.parse(safeName);
    const format = parsed.ext.replace(/^\./, '').toLowerCase() || 'jpg';
    if (parsed.name.startsWith(`meshly_ch_${channelId}_`)) {
      const signedUrl = cloudinary.utils.private_download_url(parsed.name, format, {
        resource_type: 'image',
        type: 'authenticated',
        expires_at: Math.floor(Date.now() / 1000) + 60,
      });

      const response = await fetch(signedUrl);
      if (!response.ok) {
        return null;
      }

      const arrayBuf = await response.arrayBuffer();
      const contentType =
        response.headers.get('content-type') ||
        (format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg');
      return { kind: 'buffer', buffer: Buffer.from(arrayBuf), contentType };
    }
  }

  return null;
}
