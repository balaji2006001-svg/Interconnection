import { db } from '../database/db';

export interface PostAuthorDTO {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
}

export interface CommentDTO {
  id: number;
  post_id: number;
  user_id: number;
  comment_text: string;
  created_at: string;
  author: PostAuthorDTO;
}

export interface PostDTO {
  id: number;
  user_id: number;
  content: string;
  image_path: string | null;
  created_at: string;
  updated_at: string;
  author: PostAuthorDTO;
  likes_count: number;
  comments_count: number;
  liked_by_me: boolean;
}

interface PostRow {
  id: number;
  user_id: number;
  content: string;
  image_path: string | null;
  created_at: string;
  updated_at: string;
  author_full_name: string;
  author_username: string;
  author_profile_image: string | null;
  likes_count: number;
  comments_count: number;
  liked_by_me: number;
}

interface CommentRow {
  id: number;
  post_id: number;
  user_id: number;
  comment_text: string;
  created_at: string;
  author_full_name: string;
  author_username: string;
  author_profile_image: string | null;
}

function mapPostRow(row: PostRow): PostDTO {
  return {
    id: row.id,
    user_id: row.user_id,
    content: row.content,
    image_path: row.image_path,
    created_at: row.created_at,
    updated_at: row.updated_at,
    author: {
      id: row.user_id,
      full_name: row.author_full_name,
      username: row.author_username,
      profile_image: row.author_profile_image,
    },
    likes_count: row.likes_count,
    comments_count: row.comments_count,
    liked_by_me: Boolean(row.liked_by_me),
  };
}

export function mapCommentRow(row: CommentRow): CommentDTO {
  return {
    id: row.id,
    post_id: row.post_id,
    user_id: row.user_id,
    comment_text: row.comment_text,
    created_at: row.created_at,
    author: {
      id: row.user_id,
      full_name: row.author_full_name,
      username: row.author_username,
      profile_image: row.author_profile_image,
    },
  };
}

const POST_SELECT_CLAUSE = `
  SELECT
    p.id,
    p.user_id,
    p.content,
    p.image_path,
    p.created_at,
    p.updated_at,
    u.full_name AS author_full_name,
    u.username AS author_username,
    u.profile_image AS author_profile_image,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes_count,
    (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments_count,
    EXISTS (
      SELECT 1 FROM likes l2 WHERE l2.post_id = p.id AND l2.user_id = ?
    ) AS liked_by_me
  FROM posts p
  JOIN users u ON u.id = p.user_id
`;

export function getPostById(postId: number, viewerId: number): PostDTO | null {
  const row = db
    .prepare(`${POST_SELECT_CLAUSE} WHERE p.id = ?`)
    .get(viewerId, postId) as PostRow | undefined;

  return row ? mapPostRow(row) : null;
}

export function listPosts(options: {
  viewerId: number;
  userId?: number;
  limit?: number;
  offset?: number;
}): PostDTO[] {
  const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  if (options.userId) {
    const rows = db
      .prepare(
        `${POST_SELECT_CLAUSE}
         WHERE p.user_id = ?
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(options.viewerId, options.userId, limit, offset) as PostRow[];
    return rows.map(mapPostRow);
  }

  const rows = db
    .prepare(
      `${POST_SELECT_CLAUSE}
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(options.viewerId, limit, offset) as PostRow[];
  return rows.map(mapPostRow);
}

export function listCommentsForPost(postId: number): CommentDTO[] {
  const rows = db
    .prepare(
      `SELECT
        c.id,
        c.post_id,
        c.user_id,
        c.comment_text,
        c.created_at,
        u.full_name AS author_full_name,
        u.username AS author_username,
        u.profile_image AS author_profile_image
      FROM comments c
      JOIN users u ON u.id = c.user_id
      WHERE c.post_id = ?
      ORDER BY c.created_at ASC, c.id ASC`
    )
    .all(postId) as CommentRow[];

  return rows.map(mapCommentRow);
}

export function getCommentById(commentId: number): CommentDTO | null {
  const row = db
    .prepare(
      `SELECT
        c.id,
        c.post_id,
        c.user_id,
        c.comment_text,
        c.created_at,
        u.full_name AS author_full_name,
        u.username AS author_username,
        u.profile_image AS author_profile_image
      FROM comments c
      JOIN users u ON u.id = c.user_id
      WHERE c.id = ?`
    )
    .get(commentId) as CommentRow | undefined;

  return row ? mapCommentRow(row) : null;
}
