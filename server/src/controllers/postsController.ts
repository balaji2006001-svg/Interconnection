import { Request, Response } from 'express';
import { query, queryOne } from '../database/db';
import {
  getCommentById,
  getPostById,
  listCommentsForPost,
  listExplorePosts,
  listPosts,
  listSavedPosts,
} from '../services/postService';
import { createNotification } from '../services/notificationService';
import { emitPostEvent } from '../socket/socketManager';
import { canViewUserContent } from '../services/privacyService';
import {
  deletePublicMedia,
  uploadPublicImage,
  verifyImageMagicBytesBuffer,
} from '../services/mediaStorageService';
import { parsePositiveInt, sanitizeText } from '../utils/validation';

export async function getPosts(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const userIdParam = req.query.userId ? parsePositiveInt(req.query.userId) : undefined;
  const limit = Math.min(Math.max(req.query.limit ? Number(req.query.limit) : 20, 1), 50);
  const offset = Math.max(req.query.offset ? Number(req.query.offset) : 0, 0);

  const rows = await listPosts({
    viewerId,
    userId: userIdParam ?? undefined,
    limit: Number.isFinite(limit) ? limit + 1 : 21,
    offset: Number.isFinite(offset) ? offset : 0,
  });

  const hasMore = rows.length > limit;
  const posts = hasMore ? rows.slice(0, limit) : rows;

  res.status(200).json({ posts, hasMore });
}

export async function getSinglePost(req: Request, res: Response): Promise<void> {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const post = await getPostById(postId, req.user!.id);
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const access = await canViewUserContent(req.user!.id, post.user_id);
  if (!access.allowed) {
    res.status(access.blocked ? 404 : 403).json({
      error: access.blocked ? 'Post not found.' : 'This account is private. Follow to see their posts.',
    });
    return;
  }

  const comments = await listCommentsForPost(postId, req.user!.id);
  res.status(200).json({ post, comments });
}

export async function createPost(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const content = sanitizeText(req.body.content);
  let imagePath: string | null = null;

  if (req.file) {
    if (!verifyImageMagicBytesBuffer(req.file.buffer)) {
      res.status(400).json({ error: 'Uploaded file is not a valid JPG, PNG, or WEBP image.' });
      return;
    }
    imagePath = await uploadPublicImage(req.file.buffer, req.file.originalname, 'meshly/posts');
  }

  if (!content && !imagePath) {
    res.status(400).json({ error: 'Please write some text or attach an image to publish a post.' });
    return;
  }

  if (content.length > 2000) {
    if (imagePath) await deletePublicMedia(imagePath);
    res.status(400).json({ error: 'Post content cannot exceed 2000 characters.' });
    return;
  }

  const inserted = await queryOne<{ id: number }>(
    `INSERT INTO posts (user_id, content, image_path)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [user.id, content, imagePath]
  );

  const post = inserted ? await getPostById(inserted.id, user.id) : null;
  if (!post) {
    res.status(500).json({ error: 'Failed to load created post.' });
    return;
  }

  void emitPostEvent(user.id, 'new_post', { ...post, liked_by_me: false });

  res.status(201).json({ post });
}

export async function updatePost(req: Request, res: Response): Promise<void> {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const existing = await queryOne<{ id: number; user_id: number; image_path: string | null }>(
    `SELECT id, user_id, image_path FROM posts WHERE id = $1`,
    [postId]
  );

  if (!existing) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  if (existing.user_id !== req.user!.id) {
    res.status(403).json({ error: 'You can only edit your own posts.' });
    return;
  }

  const content = sanitizeText(req.body.content);
  if (!content && !existing.image_path) {
    res.status(400).json({ error: 'Post content cannot be empty when there is no image.' });
    return;
  }

  if (content.length > 2000) {
    res.status(400).json({ error: 'Post content cannot exceed 2000 characters.' });
    return;
  }

  await query(`UPDATE posts SET content = $1, updated_at = NOW() WHERE id = $2`, [
    content,
    postId,
  ]);

  const updated = await getPostById(postId, req.user!.id);
  void emitPostEvent(existing.user_id, 'post_updated', {
    id: postId,
    content: updated?.content ?? content,
    updated_at: updated?.updated_at ?? new Date().toISOString(),
  });

  res.status(200).json({ post: updated });
}

export async function deletePost(req: Request, res: Response): Promise<void> {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const existing = await queryOne<{ id: number; user_id: number; image_path: string | null }>(
    `SELECT id, user_id, image_path FROM posts WHERE id = $1`,
    [postId]
  );

  if (!existing) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  if (existing.user_id !== req.user!.id) {
    res.status(403).json({ error: 'You can only delete your own posts.' });
    return;
  }

  await query(`DELETE FROM posts WHERE id = $1`, [postId]);
  await deletePublicMedia(existing.image_path);

  void emitPostEvent(existing.user_id, 'post_deleted', { postId });
  res.status(200).json({ message: 'Post deleted.' });
}

export async function likePost(req: Request, res: Response): Promise<void> {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const post = await queryOne<{ id: number; user_id: number }>(
    `SELECT id, user_id FROM posts WHERE id = $1`,
    [postId]
  );

  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const access = await canViewUserContent(req.user!.id, post.user_id);
  if (!access.allowed) {
    res.status(access.blocked ? 404 : 403).json({
      error: access.blocked ? 'Post not found.' : 'This account is private. Follow to interact with posts.',
    });
    return;
  }

  const info = await query(
    `INSERT INTO likes (user_id, post_id) VALUES ($1, $2) ON CONFLICT (user_id, post_id) DO NOTHING`,
    [req.user!.id, postId]
  );

  const countRow = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM likes WHERE post_id = $1`,
    [postId]
  );
  const likesCount = countRow?.count ?? 0;

  if ((info.rowCount ?? 0) > 0) {
    await createNotification({
      recipientId: post.user_id,
      senderId: req.user!.id,
      type: 'like',
      postId,
    });

    void emitPostEvent(post.user_id, 'post_liked', {
      postId,
      userId: req.user!.id,
      likesCount,
    });
  }

  res.status(200).json({
    postId,
    liked: true,
    likes_count: likesCount,
  });
}

export async function unlikePost(req: Request, res: Response): Promise<void> {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const post = await queryOne<{ id: number; user_id: number }>(
    `SELECT id, user_id FROM posts WHERE id = $1`,
    [postId]
  );
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const access = await canViewUserContent(req.user!.id, post.user_id);
  if (!access.allowed) {
    res.status(access.blocked ? 404 : 403).json({
      error: access.blocked ? 'Post not found.' : 'This account is private.',
    });
    return;
  }

  const info = await query(`DELETE FROM likes WHERE user_id = $1 AND post_id = $2`, [
    req.user!.id,
    postId,
  ]);

  const countRow = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM likes WHERE post_id = $1`,
    [postId]
  );
  const likesCount = countRow?.count ?? 0;

  if ((info.rowCount ?? 0) > 0) {
    void emitPostEvent(post.user_id, 'post_unliked', {
      postId,
      userId: req.user!.id,
      likesCount,
    });
  }

  res.status(200).json({
    postId,
    liked: false,
    likes_count: likesCount,
  });
}

export async function getComments(req: Request, res: Response): Promise<void> {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const post = await queryOne<{ id: number; user_id: number }>(
    `SELECT id, user_id FROM posts WHERE id = $1`,
    [postId]
  );
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const access = await canViewUserContent(req.user!.id, post.user_id);
  if (!access.allowed) {
    res.status(access.blocked ? 404 : 403).json({
      error: access.blocked ? 'Post not found.' : 'This account is private. Follow to view comments.',
    });
    return;
  }

  const comments = await listCommentsForPost(postId, req.user!.id);
  res.status(200).json({ comments });
}

export async function addComment(req: Request, res: Response): Promise<void> {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const post = await queryOne<{ id: number; user_id: number }>(
    `SELECT id, user_id FROM posts WHERE id = $1`,
    [postId]
  );

  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const access = await canViewUserContent(req.user!.id, post.user_id);
  if (!access.allowed) {
    res.status(access.blocked ? 404 : 403).json({
      error: access.blocked ? 'Post not found.' : 'This account is private. Follow to comment.',
    });
    return;
  }

  const commentText = sanitizeText(req.body.comment_text ?? req.body.commentText ?? req.body.text);
  if (!commentText) {
    res.status(400).json({ error: 'Comment cannot be empty.' });
    return;
  }

  if (commentText.length > 1000) {
    res.status(400).json({ error: 'Comment cannot exceed 1000 characters.' });
    return;
  }

  const inserted = await queryOne<{ id: number }>(
    `INSERT INTO comments (user_id, post_id, comment_text)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [req.user!.id, postId, commentText]
  );

  const comment = inserted ? await getCommentById(inserted.id) : null;
  const countRow = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM comments WHERE post_id = $1`,
    [postId]
  );
  const commentsCount = countRow?.count ?? 0;

  if (comment) {
    await createNotification({
      recipientId: post.user_id,
      senderId: req.user!.id,
      type: 'comment',
      postId,
    });

    void emitPostEvent(post.user_id, 'new_comment', {
      postId,
      comment,
      commentsCount,
    });
  }

  res.status(201).json({ comment, comments_count: commentsCount });
}

export async function deleteComment(req: Request, res: Response): Promise<void> {
  const commentId = parsePositiveInt(req.params.id);
  if (!commentId) {
    res.status(400).json({ error: 'Invalid comment ID.' });
    return;
  }

  const existing = await queryOne<{
    id: number;
    user_id: number;
    post_id: number;
    post_owner_id: number;
  }>(
    `SELECT c.id, c.user_id, c.post_id, p.user_id AS post_owner_id
     FROM comments c
     JOIN posts p ON p.id = c.post_id
     WHERE c.id = $1`,
    [commentId]
  );

  if (!existing) {
    res.status(404).json({ error: 'Comment not found.' });
    return;
  }

  if (existing.user_id !== req.user!.id) {
    res.status(403).json({ error: 'You can only delete your own comments.' });
    return;
  }

  await query(`DELETE FROM comments WHERE id = $1`, [commentId]);

  const countRow = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM comments WHERE post_id = $1`,
    [existing.post_id]
  );
  const commentsCount = countRow?.count ?? 0;

  void emitPostEvent(existing.post_owner_id, 'comment_deleted', {
    postId: existing.post_id,
    commentId,
    commentsCount,
  });

  res.status(200).json({ message: 'Comment deleted.', comments_count: commentsCount });
}

export async function getExplorePosts(req: Request, res: Response): Promise<void> {
  const limit = Math.min(Math.max(Number(req.query.limit) || 24, 1), 50);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const rows = await listExplorePosts(req.user!.id, limit + 1, offset);
  const hasMore = rows.length > limit;
  res.status(200).json({ posts: hasMore ? rows.slice(0, limit) : rows, hasMore });
}

export async function getSavedPosts(req: Request, res: Response): Promise<void> {
  const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 50);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const rows = await listSavedPosts(req.user!.id, limit + 1, offset);
  const hasMore = rows.length > limit;
  res.status(200).json({ posts: hasMore ? rows.slice(0, limit) : rows, hasMore });
}

export async function savePost(req: Request, res: Response): Promise<void> {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const post = await queryOne<{ id: number; user_id: number }>(
    `SELECT id, user_id FROM posts WHERE id = $1`,
    [postId]
  );
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const access = await canViewUserContent(req.user!.id, post.user_id);
  if (!access.allowed) {
    res.status(access.blocked ? 404 : 403).json({
      error: access.blocked ? 'Post not found.' : 'This account is private.',
    });
    return;
  }

  await query(
    `INSERT INTO saved_posts (user_id, post_id) VALUES ($1, $2) ON CONFLICT (user_id, post_id) DO NOTHING`,
    [req.user!.id, postId]
  );
  res.status(200).json({ postId, saved: true });
}

export async function unsavePost(req: Request, res: Response): Promise<void> {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  await query(`DELETE FROM saved_posts WHERE user_id = $1 AND post_id = $2`, [
    req.user!.id,
    postId,
  ]);
  res.status(200).json({ postId, saved: false });
}
