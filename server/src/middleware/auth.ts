import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { db } from '../database/db';
import { SESSION_COOKIE_NAME, SESSION_DURATION_MS } from '../config/env';
import { PublicUser } from '../types';

interface SessionUserRow extends PublicUser {
  session_id: string;
  expires_at: string;
}

export function getUserBySessionId(sessionId: string): PublicUser | null {
  if (!sessionId) return null;

  const row = db
    .prepare(
      `SELECT
        s.id AS session_id,
        s.expires_at,
        u.id,
        u.full_name,
        u.username,
        u.email,
        u.profile_image,
        u.bio,
        u.created_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > datetime('now')`
    )
    .get(sessionId) as SessionUserRow | undefined;

  if (!row) return null;

  return {
    id: row.id,
    full_name: row.full_name,
    username: row.username,
    email: row.email,
    profile_image: row.profile_image,
    bio: row.bio,
    created_at: row.created_at,
  };
}

export function createSession(userId: number, req: Request): string {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');

  db.prepare(
    `INSERT INTO sessions (id, user_id, expires_at, user_agent, ip_address)
     VALUES (?, ?, ?, ?, ?)`
  ).run(
    sessionId,
    userId,
    expiresAt,
    req.get('user-agent')?.slice(0, 255) || null,
    req.ip || null
  );

  return sessionId;
}

export function setSessionCookie(res: Response, sessionId: string, req: Request): void {
  // Local Wi-Fi / hotspot connections use HTTP (not HTTPS), so `secure` must only
  // be enabled when the request itself arrived over HTTPS.
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';

  res.cookie(SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    maxAge: SESSION_DURATION_MS,
    path: '/',
  });
}

export function clearSessionCookie(res: Response, req: Request): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
  });
}

export function deleteSessionById(sessionId: string): void {
  db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const sessionId = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof sessionId === 'string' && sessionId.length > 0) {
    const user = getUserBySessionId(sessionId);
    if (user) {
      req.user = user;
      req.sessionId = sessionId;
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const sessionId = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof sessionId !== 'string' || sessionId.length === 0) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }

  const user = getUserBySessionId(sessionId);
  if (!user) {
    clearSessionCookie(res, req);
    res.status(401).json({ error: 'Your session has expired. Please log in again.' });
    return;
  }

  req.user = user;
  req.sessionId = sessionId;
  next();
}
