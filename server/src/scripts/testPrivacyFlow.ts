import assert from 'assert';
import http from 'http';
import express from 'express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import usersRoutes from '../routes/usersRoutes';
import { errorHandler } from '../middleware/errorHandler';
import { pool } from '../database/db';

interface MemUser {
  id: number;
  full_name: string;
  username: string;
  email: string;
  password_hash: string;
  email_verified: boolean;
  profile_image: string | null;
  bio: string;
  is_private: boolean;
  show_activity_status: boolean;
  last_active_at: string | null;
  created_at: string;
}

interface MemFollow {
  id: number;
  follower_id: number;
  following_id: number;
  status: 'pending' | 'accepted';
  created_at: string;
}

interface MemBlock {
  id: number;
  blocker_id: number;
  blocked_id: number;
  created_at: string;
}

interface MemNotification {
  id: number;
  recipient_id: number;
  sender_id: number;
  type: string;
  post_id: number | null;
  channel_id: number | null;
  is_read: boolean;
  created_at: string;
}

interface MemSession {
  id: string;
  user_id: number;
  expires_at: string;
}

function createInMemoryPgQuery() {
  const now = () => new Date().toISOString();
  const users: MemUser[] = [
    {
      id: 1,
      full_name: 'Alice Tester',
      username: 'alice',
      email: 'alice@example.com',
      password_hash: 'hash',
      email_verified: true,
      profile_image: null,
      bio: '',
      is_private: true,
      show_activity_status: true,
      last_active_at: null,
      created_at: now(),
    },
    {
      id: 2,
      full_name: 'Private Bob',
      username: 'priv_bob',
      email: 'bob@example.com',
      password_hash: 'hash',
      email_verified: true,
      profile_image: null,
      bio: '',
      is_private: true,
      show_activity_status: true,
      last_active_at: null,
      created_at: now(),
    },
    {
      id: 3,
      full_name: 'Public Carol',
      username: 'carol_pub',
      email: 'carol@example.com',
      password_hash: 'hash',
      email_verified: true,
      profile_image: null,
      bio: '',
      is_private: false,
      show_activity_status: true,
      last_active_at: null,
      created_at: now(),
    },
    {
      id: 4,
      full_name: 'Priscilla Prefix',
      username: 'pri',
      email: 'pri@example.com',
      password_hash: 'hash',
      email_verified: true,
      profile_image: null,
      bio: '',
      is_private: true,
      show_activity_status: true,
      last_active_at: null,
      created_at: now(),
    },
    {
      id: 5,
      full_name: 'Charlie Outsider',
      username: 'charlie',
      email: 'charlie@example.com',
      password_hash: 'hash',
      email_verified: true,
      profile_image: null,
      bio: '',
      is_private: false,
      show_activity_status: true,
      last_active_at: null,
      created_at: now(),
    },
  ];

  const sessions: MemSession[] = users.map((u) => ({
    id: `token_user_${u.id}`,
    user_id: u.id,
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
  }));

  let followSeq = 1;
  const follows: MemFollow[] = [];
  let blockSeq = 1;
  const blocks: MemBlock[] = [];
  let notifSeq = 1;
  const notifications: MemNotification[] = [];

  const isBlocked = (a: number, b: number) =>
    blocks.some(
      (blk) =>
        (blk.blocker_id === a && blk.blocked_id === b) ||
        (blk.blocker_id === b && blk.blocked_id === a)
    );

  return async function mockQuery(rawSql: string, params: unknown[] = []) {
    const sql = rawSql.replace(/\s+/g, ' ').trim();

    if (sql.includes('FROM sessions s JOIN users u ON u.id = s.user_id')) {
      const token = String(params[0] ?? '');
      const sess = sessions.find((s) => s.id === token);
      if (!sess) return { rows: [], rowCount: 0 };
      const u = users.find((x) => x.id === sess.user_id);
      if (!u) return { rows: [], rowCount: 0 };
      return {
        rows: [
          {
            session_id: sess.id,
            expires_at: sess.expires_at,
            id: u.id,
            full_name: u.full_name,
            username: u.username,
            email: u.email,
            profile_image: u.profile_image,
            bio: u.bio,
            is_private: u.is_private,
            show_activity_status: u.show_activity_status,
            last_active_at: u.last_active_at,
            created_at: u.created_at,
          },
        ],
        rowCount: 1,
      };
    }

    if (sql.startsWith('SELECT id FROM user_blocks')) {
      const a = Number(params[0]);
      const b = Number(params[1]);
      const blk = blocks.find(
        (x) => (x.blocker_id === a && x.blocked_id === b) || (x.blocker_id === b && x.blocked_id === a)
      );
      return { rows: blk ? [{ id: blk.id }] : [], rowCount: blk ? 1 : 0 };
    }

    if (sql.startsWith('SELECT id, is_private FROM users WHERE id = $1')) {
      const u = users.find((x) => x.id === Number(params[0]));
      return { rows: u ? [{ id: u.id, is_private: u.is_private }] : [], rowCount: u ? 1 : 0 };
    }

    if (sql.startsWith('SELECT is_private FROM users WHERE id = $1')) {
      const u = users.find((x) => x.id === Number(params[0]));
      return { rows: u ? [{ is_private: u.is_private }] : [], rowCount: u ? 1 : 0 };
    }

    if (sql.startsWith('SELECT id FROM users WHERE id = $1')) {
      const u = users.find((x) => x.id === Number(params[0]));
      return { rows: u ? [{ id: u.id }] : [], rowCount: u ? 1 : 0 };
    }

    if (sql.startsWith('SELECT status FROM follows WHERE follower_id = $1 AND following_id = $2')) {
      const f = follows.find(
        (x) => x.follower_id === Number(params[0]) && x.following_id === Number(params[1])
      );
      return { rows: f ? [{ status: f.status }] : [], rowCount: f ? 1 : 0 };
    }

    if (sql.startsWith('INSERT INTO follows')) {
      const followerId = Number(params[0]);
      const followingId = Number(params[1]);
      const status = params[2] as 'pending' | 'accepted';
      const exists = follows.find(
        (x) => x.follower_id === followerId && x.following_id === followingId
      );
      if (!exists) {
        follows.push({
          id: followSeq++,
          follower_id: followerId,
          following_id: followingId,
          status,
          created_at: now(),
        });
      }
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('SELECT COUNT(*)::int AS count FROM follows f')) {
      const targetId = Number(params[0]);
      const count = follows.filter(
        (f) => f.following_id === targetId && f.status === 'accepted' && !isBlocked(targetId, f.follower_id)
      ).length;
      return { rows: [{ count }], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO notifications')) {
      const id = notifSeq++;
      notifications.push({
        id,
        recipient_id: Number(params[0]),
        sender_id: Number(params[1]),
        type: String(params[2]),
        post_id: params[3] ? Number(params[3]) : null,
        channel_id: params[4] ? Number(params[4]) : null,
        is_read: false,
        created_at: now(),
      });
      return { rows: [{ id }], rowCount: 1 };
    }

    if (sql.includes('FROM notifications n JOIN users u ON u.id = n.sender_id')) {
      const id = Number(params[0]);
      const n = notifications.find((x) => x.id === id);
      if (!n) return { rows: [], rowCount: 0 };
      const u = users.find((x) => x.id === n.sender_id)!;
      return {
        rows: [
          {
            ...n,
            sender_full_name: u.full_name,
            sender_username: u.username,
            sender_profile_image: u.profile_image,
            post_content: null,
            channel_name: null,
          },
        ],
        rowCount: 1,
      };
    }

    if (sql.startsWith('DELETE FROM notifications')) {
      const recipientId = Number(params[0]);
      const senderId = Number(params[1]);
      for (let i = notifications.length - 1; i >= 0; i--) {
        const n = notifications[i];
        const pairMatch =
          (n.recipient_id === recipientId && n.sender_id === senderId) ||
          (!sql.includes("type = 'follow_request'") &&
            n.recipient_id === senderId &&
            n.sender_id === recipientId);
        const typeMatch = !sql.includes("type = 'follow_request'") || n.type === 'follow_request';
        if (pairMatch && typeMatch) notifications.splice(i, 1);
      }
      return { rows: [], rowCount: 0 };
    }

    if (sql.includes('FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.following_id = $1')) {
      const targetId = Number(params[0]);
      const rows = follows
        .filter((f) => f.following_id === targetId && f.status === 'pending' && !isBlocked(targetId, f.follower_id))
        .map((f) => {
          const u = users.find((x) => x.id === f.follower_id)!;
          return {
            id: u.id,
            full_name: u.full_name,
            username: u.username,
            profile_image: u.profile_image,
            is_private: u.is_private,
            requested_at: f.created_at,
          };
        });
      return { rows, rowCount: rows.length };
    }

    if (sql.startsWith("UPDATE follows SET status = 'accepted'")) {
      const followerId = Number(params[0]);
      const followingId = Number(params[1]);
      const row = follows.find(
        (f) => f.follower_id === followerId && f.following_id === followingId && f.status === 'pending'
      );
      if (!row) return { rows: [], rowCount: 0 };
      row.status = 'accepted';
      return { rows: [{ id: row.id }], rowCount: 1 };
    }

    if (sql.includes('FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.following_id = $2')) {
      const viewerId = Number(params[0]);
      const targetId = Number(params[1]);
      const likePattern = params[2] ? String(params[2]).replace(/%/g, '').toLowerCase() : null;
      const limit = Number(params[3]) || 31;
      const offset = Number(params[4]) || 0;
      const matched = follows
        .filter((f) => f.following_id === targetId && f.status === 'accepted')
        .map((f) => users.find((x) => x.id === f.follower_id)!)
        .filter((u) => {
          if (!u || isBlocked(viewerId, u.id)) return false;
          if (!likePattern) return true;
          return (
            u.full_name.toLowerCase().includes(likePattern) ||
            u.username.toLowerCase().includes(likePattern)
          );
        })
        .slice(offset, offset + limit)
        .map((u) => {
          const viewerFollow = follows.find(
            (f2) => f2.follower_id === viewerId && f2.following_id === u.id
          );
          return {
            id: u.id,
            full_name: u.full_name,
            username: u.username,
            profile_image: u.profile_image,
            is_private: u.is_private,
            created_at: u.created_at,
            follow_status: viewerFollow?.status ?? null,
          };
        });
      return { rows: matched, rowCount: matched.length };
    }

    if (sql.includes('FROM users u WHERE u.id != $1')) {
      const viewerId = Number(params[0]);
      const needle = String(params[1]).replace(/%/g, '').toLowerCase();
      const exactQuery = String(params[2]).toLowerCase();
      const prefixQuery = exactQuery;
      const rank = (u: MemUser) => {
        const un = u.username.toLowerCase();
        const fn = u.full_name.toLowerCase();
        if (un === exactQuery) return 0;
        if (un.startsWith(prefixQuery)) return 1;
        if (fn.startsWith(prefixQuery)) return 2;
        return 3;
      };
      const rows = users
        .filter(
          (u) =>
            u.id !== viewerId &&
            !isBlocked(viewerId, u.id) &&
            (u.username.toLowerCase().includes(needle) || u.full_name.toLowerCase().includes(needle))
        )
        .sort((a, b) => rank(a) - rank(b) || a.full_name.localeCompare(b.full_name))
        .slice(0, 30)
        .map((u) => {
          const f = follows.find((x) => x.follower_id === viewerId && x.following_id === u.id);
          return {
            id: u.id,
            full_name: u.full_name,
            username: u.username,
            profile_image: u.profile_image,
            is_private: u.is_private,
            follow_status: f?.status ?? null,
          };
        });
      return { rows, rowCount: rows.length };
    }

    if (sql.startsWith('INSERT INTO user_blocks')) {
      const blockerId = Number(params[0]);
      const blockedId = Number(params[1]);
      if (!blocks.some((b) => b.blocker_id === blockerId && b.blocked_id === blockedId)) {
        blocks.push({ id: blockSeq++, blocker_id: blockerId, blocked_id: blockedId, created_at: now() });
      }
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('DELETE FROM follows WHERE (follower_id = $1 AND following_id = $2)')) {
      const a = Number(params[0]);
      const b = Number(params[1]);
      for (let i = follows.length - 1; i >= 0; i--) {
        if (
          (follows[i].follower_id === a && follows[i].following_id === b) ||
          (follows[i].follower_id === b && follows[i].following_id === a)
        ) {
          follows.splice(i, 1);
        }
      }
      return { rows: [], rowCount: 0 };
    }

    throw new Error(`Unhandled SQL in privacy test harness: ${sql}`);
  };
}

async function requestJson(
  baseUrl: string,
  method: string,
  routePath: string,
  token: string,
  body?: unknown
): Promise<{ status: number; data: Record<string, any> }> {
  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, data };
}

async function run(): Promise<void> {
  let externalPool: Pool | null = null;
  let createdIds: number[] = [];
  let tokens: Record<number, string> = {
    1: 'token_user_1',
    2: 'token_user_2',
    3: 'token_user_3',
    4: 'token_user_4',
    5: 'token_user_5',
  };
  let aliceId = 1;
  let bobId = 2;
  let carolId = 3;
  let priId = 4;
  let charlieId = 5;

  const testDbUrl = (process.env.TEST_DATABASE_URL || '').trim();
  if (testDbUrl) {
    console.log('[Privacy Test] Mode: live PostgreSQL (TEST_DATABASE_URL)');
    externalPool = new Pool({ connectionString: testDbUrl });
    (pool as unknown as { query: typeof externalPool.query }).query =
      externalPool.query.bind(externalPool);

    const suffix = Date.now().toString(36);
    const makeUser = async (name: string, username: string, isPrivate: boolean) => {
      const row = await externalPool!.query<{ id: number }>(
        `INSERT INTO users (full_name, username, email, password_hash, email_verified, is_private)
         VALUES ($1, $2, $3, 'test-hash', TRUE, $4) RETURNING id`,
        [name, username, `${username}@meshly.test`, isPrivate]
      );
      const id = row.rows[0].id;
      createdIds.push(id);
      const tok = `priv_test_${suffix}_${id}`;
      await externalPool!.query(
        `INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
        [tok, id]
      );
      return { id, tok };
    };

    const a = await makeUser('Alice Tester', `alice_${suffix}`, true);
    const b = await makeUser('Private Bob', `priv_bob_${suffix}`, true);
    const c = await makeUser('Public Carol', `carol_${suffix}`, false);
    const p = await makeUser('Priscilla Prefix', `pri_${suffix}`, true);
    const ch = await makeUser('Charlie Outsider', `charlie_${suffix}`, false);
    aliceId = a.id;
    bobId = b.id;
    carolId = c.id;
    priId = p.id;
    charlieId = ch.id;
    tokens = {
      [aliceId]: a.tok,
      [bobId]: b.tok,
      [carolId]: c.tok,
      [priId]: p.tok,
      [charlieId]: ch.tok,
    };
  } else {
    console.log(
      '[Privacy Test] Mode: local HTTP/SQL test store (set TEST_DATABASE_URL to test against a live Postgres DB)'
    );
    (pool as unknown as { query: ReturnType<typeof createInMemoryPgQuery> }).query =
      createInMemoryPgQuery();
  }

  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use('/api/users', usersRoutes);
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string', 'Failed to bind test HTTP server');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Follow private account -> creates pending follow request
    const followBob = await requestJson(baseUrl, 'POST', `/api/users/${bobId}/follow`, tokens[aliceId]);
    assert.strictEqual(followBob.status, 200);
    assert.strictEqual(followBob.data.follow_status, 'pending');
    assert.strictEqual(followBob.data.following, false);
    assert.strictEqual(followBob.data.followers_count, 0);

    // 2. Follow public account -> accepted immediately
    const followCarol = await requestJson(baseUrl, 'POST', `/api/users/${carolId}/follow`, tokens[aliceId]);
    assert.strictEqual(followCarol.status, 200);
    assert.strictEqual(followCarol.data.follow_status, 'accepted');
    assert.strictEqual(followCarol.data.following, true);
    assert.strictEqual(followCarol.data.followers_count, 1);

    // 3. Private account owner sees request; non-follower cannot view private account followers
    const bobReqs = await requestJson(baseUrl, 'GET', '/api/users/follow-requests', tokens[bobId]);
    assert.strictEqual(bobReqs.status, 200);
    assert.strictEqual(bobReqs.data.requests.length, 1);
    assert.strictEqual(bobReqs.data.requests[0].id, aliceId);

    const followersBlocked = await requestJson(
      baseUrl,
      'GET',
      `/api/users/${bobId}/followers`,
      tokens[aliceId]
    );
    assert.strictEqual(followersBlocked.status, 403);

    // 4. Approve follow request -> follower becomes accepted, count updates, followers list opens for Alice but stays 403 for Charlie
    const approveRes = await requestJson(
      baseUrl,
      'POST',
      `/api/users/follow-requests/${aliceId}/accept`,
      tokens[bobId]
    );
    assert.strictEqual(approveRes.status, 200);
    assert.strictEqual(approveRes.data.followers_count, 1);

    const bobReqsAfter = await requestJson(baseUrl, 'GET', '/api/users/follow-requests', tokens[bobId]);
    assert.strictEqual(bobReqsAfter.status, 200);
    assert.strictEqual(bobReqsAfter.data.requests.length, 0);

    const followersAllowed = await requestJson(
      baseUrl,
      'GET',
      `/api/users/${bobId}/followers`,
      tokens[aliceId]
    );
    assert.strictEqual(followersAllowed.status, 200);
    assert.strictEqual(followersAllowed.data.users.length, 1);
    assert.strictEqual(followersAllowed.data.users[0].id, aliceId);

    const charlieBlocked = await requestJson(
      baseUrl,
      'GET',
      `/api/users/${bobId}/followers`,
      tokens[charlieId]
    );
    assert.strictEqual(charlieBlocked.status, 403);

    // 5. Search returns private users ranked with prefix first and reflects follow_status
    const searchRes = await requestJson(baseUrl, 'GET', '/api/users/search?q=pri', tokens[aliceId]);
    assert.strictEqual(searchRes.status, 200);
    const ids = (searchRes.data.users as Array<{ id: number; follow_status: string }>).map((u) => u.id);
    assert.ok(ids.includes(priId) && ids.includes(bobId), 'Search should include private matches');
    assert.strictEqual(ids[0], priId, 'Prefix/exact username match should rank first');
    const bobResult = searchRes.data.users.find((u: { id: number }) => u.id === bobId);
    assert.strictEqual(bobResult.follow_status, 'accepted');

    // Blocking hides user from search
    const blockRes = await requestJson(baseUrl, 'POST', `/api/users/${priId}/block`, tokens[aliceId]);
    assert.strictEqual(blockRes.status, 200);
    const searchAfterBlock = await requestJson(
      baseUrl,
      'GET',
      '/api/users/search?q=pri',
      tokens[aliceId]
    );
    assert.ok(
      !searchAfterBlock.data.users.some((u: { id: number }) => u.id === priId),
      'Blocked user must not appear in search'
    );

    console.log('ALL_PRIVACY_ENDPOINT_TESTS_PASSED');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (externalPool && createdIds.length > 0) {
      await externalPool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdIds]);
      await externalPool.end();
    }
    await pool.end().catch(() => {});
  }
}

run().catch((err) => {
  console.error('Privacy endpoint test failed:', err);
  process.exit(1);
});
