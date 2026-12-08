import { Request, Response } from 'express';
import { db } from '../database/db';
import { getOnlineUserIds, isUserOnline } from '../socket/socketManager';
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
  is_following: number;
}

export function listUsers(req: Request, res: Response): void {
  const viewerId = req.user!.id;
  const query = sanitizeText(req.query.q);

  let rows: UserListRow[];

  if (query) {
    const likePattern = `%${query}%`;
    rows = db
      .prepare(
        `SELECT
          u.id, u.full_name, u.username, u.profile_image, u.bio, u.created_at,
          (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS posts_count,
          (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers_count,
          (SELECT COUNT(*) FROM follows f2 WHERE f2.follower_id = u.id) AS following_count,
          EXISTS (
            SELECT 1 FROM follows f3 WHERE f3.follower_id = ? AND f3.following_id = u.id
          ) AS is_following
        FROM users u
        WHERE u.full_name LIKE ? COLLATE NOCASE OR u.username LIKE ? COLLATE NOCASE
        ORDER BY u.full_name ASC
        LIMIT 100`
      )
      .all(viewerId, likePattern, likePattern) as UserListRow[];
  } else {
    rows = db
      .prepare(
        `SELECT
          u.id, u.full_name, u.username, u.profile_image, u.bio, u.created_at,
          (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS posts_count,
          (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers_count,
          (SELECT COUNT(*) FROM follows f2 WHERE f2.follower_id = u.id) AS following_count,
          EXISTS (
            SELECT 1 FROM follows f3 WHERE f3.follower_id = ? AND f3.following_id = u.id
          ) AS is_following
        FROM users u
        ORDER BY u.created_at DESC
        LIMIT 100`
      )
      .all(viewerId) as UserListRow[];
  }

  const onlineSet = new Set(getOnlineUserIds());
  const users = rows.map((row) => ({
    id: row.id,
    full_name: row.full_name,
    username: row.username,
    profile_image: row.profile_image,
    bio: row.bio,
    created_at: row.created_at,
    posts_count: row.posts_count,
    followers_count: row.followers_count,
    following_count: row.following_count,
    is_following: Boolean(row.is_following),
    is_online: onlineSet.has(row.id),
  }));

  res.status(200).json({ users });
}

export function getOnlineUsers(_req: Request, res: Response): void {
  const onlineIds = getOnlineUserIds();
  if (onlineIds.length === 0) {
    res.status(200).json({ users: [] });
    return;
  }

  const placeholders = onlineIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT id, full_name, username, profile_image, bio, created_at
       FROM users
       WHERE id IN (${placeholders})
       ORDER BY full_name ASC`
    )
    .all(...onlineIds) as Array<{
      id: number;
      full_name: string;
      username: string;
      profile_image: string | null;
      bio: string;
      created_at: string;
    }>;

  const users = rows.map((u) => ({ ...u, is_online: true }));
  res.status(200).json({ users });
}

export function getUserProfile(req: Request, res: Response): void {
  const targetUserId = parsePositiveInt(req.params.id);
  if (!targetUserId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT
        u.id, u.full_name, u.username, u.profile_image, u.bio, u.created_at,
        (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS posts_count,
        (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers_count,
        (SELECT COUNT(*) FROM follows f2 WHERE f2.follower_id = u.id) AS following_count,
        EXISTS (
          SELECT 1 FROM follows f3 WHERE f3.follower_id = ? AND f3.following_id = u.id
        ) AS is_following
      FROM users u
      WHERE u.id = ?`
    )
    .get(req.user!.id, targetUserId) as UserListRow | undefined;

  if (!row) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const posts = listPosts({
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
      posts_count: row.posts_count,
      followers_count: row.followers_count,
      following_count: row.following_count,
      is_following: Boolean(row.is_following),
      is_online: isUserOnline(row.id),
    },
    posts,
  });
}

export function updateProfile(req: Request, res: Response): void {
  const user = req.user!;
  const fullName =
    req.body.full_name !== undefined || req.body.fullName !== undefined
      ? sanitizeText(req.body.full_name ?? req.body.fullName)
      : user.full_name;
  const bio =
    req.body.bio !== undefined ? sanitizeText(req.body.bio) : user.bio;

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

  db.prepare(
    `UPDATE users SET full_name = ?, bio = ?, profile_image = ? WHERE id = ?`
  ).run(fullName, bio, newProfileImage, user.id);

  if ((req.file || newProfileImage === null) && user.profile_image && user.profile_image !== newProfileImage) {
    deleteUploadedFile(user.profile_image);
  }

  const updated = db
    .prepare(
      `SELECT id, full_name, username, email, profile_image, bio, created_at
       FROM users WHERE id = ?`
    )
    .get(user.id);

  res.status(200).json({ user: updated });
}

export function followUser(req: Request, res: Response): void {
  const targetId = parsePositiveInt(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  if (targetId === req.user!.id) {
    res.status(400).json({ error: 'You cannot follow yourself.' });
    return;
  }

  const targetExists = db.prepare(`SELECT id FROM users WHERE id = ?`).get(targetId);
  if (!targetExists) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const info = db
    .prepare(`INSERT OR IGNORE INTO follows (follower_id, following_id) VALUES (?, ?)`)
    .run(req.user!.id, targetId);

  if (info.changes > 0) {
    createNotification({
      recipientId: targetId,
      senderId: req.user!.id,
      type: 'follow',
      postId: null,
    });
  }

  const countRow = db
    .prepare(`SELECT COUNT(*) AS count FROM follows WHERE following_id = ?`)
    .get(targetId) as { count: number };

  res.status(200).json({ following: true, followers_count: countRow.count });
}

export function unfollowUser(req: Request, res: Response): void {
  const targetId = parsePositiveInt(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  db.prepare(`DELETE FROM follows WHERE follower_id = ? AND following_id = ?`).run(
    req.user!.id,
    targetId
  );

  const countRow = db
    .prepare(`SELECT COUNT(*) AS count FROM follows WHERE following_id = ?`)
    .get(targetId) as { count: number };

  res.status(200).json({ following: false, followers_count: countRow.count });
}
