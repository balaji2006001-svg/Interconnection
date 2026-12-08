import { Request, Response } from 'express';
import { db } from '../database/db';
import {
  getCommentById,
  getPostById,
  listCommentsForPost,
  listPosts,
} from '../services/postService';
import { createNotification } from '../services/notificationService';
import { emitToAll } from '../socket/socketManager';
import { deleteUploadedFile, verifyImageMagicBytes } from '../middleware/upload';
import { parsePositiveInt, sanitizeText } from '../utils/validation';

export function getPosts(req: Request, res: Response): void {
  const viewerId = req.user!.id;
  const userIdParam = req.query.userId ? parsePositiveInt(req.query.userId) : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : 30;
  const offset = req.query.offset ? Number(req.query.offset) : 0;

  const posts = listPosts({
    viewerId,
    userId: userIdParam ?? undefined,
    limit: Number.isFinite(limit) ? limit : 30,
    offset: Number.isFinite(offset) ? offset : 0,
  });

  res.status(200).json({ posts });
}

export function getSinglePost(req: Request, res: Response): void {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const post = getPostById(postId, req.user!.id);
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const comments = listCommentsForPost(postId);
  res.status(200).json({ post, comments });
}

export function createPost(req: Request, res: Response): void {
  const user = req.user!;
  const content = sanitizeText(req.body.content);
  let imagePath: string | null = null;

  if (req.file) {
    if (!verifyImageMagicBytes(req.file.path)) {
      deleteUploadedFile(req.file.filename);
      res.status(400).json({ error: 'Uploaded file is not a valid JPG, PNG, or WEBP image.' });
      return;
    }
    imagePath = `/uploads/${req.file.filename}`;
  }

  if (!content && !imagePath) {
    res.status(400).json({ error: 'Please write some text or attach an image to publish a post.' });
    return;
  }

  if (content.length > 2000) {
    if (imagePath) deleteUploadedFile(imagePath);
    res.status(400).json({ error: 'Post content cannot exceed 2000 characters.' });
    return;
  }

  const result = db
    .prepare(
      `INSERT INTO posts (user_id, content, image_path)
       VALUES (?, ?, ?)`
    )
    .run(user.id, content, imagePath);

  const post = getPostById(Number(result.lastInsertRowid), user.id);
  if (!post) {
    res.status(500).json({ error: 'Failed to load created post.' });
    return;
  }

  // Broadcast with liked_by_me = false for other users; clients normalize if needed
  emitToAll('new_post', { ...post, liked_by_me: false });

  res.status(201).json({ post });
}

export function updatePost(req: Request, res: Response): void {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const existing = db
    .prepare(`SELECT id, user_id, image_path FROM posts WHERE id = ?`)
    .get(postId) as { id: number; user_id: number; image_path: string | null } | undefined;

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

  db.prepare(
    `UPDATE posts SET content = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(content, postId);

  const updated = getPostById(postId, req.user!.id);
  emitToAll('post_updated', {
    id: postId,
    content: updated?.content ?? content,
    updated_at: updated?.updated_at ?? new Date().toISOString(),
  });

  res.status(200).json({ post: updated });
}

export function deletePost(req: Request, res: Response): void {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const existing = db
    .prepare(`SELECT id, user_id, image_path FROM posts WHERE id = ?`)
    .get(postId) as { id: number; user_id: number; image_path: string | null } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  if (existing.user_id !== req.user!.id) {
    res.status(403).json({ error: 'You can only delete your own posts.' });
    return;
  }

  db.prepare(`DELETE FROM posts WHERE id = ?`).run(postId);
  deleteUploadedFile(existing.image_path);

  emitToAll('post_deleted', { postId });
  res.status(200).json({ message: 'Post deleted.' });
}

export function likePost(req: Request, res: Response): void {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const post = db
    .prepare(`SELECT id, user_id FROM posts WHERE id = ?`)
    .get(postId) as { id: number; user_id: number } | undefined;

  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const info = db
    .prepare(`INSERT OR IGNORE INTO likes (user_id, post_id) VALUES (?, ?)`)
    .run(req.user!.id, postId);

  const countRow = db
    .prepare(`SELECT COUNT(*) AS count FROM likes WHERE post_id = ?`)
    .get(postId) as { count: number };

  if (info.changes > 0) {
    createNotification({
      recipientId: post.user_id,
      senderId: req.user!.id,
      type: 'like',
      postId,
    });

    emitToAll('post_liked', {
      postId,
      userId: req.user!.id,
      likesCount: countRow.count,
    });
  }

  res.status(200).json({
    postId,
    liked: true,
    likes_count: countRow.count,
  });
}

export function unlikePost(req: Request, res: Response): void {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const post = db.prepare(`SELECT id FROM posts WHERE id = ?`).get(postId);
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const info = db
    .prepare(`DELETE FROM likes WHERE user_id = ? AND post_id = ?`)
    .run(req.user!.id, postId);

  const countRow = db
    .prepare(`SELECT COUNT(*) AS count FROM likes WHERE post_id = ?`)
    .get(postId) as { count: number };

  if (info.changes > 0) {
    emitToAll('post_unliked', {
      postId,
      userId: req.user!.id,
      likesCount: countRow.count,
    });
  }

  res.status(200).json({
    postId,
    liked: false,
    likes_count: countRow.count,
  });
}

export function getComments(req: Request, res: Response): void {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const post = db.prepare(`SELECT id FROM posts WHERE id = ?`).get(postId);
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const comments = listCommentsForPost(postId);
  res.status(200).json({ comments });
}

export function addComment(req: Request, res: Response): void {
  const postId = parsePositiveInt(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const post = db
    .prepare(`SELECT id, user_id FROM posts WHERE id = ?`)
    .get(postId) as { id: number; user_id: number } | undefined;

  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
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

  const result = db
    .prepare(
      `INSERT INTO comments (user_id, post_id, comment_text)
       VALUES (?, ?, ?)`
    )
    .run(req.user!.id, postId, commentText);

  const comment = getCommentById(Number(result.lastInsertRowid));
  const countRow = db
    .prepare(`SELECT COUNT(*) AS count FROM comments WHERE post_id = ?`)
    .get(postId) as { count: number };

  if (comment) {
    createNotification({
      recipientId: post.user_id,
      senderId: req.user!.id,
      type: 'comment',
      postId,
    });

    emitToAll('new_comment', {
      postId,
      comment,
      commentsCount: countRow.count,
    });
  }

  res.status(201).json({ comment, comments_count: countRow.count });
}

export function deleteComment(req: Request, res: Response): void {
  const commentId = parsePositiveInt(req.params.id);
  if (!commentId) {
    res.status(400).json({ error: 'Invalid comment ID.' });
    return;
  }

  const existing = db
    .prepare(`SELECT id, user_id, post_id FROM comments WHERE id = ?`)
    .get(commentId) as { id: number; user_id: number; post_id: number } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Comment not found.' });
    return;
  }

  if (existing.user_id !== req.user!.id) {
    res.status(403).json({ error: 'You can only delete your own comments.' });
    return;
  }

  db.prepare(`DELETE FROM comments WHERE id = ?`).run(commentId);

  const countRow = db
    .prepare(`SELECT COUNT(*) AS count FROM comments WHERE post_id = ?`)
    .get(existing.post_id) as { count: number };

  emitToAll('comment_deleted', {
    postId: existing.post_id,
    commentId,
    commentsCount: countRow.count,
  });

  res.status(200).json({ message: 'Comment deleted.', comments_count: countRow.count });
}
