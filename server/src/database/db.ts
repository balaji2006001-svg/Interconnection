import crypto from 'crypto';
import fs from 'fs';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import {
  DATABASE_URL,
  DATABASE_URL_UNPOOLED,
  PRIVATE_CHANNEL_UPLOADS_DIR,
  ParsedDatabaseUrl,
  SCHEMA_PATH,
  UPLOADS_DIR,
  validateDatabaseUrl,
} from '../config/env';

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_CHANNEL_UPLOADS_DIR, { recursive: true });

function requireValidDatabaseUrl(name: string, rawValue: string): ParsedDatabaseUrl {
  const result = validateDatabaseUrl(name, rawValue);
  if (!result.ok) {
    console.error(result.error);
    process.exit(1);
  }
  return result.value;
}

const primaryDb = requireValidDatabaseUrl('DATABASE_URL', DATABASE_URL);
const migrationDb = requireValidDatabaseUrl(
  DATABASE_URL_UNPOOLED && DATABASE_URL_UNPOOLED !== DATABASE_URL
    ? 'DATABASE_URL_UNPOOLED'
    : 'DATABASE_URL',
  DATABASE_URL_UNPOOLED || DATABASE_URL
);

console.log(
  `[DB] Using DATABASE_URL -> protocol: ${primaryDb.protocol}, hostname: ${primaryDb.hostname}`
);
if (migrationDb.url !== primaryDb.url) {
  console.log(
    `[DB] Using DATABASE_URL_UNPOOLED -> protocol: ${migrationDb.protocol}, hostname: ${migrationDb.hostname}`
  );
}

function getSslConfig(connectionString: string): boolean | { rejectUnauthorized: boolean } {
  if (!connectionString) return false;
  const isLocal =
    connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
  if (isLocal && !connectionString.includes('sslmode=require')) {
    return false;
  }
  return { rejectUnauthorized: false };
}

// Pooled connection (-pooler) for application traffic with SSL enabled for Neon
export const pool = new Pool({
  connectionString: primaryDb.url,
  ssl: getSslConfig(primaryDb.url),
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 15000,
});

pool.on('error', (err) => {
  console.error('[DB] Unexpected PostgreSQL pool error:', err);
});

export async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  return pool.query<T>(sql, params);
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const result = await pool.query<T>(sql, params);
  return result.rows[0] ?? null;
}

export async function queryAll<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const result = await pool.query<T>(sql, params);
  return result.rows;
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

const CHANNEL_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export async function generateUniqueChannelCode(client?: PoolClient): Promise<string> {
  const runner = client ?? pool;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const bytes = crypto.randomBytes(6);
    let suffix = '';
    for (let i = 0; i < 6; i += 1) {
      suffix += CHANNEL_CODE_ALPHABET[bytes[i] % CHANNEL_CODE_ALPHABET.length];
    }
    const candidate = `MSH-${suffix}`;
    const res = await runner.query(`SELECT 1 FROM channels WHERE channel_code = $1`, [candidate]);
    if ((res.rowCount ?? 0) === 0) return candidate;
  }
  throw new Error('Could not generate a unique channel code.');
}

export async function initializeDatabase(): Promise<void> {
  if (!fs.existsSync(SCHEMA_PATH)) {
    throw new Error(`PostgreSQL schema file not found at ${SCHEMA_PATH}`);
  }
  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');

  // Use direct (non-pooled) connection with SSL for schema creation on startup
  const directPool = new Pool({
    connectionString: migrationDb.url,
    ssl: getSslConfig(migrationDb.url),
    max: 1,
    connectionTimeoutMillis: 20000,
  });

  try {
    await directPool.query(schemaSql);

    // Safe non-destructive Phase 1 migrations for existing production Neon databases
    await directPool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_name = 'users' AND column_name = 'is_private'
        ) THEN
          ALTER TABLE users ADD COLUMN is_private BOOLEAN NOT NULL DEFAULT FALSE;
          ALTER TABLE users ALTER COLUMN is_private SET DEFAULT TRUE;
        END IF;
      END $$;
    `);

    await directPool.query(
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS show_activity_status BOOLEAN NOT NULL DEFAULT TRUE`
    );
    await directPool.query(
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ DEFAULT NULL`
    );
    await directPool.query(
      `ALTER TABLE follows ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'accepted'`
    );
    await directPool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conrelid = 'follows'::regclass AND conname = 'follows_status_check'
        ) THEN
          ALTER TABLE follows
          ADD CONSTRAINT follows_status_check CHECK (status IN ('pending', 'accepted'));
        END IF;
      END $$;
    `);
    await directPool.query(`
      DO $$
      DECLARE
        constraint_rec RECORD;
      BEGIN
        FOR constraint_rec IN
          SELECT conname
          FROM pg_constraint
          WHERE conrelid = 'notifications'::regclass
            AND contype = 'c'
            AND pg_get_constraintdef(oid) LIKE '%type%'
        LOOP
          EXECUTE format('ALTER TABLE notifications DROP CONSTRAINT %I', constraint_rec.conname);
        END LOOP;

        ALTER TABLE notifications
        ADD CONSTRAINT notifications_type_check CHECK (
          type IN (
            'like',
            'comment',
            'follow',
            'follow_request',
            'follow_accepted',
            'channel_join_request',
            'channel_join_approved',
            'channel_join_rejected'
          )
        );
      END $$;
    `);

    await directPool.query(
      `CREATE INDEX IF NOT EXISTS idx_users_username_pattern ON users (LOWER(username) text_pattern_ops)`
    );
    await directPool.query(
      `CREATE INDEX IF NOT EXISTS idx_users_fullname_pattern ON users (LOWER(full_name) text_pattern_ops)`
    );
    await directPool.query(
      `CREATE INDEX IF NOT EXISTS idx_posts_user_created ON posts(user_id, created_at DESC, id DESC)`
    );
    await directPool.query(
      `CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at DESC, id DESC)`
    );
    await directPool.query(
      `CREATE INDEX IF NOT EXISTS idx_saved_posts_user ON saved_posts(user_id, created_at DESC)`
    );
    await directPool.query(
      `CREATE INDEX IF NOT EXISTS idx_dm_pair_created ON direct_messages(LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id), created_at DESC, id DESC)`
    );
    await directPool.query(
      `CREATE INDEX IF NOT EXISTS idx_dm_recipient_unread ON direct_messages(recipient_id, read_at) WHERE read_at IS NULL`
    );

    await directPool.query(`DELETE FROM sessions WHERE expires_at <= NOW()`);
  } finally {
    await directPool.end();
  }
}

export async function cleanupExpiredSessions(): Promise<void> {
  await pool.query(`DELETE FROM sessions WHERE expires_at <= NOW()`);
}
