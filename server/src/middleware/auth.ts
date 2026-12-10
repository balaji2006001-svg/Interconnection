import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { query, queryOne } from '../database/db';
import { COOKIE_DOMAIN, SESSION_COOKIE_NAME, SESSION_DURATION_MS } from '../config/env';
import { PublicUser } from '../types';

interface SessionUserRow extends PublicUser {
  session_id: string;
  expires_at: string;
}

export async function getUserBySessionId(sessionId: string): Promise<PublicUser | null> {
  if (!sessionId) return null;

  const row = await queryOne<SessionUserRow>(
    `SELECT
      s.id AS session_id,
      s.expires_at,
      u.id,
      u.full_name,
      u.username,
      u.email,
      u.profile_image,
      u.bio,
      u.is_private,
      u.show_activity_status,
      u.last_active_at,
      u.created_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.id = $1 AND s.expires_at > NOW()`,
    [sessionId]
  );

  if (!row) return null;

  return {
    id: row.id,
    full_name: row.full_name,
    username: row.username,
    email: row.email,
    profile_image: row.profile_image,
    bio: row.bio,
    is_private: Boolean(row.is_private),
    show_activity_status: Boolean(row.show_activity_status),
    last_active_at: row.last_active_at ?? null,
    created_at: row.created_at,
  };
}

export async function createSession(userId: number, req: Request): Promise<string> {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS).toISOString();

  await query(
    `INSERT INTO sessions (id, user_id, expires_at, user_agent, ip_address)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      sessionId,
      userId,
      expiresAt,
      req.get('user-agent')?.slice(0, 255) || null,
      req.ip || null,
    ]
  );

  return sessionId;
}

function hostMatchesDomain(hostname: string | undefined, domain: string | undefined): boolean {
  if (!hostname || !domain) return false;
  const bareDomain = domain.replace(/^\.+/, '').toLowerCase();
  const host = hostname.toLowerCase();
  return Boolean(bareDomain) && (host === bareDomain || host.endsWith(`.${bareDomain}`));
}

function getRequestOriginHostname(req: Request): string | undefined {
  const origin = req.get('origin');
  if (!origin) return undefined;
  try {
    return new URL(origin).hostname;
  } catch {
    return undefined;
  }
}

function buildCookieOptions(req: Request): {
  httpOnly: true;
  sameSite: 'lax' | 'none';
  secure: boolean;
  path: '/';
  domain?: string;
} {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  const reqHostMatches = hostMatchesDomain(req.hostname, COOKIE_DOMAIN);
  const originHost = getRequestOriginHostname(req);
  const isSameSiteWithDomain =
    reqHostMatches && (!originHost || hostMatchesDomain(originHost, COOKIE_DOMAIN));

  const sameSite: 'lax' | 'none' = isSameSiteWithDomain ? 'lax' : isHttps ? 'none' : 'lax';

  return {
    httpOnly: true,
    sameSite,
    secure: isHttps,
    path: '/',
    ...(reqHostMatches && COOKIE_DOMAIN ? { domain: COOKIE_DOMAIN } : {}),
  };
}

export function extractSessionIdFromRequest(req: Request): string | undefined {
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim().length > 0) {
    return cookieToken.trim();
  }

  const authHeader = req.get('authorization');
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match && match[1].trim().length > 0) {
      return match[1].trim();
    }
  }

  return undefined;
}

export function setSessionCookie(res: Response, sessionId: string, req: Request): void {
  res.cookie(SESSION_COOKIE_NAME, sessionId, {
    ...buildCookieOptions(req),
    maxAge: SESSION_DURATION_MS,
  });
}

export function clearSessionCookie(res: Response, req: Request): void {
  const opts = buildCookieOptions(req);
  res.clearCookie(SESSION_COOKIE_NAME, opts);
  if (opts.domain) {
    const { domain: _ignored, ...hostOnlyOpts } = opts;
    res.clearCookie(SESSION_COOKIE_NAME, hostOnlyOpts);
  }
}

export async function deleteSessionById(sessionId: string): Promise<void> {
  await query(`DELETE FROM sessions WHERE id = $1`, [sessionId]);
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const sessionId = extractSessionIdFromRequest(req);
  if (sessionId) {
    const user = await getUserBySessionId(sessionId);
    if (user) {
      req.user = user;
      req.sessionId = sessionId;
    }
  }
  next();
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const sessionId = extractSessionIdFromRequest(req);
  if (!sessionId) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }

  const user = await getUserBySessionId(sessionId);
  if (!user) {
    clearSessionCookie(res, req);
    res.status(401).json({ error: 'Your session has expired. Please log in again.' });
    return;
  }

  req.user = user;
  req.sessionId = sessionId;
  next();
}
