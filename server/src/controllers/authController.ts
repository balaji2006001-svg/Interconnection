import crypto from 'crypto';
import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { CODE_HASH_SECRET } from '../config/env';
import { query, queryOne, withTransaction } from '../database/db';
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
const CODE_EXPIRY_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_CODES_PER_HOUR = 5;
const MAX_CODE_WRONG_ATTEMPTS = 5;
const ONE_HOUR_MS = 60 * 60 * 1000;

interface UserRow extends PublicUser {
  password_hash: string;
  email_verified: boolean;
}

interface PendingRegistrationRow {
  email: string;
  full_name: string;
  username: string;
  password_hash: string;
  code_hash: string | null;
  code_expires_at: Date | string | null;
  wrong_attempts: number;
  last_sent_at: Date | string | null;
  send_count_hour: number;
  hour_window_start: Date | string;
}

function toPublicUser(row: PublicUser): PublicUser {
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

function parseDbTimestampMs(val: Date | string | null | undefined): number {
  if (!val) return 0;
  if (val instanceof Date) return val.getTime();
  return Date.parse(val);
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

  const existingEmail = await queryOne<{ id: number }>(
    `SELECT id FROM users WHERE LOWER(email) = LOWER($1)`,
    [email]
  );
  if (existingEmail) {
    res.status(409).json({
      error: 'An account with this email is already registered. Please log in instead.',
      code: 'EMAIL_EXISTS',
    });
    return;
  }

  const existingUsername = await queryOne<{ id: number }>(
    `SELECT id FROM users WHERE LOWER(username) = LOWER($1)`,
    [username]
  );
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
  const existingPending = await queryOne<PendingRegistrationRow>(
    `SELECT * FROM pending_registrations WHERE LOWER(email) = LOWER($1)`,
    [email]
  );

  let sendCountHour = 0;
  let hourWindowStartMs = now;

  if (existingPending) {
    const lastSentMs = parseDbTimestampMs(existingPending.last_sent_at);
    if (lastSentMs > 0 && now - lastSentMs < RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - lastSentMs)) / 1000);
      res.status(429).json({
        error: `Please wait ${waitSec} second(s) before requesting another verification code.`,
        retryAfterSeconds: waitSec,
      });
      return;
    }

    const prevWindowStart = parseDbTimestampMs(existingPending.hour_window_start);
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

  const expiresAt = new Date(now + CODE_EXPIRY_MS).toISOString();
  const sentAt = new Date(now).toISOString();
  const windowStartStr = new Date(hourWindowStartMs).toISOString();
  const nextSendCount = sendCountHour + 1;

  await query(
    `INSERT INTO pending_registrations (
       email, full_name, username, password_hash, code_hash, code_expires_at,
       wrong_attempts, last_sent_at, send_count_hour, hour_window_start
     )
     VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, $9)
     ON CONFLICT (email) DO UPDATE SET
       full_name = EXCLUDED.full_name,
       username = EXCLUDED.username,
       password_hash = EXCLUDED.password_hash,
       code_hash = EXCLUDED.code_hash,
       code_expires_at = EXCLUDED.code_expires_at,
       wrong_attempts = 0,
       last_sent_at = EXCLUDED.last_sent_at,
       send_count_hour = EXCLUDED.send_count_hour,
       hour_window_start = EXCLUDED.hour_window_start`,
    [
      email,
      fullName,
      username,
      passwordHash,
      codeHash,
      expiresAt,
      sentAt,
      nextSendCount,
      windowStartStr,
    ]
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

  const existingUser = await queryOne<{ id: number }>(
    `SELECT id FROM users WHERE LOWER(email) = LOWER($1)`,
    [email]
  );
  if (existingUser) {
    res.status(409).json({
      error: 'An account with this email is already registered. Please log in instead.',
      code: 'EMAIL_EXISTS',
    });
    return;
  }

  const pending = await queryOne<PendingRegistrationRow>(
    `SELECT * FROM pending_registrations WHERE LOWER(email) = LOWER($1)`,
    [email]
  );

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
  const lastSentMs = parseDbTimestampMs(pending.last_sent_at);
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
  const prevWindowStart = parseDbTimestampMs(pending.hour_window_start);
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

  await query(
    `UPDATE pending_registrations
     SET code_hash = $1,
         code_expires_at = $2,
         wrong_attempts = 0,
         last_sent_at = $3,
         send_count_hour = $4,
         hour_window_start = $5
     WHERE LOWER(email) = LOWER($6)`,
    [
      codeHash,
      new Date(now + CODE_EXPIRY_MS).toISOString(),
      new Date(now).toISOString(),
      sendCountHour + 1,
      new Date(hourWindowStartMs).toISOString(),
      email,
    ]
  );

  res.status(200).json({
    message: 'A new verification code has been sent.',
    email,
    expiresInSeconds: Math.floor(CODE_EXPIRY_MS / 1000),
    resendCooldownSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
  });
}

export async function verifyRegistrationCode(req: Request, res: Response): Promise<void> {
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

  const pending = await queryOne<PendingRegistrationRow>(
    `SELECT * FROM pending_registrations WHERE LOWER(email) = LOWER($1)`,
    [email]
  );

  if (!pending || !pending.code_hash) {
    res.status(400).json({
      error: 'No active verification code found. Please request a new code.',
    });
    return;
  }

  if (pending.wrong_attempts >= MAX_CODE_WRONG_ATTEMPTS) {
    await query(
      `UPDATE pending_registrations SET code_hash = NULL WHERE LOWER(email) = LOWER($1)`,
      [email]
    );
    res.status(400).json({
      error: 'Too many wrong attempts. This code has been invalidated—please request a new code.',
    });
    return;
  }

  const expiresMs = parseDbTimestampMs(pending.code_expires_at);
  if (!expiresMs || Date.now() > expiresMs) {
    await query(
      `UPDATE pending_registrations SET code_hash = NULL WHERE LOWER(email) = LOWER($1)`,
      [email]
    );
    res.status(400).json({
      error: 'Code expired, please request a new one',
    });
    return;
  }

  const candidateHash = hashVerificationCode(email, code);
  const matches = timingSafeHexEqual(candidateHash, pending.code_hash);

  if (!matches) {
    const nextWrong = pending.wrong_attempts + 1;
    if (nextWrong >= MAX_CODE_WRONG_ATTEMPTS) {
      await query(
        `UPDATE pending_registrations SET wrong_attempts = $1, code_hash = NULL WHERE LOWER(email) = LOWER($2)`,
        [nextWrong, email]
      );
      res.status(400).json({
        error: 'Incorrect code. Too many wrong attempts—please request a new code.',
      });
      return;
    }

    await query(
      `UPDATE pending_registrations SET wrong_attempts = $1 WHERE LOWER(email) = LOWER($2)`,
      [nextWrong, email]
    );
    res.status(400).json({
      error: 'Incorrect code',
    });
    return;
  }

  try {
    const createdUser = await withTransaction(async (client) => {
      const emailTaken = await client.query(
        `SELECT id FROM users WHERE LOWER(email) = LOWER($1)`,
        [email]
      );
      if ((emailTaken.rowCount ?? 0) > 0) {
        await client.query(`DELETE FROM pending_registrations WHERE LOWER(email) = LOWER($1)`, [
          email,
        ]);
        const err = new Error(
          'An account with this email is already registered. Please log in instead.'
        );
        (err as Error & { status?: number; code?: string }).status = 409;
        (err as Error & { status?: number; code?: string }).code = 'EMAIL_EXISTS';
        throw err;
      }

      const usernameTaken = await client.query(
        `SELECT id FROM users WHERE LOWER(username) = LOWER($1)`,
        [pending.username]
      );
      if ((usernameTaken.rowCount ?? 0) > 0) {
        await client.query(`DELETE FROM pending_registrations WHERE LOWER(email) = LOWER($1)`, [
          email,
        ]);
        const err = new Error(
          'This username was just taken by someone else. Please register with a different username.'
        );
        (err as Error & { status?: number; code?: string }).status = 409;
        (err as Error & { status?: number; code?: string }).code = 'USERNAME_EXISTS';
        throw err;
      }

      const insertResult = await client.query<PublicUser>(
        `INSERT INTO users (full_name, username, email, password_hash, email_verified, is_private, show_activity_status)
         VALUES ($1, $2, $3, $4, TRUE, TRUE, TRUE)
         RETURNING id, full_name, username, email, profile_image, bio, is_private, show_activity_status, last_active_at, created_at`,
        [pending.full_name, pending.username, email, pending.password_hash]
      );

      await client.query(`DELETE FROM pending_registrations WHERE LOWER(email) = LOWER($1)`, [
        email,
      ]);

      return insertResult.rows[0];
    });

    const sessionId = await createSession(createdUser.id, req);
    setSessionCookie(res, sessionId, req);
    res.status(201).json({ user: toPublicUser(createdUser), token: sessionId });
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

  const userRow = await queryOne<UserRow>(
    `SELECT id, full_name, username, email, profile_image, bio, is_private, show_activity_status, last_active_at, created_at, password_hash, email_verified
     FROM users
     WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1)`,
    [identifier]
  );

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

  const sessionId = await createSession(userRow.id, req);
  setSessionCookie(res, sessionId, req);

  res.status(200).json({
    user: toPublicUser(userRow),
    token: sessionId,
  });
}

export async function logout(req: Request, res: Response): Promise<void> {
  if (req.sessionId) {
    await deleteSessionById(req.sessionId);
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

  const row = await queryOne<{ password_hash: string }>(
    `SELECT password_hash FROM users WHERE id = $1`,
    [currentUser.id]
  );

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
  await query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [newHash, currentUser.id]);

  if (req.sessionId) {
    await query(`DELETE FROM sessions WHERE user_id = $1 AND id != $2`, [
      currentUser.id,
      req.sessionId,
    ]);
  }

  res.status(200).json({ message: 'Password updated successfully.' });
}
