import { Request, Response } from 'express';
import { query, queryAll, queryOne } from '../database/db';
import { emitToAll, getOnlineUserIds, getOnlineUsersList, isUserOnline } from '../socket/socketManager';
import { listPosts } from '../services/postService';
import { createNotification } from '../services/notificationService';
import { deleteUploadedFile, verifyImageMagicBytes } from '../middleware/upload';
import { parsePositiveInt, sanitizeText } from '../utils/validation';

interface UserListRow {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  bio: string;
  created_at: string;
  posts_count: number;
  followers_count: number;
  following_count: number;
  is_following: boolean;
}

export async function listUsers(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const searchQuery = sanitizeText(req.query.q);

  let rows: UserListRow[];

  if (searchQuery) {
    const likePattern = `%${searchQuery}%`;
    rows = await queryAll<UserListRow>(
      `SELECT
        u.id, u.full_name, u.username, u.profile_image, u.bio, u.created_at,
        (SELECT COUNT(*)::int FROM posts p WHERE p.user_id = u.id) AS posts_count,
        (SELECT COUNT(*)::int FROM follows f WHERE f.following_id = u.id) AS followers_count,
        (SELECT COUNT(*)::int FROM follows f2 WHERE f2.follower_id = u.id) AS following_count,
        EXISTS (
          SELECT 1 FROM follows f3 WHERE f3.follower_id = $1 AND f3.following_id = u.id
        ) AS is_following
      FROM users u
      WHERE u.full_name ILIKE $2 OR u.username ILIKE $2
      ORDER BY u.full_name ASC
      LIMIT 100`,
      [viewerId, likePattern]
    );
  } else {
    rows = await queryAll<UserListRow>(
      `SELECT
        u.id, u.full_name, u.username, u.profile_image, u.bio, u.created_at,
        (SELECT COUNT(*)::int FROM posts p WHERE p.user_id = u.id) AS posts_count,
        (SELECT COUNT(*)::int FROM follows f WHERE f.following_id = u.id) AS followers_count,
        (SELECT COUNT(*)::int FROM follows f2 WHERE f2.follower_id = u.id) AS following_count,
        EXISTS (
          SELECT 1 FROM follows f3 WHERE f3.follower_id = $1 AND f3.following_id = u.id
        ) AS is_following
      FROM users u
      ORDER BY u.created_at DESC
      LIMIT 100`,
      [viewerId]
    );
  }

  const onlineSet = new Set(getOnlineUserIds());
  const users = rows.map((row) => ({
    id: row.id,
    full_name: row.full_name,
    username: row.username,
    profile_image: row.profile_image,
    bio: row.bio,
    created_at: row.created_at,
    posts_count: Number(row.posts_count),
    followers_count: Number(row.followers_count),
    following_count: Number(row.following_count),
    is_following: Boolean(row.is_following),
    is_online: onlineSet.has(row.id),
  }));

  res.status(200).json({ users });
}

export async function getOnlineUsers(_req: Request, res: Response): Promise<void> {
  const users = await getOnlineUsersList();
  res.status(200).json({ users });
}

export async function getUserProfile(req: Request, res: Response): Promise<void> {
  const targetUserId = parsePositiveInt(req.params.id);
  if (!targetUserId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  const row = await queryOne<UserListRow>(
    `SELECT
      u.id, u.full_name, u.username, u.profile_image, u.bio, u.created_at,
      (SELECT COUNT(*)::int FROM posts p WHERE p.user_id = u.id) AS posts_count,
      (SELECT COUNT(*)::int FROM follows f WHERE f.following_id = u.id) AS followers_count,
      (SELECT COUNT(*)::int FROM follows f2 WHERE f2.follower_id = u.id) AS following_count,
      EXISTS (
        SELECT 1 FROM follows f3 WHERE f3.follower_id = $1 AND f3.following_id = u.id
      ) AS is_following
    FROM users u
    WHERE u.id = $2`,
    [req.user!.id, targetUserId]
  );

  if (!row) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const posts = await listPosts({
    viewerId: req.user!.id,
    userId: targetUserId,
    limit: 50,
  });

  res.status(200).json({
    user: {
      id: row.id,
      full_name: row.full_name,
      username: row.username,
      profile_image: row.profile_image,
      bio: row.bio,
      created_at: row.created_at,
      posts_count: Number(row.posts_count),
      followers_count: Number(row.followers_count),
      following_count: Number(row.following_count),
      is_following: Boolean(row.is_following),
      is_online: isUserOnline(row.id),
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
    if (req.file) deleteUploadedFile(req.file.filename);
    res.status(400).json({ error: 'Full name must be between 2 and 60 characters.' });
    return;
  }

  if (bio.length > 300) {
    if (req.file) deleteUploadedFile(req.file.filename);
    res.status(400).json({ error: 'Bio cannot exceed 300 characters.' });
    return;
  }

  let newProfileImage = user.profile_image;

  if (req.file) {
    if (!verifyImageMagicBytes(req.file.path)) {
      deleteUploadedFile(req.file.filename);
      res.status(400).json({ error: 'Uploaded file is not a valid JPG, PNG, or WEBP image.' });
      return;
    }
    newProfileImage = `/uploads/${req.file.filename}`;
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
    deleteUploadedFile(user.profile_image);
  }

  const updated = await queryOne<{
    id: number;
    full_name: string;
    username: string;
    email: string;
    profile_image: string | null;
    bio: string;
    created_at: string;
  }>(
    `SELECT id, full_name, username, email, profile_image, bio, created_at
     FROM users WHERE id = $1`,
    [user.id]
  );

  if (updated) {
    emitToAll('user_profile_updated', {
      id: updated.id,
      full_name: updated.full_name,
      username: updated.username,
      profile_image: updated.profile_image,
      bio: updated.bio,
    });
  }

  res.status(200).json({ user: updated });
}

export async function followUser(req: Request, res: Response): Promise<void> {
  const targetId = parsePositiveInt(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  if (targetId === req.user!.id) {
    res.status(400).json({ error: 'You cannot follow yourself.' });
    return;
  }

  const targetExists = await queryOne<{ id: number }>(`SELECT id FROM users WHERE id = $1`, [
    targetId,
  ]);
  if (!targetExists) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const info = await query(
    `INSERT INTO follows (follower_id, following_id)
     VALUES ($1, $2)
     ON CONFLICT (follower_id, following_id) DO NOTHING`,
    [req.user!.id, targetId]
  );

  if ((info.rowCount ?? 0) > 0) {
    await createNotification({
      recipientId: targetId,
      senderId: req.user!.id,
      type: 'follow',
      postId: null,
    });
  }

  const countRow = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM follows WHERE following_id = $1`,
    [targetId]
  );

  res.status(200).json({ following: true, followers_count: countRow?.count ?? 0 });
}

export async function unfollowUser(req: Request, res: Response): Promise<void> {
  const targetId = parsePositiveInt(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  await query(`DELETE FROM follows WHERE follower_id = $1 AND following_id = $2`, [
    req.user!.id,
    targetId,
  ]);

  const countRow = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM follows WHERE following_id = $1`,
    [targetId]
  );

  res.status(200).json({ following: false, followers_count: countRow?.count ?? 0 });
}
