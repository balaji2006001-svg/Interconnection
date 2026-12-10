import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { query, queryAll, queryOne } from '../database/db';
import { clearSessionCookie } from '../middleware/auth';
import {
  disconnectSessionSockets,
  disconnectUserSockets,
  emitToNonBlockedUsers,
  emitToUser,
  isUserOnline,
} from '../socket/socketManager';
import { listPosts } from '../services/postService';
import {
  createNotification,
  deleteFollowRequestNotifications,
} from '../services/notificationService';
import {
  canViewActivityStatus,
  canViewUserContent,
  FollowStatus,
  getFollowStatus,
  isBlockedBetween,
} from '../services/privacyService';
import {
  deleteChannelMedia,
  deletePublicMedia,
  uploadPublicImage,
  verifyImageMagicBytesBuffer,
} from '../services/mediaStorageService';
import { parsePositiveInt, sanitizeText } from '../utils/validation';

interface SearchUserRow {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  is_private: boolean;
  follow_status: string | null;
}

interface ProfileRow {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  bio: string;
  is_private: boolean;
  show_activity_status: boolean;
  last_active_at: string | null;
  created_at: string;
  posts_count: number;
  followers_count: number;
  following_count: number;
}

interface FollowListRow {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  is_private: boolean;
  follow_status: string | null;
  created_at: string;
}

function normalizeFollowStatus(raw: string | null | undefined): FollowStatus {
  if (raw === 'accepted' || raw === 'pending') return raw;
  return 'none';
}

async function getAcceptedFollowersCount(userId: number): Promise<number> {
  const row = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS count
     FROM follows f
     WHERE f.following_id = $1
       AND f.status = 'accepted'
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = $1 AND b.blocked_id = f.follower_id)
            OR (b.blocked_id = $1 AND b.blocker_id = f.follower_id)
       )`,
    [userId]
  );
  return row?.count ?? 0;
}

export async function searchUsers(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const searchQuery = sanitizeText(req.query.q);

  if (searchQuery.length < 2) {
    res.status(400).json({ error: 'Please type at least 2 characters to search.' });
    return;
  }

  const likePattern = `%${searchQuery}%`;
  const rows = await queryAll<SearchUserRow>(
    `SELECT
      u.id,
      u.full_name,
      u.username,
      u.profile_image,
      u.is_private,
      (
        SELECT f.status
        FROM follows f
        WHERE f.follower_id = $1 AND f.following_id = u.id
        LIMIT 1
      ) AS follow_status
     FROM users u
     WHERE u.id != $1
       AND (u.full_name ILIKE $2 OR u.username ILIKE $2)
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
            OR (b.blocked_id = $1 AND b.blocker_id = u.id)
       )
     ORDER BY
       CASE WHEN LOWER(u.username) = LOWER($3) THEN 0
            WHEN LOWER(u.username) LIKE LOWER($4) THEN 1
            WHEN LOWER(u.full_name) LIKE LOWER($4) THEN 2
            ELSE 3 END,
       u.full_name ASC
     LIMIT 30`,
    [viewerId, likePattern, searchQuery, `${searchQuery}%`]
  );

  const users = rows.map((row) => ({
    id: row.id,
    full_name: row.full_name,
    username: row.username,
    profile_image: row.profile_image,
    is_private: Boolean(row.is_private),
    follow_status: normalizeFollowStatus(row.follow_status),
  }));

  res.status(200).json({ users });
}

export async function getUserProfile(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const targetUserId = parsePositiveInt(req.params.id);
  if (!targetUserId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  if (await isBlockedBetween(viewerId, targetUserId)) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const row = await queryOne<ProfileRow>(
    `SELECT
      u.id, u.full_name, u.username, u.profile_image, u.bio,
      u.is_private, u.show_activity_status, u.last_active_at, u.created_at,
      (SELECT COUNT(*)::int FROM posts p WHERE p.user_id = u.id) AS posts_count,
      (SELECT COUNT(*)::int FROM follows f
       WHERE f.following_id = u.id AND f.status = 'accepted'
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks b
           WHERE (b.blocker_id = u.id AND b.blocked_id = f.follower_id)
              OR (b.blocked_id = u.id AND b.blocker_id = f.follower_id)
         )
      ) AS followers_count,
      (SELECT COUNT(*)::int FROM follows f2
       WHERE f2.follower_id = u.id AND f2.status = 'accepted'
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks b
           WHERE (b.blocker_id = u.id AND b.blocked_id = f2.following_id)
              OR (b.blocked_id = u.id AND b.blocker_id = f2.following_id)
         )
      ) AS following_count
    FROM users u
    WHERE u.id = $1`,
    [targetUserId]
  );

  if (!row) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const isOwn = viewerId === targetUserId;
  const followStatus: FollowStatus = isOwn
    ? 'none'
    : await getFollowStatus(viewerId, targetUserId);
  const followsViewer: FollowStatus = isOwn
    ? 'none'
    : await getFollowStatus(targetUserId, viewerId);

  const canView = isOwn || !row.is_private || followStatus === 'accepted';
  const showStatus = await canViewActivityStatus(viewerId, targetUserId);
  const onlineNow = showStatus ? isUserOnline(row.id) : false;

  const posts = canView
    ? await listPosts({
        viewerId,
        userId: targetUserId,
        limit: 50,
      })
    : [];

  res.status(200).json({
    user: {
      id: row.id,
      full_name: row.full_name,
      username: row.username,
      profile_image: row.profile_image,
      bio: row.bio,
      created_at: row.created_at,
      is_private: Boolean(row.is_private),
      posts_count: Number(row.posts_count),
      followers_count: Number(row.followers_count),
      following_count: Number(row.following_count),
      follow_status: followStatus,
      follows_viewer: followsViewer,
      is_following: followStatus === 'accepted',
      can_view: canView,
      is_online: onlineNow,
      last_active_at: showStatus
        ? onlineNow
          ? new Date().toISOString()
          : row.last_active_at
        : null,
    },
    posts,
  });
}

export async function updateProfile(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const fullName =
    req.body.full_name !== undefined || req.body.fullName !== undefined
      ? sanitizeText(req.body.full_name ?? req.body.fullName)
      : user.full_name;
  const bio = req.body.bio !== undefined ? sanitizeText(req.body.bio) : user.bio;

  if (fullName.length < 2 || fullName.length > 60) {
    res.status(400).json({ error: 'Full name must be between 2 and 60 characters.' });
    return;
  }

  if (bio.length > 300) {
    res.status(400).json({ error: 'Bio cannot exceed 300 characters.' });
    return;
  }

  let newProfileImage = user.profile_image;

  if (req.file) {
    if (!verifyImageMagicBytesBuffer(req.file.buffer)) {
      res.status(400).json({ error: 'Uploaded file is not a valid JPG, PNG, or WEBP image.' });
      return;
    }
    newProfileImage = await uploadPublicImage(
      req.file.buffer,
      req.file.originalname,
      'meshly/avatars'
    );
  } else if (req.body.remove_avatar === 'true' || req.body.remove_avatar === true) {
    newProfileImage = null;
  }

  await query(`UPDATE users SET full_name = $1, bio = $2, profile_image = $3 WHERE id = $4`, [
    fullName,
    bio,
    newProfileImage,
    user.id,
  ]);

  if (
    (req.file || newProfileImage === null) &&
    user.profile_image &&
    user.profile_image !== newProfileImage
  ) {
    await deletePublicMedia(user.profile_image);
  }

  const updated = await queryOne<{
    id: number;
    full_name: string;
    username: string;
    email: string;
    profile_image: string | null;
    bio: string;
    is_private: boolean;
    show_activity_status: boolean;
    last_active_at: string | null;
    created_at: string;
  }>(
    `SELECT id, full_name, username, email, profile_image, bio, is_private, show_activity_status, last_active_at, created_at
     FROM users WHERE id = $1`,
    [user.id]
  );

  if (updated) {
    void emitToNonBlockedUsers(user.id, 'user_profile_updated', {
      id: updated.id,
      full_name: updated.full_name,
      username: updated.username,
      profile_image: updated.profile_image,
      bio: updated.bio,
    });
  }

  res.status(200).json({ user: updated });
}

export async function updatePrivacySettings(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const hasPrivate = typeof req.body.is_private === 'boolean';
  const hasActivity = typeof req.body.show_activity_status === 'boolean';

  if (!hasPrivate && !hasActivity) {
    res.status(400).json({ error: 'No privacy setting provided.' });
    return;
  }

  const nextPrivate = hasPrivate ? Boolean(req.body.is_private) : user.is_private;
  const nextActivity = hasActivity
    ? Boolean(req.body.show_activity_status)
    : user.show_activity_status;

  await query(
    `UPDATE users SET is_private = $1, show_activity_status = $2 WHERE id = $3`,
    [nextPrivate, nextActivity, user.id]
  );

  let approvedCount = 0;
  // When switching from private to public, automatically approve all pending follow requests
  if (user.is_private && !nextPrivate) {
    const approvedRows = await queryAll<{ follower_id: number }>(
      `UPDATE follows
       SET status = 'accepted'
       WHERE following_id = $1 AND status = 'pending'
       RETURNING follower_id`,
      [user.id]
    );
    approvedCount = approvedRows.length;
    for (const row of approvedRows) {
      await deleteFollowRequestNotifications(user.id, row.follower_id);
      await createNotification({
        recipientId: row.follower_id,
        senderId: user.id,
        type: 'follow_accepted',
        postId: null,
      });
    }
    if (approvedCount > 0) {
      emitToUser(user.id, 'follow_requests_updated', { autoApproved: approvedCount });
    }
  }

  const updated = await queryOne<{
    id: number;
    full_name: string;
    username: string;
    email: string;
    profile_image: string | null;
    bio: string;
    is_private: boolean;
    show_activity_status: boolean;
    last_active_at: string | null;
    created_at: string;
  }>(
    `SELECT id, full_name, username, email, profile_image, bio, is_private, show_activity_status, last_active_at, created_at
     FROM users WHERE id = $1`,
    [user.id]
  );

  res.status(200).json({ user: updated, autoApprovedCount: approvedCount });
}

export async function followUser(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const targetId = parsePositiveInt(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  if (targetId === viewerId) {
    res.status(400).json({ error: 'You cannot follow yourself.' });
    return;
  }

  if (await isBlockedBetween(viewerId, targetId)) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const targetUser = await queryOne<{ id: number; is_private: boolean }>(
    `SELECT id, is_private FROM users WHERE id = $1`,
    [targetId]
  );
  if (!targetUser) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const existing = await queryOne<{ status: 'pending' | 'accepted' }>(
    `SELECT status FROM follows WHERE follower_id = $1 AND following_id = $2`,
    [viewerId, targetId]
  );

  if (existing) {
    const followersCount = await getAcceptedFollowersCount(targetId);
    res.status(200).json({
      follow_status: existing.status,
      following: existing.status === 'accepted',
      followers_count: followersCount,
    });
    return;
  }

  const nextStatus: 'pending' | 'accepted' = targetUser.is_private ? 'pending' : 'accepted';

  await query(
    `INSERT INTO follows (follower_id, following_id, status)
     VALUES ($1, $2, $3)
     ON CONFLICT (follower_id, following_id) DO NOTHING`,
    [viewerId, targetId, nextStatus]
  );

  await createNotification({
    recipientId: targetId,
    senderId: viewerId,
    type: nextStatus === 'pending' ? 'follow_request' : 'follow',
    postId: null,
  });

  if (nextStatus === 'pending') {
    emitToUser(targetId, 'follow_requests_updated', { userId: viewerId });
  }

  const followersCount = await getAcceptedFollowersCount(targetId);

  res.status(200).json({
    follow_status: nextStatus,
    following: nextStatus === 'accepted',
    followers_count: followersCount,
  });
}

export async function unfollowUser(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const targetId = parsePositiveInt(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  const deleted = await queryOne<{ status: 'pending' | 'accepted' }>(
    `DELETE FROM follows
     WHERE follower_id = $1 AND following_id = $2
     RETURNING status`,
    [viewerId, targetId]
  );

  if (deleted?.status === 'pending') {
    await deleteFollowRequestNotifications(targetId, viewerId);
    emitToUser(targetId, 'follow_requests_updated', { userId: viewerId });
  }

  const followersCount = await getAcceptedFollowersCount(targetId);

  res.status(200).json({
    follow_status: 'none',
    following: false,
    followers_count: followersCount,
  });
}

export async function getFollowRequests(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;

  const rows = await queryAll<{
    id: number;
    full_name: string;
    username: string;
    profile_image: string | null;
    is_private: boolean;
    requested_at: string;
  }>(
    `SELECT
      u.id, u.full_name, u.username, u.profile_image, u.is_private,
      f.created_at AS requested_at
     FROM follows f
     JOIN users u ON u.id = f.follower_id
     WHERE f.following_id = $1
       AND f.status = 'pending'
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
            OR (b.blocked_id = $1 AND b.blocker_id = u.id)
       )
     ORDER BY f.created_at DESC`,
    [userId]
  );

  res.status(200).json({
    requests: rows.map((r) => ({
      ...r,
      is_private: Boolean(r.is_private),
    })),
  });
}

export async function acceptFollowRequest(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;
  const followerId = parsePositiveInt(req.params.followerId);
  if (!followerId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  if (await isBlockedBetween(userId, followerId)) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const updated = await queryOne<{ id: number }>(
    `UPDATE follows
     SET status = 'accepted'
     WHERE follower_id = $1 AND following_id = $2 AND status = 'pending'
     RETURNING id`,
    [followerId, userId]
  );

  if (!updated) {
    res.status(404).json({ error: 'Follow request not found.' });
    return;
  }

  await deleteFollowRequestNotifications(userId, followerId);
  await createNotification({
    recipientId: followerId,
    senderId: userId,
    type: 'follow_accepted',
    postId: null,
  });

  emitToUser(userId, 'follow_requests_updated', { followerId });

  const followersCount = await getAcceptedFollowersCount(userId);
  res.status(200).json({ message: 'Follow request accepted.', followers_count: followersCount });
}

export async function declineFollowRequest(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;
  const followerId = parsePositiveInt(req.params.followerId);
  if (!followerId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  const deleted = await queryOne<{ id: number }>(
    `DELETE FROM follows
     WHERE follower_id = $1 AND following_id = $2 AND status = 'pending'
     RETURNING id`,
    [followerId, userId]
  );

  if (!deleted) {
    res.status(404).json({ error: 'Follow request not found.' });
    return;
  }

  await deleteFollowRequestNotifications(userId, followerId);
  emitToUser(userId, 'follow_requests_updated', { followerId });
  res.status(200).json({ message: 'Follow request declined.' });
}

export async function removeFollower(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;
  const followerId = parsePositiveInt(req.params.id);
  if (!followerId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  await query(
    `DELETE FROM follows WHERE follower_id = $1 AND following_id = $2`,
    [followerId, userId]
  );
  await deleteFollowRequestNotifications(userId, followerId);

  const followersCount = await getAcceptedFollowersCount(userId);
  res.status(200).json({ message: 'Follower removed.', followers_count: followersCount });
}

export async function getFollowers(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const targetUserId = parsePositiveInt(req.params.id);
  if (!targetUserId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  const access = await canViewUserContent(viewerId, targetUserId);
  if (!access.allowed) {
    res.status(access.blocked ? 404 : 403).json({
      error: access.blocked ? 'User not found.' : 'This account is private.',
    });
    return;
  }

  const search = sanitizeText(req.query.q);
  const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 50);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const likePattern = search ? `%${search}%` : null;

  const rows = await queryAll<FollowListRow>(
    `SELECT
      u.id, u.full_name, u.username, u.profile_image, u.is_private, u.created_at,
      (SELECT f2.status FROM follows f2 WHERE f2.follower_id = $1 AND f2.following_id = u.id LIMIT 1) AS follow_status
     FROM follows f
     JOIN users u ON u.id = f.follower_id
     WHERE f.following_id = $2
       AND f.status = 'accepted'
       AND ($3::text IS NULL OR u.full_name ILIKE $3 OR u.username ILIKE $3)
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
            OR (b.blocked_id = $1 AND b.blocker_id = u.id)
       )
     ORDER BY f.created_at DESC
     LIMIT $4 OFFSET $5`,
    [viewerId, targetUserId, likePattern, limit + 1, offset]
  );

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;

  res.status(200).json({
    users: slice.map((r) => ({
      ...r,
      is_private: Boolean(r.is_private),
      follow_status: normalizeFollowStatus(r.follow_status),
    })),
    hasMore,
  });
}

export async function getFollowing(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const targetUserId = parsePositiveInt(req.params.id);
  if (!targetUserId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  const access = await canViewUserContent(viewerId, targetUserId);
  if (!access.allowed) {
    res.status(access.blocked ? 404 : 403).json({
      error: access.blocked ? 'User not found.' : 'This account is private.',
    });
    return;
  }

  const search = sanitizeText(req.query.q);
  const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 50);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const likePattern = search ? `%${search}%` : null;

  const rows = await queryAll<FollowListRow>(
    `SELECT
      u.id, u.full_name, u.username, u.profile_image, u.is_private, u.created_at,
      (SELECT f2.status FROM follows f2 WHERE f2.follower_id = $1 AND f2.following_id = u.id LIMIT 1) AS follow_status
     FROM follows f
     JOIN users u ON u.id = f.following_id
     WHERE f.follower_id = $2
       AND f.status = 'accepted'
       AND ($3::text IS NULL OR u.full_name ILIKE $3 OR u.username ILIKE $3)
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
            OR (b.blocked_id = $1 AND b.blocker_id = u.id)
       )
     ORDER BY f.created_at DESC
     LIMIT $4 OFFSET $5`,
    [viewerId, targetUserId, likePattern, limit + 1, offset]
  );

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;

  res.status(200).json({
    users: slice.map((r) => ({
      ...r,
      is_private: Boolean(r.is_private),
      follow_status: normalizeFollowStatus(r.follow_status),
    })),
    hasMore,
  });
}

export async function blockUser(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const targetId = parsePositiveInt(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  if (targetId === viewerId) {
    res.status(400).json({ error: 'You cannot block yourself.' });
    return;
  }

  const exists = await queryOne<{ id: number }>(`SELECT id FROM users WHERE id = $1`, [targetId]);
  if (!exists) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  await query(
    `INSERT INTO user_blocks (blocker_id, blocked_id)
     VALUES ($1, $2)
     ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
    [viewerId, targetId]
  );

  await query(
    `DELETE FROM follows
     WHERE (follower_id = $1 AND following_id = $2)
        OR (follower_id = $2 AND following_id = $1)`,
    [viewerId, targetId]
  );

  await query(
    `DELETE FROM notifications
     WHERE (recipient_id = $1 AND sender_id = $2)
        OR (recipient_id = $2 AND sender_id = $1)`,
    [viewerId, targetId]
  );

  res.status(200).json({ message: 'User blocked.' });
}

export async function unblockUser(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const targetId = parsePositiveInt(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  await query(`DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [
    viewerId,
    targetId,
  ]);

  res.status(200).json({ message: 'User unblocked.' });
}

export async function getBlockedUsers(req: Request, res: Response): Promise<void> {
  const rows = await queryAll<{
    id: number;
    full_name: string;
    username: string;
    profile_image: string | null;
    blocked_at: string;
  }>(
    `SELECT u.id, u.full_name, u.username, u.profile_image, b.created_at AS blocked_at
     FROM user_blocks b
     JOIN users u ON u.id = b.blocked_id
     WHERE b.blocker_id = $1
     ORDER BY b.created_at DESC`,
    [req.user!.id]
  );

  res.status(200).json({ users: rows });
}

export async function deleteMyAccount(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;
  const currentPassword =
    typeof req.body?.current_password === 'string' ? req.body.current_password : '';

  if (!currentPassword) {
    res
      .status(400)
      .json({ error: 'Please enter your current password to delete your account.' });
    return;
  }

  const account = await queryOne<{
    id: number;
    password_hash: string;
    profile_image: string | null;
  }>(`SELECT id, password_hash, profile_image FROM users WHERE id = $1`, [userId]);

  if (!account) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  const passwordMatches = await bcrypt.compare(currentPassword, account.password_hash);
  if (!passwordMatches) {
    res.status(401).json({ error: 'Incorrect password. Account deletion cancelled.' });
    return;
  }

  const [postMediaRows, channelMediaRows] = await Promise.all([
    queryAll<{ image_path: string }>(
      `SELECT image_path FROM posts WHERE user_id = $1 AND image_path IS NOT NULL`,
      [userId]
    ),
    queryAll<{ channel_id: number; media_path: string }>(
      `SELECT channel_id, media_path FROM channel_messages WHERE user_id = $1 AND media_path IS NOT NULL`,
      [userId]
    ),
  ]);

  await query(`DELETE FROM users WHERE id = $1`, [userId]);

  await Promise.allSettled([
    deletePublicMedia(account.profile_image),
    ...postMediaRows.map((row) => deletePublicMedia(row.image_path)),
    ...channelMediaRows.map((row) => deleteChannelMedia(row.channel_id, row.media_path)),
  ]);

  disconnectUserSockets(userId);
  if (req.sessionId) {
    disconnectSessionSockets(req.sessionId);
  }
  clearSessionCookie(res, req);

  res.status(200).json({ message: 'Your account and data have been deleted.' });
}
