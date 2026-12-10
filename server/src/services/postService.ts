import { queryAll, queryOne } from '../database/db';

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
  saved_by_me: boolean;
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
  liked_by_me: boolean;
  saved_by_me: boolean;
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
    likes_count: Number(row.likes_count),
    comments_count: Number(row.comments_count),
    liked_by_me: Boolean(row.liked_by_me),
    saved_by_me: Boolean(row.saved_by_me),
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
    (SELECT COUNT(*)::int FROM likes l WHERE l.post_id = p.id) AS likes_count,
    (SELECT COUNT(*)::int FROM comments c WHERE c.post_id = p.id) AS comments_count,
    EXISTS (
      SELECT 1 FROM likes l2 WHERE l2.post_id = p.id AND l2.user_id = $1
    ) AS liked_by_me,
    EXISTS (
      SELECT 1 FROM saved_posts sp WHERE sp.post_id = p.id AND sp.user_id = $1
    ) AS saved_by_me
  FROM posts p
  JOIN users u ON u.id = p.user_id
`;

export async function getPostById(postId: number, viewerId: number): Promise<PostDTO | null> {
  const row = await queryOne<PostRow>(`${POST_SELECT_CLAUSE} WHERE p.id = $2`, [viewerId, postId]);
  return row ? mapPostRow(row) : null;
}

export async function listPosts(options: {
  viewerId: number;
  userId?: number;
  limit?: number;
  offset?: number;
}): Promise<PostDTO[]> {
  const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  if (options.userId) {
    const rows = await queryAll<PostRow>(
      `${POST_SELECT_CLAUSE}
       WHERE p.user_id = $2
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks b
           WHERE (b.blocker_id = $1 AND b.blocked_id = p.user_id)
              OR (b.blocked_id = $1 AND b.blocker_id = p.user_id)
         )
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT $3 OFFSET $4`,
      [options.viewerId, options.userId, limit, offset]
    );
    return rows.map(mapPostRow);
  }

  // Home feed: viewer's posts + accepted followings; if following nobody, also show recent public posts
  const hasFollowingRow = await queryOne<{ has_following: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM follows WHERE follower_id = $1 AND status = 'accepted'
     ) AS has_following`,
    [options.viewerId]
  );

  const hasFollowing = Boolean(hasFollowingRow?.has_following);

  const rows = await queryAll<PostRow>(
    hasFollowing
      ? `${POST_SELECT_CLAUSE}
         WHERE (
           p.user_id = $1
           OR EXISTS (
             SELECT 1 FROM follows f
             WHERE f.follower_id = $1
               AND f.following_id = p.user_id
               AND f.status = 'accepted'
           )
         )
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks b
             WHERE (b.blocker_id = $1 AND b.blocked_id = p.user_id)
                OR (b.blocked_id = $1 AND b.blocker_id = p.user_id)
           )
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $2 OFFSET $3`
      : `${POST_SELECT_CLAUSE}
         WHERE (
           p.user_id = $1
           OR u.is_private = FALSE
         )
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks b
             WHERE (b.blocker_id = $1 AND b.blocked_id = p.user_id)
                OR (b.blocked_id = $1 AND b.blocker_id = p.user_id)
           )
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $2 OFFSET $3`,
    [options.viewerId, limit, offset]
  );
  return rows.map(mapPostRow);
}

export async function listExplorePosts(
  viewerId: number,
  limit = 24,
  offset = 0
): Promise<PostDTO[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 60);
  const safeOffset = Math.max(offset, 0);
  const rows = await queryAll<PostRow>(
    `${POST_SELECT_CLAUSE}
     WHERE u.is_private = FALSE
       AND p.user_id != $1
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = $1 AND b.blocked_id = p.user_id)
            OR (b.blocked_id = $1 AND b.blocker_id = p.user_id)
       )
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT $2 OFFSET $3`,
    [viewerId, safeLimit, safeOffset]
  );
  return rows.map(mapPostRow);
}

export async function listSavedPosts(
  viewerId: number,
  limit = 30,
  offset = 0
): Promise<PostDTO[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 60);
  const safeOffset = Math.max(offset, 0);
  const rows = await queryAll<PostRow>(
    `${POST_SELECT_CLAUSE}
     JOIN saved_posts sp2 ON sp2.post_id = p.id AND sp2.user_id = $1
     WHERE (
       p.user_id = $1
       OR u.is_private = FALSE
       OR EXISTS (
         SELECT 1 FROM follows f
         WHERE f.follower_id = $1
           AND f.following_id = p.user_id
           AND f.status = 'accepted'
       )
     )
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = $1 AND b.blocked_id = p.user_id)
            OR (b.blocked_id = $1 AND b.blocker_id = p.user_id)
       )
     ORDER BY sp2.created_at DESC, p.id DESC
     LIMIT $2 OFFSET $3`,
    [viewerId, safeLimit, safeOffset]
  );
  return rows.map(mapPostRow);
}

export async function listCommentsForPost(
  postId: number,
  viewerId?: number
): Promise<CommentDTO[]> {
  const rows = await queryAll<CommentRow>(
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
    WHERE c.post_id = $1
      AND ($2::int IS NULL OR NOT EXISTS (
        SELECT 1 FROM user_blocks b
        WHERE (b.blocker_id = $2 AND b.blocked_id = c.user_id)
           OR (b.blocked_id = $2 AND b.blocker_id = c.user_id)
      ))
    ORDER BY c.created_at ASC, c.id ASC`,
    [postId, viewerId ?? null]
  );

  return rows.map(mapCommentRow);
}

export async function getCommentById(commentId: number): Promise<CommentDTO | null> {
  const row = await queryOne<CommentRow>(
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
    WHERE c.id = $1`,
    [commentId]
  );

  return row ? mapCommentRow(row) : null;
}
