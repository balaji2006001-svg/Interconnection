import { queryAll, queryOne } from '../database/db';

export type FollowStatus = 'none' | 'pending' | 'accepted';

export async function isBlockedBetween(userA: number, userB: number): Promise<boolean> {
  if (userA === userB) return false;
  const row = await queryOne<{ id: number }>(
    `SELECT id
     FROM user_blocks
     WHERE (blocker_id = $1 AND blocked_id = $2)
        OR (blocker_id = $2 AND blocked_id = $1)
     LIMIT 1`,
    [userA, userB]
  );
  return Boolean(row);
}

export async function getBlockedUserIds(userId: number): Promise<number[]> {
  const rows = await queryAll<{ other_id: number }>(
    `SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS other_id
     FROM user_blocks
     WHERE blocker_id = $1 OR blocked_id = $1`,
    [userId]
  );
  return rows.map((r) => r.other_id);
}

export async function getFollowStatus(
  followerId: number,
  followingId: number
): Promise<FollowStatus> {
  if (followerId === followingId) return 'none';
  const row = await queryOne<{ status: 'pending' | 'accepted' }>(
    `SELECT status FROM follows WHERE follower_id = $1 AND following_id = $2`,
    [followerId, followingId]
  );
  return row ? row.status : 'none';
}

export async function canViewUserContent(
  viewerId: number,
  targetUserId: number
): Promise<{ allowed: boolean; blocked: boolean; isPrivate: boolean }> {
  const target = await queryOne<{ is_private: boolean }>(
    `SELECT is_private FROM users WHERE id = $1`,
    [targetUserId]
  );
  if (!target) {
    return { allowed: false, blocked: false, isPrivate: false };
  }

  if (viewerId === targetUserId) {
    return { allowed: true, blocked: false, isPrivate: Boolean(target.is_private) };
  }

  const blocked = await isBlockedBetween(viewerId, targetUserId);
  if (blocked) {
    return { allowed: false, blocked: true, isPrivate: Boolean(target.is_private) };
  }

  if (!target.is_private) {
    return { allowed: true, blocked: false, isPrivate: false };
  }

  const status = await getFollowStatus(viewerId, targetUserId);
  return {
    allowed: status === 'accepted',
    blocked: false,
    isPrivate: true,
  };
}

export async function areAcceptedConnections(userA: number, userB: number): Promise<boolean> {
  if (userA === userB) return true;
  if (await isBlockedBetween(userA, userB)) return false;

  const row = await queryOne<{ id: number }>(
    `SELECT id
     FROM follows
     WHERE status = 'accepted'
       AND ((follower_id = $1 AND following_id = $2)
         OR (follower_id = $2 AND following_id = $1))
     LIMIT 1`,
    [userA, userB]
  );
  return Boolean(row);
}

export async function getAcceptedConnectionIds(userId: number): Promise<number[]> {
  const rows = await queryAll<{ other_id: number }>(
    `SELECT DISTINCT CASE WHEN f.follower_id = $1 THEN f.following_id ELSE f.follower_id END AS other_id
     FROM follows f
     WHERE f.status = 'accepted'
       AND (f.follower_id = $1 OR f.following_id = $1)
       AND NOT EXISTS (
         SELECT 1
         FROM user_blocks b
         WHERE (b.blocker_id = $1 AND b.blocked_id = CASE WHEN f.follower_id = $1 THEN f.following_id ELSE f.follower_id END)
            OR (b.blocked_id = $1 AND b.blocker_id = CASE WHEN f.follower_id = $1 THEN f.following_id ELSE f.follower_id END)
       )`,
    [userId]
  );
  return rows.map((r) => r.other_id);
}

export async function canViewActivityStatus(
  viewerId: number,
  targetUserId: number
): Promise<boolean> {
  if (viewerId === targetUserId) return true;
  const blocked = await isBlockedBetween(viewerId, targetUserId);
  if (blocked) return false;

  const usersRow = await queryOne<{
    viewer_allows: boolean;
    target_allows: boolean;
  }>(
    `SELECT
       (SELECT show_activity_status FROM users WHERE id = $1) AS viewer_allows,
       (SELECT show_activity_status FROM users WHERE id = $2) AS target_allows`,
    [viewerId, targetUserId]
  );

  if (!usersRow?.viewer_allows || !usersRow?.target_allows) {
    return false;
  }

  return areAcceptedConnections(viewerId, targetUserId);
}

export async function getPostSocketAudience(authorId: number): Promise<{
  isPrivate: boolean;
  allowedUserIds: number[];
  blockedUserIds: number[];
}> {
  const author = await queryOne<{ is_private: boolean }>(
    `SELECT is_private FROM users WHERE id = $1`,
    [authorId]
  );
  const blockedUserIds = await getBlockedUserIds(authorId);
  const isPrivate = Boolean(author?.is_private);

  if (!isPrivate) {
    return { isPrivate: false, allowedUserIds: [], blockedUserIds };
  }

  const followers = await queryAll<{ follower_id: number }>(
    `SELECT f.follower_id
     FROM follows f
     WHERE f.following_id = $1
       AND f.status = 'accepted'
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = $1 AND b.blocked_id = f.follower_id)
            OR (b.blocked_id = $1 AND b.blocker_id = f.follower_id)
       )`,
    [authorId]
  );

  const allowedSet = new Set<number>([authorId, ...followers.map((f) => f.follower_id)]);
  return {
    isPrivate: true,
    allowedUserIds: Array.from(allowedSet),
    blockedUserIds,
  };
}
