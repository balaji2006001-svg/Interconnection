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

export const apiUrl = assetUrl;
