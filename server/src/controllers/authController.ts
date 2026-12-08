import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { db } from '../database/db';
import {
  clearSessionCookie,
  createSession,
  deleteSessionById,
  setSessionCookie,
} from '../middleware/auth';
import { disconnectSessionSockets } from '../socket/socketManager';
import { isValidEmail, isValidUsername, sanitizeText } from '../utils/validation';
import { PublicUser } from '../types';

const BCRYPT_ROUNDS = 12;

interface UserRow extends PublicUser {
  password_hash: string;
}

function toPublicUser(row: UserRow): PublicUser {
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

export async function register(req: Request, res: Response): Promise<void> {
  const fullName = sanitizeText(req.body.full_name ?? req.body.fullName);
  const username = sanitizeText(req.body.username);
  const email = sanitizeText(req.body.email).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const confirmPassword =
    typeof req.body.confirm_password === 'string'
      ? req.body.confirm_password
      : typeof req.body.confirmPassword === 'string'
        ? req.body.confirmPassword
        : undefined;

  if (fullName.length < 2 || fullName.length > 60) {
    res.status(400).json({ error: 'Full name must be between 2 and 60 characters.' });
    return;
  }

  if (!isValidUsername(username)) {
    res.status(400).json({
      error: 'Username must be 3-24 characters and contain only letters, numbers, or underscores.',
    });
    return;
  }

  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
    return;
  }

  if (confirmPassword !== undefined && password !== confirmPassword) {
    res.status(400).json({ error: 'Passwords do not match.' });
    return;
  }

  const existingUsername = db
    .prepare(`SELECT id FROM users WHERE username = ? COLLATE NOCASE`)
    .get(username);
  if (existingUsername) {
    res.status(409).json({ error: 'This username is already taken.' });
    return;
  }

  const existingEmail = db
    .prepare(`SELECT id FROM users WHERE email = ? COLLATE NOCASE`)
    .get(email);
  if (existingEmail) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const insertResult = db
    .prepare(
      `INSERT INTO users (full_name, username, email, password_hash)
       VALUES (?, ?, ?, ?)`
    )
    .run(fullName, username, email, passwordHash);

  const userRow = db
    .prepare(
      `SELECT id, full_name, username, email, profile_image, bio, created_at, password_hash
       FROM users WHERE id = ?`
    )
    .get(insertResult.lastInsertRowid) as UserRow;

  const sessionId = createSession(userRow.id, req);
  setSessionCookie(res, sessionId, req);

  res.status(201).json({
    user: toPublicUser(userRow),
  });
}

export async function login(req: Request, res: Response): Promise<void> {
  const identifier = sanitizeText(
    req.body.identifier ?? req.body.username ?? req.body.email
  );
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!identifier || !password) {
    res.status(400).json({ error: 'Username/email and password are required.' });
    return;
  }

  const userRow = db
    .prepare(
      `SELECT id, full_name, username, email, profile_image, bio, created_at, password_hash
       FROM users
       WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE`
    )
    .get(identifier, identifier) as UserRow | undefined;

  if (!userRow) {
    res.status(401).json({ error: 'Invalid username/email or password.' });
    return;
  }

  const passwordMatches = await bcrypt.compare(password, userRow.password_hash);
  if (!passwordMatches) {
    res.status(401).json({ error: 'Invalid username/email or password.' });
    return;
  }

  const sessionId = createSession(userRow.id, req);
  setSessionCookie(res, sessionId, req);

  res.status(200).json({
    user: toPublicUser(userRow),
  });
}

export function logout(req: Request, res: Response): void {
  if (req.sessionId) {
    deleteSessionById(req.sessionId);
    disconnectSessionSockets(req.sessionId);
  }
  clearSessionCookie(res, req);
  res.status(200).json({ message: 'Logged out successfully.' });
}

export function getCurrentUser(req: Request, res: Response): void {
  if (!req.user) {
    res.status(401).json({ error: 'Not authenticated.' });
    return;
  }
  res.status(200).json({ user: req.user });
}

export async function changePassword(req: Request, res: Response): Promise<void> {
  const currentUser = req.user;
  if (!currentUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const currentPassword =
    typeof req.body.current_password === 'string'
      ? req.body.current_password
      : typeof req.body.currentPassword === 'string'
        ? req.body.currentPassword
        : '';
  const newPassword =
    typeof req.body.new_password === 'string'
      ? req.body.new_password
      : typeof req.body.newPassword === 'string'
        ? req.body.newPassword
        : '';

  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: 'Current password and new password are required.' });
    return;
  }

  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
    return;
  }

  const row = db
    .prepare(`SELECT password_hash FROM users WHERE id = ?`)
    .get(currentUser.id) as { password_hash: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const valid = await bcrypt.compare(currentPassword, row.password_hash);
  if (!valid) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(newHash, currentUser.id);

  // Invalidate other active sessions for this user while keeping the current session
  if (req.sessionId) {
    db.prepare(`DELETE FROM sessions WHERE user_id = ? AND id != ?`).run(
      currentUser.id,
      req.sessionId
    );
  }

  res.status(200).json({ message: 'Password updated successfully.' });
}
