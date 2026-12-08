import crypto from 'crypto';
import fs from 'fs';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import {
  DATABASE_URL,
  DATABASE_URL_UNPOOLED,
  PRIVATE_CHANNEL_UPLOADS_DIR,
  SCHEMA_PATH,
  UPLOADS_DIR,
} from '../config/env';

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_CHANNEL_UPLOADS_DIR, { recursive: true });

if (!DATABASE_URL) {
  console.warn('[DB] DATABASE_URL is not set in .env. PostgreSQL queries will fail until configured.');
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
  connectionString: DATABASE_URL || undefined,
  ssl: getSslConfig(DATABASE_URL),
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
  const migrationUrl = DATABASE_URL_UNPOOLED || DATABASE_URL;

  // Use direct (non-pooled) connection with SSL for schema creation on startup
  const directPool = new Pool({
    connectionString: migrationUrl || undefined,
    ssl: getSslConfig(migrationUrl),
    max: 1,
    connectionTimeoutMillis: 20000,
  });

  try {
    await directPool.query(schemaSql);
    await directPool.query(`DELETE FROM sessions WHERE expires_at <= NOW()`);
  } finally {
    await directPool.end();
  }
}

export async function cleanupExpiredSessions(): Promise<void> {
  await pool.query(`DELETE FROM sessions WHERE expires_at <= NOW()`);
}
