const DEFAULT_API_URL = 'http://localhost:3000';

const rawApiUrl = (import.meta.env.VITE_API_URL || DEFAULT_API_URL).trim();

/**
 * Normalized backend base URL without trailing slash.
 * Defaults to http://localhost:3000 for local development.
 */
export const API_BASE_URL = (rawApiUrl || DEFAULT_API_URL).replace(/\/+$/, '');

/**
 * Resolves a backend API or asset path (such as /api/... or /uploads/...) against API_BASE_URL.
 * Leaves already-qualified URLs (http/https/blob/data) unchanged.
 */
export function assetUrl(path: string): string {
  if (!path) return API_BASE_URL;
  if (/^(https?:|blob:|data:)/i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

/**
 * Returns a square Cloudinary thumbnail URL when the image is hosted on Cloudinary,
 * or falls back to assetUrl(path) otherwise.
 */
export function thumbnailUrl(path: string, width = 480): string {
  const resolved = assetUrl(path);
  const uploadMarker = '/image/upload/';
  if (
    resolved.includes('res.cloudinary.com') &&
    resolved.includes(uploadMarker) &&
    !resolved.includes('/image/upload/c_')
  ) {
    return resolved.replace(uploadMarker, `${uploadMarker}c_fill,w_${width},h_${width},q_auto,f_auto/`);
  }
  return resolved;
}

export const apiUrl = assetUrl;
