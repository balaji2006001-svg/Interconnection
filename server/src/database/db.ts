import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { DB_PATH, PRIVATE_CHANNEL_UPLOADS_DIR, UPLOADS_DIR } from '../config/env';

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_CHANNEL_UPLOADS_DIR, { recursive: true });

export const db = new Database(DB_PATH);

// Enforce relational integrity and concurrent read performance
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

const CHANNEL_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateUniqueChannelCode(): string {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const bytes = crypto.randomBytes(6);
    let suffix = '';
    for (let i = 0; i < 6; i += 1) {
      suffix += CHANNEL_CODE_ALPHABET[bytes[i] % CHANNEL_CODE_ALPHABET.length];
    }
    const candidate = `MSH-${suffix}`;
    const exists = db
      .prepare(`SELECT 1 FROM channels WHERE channel_code = ?`)
      .get(candidate);
    if (!exists) return candidate;
  }
  throw new Error('Could not generate a unique channel code.');
}

function getColumnNames(tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function getTableDDL(tableName: string): string {
  const row = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(tableName) as { sql: string } | undefined;
  return row?.sql || '';
}

export function migrateDatabase(): void {
  // 1. Add email_verified to users and mark all existing accounts verified
  const userCols = getColumnNames('users');
  if (!userCols.has('email_verified')) {
    db.exec(`
      ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
      UPDATE users SET email_verified = 1;
    `);
  }

  // 2. Add channel_code + password_hash to channels, backfill codes for existing private channels
  const channelCols = getColumnNames('channels');
  if (!channelCols.has('channel_code')) {
    db.exec(`ALTER TABLE channels ADD COLUMN channel_code TEXT DEFAULT NULL;`);
  }
  if (!channelCols.has('password_hash')) {
    db.exec(`ALTER TABLE channels ADD COLUMN password_hash TEXT DEFAULT NULL;`);
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_channels_code ON channels(channel_code);`);

  const privateMissingCode = db
    .prepare(`SELECT id FROM channels WHERE visibility = 'private' AND (channel_code IS NULL OR channel_code = '')`)
    .all() as Array<{ id: number }>;
  for (const row of privateMissingCode) {
    db.prepare(`UPDATE channels SET channel_code = ? WHERE id = ?`).run(
      generateUniqueChannelCode(),
      row.id
    );
  }

  // 3. Remove legacy invite-link table
  db.exec(`DROP TABLE IF EXISTS channel_invites;`);

  // 4. Expand channel_members role CHECK to allow ('owner', 'admin', 'member')
  const channelMembersDDL = getTableDDL('channel_members');
  if (channelMembersDDL && !channelMembersDDL.includes("'admin'")) {
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(`
          CREATE TABLE channel_members_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            channel_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
            joined_at TEXT NOT NULL DEFAULT (datetime('now')),
            FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            UNIQUE (channel_id, user_id)
          );
          INSERT INTO channel_members_new (id, channel_id, user_id, role, joined_at)
          SELECT id, channel_id, user_id, role, joined_at FROM channel_members;
          DROP TABLE channel_members;
          ALTER TABLE channel_members_new RENAME TO channel_members;
          CREATE INDEX IF NOT EXISTS idx_channel_members_channel_user ON channel_members(channel_id, user_id);
          CREATE INDEX IF NOT EXISTS idx_channel_members_user ON channel_members(user_id);
        `);
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }

  // 5. Expand notifications CHECK constraint & add channel_id
  const notifDDL = getTableDDL('notifications');
  if (notifDDL && (!notifDDL.includes('channel_join_request') || !notifDDL.includes('channel_id'))) {
    const hasChannelId = getColumnNames('notifications').has('channel_id');
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(`
          CREATE TABLE notifications_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recipient_id INTEGER NOT NULL,
            sender_id INTEGER NOT NULL,
            type TEXT NOT NULL CHECK (
              type IN (
                'like',
                'comment',
                'follow',
                'channel_join_request',
                'channel_join_approved',
                'channel_join_rejected'
              )
            ),
            post_id INTEGER DEFAULT NULL,
            channel_id INTEGER DEFAULT NULL,
            is_read INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
            FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
          );
          INSERT INTO notifications_new (id, recipient_id, sender_id, type, post_id, channel_id, is_read, created_at)
          SELECT id, recipient_id, sender_id, type, post_id, ${hasChannelId ? 'channel_id' : 'NULL'}, is_read, created_at
          FROM notifications;
          DROP TABLE notifications;
          ALTER TABLE notifications_new RENAME TO notifications;
          CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id, is_read, created_at DESC);
        `);
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }

  // 6. Create new tables for join requests, blocks, join rate limiting, and pending registrations
  db.exec(`
    CREATE TABLE IF NOT EXISTS channel_join_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
      reviewed_by INTEGER DEFAULT NULL,
      reviewed_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS channel_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      blocked_by INTEGER DEFAULT NULL,
      reason TEXT NOT NULL DEFAULT 'removed',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (blocked_by) REFERENCES users(id) ON DELETE SET NULL,
      UNIQUE (channel_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS channel_join_attempts (
      user_id INTEGER PRIMARY KEY,
      failed_count INTEGER NOT NULL DEFAULT 0,
      window_started_at TEXT NOT NULL DEFAULT (datetime('now')),
      locked_until TEXT DEFAULT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pending_registrations (
      email TEXT PRIMARY KEY COLLATE NOCASE,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      code_hash TEXT DEFAULT NULL,
      code_expires_at TEXT DEFAULT NULL,
      wrong_attempts INTEGER NOT NULL DEFAULT 0,
      last_sent_at TEXT DEFAULT NULL,
      send_count_hour INTEGER NOT NULL DEFAULT 0,
      hour_window_start TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_join_requests_channel_status ON channel_join_requests(channel_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_join_requests_user_channel ON channel_join_requests(user_id, channel_id, status);
    CREATE INDEX IF NOT EXISTS idx_channel_blocks_channel_user ON channel_blocks(channel_id, user_id);
  `);
}

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      email_verified INTEGER NOT NULL DEFAULT 0,
      profile_image TEXT DEFAULT NULL,
      bio TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      image_path TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS likes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      post_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
      UNIQUE (user_id, post_id)
    );

    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      post_id INTEGER NOT NULL,
      comment_text TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_id INTEGER NOT NULL,
      sender_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK (
        type IN (
          'like',
          'comment',
          'follow',
          'channel_join_request',
          'channel_join_approved',
          'channel_join_rejected'
        )
      ),
      post_id INTEGER DEFAULT NULL,
      channel_id INTEGER DEFAULT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      user_agent TEXT DEFAULT NULL,
      ip_address TEXT DEFAULT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS follows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      follower_id INTEGER NOT NULL,
      following_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (following_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE (follower_id, following_id),
      CHECK (follower_id != following_id)
    );

    CREATE TABLE IF NOT EXISTS channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
      channel_code TEXT UNIQUE DEFAULT NULL,
      password_hash TEXT DEFAULT NULL,
      owner_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS channel_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE (channel_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS channel_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      media_path TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_posts_user_id ON posts(user_id);
    CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_likes_post_id ON likes(post_id);
    CREATE INDEX IF NOT EXISTS idx_likes_user_post ON likes(user_id, post_id);
    CREATE INDEX IF NOT EXISTS idx_comments_post_id ON comments(post_id, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows(follower_id);
    CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);
    CREATE INDEX IF NOT EXISTS idx_channels_visibility ON channels(visibility);
    CREATE INDEX IF NOT EXISTS idx_channel_members_channel_user ON channel_members(channel_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_channel_members_user ON channel_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_channel_messages_channel_created ON channel_messages(channel_id, created_at ASC, id ASC);
  `);

  migrateDatabase();
  cleanupExpiredSessions();
}

export function cleanupExpiredSessions(): void {
  db.prepare(`DELETE FROM sessions WHERE expires_at <= datetime('now')`).run();
}
