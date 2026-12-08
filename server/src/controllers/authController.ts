import crypto from 'crypto';
import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { CODE_HASH_SECRET } from '../config/env';
import { db } from '../database/db';
import {
  clearSessionCookie,
  createSession,
  deleteSessionById,
  setSessionCookie,
} from '../middleware/auth';
import { sendVerificationEmail } from '../services/emailService';
import { disconnectSessionSockets } from '../socket/socketManager';
import { isValidEmail, isValidUsername, sanitizeText } from '../utils/validation';
import { PublicUser } from '../types';

const BCRYPT_ROUNDS = 12;
const CODE_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const MAX_CODES_PER_HOUR = 5;
const MAX_CODE_WRONG_ATTEMPTS = 5;
const ONE_HOUR_MS = 60 * 60 * 1000;

interface UserRow extends PublicUser {
  password_hash: string;
  email_verified: number;
}

interface PendingRegistrationRow {
  email: string;
  full_name: string;
  username: string;
  password_hash: string;
  code_hash: string | null;
  code_expires_at: string | null;
  wrong_attempts: number;
  last_sent_at: string | null;
  send_count_hour: number;
  hour_window_start: string;
}

function toPublicUser(row: PublicUser): PublicUser {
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

function toSqliteUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

function parseSqliteUtcMs(dateStr: string | null | undefined): number {
  if (!dateStr) return 0;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateStr)) {
    return Date.parse(dateStr.replace(' ', 'T') + 'Z');
  }
  return Date.parse(dateStr);
}

function hashVerificationCode(email: string, code: string): string {
  if (!CODE_HASH_SECRET) {
    throw new Error('CODE_HASH_SECRET is not configured in .env');
  }
  return crypto
    .createHmac('sha256', CODE_HASH_SECRET)
    .update(`${email}:${code}`)
    .digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function generateSixDigitCode(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export async function requestRegistrationCode(req: Request, res: Response): Promise<void> {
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

  const existingEmail = db
    .prepare(`SELECT id FROM users WHERE email = ? COLLATE NOCASE`)
    .get(email);
  if (existingEmail) {
    res.status(409).json({
      error: 'An account with this email is already registered. Please log in instead.',
      code: 'EMAIL_EXISTS',
    });
    return;
  }

  const existingUsername = db
    .prepare(`SELECT id FROM users WHERE username = ? COLLATE NOCASE`)
    .get(username);
  if (existingUsername) {
    res.status(409).json({ error: 'This username is already taken.' });
    return;
  }

  if (!CODE_HASH_SECRET) {
    res.status(500).json({
      error: 'Email verification is not configured on the server yet (missing CODE_HASH_SECRET).',
    });
    return;
  }

  const now = Date.now();
  const existingPending = db
    .prepare(`SELECT * FROM pending_registrations WHERE email = ? COLLATE NOCASE`)
    .get(email) as PendingRegistrationRow | undefined;

  let sendCountHour = 0;
  let hourWindowStartMs = now;

  if (existingPending) {
    const lastSentMs = parseSqliteUtcMs(existingPending.last_sent_at);
    if (lastSentMs > 0 && now - lastSentMs < RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - lastSentMs)) / 1000);
      res.status(429).json({
        error: `Please wait ${waitSec} second(s) before requesting another verification code.`,
        retryAfterSeconds: waitSec,
      });
      return;
    }

    const prevWindowStart = parseSqliteUtcMs(existingPending.hour_window_start);
    if (prevWindowStart > 0 && now - prevWindowStart < ONE_HOUR_MS) {
      hourWindowStartMs = prevWindowStart;
      sendCountHour = existingPending.send_count_hour;
      if (sendCountHour >= MAX_CODES_PER_HOUR) {
        res.status(429).json({
          error: 'Too many verification codes sent to this email. Please wait an hour and try again.',
        });
        return;
      }
    }
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const code = generateSixDigitCode();
  const codeHash = hashVerificationCode(email, code);

  try {
    await sendVerificationEmail({ to: email, fullName, code });
  } catch (err) {
    console.error('Failed to send registration verification email:', err);
    res.status(502).json({
      error: 'We could not send a verification email right now. Please check your email address or SMTP settings and try again.',
    });
    return;
  }

  const expiresAt = toSqliteUtc(now + CODE_EXPIRY_MS);
  const sentAt = toSqliteUtc(now);
  const windowStartStr = toSqliteUtc(hourWindowStartMs);
  const nextSendCount = sendCountHour + 1;

  db.prepare(
    `INSERT INTO pending_registrations (
       email, full_name, username, password_hash, code_hash, code_expires_at,
       wrong_attempts, last_sent_at, send_count_hour, hour_window_start
     )
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       full_name = excluded.full_name,
       username = excluded.username,
       password_hash = excluded.password_hash,
       code_hash = excluded.code_hash,
       code_expires_at = excluded.code_expires_at,
       wrong_attempts = 0,
       last_sent_at = excluded.last_sent_at,
       send_count_hour = excluded.send_count_hour,
       hour_window_start = excluded.hour_window_start`
  ).run(
    email,
    fullName,
    username,
    passwordHash,
    codeHash,
    expiresAt,
    sentAt,
    nextSendCount,
    windowStartStr
  );

  res.status(200).json({
    message: 'Verification code sent to your email.',
    email,
    expiresInSeconds: Math.floor(CODE_EXPIRY_MS / 1000),
    resendCooldownSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
  });
}

export async function resendRegistrationCode(req: Request, res: Response): Promise<void> {
  const email = sanitizeText(req.body.email).toLowerCase();
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  const existingUser = db
    .prepare(`SELECT id FROM users WHERE email = ? COLLATE NOCASE`)
    .get(email);
  if (existingUser) {
    res.status(409).json({
      error: 'An account with this email is already registered. Please log in instead.',
      code: 'EMAIL_EXISTS',
    });
    return;
  }

  const pending = db
    .prepare(`SELECT * FROM pending_registrations WHERE email = ? COLLATE NOCASE`)
    .get(email) as PendingRegistrationRow | undefined;

  if (!pending) {
    res.status(404).json({
      error: 'No pending registration found for this email. Please fill in your details again.',
    });
    return;
  }

  if (!CODE_HASH_SECRET) {
    res.status(500).json({
      error: 'Email verification is not configured on the server yet (missing CODE_HASH_SECRET).',
    });
    return;
  }

  const now = Date.now();
  const lastSentMs = parseSqliteUtcMs(pending.last_sent_at);
  if (lastSentMs > 0 && now - lastSentMs < RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - lastSentMs)) / 1000);
    res.status(429).json({
      error: `Please wait ${waitSec} second(s) before resending the code.`,
      retryAfterSeconds: waitSec,
    });
    return;
  }

  let sendCountHour = 0;
  let hourWindowStartMs = now;
  const prevWindowStart = parseSqliteUtcMs(pending.hour_window_start);
  if (prevWindowStart > 0 && now - prevWindowStart < ONE_HOUR_MS) {
    hourWindowStartMs = prevWindowStart;
    sendCountHour = pending.send_count_hour;
    if (sendCountHour >= MAX_CODES_PER_HOUR) {
      res.status(429).json({
        error: 'Too many verification codes sent to this email. Please wait an hour and try again.',
      });
      return;
    }
  }

  const code = generateSixDigitCode();
  const codeHash = hashVerificationCode(email, code);

  try {
    await sendVerificationEmail({ to: email, fullName: pending.full_name, code });
  } catch (err) {
    console.error('Failed to resend verification email:', err);
    res.status(502).json({
      error: 'Could not resend verification email right now. Please try again shortly.',
    });
    return;
  }

  db.prepare(
    `UPDATE pending_registrations
     SET code_hash = ?,
         code_expires_at = ?,
         wrong_attempts = 0,
         last_sent_at = ?,
         send_count_hour = ?,
         hour_window_start = ?
     WHERE email = ? COLLATE NOCASE`
  ).run(
    codeHash,
    toSqliteUtc(now + CODE_EXPIRY_MS),
    toSqliteUtc(now),
    sendCountHour + 1,
    toSqliteUtc(hourWindowStartMs),
    email
  );

  res.status(200).json({
    message: 'A new verification code has been sent.',
    email,
    expiresInSeconds: Math.floor(CODE_EXPIRY_MS / 1000),
    resendCooldownSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
  });
}

export function verifyRegistrationCode(req: Request, res: Response): void {
  const email = sanitizeText(req.body.email).toLowerCase();
  const code = sanitizeText(req.body.code);

  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  if (!/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Please enter the 6-digit verification code.' });
    return;
  }

  if (!CODE_HASH_SECRET) {
    res.status(500).json({
      error: 'Email verification is not configured on the server yet (missing CODE_HASH_SECRET).',
    });
    return;
  }

  const pending = db
    .prepare(`SELECT * FROM pending_registrations WHERE email = ? COLLATE NOCASE`)
    .get(email) as PendingRegistrationRow | undefined;

  if (!pending || !pending.code_hash) {
    res.status(400).json({
      error: 'No active verification code found. Please request a new code.',
    });
    return;
  }

  if (pending.wrong_attempts >= MAX_CODE_WRONG_ATTEMPTS) {
    db.prepare(`UPDATE pending_registrations SET code_hash = NULL WHERE email = ? COLLATE NOCASE`).run(
      email
    );
    res.status(400).json({
      error: 'Too many wrong attempts. This code has been invalidated—please request a new code.',
    });
    return;
  }

  const expiresMs = parseSqliteUtcMs(pending.code_expires_at);
  if (!expiresMs || Date.now() > expiresMs) {
    db.prepare(`UPDATE pending_registrations SET code_hash = NULL WHERE email = ? COLLATE NOCASE`).run(
      email
    );
    res.status(400).json({
      error: 'Verification code has expired. Please request a new code.',
    });
    return;
  }

  const candidateHash = hashVerificationCode(email, code);
  const matches = timingSafeHexEqual(candidateHash, pending.code_hash);

  if (!matches) {
    const nextWrong = pending.wrong_attempts + 1;
    if (nextWrong >= MAX_CODE_WRONG_ATTEMPTS) {
      db.prepare(
        `UPDATE pending_registrations SET wrong_attempts = ?, code_hash = NULL WHERE email = ? COLLATE NOCASE`
      ).run(nextWrong, email);
      res.status(400).json({
        error: 'Too many wrong attempts. This code has been invalidated—please request a new code.',
      });
      return;
    }

    db.prepare(
      `UPDATE pending_registrations SET wrong_attempts = ? WHERE email = ? COLLATE NOCASE`
    ).run(nextWrong, email);
    res.status(400).json({
      error: `Incorrect verification code. ${MAX_CODE_WRONG_ATTEMPTS - nextWrong} attempt(s) remaining.`,
    });
    return;
  }

  // Re-check inside a transaction that email & username were not taken in the meantime
  const createVerifiedUser = db.transaction(() => {
    const emailTaken = db
      .prepare(`SELECT id FROM users WHERE email = ? COLLATE NOCASE`)
      .get(email);
    if (emailTaken) {
      db.prepare(`DELETE FROM pending_registrations WHERE email = ? COLLATE NOCASE`).run(email);
      const err = new Error('An account with this email is already registered. Please log in instead.');
      (err as Error & { status?: number; code?: string }).status = 409;
      (err as Error & { status?: number; code?: string }).code = 'EMAIL_EXISTS';
      throw err;
    }

    const usernameTaken = db
      .prepare(`SELECT id FROM users WHERE username = ? COLLATE NOCASE`)
      .get(pending.username);
    if (usernameTaken) {
      db.prepare(`DELETE FROM pending_registrations WHERE email = ? COLLATE NOCASE`).run(email);
      const err = new Error('This username was just taken by someone else. Please register with a different username.');
      (err as Error & { status?: number; code?: string }).status = 409;
      (err as Error & { status?: number; code?: string }).code = 'USERNAME_EXISTS';
      throw err;
    }

    const insertResult = db
      .prepare(
        `INSERT INTO users (full_name, username, email, password_hash, email_verified)
         VALUES (?, ?, ?, ?, 1)`
      )
      .run(pending.full_name, pending.username, email, pending.password_hash);

    db.prepare(`DELETE FROM pending_registrations WHERE email = ? COLLATE NOCASE`).run(email);

    return db
      .prepare(
        `SELECT id, full_name, username, email, profile_image, bio, created_at
         FROM users WHERE id = ?`
      )
      .get(insertResult.lastInsertRowid) as PublicUser;
  });

  try {
    const createdUser = createVerifiedUser();
    const sessionId = createSession(createdUser.id, req);
    setSessionCookie(res, sessionId, req);
    res.status(201).json({ user: toPublicUser(createdUser) });
  } catch (err) {
    const typed = err as Error & { status?: number; code?: string };
    if (typed.status === 409) {
      res.status(409).json({ error: typed.message, code: typed.code });
      return;
    }
    throw err;
  }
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
      `SELECT id, full_name, username, email, profile_image, bio, created_at, password_hash, email_verified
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

  if (!userRow.email_verified) {
    res.status(403).json({ error: 'Please verify your email address before logging in.' });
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
