import { db } from '../database/db';
import { emitToUser } from '../socket/socketManager';

export type NotificationType =
  | 'like'
  | 'comment'
  | 'follow'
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
  is_read: number;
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

export function createNotification(params: {
  recipientId: number;
  senderId: number;
  type: NotificationType;
  postId?: number | null;
  channelId?: number | null;
}): NotificationDTO | null {
  const { recipientId, senderId, type, postId = null, channelId = null } = params;
  if (recipientId === senderId) return null;

  const info = db
    .prepare(
      `INSERT INTO notifications (recipient_id, sender_id, type, post_id, channel_id)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(recipientId, senderId, type, postId, channelId);

  const row = db
    .prepare(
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
      WHERE n.id = ?`
    )
    .get(info.lastInsertRowid) as NotificationRow | undefined;

  if (!row) return null;
  const dto = mapRowToDTO(row);
  emitToUser(recipientId, 'new_notification', dto);
  return dto;
}

export function listNotificationsForUser(userId: number, limit = 50): NotificationDTO[] {
  const rows = db
    .prepare(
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
      WHERE n.recipient_id = ?
      ORDER BY n.created_at DESC, n.id DESC
      LIMIT ?`
    )
    .all(userId, limit) as NotificationRow[];

  return rows.map(mapRowToDTO);
}
