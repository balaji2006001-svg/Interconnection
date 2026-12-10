import { query, queryAll, queryOne } from '../database/db';
import { emitToUser } from '../socket/socketManager';

export type NotificationType =
  | 'like'
  | 'comment'
  | 'follow'
  | 'follow_request'
  | 'follow_accepted'
  | 'channel_join_request'
  | 'channel_join_approved'
  | 'channel_join_rejected';

export interface NotificationDTO {
  id: number;
  recipient_id: number;
  sender_id: number;
  type: NotificationType;
  post_id: number | null;
  channel_id: number | null;
  channel_name: string | null;
  is_read: boolean;
  created_at: string;
  sender: {
    id: number;
    full_name: string;
    username: string;
    profile_image: string | null;
  };
  post_excerpt: string | null;
}

interface NotificationRow {
  id: number;
  recipient_id: number;
  sender_id: number;
  type: NotificationType;
  post_id: number | null;
  channel_id: number | null;
  channel_name: string | null;
  is_read: boolean;
  created_at: string;
  sender_full_name: string;
  sender_username: string;
  sender_profile_image: string | null;
  post_content: string | null;
}

function mapRowToDTO(row: NotificationRow): NotificationDTO {
  return {
    id: row.id,
    recipient_id: row.recipient_id,
    sender_id: row.sender_id,
    type: row.type,
    post_id: row.post_id,
    channel_id: row.channel_id,
    channel_name: row.channel_name,
    is_read: Boolean(row.is_read),
    created_at: row.created_at,
    sender: {
      id: row.sender_id,
      full_name: row.sender_full_name,
      username: row.sender_username,
      profile_image: row.sender_profile_image,
    },
    post_excerpt: row.post_content ? row.post_content.slice(0, 80) : null,
  };
}

export async function createNotification(params: {
  recipientId: number;
  senderId: number;
  type: NotificationType;
  postId?: number | null;
  channelId?: number | null;
}): Promise<NotificationDTO | null> {
  const { recipientId, senderId, type, postId = null, channelId = null } = params;
  if (recipientId === senderId) return null;

  const inserted = await queryOne<{ id: number }>(
    `INSERT INTO notifications (recipient_id, sender_id, type, post_id, channel_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [recipientId, senderId, type, postId, channelId]
  );

  if (!inserted) return null;

  const row = await queryOne<NotificationRow>(
    `SELECT
      n.id, n.recipient_id, n.sender_id, n.type, n.post_id, n.channel_id,
      n.is_read, n.created_at,
      u.full_name AS sender_full_name,
      u.username AS sender_username,
      u.profile_image AS sender_profile_image,
      p.content AS post_content,
      c.name AS channel_name
    FROM notifications n
    JOIN users u ON u.id = n.sender_id
    LEFT JOIN posts p ON p.id = n.post_id
    LEFT JOIN channels c ON c.id = n.channel_id
    WHERE n.id = $1`,
    [inserted.id]
  );

  if (!row) return null;
  const dto = mapRowToDTO(row);
  emitToUser(recipientId, 'new_notification', dto);
  return dto;
}

export async function listNotificationsForUser(
  userId: number,
  limit = 50
): Promise<NotificationDTO[]> {
  const rows = await queryAll<NotificationRow>(
    `SELECT
      n.id, n.recipient_id, n.sender_id, n.type, n.post_id, n.channel_id,
      n.is_read, n.created_at,
      u.full_name AS sender_full_name,
      u.username AS sender_username,
      u.profile_image AS sender_profile_image,
      p.content AS post_content,
      c.name AS channel_name
    FROM notifications n
    JOIN users u ON u.id = n.sender_id
    LEFT JOIN posts p ON p.id = n.post_id
    LEFT JOIN channels c ON c.id = n.channel_id
    WHERE n.recipient_id = $1
      AND NOT EXISTS (
        SELECT 1 FROM user_blocks b
        WHERE (b.blocker_id = $1 AND b.blocked_id = n.sender_id)
           OR (b.blocked_id = $1 AND b.blocker_id = n.sender_id)
      )
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT $2`,
    [userId, limit]
  );

  return rows.map(mapRowToDTO);
}

export async function deleteFollowRequestNotifications(
  recipientId: number,
  senderId: number
): Promise<void> {
  await query(
    `DELETE FROM notifications
     WHERE recipient_id = $1 AND sender_id = $2 AND type = 'follow_request'`,
    [recipientId, senderId]
  );
}
